import type { PlaybackKind, PlaybackState } from '../types';
import type { SpotifyAuthService } from './auth';

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

export class RateLimitError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterSec: number) {
    super(`Spotify API レート制限 (${retryAfterSec}秒後に再開)`);
    this.name = 'RateLimitError';
    this.retryAfterMs = Math.max(1, retryAfterSec) * 1000;
  }
}

interface RawSpotifyPlayerResponse {
  is_playing: boolean;
  progress_ms: number | null;
  currently_playing_type?: string;
  item: {
    id?: string;
    uri?: string;
    name?: string;
    duration_ms?: number;
    artists?: Array<{ name: string }>;
    album?: { name?: string };
  } | null;
}

export class SpotifyApiClient {
  private readonly auth: SpotifyAuthService;
  private clientIdProvider: () => string;

  constructor(auth: SpotifyAuthService, clientIdProvider: () => string) {
    this.auth = auth;
    this.clientIdProvider = clientIdProvider;
  }

  private async request(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
    const clientId = this.clientIdProvider();
    const token = await this.auth.getValidAccessToken(clientId, retried);

    const response = await fetch(`${SPOTIFY_API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });

    if (response.status === 401 && !retried) {
      return this.request(path, init, true);
    }

    if (response.status === 429) {
      const retryHeader = response.headers.get('Retry-After');
      const retrySec = retryHeader ? Number.parseInt(retryHeader, 10) : 5;
      throw new RateLimitError(Number.isFinite(retrySec) ? retrySec : 5);
    }

    return response;
  }

  async getPlaybackState(): Promise<PlaybackState | null> {
    const response = await this.request('/me/player');
    if (response.status === 204) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`再生情報の取得に失敗しました (${response.status})`);
    }

    const data = (await response.json()) as RawSpotifyPlayerResponse;
    const rawType = data.currently_playing_type ?? 'unknown';
    const kind: PlaybackKind =
      rawType === 'track' || rawType === 'episode' || rawType === 'ad' ? rawType : 'unknown';

    const item = data.item;
    const track =
      kind === 'track' && item?.id && item?.uri && item?.name
        ? {
            id: item.id,
            uri: item.uri,
            name: item.name,
            artists: (item.artists ?? []).map((a) => a.name).filter(Boolean),
            albumName: item.album?.name ?? '',
            durationMs: item.duration_ms ?? 0,
          }
        : null;

    return {
      isPlaying: Boolean(data.is_playing),
      progressMs: data.progress_ms ?? 0,
      fetchedAt: Date.now(),
      kind,
      track,
    };
  }

  async isTrackSaved(trackUri: string): Promise<boolean> {
    const params = new URLSearchParams({ uris: trackUri });
    const response = await this.request(`/me/library/contains?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`お気に入り状態の確認に失敗しました (${response.status})`);
    }
    const result = (await response.json()) as boolean[];
    return Boolean(result[0]);
  }

  async saveTrack(trackUri: string): Promise<void> {
    const params = new URLSearchParams({ uris: trackUri });
    const response = await this.request(`/me/library?${params.toString()}`, {
      method: 'PUT',
    });
    if (!response.ok) {
      throw new Error(`お気に入り登録に失敗しました (${response.status})`);
    }
  }

  async removeTrack(trackUri: string): Promise<void> {
    const params = new URLSearchParams({ uris: trackUri });
    const response = await this.request(`/me/library?${params.toString()}`, {
      method: 'DELETE',
    });
    if (!response.ok) {
      throw new Error(`お気に入り解除に失敗しました (${response.status})`);
    }
  }
}
