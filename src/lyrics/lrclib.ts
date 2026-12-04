import type { LyricsResult, SpotifyTrackInfo } from '../types';
import { parseLrc } from './lrc';

const LRCLIB_BASE_URL = 'https://lrclib.net/api';
const LRCLIB_CLIENT_HEADER =
  'SpotifyViewerForEvenG2 v0.1.0 (https://github.com/MitaMasashi/Even-SpotifyViewer)';

const MAX_DURATION_DIFF_STRICT_SEC = 5;
const MAX_DURATION_DIFF_RELAXED_SEC = 12;

export interface LrcLibRecord {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

/**
 * Spotify の曲名から検索の邪魔になりやすい装飾（リマスター表記・feat.・括弧補足等）を除去する。
 */
export function normalizeTrackName(rawName: string): string {
  let name = rawName.trim();

  // feat. / ft. を含む括弧や末尾表記を除去
  name = name.replace(/\s*[\(\[（【](?:feat\.?|ft\.?|with)\s+[^\)\]）】]*[\)\]）】]/gi, '');
  name = name.replace(/\s+(?:feat\.?|ft\.?)\s+.+$/i, '');

  // 末尾の "- 2023 Remaster" / "- Radio Edit" / "- TV Size" 等を除去
  name = name.replace(
    /\s*[-–—]\s*(?:\d{4}\s*)?(?:remaster(?:ed)?|single\s+ver(?:sion|\.)?|album\s+ver(?:sion|\.)?|radio\s+edit|tv\s+size|acoustic|live|mix|remix|edit|ver\.?|version|from\s+.+|movie\s+ver\.?).*$/i,
    '',
  );

  // 括弧内の補足（(2023 Remaster), （TVサイズ） 等）を除去
  name = name.replace(/\s*[\(\[（【][^)\]）】]*[\)\]）】]\s*$/g, '');

  // 全角スペース等を整理
  name = name.replace(/[\s\u3000]+/g, ' ').trim();
  return name || rawName.trim();
}

function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\u3000\-_.,'"!?()[\]（）【】]/g, '');
}

function hasArtistOverlap(recordArtist: string | undefined, trackArtists: string[]): boolean {
  if (!recordArtist) {
    return false;
  }
  const normalizedRecord = normalizeForCompare(recordArtist);
  if (!normalizedRecord) {
    return false;
  }
  return trackArtists.some((artist) => {
    const normalizedArtist = normalizeForCompare(artist);
    return (
      normalizedArtist.length > 0 &&
      (normalizedRecord.includes(normalizedArtist) || normalizedArtist.includes(normalizedRecord))
    );
  });
}

/**
 * 検索候補から同期歌詞を持つ最適なレコードを選定する。
 * strictDurationOnly=true（曲名単体検索時）は誤爆防止のため曲長差 ±5秒以内のみ許可する。
 */
