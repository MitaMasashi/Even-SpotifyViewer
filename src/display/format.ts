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
    const code = ch.codePointAt(0) ?? 0;
    const charWidth = code > 0x7f ? 2 : 1;
    if (width + charWidth > maxUnits) {
      // "..." (幅3) が収まるように後ろを調整
      while (result.length > 0 && width + 3 > maxUnits) {
        const last = [...result].pop()!;
        const lastCode = last.codePointAt(0) ?? 0;
        width -= lastCode > 0x7f ? 2 : 1;
        result = result.slice(0, result.length - last.length);
      }
      return `${result}...`;
    }
    width += charWidth;
    result += ch;
  }

  return result;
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
