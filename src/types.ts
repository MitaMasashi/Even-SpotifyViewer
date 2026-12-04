export type FavoriteGesture = 'double_click' | 'long_press' | 'click';

export interface AppSettings {
  spotifyClientId: string;
  favoriteGesture: FavoriteGesture;
}

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp (ms)
  scope: string;
}

export interface SpotifyTrackInfo {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  albumName: string;
  durationMs: number;
}

export type PlaybackKind = 'track' | 'episode' | 'ad' | 'unknown';

export interface PlaybackState {
  isPlaying: boolean;
  progressMs: number;
  fetchedAt: number; // Date.now() when fetched
  kind: PlaybackKind;
  track: SpotifyTrackInfo | null;
}

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  status: 'synced' | 'instrumental' | 'unavailable';
  lines: LyricLine[];
  source?: 'lrclib-get' | 'lrclib-search';
}

export interface ThreeLineLyrics {
  prev: string;
  current: string;
  next: string;
  index: number;
}

export interface DisplaySnapshot {
  header: string;
  lyricPrev: string;
  lyricCurrent: string;
  lyricNext: string;
  seekTime: string;
  seekBar: string;
  seekDuration: string;
}