export function pickBestLrcLibMatch(
  records: LrcLibRecord[],
  track: Pick<SpotifyTrackInfo, 'name' | 'artists' | 'durationMs'>,
  strictDurationOnly = false,
): LrcLibRecord | null {
  if (!Array.isArray(records) || records.length === 0) {
    return null;
  }

  const targetDurationSec = Math.round(track.durationMs / 1000);
  const maxAllowedDiff = strictDurationOnly
    ? MAX_DURATION_DIFF_STRICT_SEC
    : MAX_DURATION_DIFF_RELAXED_SEC;

  const syncedCandidates = records.filter((r) => {
    if (!r.syncedLyrics) {
      return false;
    }
    if (targetDurationSec > 0 && typeof r.duration === 'number') {
      const diff = Math.abs(r.duration - targetDurationSec);
      const artistMatched = hasArtistOverlap(r.artistName, track.artists);
      if (strictDurationOnly && !artistMatched && diff > MAX_DURATION_DIFF_STRICT_SEC) {
        return false;
      }
      if (!artistMatched && diff > maxAllowedDiff) {
        return false;
      }
    }
    return true;
  });

  if (syncedCandidates.length > 0) {
    syncedCandidates.sort((a, b) => {
      const artistA = hasArtistOverlap(a.artistName, track.artists) ? 0 : 1;
      const artistB = hasArtistOverlap(b.artistName, track.artists) ? 0 : 1;
      if (artistA !== artistB) {
        return artistA - artistB;
      }
      const diffA =
        targetDurationSec > 0 && typeof a.duration === 'number'
          ? Math.abs(a.duration - targetDurationSec)
          : 999;
      const diffB =
        targetDurationSec > 0 && typeof b.duration === 'number'
          ? Math.abs(b.duration - targetDurationSec)
          : 999;
      return diffA - diffB;
    });
    return syncedCandidates[0];
  }

  // 曲名単体検索でインスト判定は誤爆しやすいため、アーティスト一致または曲長厳密一致時のみ採用
  const instrumental = records.find((r) => {
    if (!r.instrumental) {
      return false;
    }
    if (hasArtistOverlap(r.artistName, track.artists)) {
      return true;
    }
    return (
      targetDurationSec > 0 &&
      typeof r.duration === 'number' &&
      Math.abs(r.duration - targetDurationSec) <= MAX_DURATION_DIFF_STRICT_SEC
    );
  });

  return instrumental ?? null;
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
    const normalizedName = normalizeTrackName(track.name);

    // 1. 厳密一致 (/api/get: 原題 + 第1アーティスト + アルバム + 曲長)
    const exact1 = await this.tryGetEndpoint(track.name, primaryArtist, track.albumName, durationSec);
    if (exact1) {
      return exact1;
    }

    // 2. 装飾除去タイトルでの厳密一致 (/api/get)
    if (normalizedName !== track.name) {
      const exact2 = await this.tryGetEndpoint(normalizedName, primaryArtist, '', durationSec);
      if (exact2) {
        return exact2;
      }
    }

    // 3. 構造化検索 (/api/search?track_name=...&artist_name=...)
    const structured1 = await this.trySearchEndpoint(
      { track_name: normalizedName, artist_name: primaryArtist },
      track,
      false,
    );
    if (structured1) {
      return structured1;
    }

    // 4. フリーワード検索（第1アーティスト、およびコラボ曲の第2アーティスト）
    const artistCandidates = track.artists.slice(0, 2);
    for (const artist of artistCandidates) {
      const freeSearch = await this.trySearchEndpoint(
        { q: `${normalizedName} ${artist}`.trim() },
        track,
        false,
      );
      if (freeSearch) {
        return freeSearch;
      }
    }

    // 5. 曲名単体検索 + 曲長(±5秒)マッチング（邦楽のローマ字/漢字アーティスト名ズレ対策）
    const titleOnlyStructured = await this.trySearchEndpoint(
      { track_name: normalizedName },
      track,
      true,
    );
    if (titleOnlyStructured) {
      return titleOnlyStructured;
    }

    const titleOnlyFree = await this.trySearchEndpoint({ q: normalizedName }, track, true);
    if (titleOnlyFree) {
      return titleOnlyFree;
    }

    return { status: 'unavailable', lines: [] };
  }

  private async tryGetEndpoint(
    trackName: string,
    artistName: string,
    albumName: string,
    durationSec: number,
  ): Promise<LyricsResult | null> {
    try {
      const params = new URLSearchParams({
        track_name: trackName,
        artist_name: artistName,
      });
      if (albumName) {
        params.set('album_name', albumName);
      }
      if (durationSec > 0) {
        params.set('duration', String(durationSec));
      }

      const res = await fetch(`${LRCLIB_BASE_URL}/get?${params.toString()}`, {
        headers: {
          'Lrclib-Client': LRCLIB_CLIENT_HEADER,
        },
      });
      if (!res.ok) {
        return null;
      }

      const record = (await res.json()) as LrcLibRecord;
      const parsed = this.toLyricsResult(record, 'lrclib-get');
      return parsed.status !== 'unavailable' ? parsed : null;
    } catch {
      return null;
    }
  }

  private async trySearchEndpoint(
    queryParams: Record<string, string>,
    track: SpotifyTrackInfo,
    strictDurationOnly: boolean,
  ): Promise<LyricsResult | null> {
    try {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(queryParams)) {
        if (v.trim()) {
          params.set(k, v.trim());
        }
      }
      if ([...params.keys()].length === 0) {
        return null;
      }

      const res = await fetch(`${LRCLIB_BASE_URL}/search?${params.toString()}`, {
        headers: {
          'Lrclib-Client': LRCLIB_CLIENT_HEADER,
        },
      });
      if (!res.ok) {
        return null;
      }

      const records = (await res.json()) as LrcLibRecord[];
      const best = pickBestLrcLibMatch(records, track, strictDurationOnly);
      if (!best) {
        return null;
      }
      const parsed = this.toLyricsResult(best, 'lrclib-search');
      return parsed.status !== 'unavailable' ? parsed : null;
    } catch {
      return null;
    }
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
