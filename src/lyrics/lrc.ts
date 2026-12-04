import type { LyricLine, ThreeLineLyrics } from '../types';

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * LRC形式の同期歌詞をパースし、タイムスタンプ昇順の配列に変換する。
 * 1行に複数タイムスタンプが付与された繰り返し表記にも対応する。
 */
export function parseLrc(lrcText: string): LyricLine[] {
  const result: LyricLine[] = [];
  const rawLines = lrcText.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const matches = [...rawLine.matchAll(TIMESTAMP_REGEX)];
    if (matches.length === 0) {
      continue;
    }

    const text = rawLine.replace(TIMESTAMP_REGEX, '').trim();
    for (const match of matches) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const fracStr = match[3] ?? '0';
      const millis =
        fracStr.length === 1
          ? Number.parseInt(fracStr, 10) * 100
          : fracStr.length === 2
            ? Number.parseInt(fracStr, 10) * 10
            : Number.parseInt(fracStr.slice(0, 3), 10);

      const timeMs = minutes * 60_000 + seconds * 1_000 + millis;
      result.push({ timeMs, text });
    }
  }

  result.sort((a, b) => a.timeMs - b.timeMs);

  // 空行（間奏など）は "♪" として保持するか、連続重複を整理
  return result;
}

/**
 * 現在の再生位置（ms）から、現在行および前後1行の3行を抽出する。
 */
export function getThreeLineLyrics(lines: LyricLine[], progressMs: number): ThreeLineLyrics {
  if (lines.length === 0) {
    return { prev: '', current: '', next: '', index: -1 };
  }

  // 二分探索で timeMs <= progressMs となる最大インデックスを求める
  let low = 0;
  let high = lines.length - 1;
  let currentIndex = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeMs <= progressMs) {
      currentIndex = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (currentIndex === -1) {
    // 最初の歌詞行より前（イントロ）
    return {
      prev: '',
      current: '♪ ...',
      next: lines[0]?.text || '♪',
      index: -1,
    };
  }

  const prevText = currentIndex > 0 ? lines[currentIndex - 1].text || '♪' : '';
  const currentText = lines[currentIndex].text || '♪';
  const nextText = currentIndex + 1 < lines.length ? lines[currentIndex + 1].text || '♪' : '';

  return {
    prev: prevText,
    current: currentText,
    next: nextText,
    index: currentIndex,
  };
}
