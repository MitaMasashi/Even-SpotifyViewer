/**
 * ミリ秒を "m:ss" 形式へフォーマットする。
 */
export function formatTime(ms: number): string {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function getCharDisplayWidth(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  return code > 0x7f ? 2 : 1;
}

/**
 * 全角=2、半角=1 として表示幅を概算し、上限を超える場合は末尾を "..." で省略する。
 */
export function truncateByDisplayWidth(text: string, maxUnits: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (maxUnits <= 3) {
    return normalized.slice(0, Math.max(0, maxUnits));
  }

  let width = 0;
  let result = '';
  for (const ch of normalized) {
    const charWidth = getCharDisplayWidth(ch);
    if (width + charWidth > maxUnits) {
      // "..." (幅3) が収まるように後ろを調整
      while (result.length > 0 && width + 3 > maxUnits) {
        const last = [...result].pop()!;
        width -= getCharDisplayWidth(last);
        result = result.slice(0, result.length - last.length);
      }
      return `${result}...`;
    }
    width += charWidth;
    result += ch;
  }

  return result;
}

/**
 * 指定幅・最大行数に収まるように折り返し、最終行のみ収まらない場合に "..." で省略する。
 */
export function wrapTextByDisplayWidth(
  text: string,
  maxUnitsPerLine: number,
  maxLines = 2,
): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || maxLines <= 1) {
    return truncateByDisplayWidth(normalized, maxUnitsPerLine);
  }

  const lines: string[] = [];
  let remaining = normalized;

  while (remaining.length > 0 && lines.length < maxLines) {
    const isLastLine = lines.length === maxLines - 1;
    if (isLastLine) {
      lines.push(truncateByDisplayWidth(remaining, maxUnitsPerLine));
      break;
    }

    let width = 0;
    let splitIdx = 0;
    let lastSpaceIdx = -1;
    const chars = [...remaining];

    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      const cw = getCharDisplayWidth(ch);
      if (width + cw > maxUnitsPerLine) {
        break;
      }
      width += cw;
      splitIdx = i + 1;
      if (ch === ' ') {
        lastSpaceIdx = i;
      }
    }

    if (splitIdx >= chars.length) {
      lines.push(remaining);
      remaining = '';
      break;
    }

    // 英語などスペース区切りが近い位置にあれば単語の途中で切らない
    const breakAt =
      lastSpaceIdx > 0 && lastSpaceIdx >= Math.floor(splitIdx * 0.6)
        ? lastSpaceIdx
        : splitIdx;

    lines.push(chars.slice(0, breakAt).join('').trimEnd());
    remaining = chars.slice(breakAt).join('').trimStart();
  }

  return lines.join('\n');
}

export interface SeekbarParts {
  seekTime: string;
  seekBar: string;
  seekDuration: string;
}

/**
 * Even G2 向けテキストシークバーを「経過時間」「バー」「総再生時間」の3要素に分割して生成する。
 * コンテナを分離することで、プロポーショナルフォントによるバーの横ブレを防ぐ。
 */
export function formatSeekbarParts(
  isPlaying: boolean,
  progressMs: number,
  durationMs: number,
  barLength = 16,
): SeekbarParts {
  const icon = isPlaying ? '▶' : '❚❚';
  const safeDuration = Math.max(0, durationMs);
  const clampedProgress = Math.min(Math.max(0, progressMs), safeDuration || progressMs);
  const ratio = safeDuration > 0 ? clampedProgress / safeDuration : 0;

  const knobIndex = Math.min(barLength - 1, Math.max(0, Math.round(ratio * (barLength - 1))));
  const filled = '━'.repeat(knobIndex);
  const remaining = '─'.repeat(Math.max(0, barLength - 1 - knobIndex));

  return {
    seekTime: `${icon} ${formatTime(clampedProgress)}`,
    seekBar: `${filled}●${remaining}`,
    seekDuration: formatTime(safeDuration),
  };
}

/**
 * ヘッダー（1行目: お気に入りアイコン + 曲名、2行目: アーティスト名またはフィードバック）を生成する。
 */
export function formatHeader(
  trackName: string,
  artistName: string,
  isSaved: boolean,
  toastMessage?: string | null,
): string {
  const star = isSaved ? '★' : '☆';
  const line1 = `[${star}] ${truncateByDisplayWidth(trackName, 36)}`;
  const line2 = toastMessage
    ? truncateByDisplayWidth(toastMessage, 40)
    : truncateByDisplayWidth(artistName, 40);
  return `${line1}\n${line2}`;
}
