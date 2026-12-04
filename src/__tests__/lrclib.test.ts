import { describe, expect, it } from 'vitest';
import {
  normalizeTrackName,
  pickBestLrcLibMatch,
  type LrcLibRecord,
} from '../lyrics/lrclib';

describe('normalizeTrackName', () => {
  it('リマスター・feat.・括弧補足を除去できる', () => {
    expect(normalizeTrackName('Bohemian Rhapsody - Remastered 2011')).toBe('Bohemian Rhapsody');
    expect(normalizeTrackName('Song Name (feat. Guest Artist)')).toBe('Song Name');
    expect(normalizeTrackName('アイドル (TV Size)')).toBe('アイドル');
    expect(normalizeTrackName('夜に駆ける（Acoustic Ver.）')).toBe('夜に駆ける');
  });

  it('通常の曲名はそのまま返す', () => {
    expect(normalizeTrackName('Wildest Flower')).toBe('Wildest Flower');
  });
});

describe('pickBestLrcLibMatch', () => {
  const track = {
    name: 'アイドル',
    artists: ['YOASOBI'],
    durationMs: 213_000, // 213秒
  };

  it('アーティスト一致かつ曲長が近い同期歌詞を優先して選ぶ', () => {
    const records: LrcLibRecord[] = [
      { id: 1, artistName: 'Other Cover', duration: 213, syncedLyrics: '[00:01.00] cover' },
      { id: 2, artistName: 'YOASOBI', duration: 214, syncedLyrics: '[00:01.00] official' },
    ];
    const picked = pickBestLrcLibMatch(records, track, false);
    expect(picked?.id).toBe(2);
  });

  it('曲名単体検索時はアーティスト不一致でも曲長が±5秒以内なら採用し、大きく外れる候補は除外する', () => {
    const records: LrcLibRecord[] = [
      { id: 10, artistName: 'ヨアソビ', duration: 215, syncedLyrics: '[00:01.00] hit' },
      { id: 11, artistName: '別アーティスト', duration: 260, syncedLyrics: '[00:01.00] wrong' },
    ];
    const picked = pickBestLrcLibMatch(records, track, true);
    expect(picked?.id).toBe(10);

    const onlyWrong = pickBestLrcLibMatch([records[1]], track, true);
    expect(onlyWrong).toBeNull();
  });
});
