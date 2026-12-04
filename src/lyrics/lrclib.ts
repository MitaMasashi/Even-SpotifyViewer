import type { LyricsResult, SpotifyTrackInfo } from '../types';
import { parseLrc } from './lrc';

const LRCLIB_BASE_URL = 'https://lrclib.net/api';
const LRCLIB_CLIENT_HEADER = 'SpotifyViewerForEvenG2 v0.1.0 (https://github.com/MitaMasashi/Even-SpotifyViewer)';

interface LrcLibRecord {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export class LrcLibClient {
  private readonly cache = new Map<string, LyricsResult>();

  async getLyricsForTrack(track: SpotifyTrackInfo): Promise<LyricsResult> {
    const cached = this.cache.get(track.id);
    if (cached) {
      return cached;
    }

    const result = await this.fetchWithFallback(track);
    this.cache.set(track.id, result);
    return result;
  }

  clearCache(): void {
    this.cache.clear();
  }

  private async fetchWithFallback(track: SpotifyTrackInfo): Promise<LyricsResult> {
    const primaryArtist = track.artists[0] ?? '';
    const durationSec = Math.round(track.durationMs / 1000);

    // 1. 厳密一致エンドポイント (/api/get)
    try {
      const params = new URLSearchParams({
        track_name: track.name,
        artist_name: primaryArtist,
      });
      if (track.albumName) {
        params.set('album_name', track.albumName);
      }
      if (durationSec > 0) {
        params.set('duration', String(durationSec));
      }

      const res = await fetch(`${LRCLIB_BASE_URL}/get?${params.toString()}`, {
        headers: {
          'Lrclib-Client': LRCLIB_CLIENT_HEADER,
        },
      });

      if (res.ok) {
        const record = (await res.json()) as LrcLibRecord;
        const parsed = this.toLyricsResult(record, 'lrclib-get');
        if (parsed.status !== 'unavailable') {
          return parsed;
        }
      }
    } catch {
      // フォールバック検索へ進む
    }

    // 2. フォールバック検索 (/api/search)
    try {
      const query = `${track.name} ${primaryArtist}`.trim();
      const params = new URLSearchParams({ q: query });
      const res = await fetch(`${LRCLIB_BASE_URL}/search?${params.toString()}`, {
        headers: {
          'Lrclib-Client': LRCLIB_CLIENT_HEADER,
        },
      });

      if (res.ok) {
        const records = (await res.json()) as LrcLibRecord[];
        const best = this.pickBestMatch(records, durationSec);
        if (best) {
          return this.toLyricsResult(best, 'lrclib-search');
        }
      }
    } catch {
      // 取得不可として返す
    }

    return { status: 'unavailable', lines: [] };
  }

  private pickBestMatch(records: LrcLibRecord[], targetDurationSec: number): LrcLibRecord | null {
    if (!Array.isArray(records) || records.length === 0) {
      return null;
    }

    // 同期歌詞を持つ候補を優先し、曲長が近いものを選ぶ
    const syncedCandidates = records.filter((r) => Boolean(r.syncedLyrics));
    if (syncedCandidates.length > 0) {
      syncedCandidates.sort((a, b) => {
        const diffA = Math.abs((a.duration ?? targetDurationSec) - targetDurationSec);
        const diffB = Math.abs((b.duration ?? targetDurationSec) - targetDurationSec);
        return diffA - diffB;
      });
      return syncedCandidates[0];
    }

    const instrumental = records.find((r) => r.instrumental);
    if (instrumental) {
      return instrumental;
    }

    return null;
  }

  private toLyricsResult(
    record: LrcLibRecord,
    source: 'lrclib-get' | 'lrclib-search',
  ): LyricsResult {
    if (record.instrumental) {
      return { status: 'instrumental', lines: [], source };
    }
    if (record.syncedLyrics) {
      const lines = parseLrc(record.syncedLyrics);
      if (lines.length > 0) {
        return { status: 'synced', lines, source };
      }
    }
    return { status: 'unavailable', lines: [], source };
  }
}
