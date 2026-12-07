import { getEasternDateParts } from '@/lib/easternTime.ts';
import type { SyncProgressEvent } from '@/types.ts';
import type {
  WrappedPeriod,
  WrappedPeriodOption,
  WrappedSummary,
} from '@/wrappedStats.ts';

export type OnboardingPhase = 'syncing' | 'ready';
export type OnboardingStepStatus = 'pending' | 'active' | 'done';

export interface OnboardingChecklistStep {
  id: 'validate' | 'transfers' | 'signs';
  label: string;
  status: OnboardingStepStatus;
  badge: string;
}

export function resolveGetStartedPeriod(
  availablePeriods: WrappedPeriodOption[],
  defaultPeriod: WrappedPeriod,
  referenceNow: number,
): WrappedPeriod {
  const safeMs = Number.isFinite(referenceNow) ? referenceNow : Date.now();
  const currentYearPeriod: WrappedPeriod = `year:${getEasternDateParts(new Date(safeMs)).year}`;
  if (availablePeriods.some((opt) => opt.id === currentYearPeriod)) {
    return currentYearPeriod;
  }
  const latestYearPeriod = availablePeriods.find((opt) =>
    opt.id.startsWith('year:'),
  );
  if (latestYearPeriod) {
    return latestYearPeriod.id;
  }
  return defaultPeriod;
}

export function getOnboardingYearLabel(
  period: WrappedPeriod | null,
  referenceNow: number,
): string {
  if (period && period.startsWith('year:')) {
    const extracted = period.slice('year:'.length).trim();
    if (extracted) return extracted;
  }
  const safeMs = Number.isFinite(referenceNow) ? referenceNow : Date.now();
  return String(getEasternDateParts(new Date(safeMs)).year);
}

export function buildSyncingWhimsyCopy(
  progress: SyncProgressEvent | null,
  mode: 'real' | 'demo',
  yearLabel: string,
): string {
  if (mode === 'demo') {
    return `Staging sample ${yearLabel} TTC & GO Transit rides into your trip log…`;
  }
  if (progress?.eventsLoaded && progress.eventsLoaded > 0) {
    return `Pulled ${progress.eventsLoaded.toLocaleString('en-CA')} taps so far across TTC, GO Transit, and regional routes…`;
  }
  if (progress?.message) {
    return progress.message;
  }
  return 'Connecting to PRESTO and pulling your tap history into one clean trip log…';
}

export function buildReadyWhimsyCopy(summary: WrappedSummary): string {
  if (summary.totalTaps === 0) {
    return 'Your PRESTO account is connected—no transit taps were found in this period.';
  }
  if (summary.freeTransferCount > 0 && summary.overnightTaps > 0) {
    return `We pulled ${summary.totalTaps.toLocaleString('en-CA')} taps, ${summary.freeTransferCount.toLocaleString('en-CA')} free transfers, and every late-night ride into one clean trip log.`;
  }
  if (summary.freeTransferCount > 0) {
    return `We pulled ${summary.totalTaps.toLocaleString('en-CA')} taps, ${summary.freeTransferCount.toLocaleString('en-CA')} free transfers, and ${summary.uniqueStopsCount.toLocaleString('en-CA')} unique stops into one clean trip log.`;
  }
  return `We pulled ${summary.totalTaps.toLocaleString('en-CA')} taps across ${summary.activeDays.toLocaleString('en-CA')} active ${summary.activeDays === 1 ? 'day' : 'days'} into one clean trip log.`;
}

export function getOnboardingChecklistSteps(params: {
  phase: OnboardingPhase;
  mode: 'real' | 'demo';
  progress: SyncProgressEvent | null;
  demoStep: number;
  summary: WrappedSummary | null;
  yearLabel: string;
}): OnboardingChecklistStep[] {
  const { phase, mode, progress, demoStep, summary, yearLabel } = params;

  if (phase === 'ready') {
    const transferLabel =
      summary && summary.freeTransferCount > 0
        ? `Counting ${summary.freeTransferCount.toLocaleString('en-CA')} free 2-hour transfers…`
        : `Counting ${(summary?.totalTaps ?? 0).toLocaleString('en-CA')} transit taps…`;
    return [
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'transfers',
        label: transferLabel,
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'signs',
        label: `Queuing your ${yearLabel} station signs…`,
        status: 'done',
        badge: 'READY',
      },
    ];
  }

  if (mode === 'demo') {
    if (demoStep <= 0) {
      return [
        {
          id: 'validate',
          label: 'Validating card at Union Station…',
          status: 'active',
          badge: 'LIVE',
        },
        {
          id: 'transfers',
          label: 'Counting your free 2-hour transfers…',
          status: 'pending',
          badge: 'NEXT',
        },
        {
          id: 'signs',
          label: `Queuing your ${yearLabel} station signs…`,
          status: 'pending',
          badge: 'WAIT',
        },
      ];
    }
    if (demoStep === 1) {
      return [
        {
          id: 'validate',
          label: 'Validating card at Union Station…',
          status: 'done',
          badge: 'DONE',
        },
        {
          id: 'transfers',
          label: 'Counting your free 2-hour transfers…',
          status: 'active',
          badge: 'LIVE',
        },
        {
          id: 'signs',
          label: `Queuing your ${yearLabel} station signs…`,
          status: 'pending',
          badge: 'WAIT',
        },
      ];
    }
    return [
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'transfers',
        label: 'Counting your free 2-hour transfers…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'signs',
        label: `Queuing your ${yearLabel} station signs…`,
        status: 'active',
        badge: 'LIVE',
      },
    ];
  }

  const stage = progress?.stage ?? 'auth';
  if (stage === 'auth' || stage === 'cards') {
    return [
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'active',
        badge: 'LIVE',
      },
      {
        id: 'transfers',
        label: 'Counting your free 2-hour transfers…',
        status: 'pending',
        badge: 'NEXT',
      },
      {
        id: 'signs',
        label: `Queuing your ${yearLabel} station signs…`,
        status: 'pending',
        badge: 'WAIT',
      },
    ];
  }

  if (stage === 'pages' || stage === 'backfill') {
    const eventsLoaded = progress?.eventsLoaded ?? 0;
    const transferLabel =
      eventsLoaded > 0
        ? `Pulling ${eventsLoaded.toLocaleString('en-CA')} taps & 2-hour transfers…`
        : 'Counting your free 2-hour transfers…';
    return [
      {
        id: 'validate',
        label: 'Validating card at Union Station…',
        status: 'done',
        badge: 'DONE',
      },
      {
        id: 'transfers',
        label: transferLabel,
        status: 'active',
        badge: 'LIVE',
      },
      {
        id: 'signs',
        label: `Queuing your ${yearLabel} station signs…`,
        status: 'pending',
        badge: 'WAIT',
      },
    ];
  }

  return [
    {
      id: 'validate',
      label: 'Validating card at Union Station…',
      status: 'done',
      badge: 'DONE',
    },
    {
      id: 'transfers',
      label: 'Counting your free 2-hour transfers…',
      status: 'done',
      badge: 'DONE',
    },
    {
      id: 'signs',
      label: `Queuing your ${yearLabel} station signs…`,
      status: 'active',
      badge: 'LIVE',
    },
  ];
}
