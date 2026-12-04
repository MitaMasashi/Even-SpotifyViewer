import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  validateEvenHubPageContainer,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import type { DisplaySnapshot, FavoriteGesture } from '../types';

export const G2_DISPLAY_WIDTH = 576;
export const G2_DISPLAY_HEIGHT = 288;

export const CONTAINER_IDS = {
  header: 1,
  lyricPrev: 2,
  lyricCurrent: 3,
  lyricNext: 4,
  seekTime: 5,
  seekBar: 6,
  seekDuration: 7,
} as const;

export const CONTAINER_NAMES = {
  header: 'header',
  lyricPrev: 'lyric_prev',
  lyricCurrent: 'lyric_curr',
  lyricNext: 'lyric_next',
  seekTime: 'seek_time',
  seekBar: 'seek_bar',
  seekDuration: 'seek_dur',
} as const;

/**
 * 576×288 px の Even G2 ディスプレイ用 7コンテナ構成を生成する。
 * - header: 楽曲名・お気に入り・アーティスト名（輝度4）
 * - lyricPrev: 前の行の歌詞（輝度2）
 * - lyricCurrent: 現在の行の歌詞（輝度4 + 枠線強調 + イベントキャプチャ）
 * - lyricNext: 次の行の歌詞（輝度2）
 * - seekTime / seekBar / seekDuration: 固定座標で分離し、数字幅によるバーの横ブレを防止（輝度3）
 */
export function buildStartUpPageContainer(initial: DisplaySnapshot): CreateStartUpPageContainer {
  const textObjects = [
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: G2_DISPLAY_WIDTH,
      height: 64,
      borderWidth: 0,
      paddingLength: 2,
      containerID: CONTAINER_IDS.header,
      containerName: CONTAINER_NAMES.header,
      isEventCapture: 0,
      zOrderIndex: 1,
      textColor: 4,
      content: initial.header,
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 68,
      width: G2_DISPLAY_WIDTH,
      height: 42,
      borderWidth: 0,
      paddingLength: 4,
      containerID: CONTAINER_IDS.lyricPrev,
      containerName: CONTAINER_NAMES.lyricPrev,
      isEventCapture: 0,
      zOrderIndex: 2,
      textColor: 2,
      content: initial.lyricPrev || ' ',
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 114,
      width: G2_DISPLAY_WIDTH,
      height: 72,
      borderWidth: 1,
      borderColor: 4,
      borderRadius: 4,
      paddingLength: 4,
      containerID: CONTAINER_IDS.lyricCurrent,
      containerName: CONTAINER_NAMES.lyricCurrent,
      isEventCapture: 1,
      zOrderIndex: 3,
      textColor: 4,
      content: initial.lyricCurrent || ' ',
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 190,
      width: G2_DISPLAY_WIDTH,
      height: 42,
      borderWidth: 0,
      paddingLength: 4,
      containerID: CONTAINER_IDS.lyricNext,
      containerName: CONTAINER_NAMES.lyricNext,
      isEventCapture: 0,
      zOrderIndex: 4,
      textColor: 2,
      content: initial.lyricNext || ' ',
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 238,
      width: 120,
      height: 50,
      borderWidth: 0,
      paddingLength: 2,
      containerID: CONTAINER_IDS.seekTime,
      containerName: CONTAINER_NAMES.seekTime,
      isEventCapture: 0,
      zOrderIndex: 5,
      textColor: 3,
      content: initial.seekTime,
    }),
    new TextContainerProperty({
      xPosition: 124,
      yPosition: 238,
      width: 360,
      height: 50,
      borderWidth: 0,
      paddingLength: 2,
      containerID: CONTAINER_IDS.seekBar,
      containerName: CONTAINER_NAMES.seekBar,
      isEventCapture: 0,
      zOrderIndex: 6,
      textColor: 3,
      content: initial.seekBar,
    }),
    new TextContainerProperty({
      xPosition: 488,
      yPosition: 238,
      width: 88,
      height: 50,
      borderWidth: 0,
      paddingLength: 2,
      containerID: CONTAINER_IDS.seekDuration,
      containerName: CONTAINER_NAMES.seekDuration,
      isEventCapture: 0,
      zOrderIndex: 7,
      textColor: 3,
      content: initial.seekDuration,
    }),
  ];

  const page = new CreateStartUpPageContainer({
    containerTotalNum: textObjects.length,
    textObject: textObjects,
  });

  const validation = validateEvenHubPageContainer(page);
  if (!validation.valid) {
    throw new Error(`Invalid G2 page container: ${validation.message}`);
  }

  return page;
}

