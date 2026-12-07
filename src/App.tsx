import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  loadProxyUrl,
  saveProxyUrl,
  SyncClientError,
  syncPresto,
} from './apiClient.ts';
import { ActivityList } from './components/ActivityList.tsx';
import { CardStrip } from './components/CardStrip.tsx';
import { FilterBar, type CategoryFilter } from './components/FilterBar.tsx';
import { Header } from './components/Header.tsx';
import { ConnectSignInScreen } from './components/onboarding/ConnectSignInScreen.tsx';
import {
  getOnboardingYearLabel,
  type OnboardingPhase,
} from './components/onboarding/onboardingState.ts';
import { SyncReadyScreen } from './components/onboarding/SyncReadyScreen.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { StatsStrip } from './components/StatsStrip.tsx';
import { SyncForm } from './components/SyncForm.tsx';
import { WrappedView } from './components/WrappedView.tsx';
import { createDemoDataset } from './demoData.ts';
import {
  initSoundBindings,
  preloadTtcDoorAudio,
  unlockTtcDoorAudio,
} from './lib/sound.ts';
import {
  clearStoredDataset,
  loadStoredDataset,
  mergeDatasets,
  saveStoredDataset,
} from './storage.ts';
import type {
  DateWindow,
  StoredDataset,
  SyncProgressEvent,
  SyncResponse,
} from './types.ts';
import {
  computeWrappedSummary,
  getDefaultWrappedPeriod,
} from './wrappedStats.ts';

interface OnboardingState {
  mode: 'real' | 'demo';
  phase: OnboardingPhase;
  progress: SyncProgressEvent | null;
  demoStep: number;
}

function formatSyncTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function getInitialViewFromLocation(): 'history' | 'wrapped' {
  if (typeof window === 'undefined') return 'history';
  return window.location.pathname === '/wrapped' ||
    window.location.hash === '#wrapped'
    ? 'wrapped'
    : 'history';
}

