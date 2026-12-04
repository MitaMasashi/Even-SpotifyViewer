import { OsEventTypeList, Text_ItemEvent, Sys_ItemEvent } from '@evenrealities/even_hub_sdk';
import { describe, expect, it } from 'vitest';
import {
  buildStartUpPageContainer,
  matchesFavoriteGesture,
} from '../display/g2Renderer';

describe('buildStartUpPageContainer', () => {
  it('5コンテナ構成がSDKバリデーションを通過する', () => {
    const page = buildStartUpPageContainer({
      header: '[★] Track\nArtist',
      lyricPrev: 'prev',
      lyricCurrent: '▶ current',
      lyricNext: 'next',
      seekbar: '▶ 0:30  ━━●────  1:00',
    });

    expect(page.containerTotalNum).toBe(5);
    expect(page.textObject).toHaveLength(5);
    expect(page.textObject?.[2].isEventCapture).toBe(1);
    expect(page.textObject?.[2].textColor).toBe(4);
    expect(page.textObject?.[1].textColor).toBe(2);
  });
});

describe('matchesFavoriteGesture', () => {
  it('DOUBLE_CLICK_EVENT をダブルタップとして判定できる', () => {
    const event = {
      sysEvent: new Sys_ItemEvent({ eventType: OsEventTypeList.DOUBLE_CLICK_EVENT }),
    };
    expect(matchesFavoriteGesture(event, 'double_click')).toBe(true);
    expect(matchesFavoriteGesture(event, 'long_press')).toBe(false);
  });

  it('LONG_PRESS_EVENT を長押しとして判定できる', () => {
    const event = {
      sysEvent: new Sys_ItemEvent({ eventType: OsEventTypeList.LONG_PRESS_EVENT }),
    };
    expect(matchesFavoriteGesture(event, 'long_press')).toBe(true);
    expect(matchesFavoriteGesture(event, 'double_click')).toBe(false);
  });

  it('Protobuf のゼロ値省略で eventType=undefined となった textEvent をシングルタップとして判定できる', () => {
    const event = {
      textEvent: new Text_ItemEvent({ containerID: 3 }),
    };
    expect(matchesFavoriteGesture(event, 'click')).toBe(true);
    expect(matchesFavoriteGesture(event, 'double_click')).toBe(false);
  });
});
