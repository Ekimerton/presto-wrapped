import { cn } from '@/lib/utils.ts';

interface PrestoTrackMarkProps {
  primaryColor?: string;
  secondaryColor?: string;
  className?: string;
}

export function PrestoTrackMark({
  primaryColor = '#141415',
  secondaryColor = '#1D5244',
  className,
}: PrestoTrackMarkProps) {
  return (
    <svg
      viewBox="0 0 120 26"
      className={cn('shrink-0', className)}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M2 10 H24 L36 3 L48 21 H118"
        stroke={primaryColor}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2 21 H28 L42 3 L54 12 H108"
        stroke={secondaryColor}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface WrappedPrestoCardProps {
  yearLabel: string;
  className?: string;
}

export function WrappedPrestoCard({
  yearLabel,
  className,
}: WrappedPrestoCardProps) {
  return (
    <div
      className={cn('relative mx-auto w-full max-w-[262px] py-2 select-none', className)}
      aria-hidden="true"
    >
      <div className="relative aspect-[1.586/1] w-full -rotate-[2deg]">
        <div
          className="relative h-full w-full overflow-hidden rounded-[18px] border border-[#141415]/10 shadow-[0_14px_28px_rgba(20,20,21,0.14)]"
          style={{
            background: 'linear-gradient(150deg, #C3DB7E 0%, #B0C969 100%)',
          }}
        >
          <div className="flex items-baseline justify-between px-4 pt-3.5">
            <span className="font-display text-[17px] leading-none font-black tracking-tight text-[#141415]">
              PRESTO
            </span>
            <span className="font-display text-[13px] leading-none font-extrabold text-[#141415]">
              {yearLabel}
            </span>
          </div>

          <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between">
            <PrestoTrackMark
              primaryColor="#141415"
              secondaryColor="#1D5244"
              className="h-3.5 w-10"
            />
            <span className="font-wrapped-mono text-[10px] leading-none font-bold tracking-[0.11em] text-[#141415]/85 uppercase">
              GIFT EDITION
            </span>
          </div>
        </div>

        {/* Lower dark green ribbon */}
        <div
          className="absolute top-[55%] -right-3 -left-3 z-10 flex h-[28px] -rotate-[1deg] items-center px-5 shadow-[0_4px_10px_rgba(20,20,21,0.22)]"
          style={{
            background: 'linear-gradient(90deg, #1F5647 0%, #17463A 100%)',
          }}
        >
          <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.14em] text-white uppercase">
            {yearLabel} WRAPPED
          </span>
        </div>

        {/* Upper festive crimson red ribbon */}
        <div
          className="absolute top-[34%] -right-3 -left-3 z-20 flex h-[30px] rotate-[9.5deg] items-center justify-between px-5 shadow-[0_6px_14px_rgba(20,20,21,0.28)]"
          style={{
            background: 'linear-gradient(90deg, #BA2E25 0%, #9E221A 100%)',
          }}
        >
          <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.14em] text-white uppercase">
            UNWRAP YOUR YEAR
          </span>

          <svg
            viewBox="0 0 46 22"
            className="h-[18px] w-[38px] shrink-0"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M19 11 C13 4, 2 4.5, 2.5 11 C2 17.5, 13 18, 19 11 Z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <path
              d="M27 11 C33 4, 44 4.5, 43.5 11 C44 17.5, 33 18, 27 11 Z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <rect
              x="18.5"
              y="6.5"
              width="9"
              height="9"
              rx="2.5"
              fill="#B8D270"
              stroke="#141415"
              strokeWidth="1.8"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

interface UnwrappedPrestoCardProps {
  yearLabel: string;
  isReady: boolean;
  onClick?: () => void;
  className?: string;
}

const SYNC_DOT_DELAYS = ['0s', '0.16s', '0.32s'] as const;

export function UnwrappedPrestoCard({
  yearLabel,
  isReady,
  onClick,
  className,
}: UnwrappedPrestoCardProps) {
  const cardBody = (
    <>
      <div
        className="flex flex-[63] items-start justify-between px-4 pt-3.5"
        style={{
          background: 'linear-gradient(155deg, #C2DA7D 0%, #AEC867 100%)',
        }}
      >
        <span className="font-display text-[17px] leading-none font-black tracking-tight text-[#141415]">
          PRESTO
        </span>
        <span className="font-display text-[13px] leading-none font-extrabold text-[#141415]">
          {yearLabel}
        </span>
      </div>

      <div className="flex flex-[37] items-center justify-between border-t border-[#141415]/6 bg-[#EAE8E0] px-4">
        <PrestoTrackMark
          primaryColor="#9A9892"
          secondaryColor="#B4B2AC"
          className="h-3.5 w-11"
        />
        {isReady ? (
          <span className="font-wrapped-mono text-[10.5px] leading-none font-bold tracking-[0.12em] text-[#141415]/80 uppercase">
            TAP TO UNWRAP
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              {SYNC_DOT_DELAYS.map((delay) => (
                <span
                  key={delay}
                  className="presto-dot-bounce h-1.5 w-1.5 rounded-full bg-[#1D5244]"
                  style={{ animationDelay: delay }}
                />
              ))}
            </span>
            <span className="font-wrapped-mono text-[10px] leading-none font-bold tracking-[0.12em] text-[#1D5244] uppercase">
              SYNCING
            </span>
          </span>
        )}
      </div>
    </>
  );

  const sharedClasses = cn(
    'mx-auto flex aspect-[1.586/1] w-full max-w-[266px] flex-col overflow-hidden rounded-[18px] border border-[#141415]/10 text-left shadow-[0_14px_28px_rgba(20,20,21,0.12)] select-none',
    className,
  );

  if (isReady && onClick) {
    return (
      <button
        id="ready-card-unwrap-btn"
        type="button"
        data-cuelume-tap
        onClick={onClick}
        aria-label={`Tap to unwrap your ${yearLabel} PRESTO Wrapped`}
        className={cn(
          sharedClasses,
          'cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(20,20,21,0.16)] active:translate-y-0 focus-visible:outline-2 focus-visible:outline-[#1D5244]',
        )}
      >
        {cardBody}
      </button>
    );
  }

  return (
    <div
      role="status"
      aria-label={isReady ? 'Ready' : 'Syncing your PRESTO trips'}
      className={sharedClasses}
    >
      {cardBody}
    </div>
  );
}
