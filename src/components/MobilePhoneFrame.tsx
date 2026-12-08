import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';
import { cn } from '@/lib/utils.ts';
import {
  computeDesktopPhoneLayout,
  PHONE_FRAME_HEIGHT,
  PHONE_FRAME_WIDTH,
} from './mobilePhoneScale.ts';

interface MobilePhoneFrameProps {
  backdropClassName: string;
  frameClassName: string;
  desktopFrameClassName: string;
  outerId?: string;
  outerAriaLabel?: string;
  outerAriaLabelledBy?: string;
  frameRef?: Ref<HTMLDivElement>;
  frameId?: string;
  frameProps?: HTMLAttributes<HTMLDivElement>;
  children: ReactNode;
}

function readViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: PHONE_FRAME_WIDTH, height: PHONE_FRAME_HEIGHT };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

export function MobilePhoneFrame({
  backdropClassName,
  frameClassName,
  desktopFrameClassName,
  outerId,
  outerAriaLabel,
  outerAriaLabelledBy,
  frameRef,
  frameId,
  frameProps,
  children,
}: MobilePhoneFrameProps) {
  const [viewport, setViewport] = useState<{ width: number; height: number }>(
    readViewportSize,
  );

  useEffect(() => {
    function handleResize() {
      const next = readViewportSize();
      setViewport((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    }

    handleResize();
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  const layout = useMemo(
    () => computeDesktopPhoneLayout(viewport.width, viewport.height),
    [viewport.height, viewport.width],
  );

  const {
    className: extraFrameClassName,
    style: extraFrameStyle,
    ...restFrameProps
  } = frameProps ?? {};

  const innerStyle: CSSProperties | undefined = layout.isDesktop
    ? {
        ...extraFrameStyle,
        width: `${PHONE_FRAME_WIDTH}px`,
        height: `${PHONE_FRAME_HEIGHT}px`,
        transform: `scale(${layout.scale})`,
        transformOrigin: 'top left',
      }
    : extraFrameStyle;

  return (
    <div
      id={outerId}
      aria-label={outerAriaLabel}
      aria-labelledby={outerAriaLabelledBy}
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden',
        backdropClassName,
      )}
    >
      <div
        data-phone-frame-slot={layout.isDesktop ? 'desktop' : 'mobile'}
        className={layout.isDesktop ? 'relative shrink-0' : 'h-full w-full'}
        style={
          layout.isDesktop
            ? {
                width: `${layout.slotWidth}px`,
                height: `${layout.slotHeight}px`,
              }
            : undefined
        }
      >
        <div
          ref={frameRef}
          id={frameId}
          {...restFrameProps}
          className={cn(
            'relative flex flex-col overflow-hidden',
            layout.isDesktop
              ? 'rounded-[28px] ring-1'
              : 'h-full min-h-0 w-full',
            frameClassName,
            layout.isDesktop && desktopFrameClassName,
            extraFrameClassName,
          )}
          style={innerStyle}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
