import { getEasternDateParts } from '@/lib/easternTime.ts';
import type { SyncProgressEvent } from '@/types.ts';
import type { WrappedPeriod, WrappedSummary } from '@/wrappedStats.ts';

export type OnboardingScreenMode = 'login' | 'syncing' | 'ready';
export type OnboardingPhase = 'syncing' | 'ready';
export type OnboardingStepStatus = 'pending' | 'active' | 'done';

export interface OnboardingChecklistStep {
  id: 'validate' | 'transfers' | 'signs';
  label: string;
  status: OnboardingStepStatus;
  badge: string;
}

export function resolveOnboardingViewState(params: {
  hasDataset: boolean;
  isSyncing: boolean;
  syncProgress: SyncProgressEvent | null;
}): {
  mode: OnboardingScreenMode;
  isAuthenticating: boolean;
} {
  const { hasDataset, isSyncing, syncProgress } = params;
  if (!isSyncing) {
    return {
      mode: hasDataset ? 'ready' : 'login',
      isAuthenticating: false,
    };
  }
  if (!hasDataset && (!syncProgress || syncProgress.stage === 'auth')) {
    return {
      mode: 'login',
      isAuthenticating: true,
    };
  }
  return {
    mode: 'syncing',
    isAuthenticating: false,
  };
}

export function resolveGetStartedPeriod(referenceNow: number): WrappedPeriod {
  const safeMs = Number.isFinite(referenceNow) ? referenceNow : Date.now();
  return `year:${getEasternDateParts(new Date(safeMs)).year}`;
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
  if (stage === 'auth') {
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

  if (stage === 'cards' || stage === 'pages' || stage === 'backfill') {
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

export interface SyncCardFillTarget {
  minProgress: number;
  ceilingProgress: number;
}

export function getSyncCardFillTarget(params: {
  phase: OnboardingPhase;
  mode: 'real' | 'demo';
  progress: SyncProgressEvent | null;
  demoStep: number;
}): SyncCardFillTarget {
  const { phase, mode, progress, demoStep } = params;

  if (phase === 'ready') {
    return { minProgress: 1, ceilingProgress: 1 };
  }

  if (mode === 'demo') {
    if (demoStep <= 0) {
      return { minProgress: 0.14, ceilingProgress: 0.34 };
    }
    if (demoStep === 1) {
      return { minProgress: 0.45, ceilingProgress: 0.72 };
    }
    return { minProgress: 0.78, ceilingProgress: 0.94 };
  }

  const stage = progress?.stage ?? 'auth';
  if (!progress || stage === 'auth') {
    return { minProgress: 0.12, ceilingProgress: 0.28 };
  }
  if (stage === 'cards') {
    return { minProgress: 0.24, ceilingProgress: 0.38 };
  }
  if (stage === 'pages' || stage === 'backfill') {
    const pageUnits =
      progress.pagesFetched && progress.pagesFetched > 0
        ? progress.pagesFetched
        : (progress.eventsLoaded ?? 0) / 80;
    const pageFactor = 1 - Math.exp(-Math.max(0, pageUnits) / 5);
    const minProgress = Number((0.36 + pageFactor * 0.38).toFixed(3));
    const ceilingProgress = Number(
      Math.min(0.84, minProgress + 0.14).toFixed(3),
    );
    return { minProgress, ceilingProgress };
  }

  return { minProgress: 0.8, ceilingProgress: 0.95 };
}
