import { describe, expect, it } from 'vitest';
import { getThreeLineLyrics, parseLrc } from '../lyrics/lrc';

describe('parseLrc', () => {
  it('LRC形式の同期歌詞をタイムスタンプ昇順にパースできる', () => {
    const sample = [
      '[ar:Test Artist]',
      '[00:10.50] 最初の行',
      '[00:20.00] 2行目の歌詞',
      '[00:15.25] 途中の行',
    ].join('\n');

    const lines = parseLrc(sample);
    expect(lines).toEqual([
      { timeMs: 10_500, text: '最初の行' },
      { timeMs: 15_250, text: '途中の行' },
      { timeMs: 20_000, text: '2行目の歌詞' },
    ]);
  });

  it('1行に複数タイムスタンプがある繰り返し表記を展開できる', () => {
    const sample = '[00:05.00][01:05.50] サビのフレーズ';
    const lines = parseLrc(sample);
    expect(lines).toEqual([
      { timeMs: 5_000, text: 'サビのフレーズ' },
      { timeMs: 65_500, text: 'サビのフレーズ' },
    ]);
  });
});

describe('getThreeLineLyrics', () => {
  const lines = [
    { timeMs: 5_000, text: '1行目' },
    { timeMs: 10_000, text: '2行目' },
    { timeMs: 15_000, text: '3行目' },
  ];

  it('イントロ（最初の行より前）では次行として1行目を返す', () => {
    expect(getThreeLineLyrics(lines, 2_000)).toEqual({
      prev: '',
      current: '♪ ...',
      next: '1行目',
      index: -1,
    });
  });

  it('中間の行では前後1行を含む3行を返す', () => {
    expect(getThreeLineLyrics(lines, 12_000)).toEqual({
      prev: '1行目',
      current: '2行目',
      next: '3行目',
      index: 1,
    });
  });

  it('最終行では次行が空文字になる', () => {
    expect(getThreeLineLyrics(lines, 20_000)).toEqual({
      prev: '2行目',
      current: '3行目',
      next: '',
      index: 2,
    });
  });
});