/**
 * EvenHubEvent が指定されたお気に入り切替ジェスチャーに一致するかを判定する。
 * Protobuf のゼロ値省略仕様（CLICK_EVENT = 0 が undefined になる場合）にも対応する。
 */
export function matchesFavoriteGesture(
  event: EvenHubEvent,
  targetGesture: FavoriteGesture,
): boolean {
  const sysType = event.sysEvent?.eventType;
  const textType = event.textEvent?.eventType;
  const hasTextEvent = Boolean(event.textEvent);

  const eventType = sysType ?? textType;

  switch (targetGesture) {
    case 'double_click':
      return eventType === OsEventTypeList.DOUBLE_CLICK_EVENT;
    case 'long_press':
      return eventType === OsEventTypeList.LONG_PRESS_EVENT;
    case 'click':
      return (
        eventType === OsEventTypeList.CLICK_EVENT ||
        (hasTextEvent && textType === undefined)
      );
  }
}

export class G2DisplayRenderer {
  private readonly bridge: EvenAppBridge;
  private initialized = false;
  private lastSnapshot: DisplaySnapshot | null = null;
  private pendingSnapshot: DisplaySnapshot | null = null;
  private flushing = false;

  constructor(bridge: EvenAppBridge) {
    this.bridge = bridge;
  }

  async initialize(initial: DisplaySnapshot): Promise<boolean> {
    const page = buildStartUpPageContainer(initial);
    const result = await this.bridge.createStartUpPageContainer(page);
    if (result === StartUpPageCreateResult.success) {
      this.initialized = true;
      this.lastSnapshot = { ...initial };
      return true;
    }

    // OAuth リダイレクト等で WebView が再読み込みされた場合、既にページが存在するため rebuild で再構築する
    const rebuildPage = new RebuildPageContainer({
      containerTotalNum: page.containerTotalNum,
      textObject: page.textObject,
    });
    const rebuilt = await this.bridge.rebuildPageContainer(rebuildPage);
    if (rebuilt) {
      this.initialized = true;
      this.lastSnapshot = { ...initial };
      return true;
    }

    return false;
  }

  /**
   * 差分のみを直列キューで G2 へ送信し、BLE 帯域の詰まりと画面ちらつきを防ぐ。
   */
  render(snapshot: DisplaySnapshot): void {
    this.pendingSnapshot = { ...snapshot };
    if (!this.flushing && this.initialized) {
      void this.flushLoop();
    }
  }

  private async flushLoop(): Promise<void> {
    this.flushing = true;
    try {
      while (this.pendingSnapshot) {
        const next = this.pendingSnapshot;
        this.pendingSnapshot = null;

        const updates = this.diffToUpgrades(this.lastSnapshot, next);
        for (const upgrade of updates) {
          await this.bridge.textContainerUpgrade(upgrade);
        }
        this.lastSnapshot = next;
      }
    } catch (error) {
      console.error('[G2DisplayRenderer] 描画更新エラー:', error);
    } finally {
      this.flushing = false;
    }
  }

  private diffToUpgrades(
    prev: DisplaySnapshot | null,
    next: DisplaySnapshot,
  ): TextContainerUpgrade[] {
    const upgrades: TextContainerUpgrade[] = [];

    const pairs: Array<{
      key: keyof DisplaySnapshot;
      id: number;
      name: string;
    }> = [
      { key: 'header', id: CONTAINER_IDS.header, name: CONTAINER_NAMES.header },
      { key: 'lyricPrev', id: CONTAINER_IDS.lyricPrev, name: CONTAINER_NAMES.lyricPrev },
      { key: 'lyricCurrent', id: CONTAINER_IDS.lyricCurrent, name: CONTAINER_NAMES.lyricCurrent },
      { key: 'lyricNext', id: CONTAINER_IDS.lyricNext, name: CONTAINER_NAMES.lyricNext },
      { key: 'seekTime', id: CONTAINER_IDS.seekTime, name: CONTAINER_NAMES.seekTime },
      { key: 'seekBar', id: CONTAINER_IDS.seekBar, name: CONTAINER_NAMES.seekBar },
      { key: 'seekDuration', id: CONTAINER_IDS.seekDuration, name: CONTAINER_NAMES.seekDuration },
    ];

    for (const { key, id, name } of pairs) {
      if (!prev || prev[key] !== next[key]) {
        // Even G2 実機では空文字("")だと前回バッファがクリアされず残るため、空白1文字で上書きする
        const content = next[key].length > 0 ? next[key] : ' ';
        upgrades.push(
          new TextContainerUpgrade({
            containerID: id,
            containerName: name,
            contentOffset: 0,
            contentLength: content.length,
            content,
          }),
        );
      }
    }

    return upgrades;
  }
}
