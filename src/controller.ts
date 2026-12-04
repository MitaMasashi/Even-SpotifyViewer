import {
  formatHeader,
  formatSeekbarParts,
  truncateByDisplayWidth,
  wrapTextByDisplayWidth,
} from './display/format';
import type { G2DisplayRenderer } from './display/g2Renderer';
import { getThreeLineLyrics } from './lyrics/lrc';
import type { LrcLibClient } from './lyrics/lrclib';
import { RateLimitError, type SpotifyApiClient } from './spotify/api';
import type { SpotifyAuthService } from './spotify/auth';
import type {
  AppSettings,
  DisplaySnapshot,
  LyricsResult,
  PlaybackState,
} from './types';

const POLL_INTERVAL_PLAYING_MS = 3_000;
const POLL_INTERVAL_IDLE_MS = 10_000;
const LOCAL_TICK_INTERVAL_MS = 250;
const DRIFT_CORRECTION_THRESHOLD_MS = 800;
const FAVORITE_DEBOUNCE_MS = 1_500;
const TOAST_DURATION_MS = 2_000;
const MAX_BACKOFF_MS = 30_000;

export interface ControllerCallbacks {
  onSnapshot: (snapshot: DisplaySnapshot) => void;
  onStatusMessage: (message: string) => void;
}

export class SpotifyViewerController {
  private readonly auth: SpotifyAuthService;
  private readonly spotify: SpotifyApiClient;
  private readonly lrclib: LrcLibClient;
  private readonly callbacks: ControllerCallbacks;

  private renderer: G2DisplayRenderer | null = null;
  private settings: AppSettings;

  private running = false;
  private pollTimer: number | null = null;
  private tickTimer: number | null = null;
  private toastTimer: number | null = null;

  private playback: PlaybackState | null = null;
  private localProgressMs = 0;
  private localAnchorAt = 0;
  private currentTrackId: string | null = null;
  private isSaved = false;
  private lyrics: LyricsResult = { status: 'unavailable', lines: [] };
  private lyricsLoading = false;

  private toastMessage: string | null = null;
  private errorBanner: string | null = null;
  private consecutiveErrors = 0;
  private lastFavoriteToggleAt = 0;
  private favoriteInFlight = false;

  constructor(
    auth: SpotifyAuthService,
    spotify: SpotifyApiClient,
    lrclib: LrcLibClient,
    settings: AppSettings,
    callbacks: ControllerCallbacks,
  ) {
    this.auth = auth;
    this.spotify = spotify;
    this.lrclib = lrclib;
    this.settings = settings;
    this.callbacks = callbacks;
  }

  setRenderer(renderer: G2DisplayRenderer | null): void {
    this.renderer = renderer;
  }

  updateSettings(settings: AppSettings): void {
    this.settings = settings;
  }

  getSettings(): AppSettings {
    return this.settings;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.pushDisplay();

    this.tickTimer = window.setInterval(() => {
      this.onLocalTick();
    }, LOCAL_TICK_INTERVAL_MS);

    void this.pollNow();
  }

  stop(): void {
    this.running = false;
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  async refreshNow(): Promise<void> {
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    await this.pollNow();
  }

  async toggleFavorite(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this.showToast('Spotifyにログインしてください');
      return;
    }

    const track = this.playback?.track;
    if (!track || this.playback?.kind !== 'track') {
      return;
    }

    const now = Date.now();
    if (this.favoriteInFlight || now - this.lastFavoriteToggleAt < FAVORITE_DEBOUNCE_MS) {
      return;
    }

    this.lastFavoriteToggleAt = now;
    this.favoriteInFlight = true;

    const previousSaved = this.isSaved;
    const nextSaved = !previousSaved;

    // 楽観的UI更新
    this.isSaved = nextSaved;
    this.showToast(nextSaved ? '★ お気に入り登録しました' : '☆ お気に入り解除しました');

    try {
      if (nextSaved) {
        await this.spotify.saveTrack(track.uri);
      } else {
        await this.spotify.removeTrack(track.uri);
      }
      this.callbacks.onStatusMessage(
        nextSaved ? `お気に入り登録: ${track.name}` : `お気に入り解除: ${track.name}`,
      );
    } catch (error) {
      // 失敗時はロールバック
      this.isSaved = previousSaved;
      this.showToast('お気に入り更新に失敗しました');
      this.callbacks.onStatusMessage(`お気に入り更新エラー: ${String(error)}`);
    } finally {
      this.favoriteInFlight = false;
    }
  }