export function App() {
  const [dataset, setDataset] = useState<StoredDataset | null>(() =>
    loadStoredDataset(),
  );
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string>(() =>
    loadProxyUrl(),
  );
  const [selectedCardId, setSelectedCardId] = useState<string>('all');
  const [activeView, setActiveView] = useState<'history' | 'wrapped'>(
    getInitialViewFromLocation,
  );
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [query, setQuery] = useState<string>('');
  const [syncModalOpen, setSyncModalOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [referenceNow, setReferenceNow] = useState<number>(() => Date.now());
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [connectEmail, setConnectEmail] = useState<string>('');
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => initSoundBindings(), []);

  useEffect(() => {
    if (dataset) {
      preloadTtcDoorAudio();
    }
  }, [dataset]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isDarkOnboarding = Boolean(onboarding || !dataset);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', isDarkOnboarding ? '#141415' : '#F6F5F0');
  }, [onboarding, dataset]);

  useEffect(() => {
    if (onboarding?.mode !== 'demo' || onboarding.phase !== 'syncing') return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      const doneTimer = window.setTimeout(() => {
        setOnboarding((prev) =>
          prev && prev.mode === 'demo'
            ? { ...prev, phase: 'ready', demoStep: 3 }
            : prev,
        );
      }, 80);
      return () => window.clearTimeout(doneTimer);
    }

    const midTimer = window.setTimeout(() => {
      setOnboarding((prev) =>
        prev && prev.mode === 'demo' && prev.phase === 'syncing'
          ? { ...prev, demoStep: 1 }
          : prev,
      );
    }, 320);

    const readyTimer = window.setTimeout(() => {
      setOnboarding((prev) =>
        prev && prev.mode === 'demo'
          ? { ...prev, phase: 'ready', demoStep: 3 }
          : prev,
      );
    }, 680);

    return () => {
      window.clearTimeout(midTimer);
      window.clearTimeout(readyTimer);
    };
  }, [onboarding?.mode, onboarding?.phase]);

  const navigateView = useCallback((next: 'history' | 'wrapped') => {
    if (next === 'wrapped') {
      unlockTtcDoorAudio();
    }
    setActiveView(next);
    try {
      const targetUrl = next === 'wrapped' ? '/wrapped' : '/';
      if (window.location.pathname !== targetUrl) {
        window.history.pushState({ view: next }, '', targetUrl);
      }
    } catch {
      // Ignore history errors in restricted frames
    }
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    function handlePopState() {
      setActiveView(getInitialViewFromLocation());
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (syncModalOpen || settingsOpen) {
          setSyncModalOpen(false);
          setSettingsOpen(false);
        } else if (activeView === 'wrapped' && onboarding === null) {
          navigateView('history');
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeView, navigateView, onboarding, settingsOpen, syncModalOpen]);

  function handleSaveProxyUrl(nextUrl: string) {
    try {
      const normalized = saveProxyUrl(nextUrl);
      setProxyBaseUrl(normalized);
    } catch {
      // SyncForm / SettingsModal / ConnectSignInScreen surfaces URL validation errors
    }
  }

  function handleSyncSuccess(incoming: SyncResponse) {
    const merged = mergeDatasets(dataset, incoming, false);
    setDataset(merged);
    saveStoredDataset(merged);
    setReferenceNow(Date.now());
    setSelectedCardId(merged.cards.length === 1 ? merged.cards[0].dpan : 'all');
    setCategory('all');
    setDateWindow('all');
    setQuery('');
    setSyncModalOpen(false);
    window.scrollTo(0, 0);
  }

  async function handleStartRealOnboardingSync(credentials: {
    email: string;
    password: string;
    proxyBaseUrl: string;
  }) {
    setConnectEmail(credentials.email);
    setConnectError(null);
    handleSaveProxyUrl(credentials.proxyBaseUrl);
    preloadTtcDoorAudio();
    unlockTtcDoorAudio();
    setOnboarding({
      mode: 'real',
      phase: 'syncing',
      progress: { stage: 'auth', message: 'Signing in to PRESTO…' },
      demoStep: 0,
    });
    window.scrollTo(0, 0);

    try {
      const incoming = await syncPresto({
        email: credentials.email,
        password: credentials.password,
        proxyBaseUrl: credentials.proxyBaseUrl,
        onProgress: (ev) => {
          setOnboarding((prev) =>
            prev ? { ...prev, progress: ev } : prev,
          );
        },
      });
      const merged = mergeDatasets(dataset, incoming, false);
      setDataset(merged);
      saveStoredDataset(merged);
      setReferenceNow(Date.now());
      setSelectedCardId(merged.cards.length === 1 ? merged.cards[0].dpan : 'all');
      setCategory('all');
      setDateWindow('all');
      setQuery('');
      setOnboarding((prev) =>
        prev ? { ...prev, phase: 'ready' } : prev,
      );
    } catch (err) {
      setOnboarding(null);
      setConnectError(
        err instanceof SyncClientError
          ? err.message
          : 'Could not sync your PRESTO card. Please try again.',
      );
    }
  }

  function handleStartDemoOnboarding() {
    setConnectError(null);
    preloadTtcDoorAudio();
    unlockTtcDoorAudio();
    const demo = createDemoDataset();
    setDataset(demo);
    saveStoredDataset(demo);
    setReferenceNow(Date.now());
    setSelectedCardId('all');
    setCategory('all');
    setDateWindow('all');
    setQuery('');
    setOnboarding({
      mode: 'demo',
      phase: 'syncing',
      progress: null,
      demoStep: 0,
    });
    window.scrollTo(0, 0);
  }

  function handleOnboardingGetStarted() {
    unlockTtcDoorAudio();
    setOnboarding(null);
    navigateView('wrapped');
  }

  function handleClearLocalData() {
    clearStoredDataset();
    setDataset(null);
    setOnboarding(null);
    setConnectError(null);
    navigateView('history');
    setSelectedCardId('all');
    setCategory('all');
    setDateWindow('all');
    setQuery('');
  }

  const effectiveSelectedCardId = useMemo(() => {
    if (!dataset || dataset.cards.length === 0) return 'all';
    if (dataset.cards.length === 1) return dataset.cards[0].dpan;
    if (
      selectedCardId === 'all' ||
      dataset.cards.some((c) => c.dpan === selectedCardId)
    ) {
      return selectedCardId;
    }
    return 'all';
  }, [dataset, selectedCardId]);

  const cardScopedEvents = useMemo(() => {
    if (!dataset) return [];
    if (effectiveSelectedCardId === 'all') return dataset.events;
    return dataset.events.filter((ev) => ev.cardId === effectiveSelectedCardId);
  }, [dataset, effectiveSelectedCardId]);

  const onboardingSummary = useMemo(() => {
    if (onboarding?.phase !== 'ready' || !dataset) return null;
    const nowDate = new Date(referenceNow);
    const period = getDefaultWrappedPeriod(cardScopedEvents, nowDate);
    return computeWrappedSummary(cardScopedEvents, period, nowDate);
  }, [cardScopedEvents, dataset, onboarding?.phase, referenceNow]);

  const onboardingYearLabel = getOnboardingYearLabel(
    onboardingSummary?.period ?? null,
    referenceNow,
  );

  const filteredEvents = useMemo(() => {
    const cutoffMs =
      dateWindow === '30d'
        ? referenceNow - 30 * 86_400_000
        : dateWindow === '90d'
          ? referenceNow - 90 * 86_400_000
          : null;
    const trimmedQuery = query.trim().toLowerCase();

    return cardScopedEvents.filter((ev) => {
      if (category !== 'all' && ev.category !== category) {
        return false;
      }
      if (cutoffMs !== null) {
        const ts = Date.parse(ev.time);
        if (!Number.isNaN(ts) && ts < cutoffMs) {
          return false;
        }
      }
      if (trimmedQuery) {
        const haystack =
          `${ev.location} ${ev.tapOnLocation ?? ''} ${ev.tapOffLocation ?? ''} ${ev.route ?? ''} ${ev.agency} ${ev.type} ${ev.cardNumber}`.toLowerCase();
        if (!haystack.includes(trimmedQuery)) {
          return false;
        }
      }
      return true;
    });
  }, [cardScopedEvents, category, dateWindow, query, referenceNow]);

  const hasActiveFilters =
    category !== 'all' || dateWindow !== 'all' || query.trim().length > 0;

  if (onboarding !== null) {
    return (
      <SyncReadyScreen
        phase={onboarding.phase}
        mode={onboarding.mode}
        yearLabel={onboardingYearLabel}
        progress={onboarding.progress}
        demoStep={onboarding.demoStep}
        summary={onboardingSummary}
        onGetStarted={handleOnboardingGetStarted}
      />
    );
  }

  if (!dataset) {
    return (
      <ConnectSignInScreen
        yearLabel={onboardingYearLabel}
        initialEmail={connectEmail}
        proxyBaseUrl={proxyBaseUrl}
        errorMessage={connectError}
        onProxyBaseUrlChange={handleSaveProxyUrl}
        onStartRealSync={handleStartRealOnboardingSync}
        onStartDemo={handleStartDemoOnboarding}
      />
    );
  }

  if (activeView === 'wrapped') {
    return (
      <WrappedView
        events={cardScopedEvents}
        referenceNow={referenceNow}
        onExit={() => navigateView('history')}
      />
    );
  }

  return (
    <div className="app-shell">
      <Header
        hasDataset
        isDemo={Boolean(dataset.isDemo)}
        onOpenSync={() => setSyncModalOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="main-content shell-inner">
        <section aria-labelledby="history-heading">
          {dataset.isDemo ? (
            <div className="alert alert-demo" role="status">
              <span>
                Viewing <strong>sample Toronto commuter trips</strong>. Your real
                card is not connected yet.
              </span>
              <button
                id="demo-connect-real-btn"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setSyncModalOpen(true)}
              >
                Connect real card
              </button>
            </div>
          ) : null}

            {!dataset.isDemo &&
            (dataset.meta?.warnings?.length || dataset.meta?.hasMore) ? (
              <div className="alert alert-info" role="status" id="sync-meta-alert">
                <span>
                  {dataset.meta?.warnings?.length
                    ? dataset.meta.warnings.join(' ')
                    : `Loaded the most recent ${dataset.events.length} events (sync cap reached).`}
                </span>
              </div>
            ) : null}

            {!dataset.isDemo && dataset.meta?.locationDiagnostics?.length ? (
              <details className="diag-details" id="location-diagnostics">
                <summary>Station lookup diagnostics</summary>
                <ul className="diag-list mono">
                  {dataset.meta.locationDiagnostics.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              </details>
            ) : null}

            <div className="history-topbar">
              <h1 className="history-heading" id="history-heading">
                Trip History
              </h1>
              <span className="sync-meta">
                Synced {formatSyncTime(dataset.syncedAt)}
              </span>
            </div>

            <CardStrip
              cards={dataset.cards}
              selectedCardId={effectiveSelectedCardId}
              onSelectCard={setSelectedCardId}
            />

            <div className="view-tabs" role="tablist" aria-label="View mode">
              <button
                id="tab-history"
                type="button"
                role="tab"
                className="view-tab"
                data-cuelume-select
                aria-selected
                onClick={() => navigateView('history')}
              >
                Trip History
              </button>
              <button
                id="tab-wrapped"
                type="button"
                role="tab"
                className="view-tab"
                data-cuelume-select
                aria-selected={false}
                onClick={() => navigateView('wrapped')}
              >
                PRESTO Wrapped
              </button>
            </div>

            <StatsStrip events={filteredEvents} />

            <FilterBar
              category={category}
              onCategoryChange={setCategory}
              dateWindow={dateWindow}
              onDateWindowChange={setDateWindow}
              query={query}
              onQueryChange={setQuery}
            />

            {dataset.events.length > 0 ? (
              <div className="results-bar">
                <span className="results-count">
                  Showing {filteredEvents.length} of {dataset.events.length}{' '}
                  events
                </span>
                {hasActiveFilters &&
                filteredEvents.length < dataset.events.length ? (
                  <button
                    id="show-all-events-btn"
                    type="button"
                    className="results-reset-link"
                    onClick={() => {
                      setCategory('all');
                      setDateWindow('all');
                      setQuery('');
                    }}
                  >
                    Show all
                  </button>
                ) : null}
              </div>
            ) : null}

            <ActivityList
              events={filteredEvents}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={() => {
                setCategory('all');
                setDateWindow('all');
                setQuery('');
              }}
            />
          </section>
      </main>

      <footer className="app-footer">
        <div className="shell-inner footer-inner">
          <span>
            Unofficial PRESTO history viewer • Not affiliated with Metrolinx or
            PRESTO.
          </span>
          <span>
            Hosted cleanly on Cloudflare Pages &amp; Functions — zero databases,
            zero credential retention.
          </span>
        </div>
      </footer>

      {syncModalOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSyncModalOpen(false);
          }}
        >
          <div
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sync-modal-title"
          >
            <div className="modal-header">
              <h2 className="modal-title" id="sync-modal-title">
                {dataset?.isDemo
                  ? 'Connect Your PRESTO Card'
                  : 'Sync Latest Trips'}
              </h2>
              <button
                id="close-sync-modal-btn"
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSyncModalOpen(false)}
                aria-label="Close sync modal"
              >
                Cancel
              </button>
            </div>

            <SyncForm
              proxyBaseUrl={proxyBaseUrl}
              onProxyBaseUrlChange={handleSaveProxyUrl}
              onSyncSuccess={handleSyncSuccess}
              submitLabel={
                dataset?.isDemo
                  ? 'Fetch Real PRESTO History'
                  : 'Pull & Merge Latest Trips'
              }
            />
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <SettingsModal
          open={settingsOpen}
          dataset={dataset}
          filteredEvents={filteredEvents}
          proxyBaseUrl={proxyBaseUrl}
          onSaveProxyBaseUrl={handleSaveProxyUrl}
          onClearLocalData={handleClearLocalData}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
}

export default App;
