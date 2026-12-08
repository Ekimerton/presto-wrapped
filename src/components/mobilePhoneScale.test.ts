import { describe, expect, it } from 'vitest';
import {
  computeDesktopPhoneLayout,
  DESKTOP_HORIZONTAL_MARGIN,
  DESKTOP_MAX_FRAME_HEIGHT,
  DESKTOP_VERTICAL_MARGIN,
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

  it('caps large desktop heights at 720px while preserving 390:844 proportions', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1440, 900],
      [1440, 800],
    ]) {
      const layout = computeDesktopPhoneLayout(w, h);
      expect(layout.isDesktop).toBe(true);
      expect(layout.slotHeight).toBe(DESKTOP_MAX_FRAME_HEIGHT);
      expect(layout.slotWidth).toBe(
        Math.round(PHONE_FRAME_WIDTH * (DESKTOP_MAX_FRAME_HEIGHT / PHONE_FRAME_HEIGHT)),
      );
      expect(layout.slotWidth).toBe(333);
    }
  });

  it('scales down cleanly to fit shorter laptop viewports with vertical margin', () => {
    const laptop720 = computeDesktopPhoneLayout(1280, 720);
    expect(laptop720.isDesktop).toBe(true);
    expect(laptop720.slotHeight).toBe(720 - DESKTOP_VERTICAL_MARGIN);
    expect(laptop720.slotHeight).toBe(672);
    expect(laptop720.slotWidth).toBe(
      Math.round(PHONE_FRAME_WIDTH * (672 / PHONE_FRAME_HEIGHT)),
    );
    expect(laptop720.slotWidth).toBe(311);

    const shortWindow = computeDesktopPhoneLayout(1280, 620);
    expect(shortWindow.isDesktop).toBe(true);
    expect(shortWindow.slotHeight).toBe(620 - DESKTOP_VERTICAL_MARGIN);
    expect(shortWindow.slotHeight).toBe(572);
  });

  it('constrains width cleanly on narrow desktop windows', () => {
    const narrow = computeDesktopPhoneLayout(640, 900);
    expect(narrow.isDesktop).toBe(true);
    expect(narrow.slotWidth).toBeLessThanOrEqual(640 - DESKTOP_HORIZONTAL_MARGIN);
    expect(narrow.slotHeight).toBeLessThanOrEqual(DESKTOP_MAX_FRAME_HEIGHT);
  });
});