  buildCurrentSnapshot(): DisplaySnapshot {
    if (!this.auth.isAuthenticated()) {
      return {
        header: 'SpotifyViewer\n未ログイン',
        lyricPrev: '',
        lyricCurrent: 'スマホ側のEven Hub画面から\nSpotifyにログインしてください',
        lyricNext: '',
        seekTime: '',
        seekBar: '',
        seekDuration: '',
      };
    }

    if (!this.playback) {
      return {
        header: 'SpotifyViewer\n待機中',
        lyricPrev: '',
        lyricCurrent: '再生中の楽曲がありません',
        lyricNext: '',
        seekTime: '',
        seekBar: this.errorBanner ?? 'Spotifyで楽曲を再生してください',
        seekDuration: '',
      };
    }

    if (this.playback.kind !== 'track' || !this.playback.track) {
      const label =
        this.playback.kind === 'ad'
          ? '広告再生中'
          : this.playback.kind === 'episode'
            ? 'ポッドキャスト再生中'
            : '再生中（楽曲以外）';
      return {
        header: `SpotifyViewer\n${label}`,
        lyricPrev: '',
        lyricCurrent: '歌詞表示・お気に入り操作は楽曲のみ対応',
        lyricNext: '',
        seekTime: '',
        seekBar: this.errorBanner ?? '',
        seekDuration: '',
      };
    }

    const track = this.playback.track;
    const estimatedProgressMs = this.getEstimatedProgressMs();
    const header = formatHeader(
      track.name,
      track.artists.join(', '),
      this.isSaved,
      this.toastMessage,
    );

    let lyricPrev = '';
    let lyricCurrent = '';
    let lyricNext = '';

    if (this.lyricsLoading) {
      lyricCurrent = '歌詞を取得中...';
    } else if (this.lyrics.status === 'instrumental') {
      lyricCurrent = '♪ Instrumental';
    } else if (this.lyrics.status === 'synced') {
      const three = getThreeLineLyrics(this.lyrics.lines, estimatedProgressMs);
      lyricPrev = truncateByDisplayWidth(three.prev, 50);
      lyricCurrent = wrapTextByDisplayWidth(`▶ ${three.current}`, 46, 2);
      lyricNext = truncateByDisplayWidth(three.next, 50);
    } else {
      lyricCurrent = '（同期歌詞が見つかりません）';
    }

    const seekParts = this.errorBanner
      ? { seekTime: '', seekBar: this.errorBanner, seekDuration: '' }
      : formatSeekbarParts(this.playback.isPlaying, estimatedProgressMs, track.durationMs);

    return {
      header,
      lyricPrev,
      lyricCurrent,
      lyricNext,
      seekTime: seekParts.seekTime,
      seekBar: seekParts.seekBar,
      seekDuration: seekParts.seekDuration,
    };
  }

