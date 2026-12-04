import { describe, expect, it } from 'vitest';
import {
  formatHeader,
  formatSeekbarParts,
  formatTime,
  truncateByDisplayWidth,
  wrapTextByDisplayWidth,
} from '../display/format';

describe('formatTime', () => {
  it('ミリ秒を m:ss 形式に整形する', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(83_400)).toBe('1:23');
    expect(formatTime(225_000)).toBe('3:45');
  });
});

describe('truncateByDisplayWidth', () => {
  it('全角・半角の幅を考慮して省略する', () => {
    expect(truncateByDisplayWidth('短い曲名', 10)).toBe('短い曲名');
    expect(truncateByDisplayWidth('とても長い日本語の楽曲タイトルです', 12)).toBe('とても長...');
  });
});

describe('wrapTextByDisplayWidth', () => {
  it('1行に収まるテキストは折り返さない', () => {
    expect(wrapTextByDisplayWidth('▶ Ah 世界の色が変わったみたい', 46, 2)).toBe(
      '▶ Ah 世界の色が変わったみたい',
    );
  });

  it('1行を超えるテキストを2行に折り返し、2行目も溢れる場合のみ省略する', () => {
    const wrapped = wrapTextByDisplayWidth(
      '▶ Na-mm, na-mm, na-mm (nobody 直感 keep on)',
      30,
      2,
    );
    expect(wrapped.split('\n')).toHaveLength(2);
    expect(wrapped).toContain('keep on)');

    const truncated = wrapTextByDisplayWidth(
      'これはとてもとても長い日本語の歌詞で二行にも収まりきらないテスト文字列です',
      20,
      2,
    );
    expect(truncated.split('\n')).toHaveLength(2);
    expect(truncated.endsWith('...')).toBe(true);
  });
});

describe('formatSeekbarParts', () => {
  it('再生中アイコン・時間・テキストシークバーを3要素に分割して生成する', () => {
    const parts = formatSeekbarParts(true, 90_000, 180_000, 11);
    expect(parts).toEqual({
      seekTime: '▶ 1:30',
      seekBar: '━━━━━●─────',
      seekDuration: '3:00',
    });
  });

  it('一時停止アイコンを反映する', () => {
    const parts = formatSeekbarParts(false, 0, 60_000, 5);
    expect(parts).toEqual({
      seekTime: '❚❚ 0:00',
      seekBar: '●────',
      seekDuration: '1:00',
    });
  });
});

describe('formatHeader', () => {
  it('お気に入り状態と曲名・アーティスト名を表示する', () => {
    expect(formatHeader('Song A', 'Artist B', true)).toBe('[★] Song A\nArtist B');
    expect(formatHeader('Song A', 'Artist B', false, '☆ お気に入り解除しました')).toBe(
      '[☆] Song A\n☆ お気に入り解除しました',
    );
  });
});
