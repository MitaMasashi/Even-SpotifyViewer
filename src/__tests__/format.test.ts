import { describe, expect, it } from 'vitest';
import {
  formatHeader,
  formatSeekbar,
  formatTime,
  truncateByDisplayWidth,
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

describe('formatSeekbar', () => {
  it('再生中アイコン・時間・テキストシークバーを生成する', () => {
    const bar = formatSeekbar(true, 90_000, 180_000, 11);
    expect(bar).toBe('▶ 1:30  ━━━━━●─────  3:00');
  });

  it('一時停止アイコンを反映する', () => {
    const bar = formatSeekbar(false, 0, 60_000, 5);
    expect(bar).toBe('❚❚ 0:00  ●────  1:00');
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