  private showToast(message: string): void {
    this.toastMessage = message;
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastMessage = null;
      this.toastTimer = null;
      this.pushDisplay();
    }, TOAST_DURATION_MS);
    this.pushDisplay();
  }

  private getEstimatedProgressMs(): number {
    if (!this.playback) {
      return 0;
    }
    if (!this.playback.isPlaying) {
      return this.localProgressMs;
    }
    const elapsed = Math.max(0, Date.now() - this.localAnchorAt);
    const duration = this.playback.track?.durationMs ?? Number.MAX_SAFE_INTEGER;
    return Math.min(duration, this.localProgressMs + elapsed);
  }

  private onLocalTick(): void {
    if (!this.running || !this.playback?.isPlaying) {
      return;
    }
    this.pushDisplay();
  }

  private async pollNow(): Promise<void> {
    if (!this.running) {
      return;
    }

    if (!this.auth.isAuthenticated()) {
      this.playback = null;
      this.currentTrackId = null;
      this.errorBanner = null;
      this.pushDisplay();
      this.scheduleNextPoll(POLL_INTERVAL_IDLE_MS);
      return;
    }

    let nextDelay = POLL_INTERVAL_PLAYING_MS;

    try {
      const nextPlayback = await this.spotify.getPlaybackState();
      this.consecutiveErrors = 0;
      this.errorBanner = null;

      if (!nextPlayback) {
        this.playback = null;
        this.currentTrackId = null;
        nextDelay = POLL_INTERVAL_IDLE_MS;
        this.callbacks.onStatusMessage('Spotify: 再生停止中');
      } else {
        const previousEstimated = this.getEstimatedProgressMs();
        const isSameTrack =
          nextPlayback.track !== null && nextPlayback.track.id === this.currentTrackId;

        this.playback = nextPlayback;
        nextDelay = nextPlayback.isPlaying ? POLL_INTERVAL_PLAYING_MS : POLL_INTERVAL_IDLE_MS;

        // 曲変更・シーク・大きなズレ(800ms以上)・一時停止時はAPIの進捗で即時補正
        if (
          !isSameTrack ||
          !nextPlayback.isPlaying ||
          Math.abs(nextPlayback.progressMs - previousEstimated) >= DRIFT_CORRECTION_THRESHOLD_MS
        ) {
          this.localProgressMs = nextPlayback.progressMs;
          this.localAnchorAt = nextPlayback.fetchedAt;
        }

        if (nextPlayback.track && nextPlayback.track.id !== this.currentTrackId) {
          this.currentTrackId = nextPlayback.track.id;
          void this.onTrackChanged(nextPlayback.track.id, nextPlayback.track.uri);
        }

        const label = nextPlayback.track
          ? `${nextPlayback.track.name} / ${nextPlayback.track.artists.join(', ')}`
          : nextPlayback.kind;
        this.callbacks.onStatusMessage(
          `Spotify (${nextPlayback.isPlaying ? '再生中' : '一時停止'}): ${label}`,
        );
      }
    } catch (error) {
      if (error instanceof RateLimitError) {
        nextDelay = error.retryAfterMs;
        this.errorBanner = 'レート制限中（待機中...）';
        this.callbacks.onStatusMessage(error.message);
      } else {
        this.consecutiveErrors += 1;
        nextDelay = Math.min(MAX_BACKOFF_MS, POLL_INTERVAL_PLAYING_MS * 2 ** (this.consecutiveErrors - 1));
        this.errorBanner = '通信エラー（再接続中...）';
        this.callbacks.onStatusMessage(`通信エラー: ${String(error)}`);
      }
    }

    this.pushDisplay();
    this.scheduleNextPoll(nextDelay);
  }

  private async onTrackChanged(trackId: string, trackUri: string): Promise<void> {
    const track = this.playback?.track;
    if (!track || track.id !== trackId) {
      return;
    }

    this.lyricsLoading = true;
    this.lyrics = { status: 'unavailable', lines: [] };
    this.pushDisplay();

    const [savedResult, lyricsResult] = await Promise.allSettled([
      this.spotify.isTrackSaved(trackUri),
      this.lrclib.getLyricsForTrack(track),
    ]);

    // 取得中に別の曲へ切り替わっていたら破棄
    if (this.currentTrackId !== trackId) {
      return;
    }

    if (savedResult.status === 'fulfilled') {
      this.isSaved = savedResult.value;
    }
    if (lyricsResult.status === 'fulfilled') {
      this.lyrics = lyricsResult.value;
    } else {
      this.lyrics = { status: 'unavailable', lines: [] };
    }

    this.lyricsLoading = false;
    this.pushDisplay();
  }

  private scheduleNextPoll(delayMs: number): void {
    if (!this.running) {
      return;
    }
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
    }
    this.pollTimer = window.setTimeout(() => {
      void this.pollNow();
    }, delayMs);
  }

  private pushDisplay(): void {
    const snapshot = this.buildCurrentSnapshot();
    this.renderer?.render(snapshot);
    this.callbacks.onSnapshot(snapshot);
  }
}
