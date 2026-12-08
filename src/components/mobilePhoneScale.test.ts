import { describe, expect, it } from 'vitest';
import {
  computeDesktopPhoneLayout,
  DESKTOP_HORIZONTAL_MARGIN,
  DESKTOP_HORIZONTAL_PADDING,
  DESKTOP_VERTICAL_MARGIN,
  DESKTOP_VERTICAL_PADDING,
  PHONE_FRAME_HEIGHT,
  PHONE_FRAME_WIDTH,
} from './mobilePhoneScale.ts';

describe('computeDesktopPhoneLayout', () => {
  it('keeps mobile viewports unscaled below the 640px breakpoint', () => {
    for (const [w, h] of [
      [390, 844],
      [375, 667],
    ]) {
      const layout = computeDesktopPhoneLayout(w, h);
      expect(layout.isDesktop).toBe(false);
      expect(layout.scale).toBe(1);
      expect(layout.slotWidth).toBe(PHONE_FRAME_WIDTH);
      expect(layout.slotHeight).toBe(PHONE_FRAME_HEIGHT);
    }
  });

  it('fills MacBook and desktop heights top-to-bottom with 32px vertical padding while preserving 390:844 proportions', () => {
    expect(DESKTOP_VERTICAL_PADDING).toBe(32);
    expect(DESKTOP_HORIZONTAL_PADDING).toBe(32);
    expect(DESKTOP_VERTICAL_MARGIN).toBe(64);
    expect(DESKTOP_HORIZONTAL_MARGIN).toBe(64);

    for (const [w, h, expectedH, expectedW] of [
      [1440, 900, 836, 386],
      [1512, 872, 808, 373],
      [1728, 1000, 936, 433],
      [1920, 1080, 1016, 469],
    ] as const) {
      const layout = computeDesktopPhoneLayout(w, h);
      expect(layout.isDesktop).toBe(true);
      expect(layout.slotHeight).toBe(h - DESKTOP_VERTICAL_MARGIN);
      expect(layout.slotHeight).toBe(expectedH);
      expect(layout.slotWidth).toBe(
        Math.round(PHONE_FRAME_WIDTH * (expectedH / PHONE_FRAME_HEIGHT)),
      );
      expect(layout.slotWidth).toBe(expectedW);
    }
  });

  it('scales down cleanly to fit shorter laptop viewports with 32px vertical padding', () => {
    const laptop720 = computeDesktopPhoneLayout(1280, 720);
    expect(laptop720.isDesktop).toBe(true);
    expect(laptop720.slotHeight).toBe(720 - DESKTOP_VERTICAL_MARGIN);
    expect(laptop720.slotHeight).toBe(656);
    expect(laptop720.slotWidth).toBe(
      Math.round(PHONE_FRAME_WIDTH * (656 / PHONE_FRAME_HEIGHT)),
    );
    expect(laptop720.slotWidth).toBe(303);

    const shortWindow = computeDesktopPhoneLayout(1280, 620);
    expect(shortWindow.isDesktop).toBe(true);
    expect(shortWindow.slotHeight).toBe(620 - DESKTOP_VERTICAL_MARGIN);
    expect(shortWindow.slotHeight).toBe(556);
  });

  it('constrains width cleanly on narrow tall desktop windows', () => {
    const narrow = computeDesktopPhoneLayout(640, 1400);
    expect(narrow.isDesktop).toBe(true);
    expect(narrow.slotWidth).toBeLessThanOrEqual(640 - DESKTOP_HORIZONTAL_MARGIN);
    expect(narrow.slotWidth).toBe(576);
    expect(narrow.slotHeight).toBe(1247);
  });
});
