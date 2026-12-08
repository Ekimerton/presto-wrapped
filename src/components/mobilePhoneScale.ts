export const PHONE_FRAME_WIDTH = 390;
export const PHONE_FRAME_HEIGHT = 844;
export const DESKTOP_BREAKPOINT_PX = 640;
export const DESKTOP_VERTICAL_PADDING = 32;
export const DESKTOP_HORIZONTAL_PADDING = 32;
export const DESKTOP_VERTICAL_MARGIN = DESKTOP_VERTICAL_PADDING * 2;
export const DESKTOP_HORIZONTAL_MARGIN = DESKTOP_HORIZONTAL_PADDING * 2;

export interface DesktopPhoneLayout {
  isDesktop: boolean;
  scale: number;
  slotWidth: number;
  slotHeight: number;
}

export function computeDesktopPhoneLayout(
  viewportWidth: number,
  viewportHeight: number,
): DesktopPhoneLayout {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth < DESKTOP_BREAKPOINT_PX
  ) {
    return {
      isDesktop: false,
      scale: 1,
      slotWidth: PHONE_FRAME_WIDTH,
      slotHeight: PHONE_FRAME_HEIGHT,
    };
  }

  const maxHeight = Math.max(200, viewportHeight - DESKTOP_VERTICAL_MARGIN);
  const maxWidth = Math.max(200, viewportWidth - DESKTOP_HORIZONTAL_MARGIN);
  const scale = Math.min(
    maxHeight / PHONE_FRAME_HEIGHT,
    maxWidth / PHONE_FRAME_WIDTH,
  );

  return {
    isDesktop: true,
    scale,
    slotWidth: Math.round(PHONE_FRAME_WIDTH * scale),
    slotHeight: Math.round(PHONE_FRAME_HEIGHT * scale),
  };
}
