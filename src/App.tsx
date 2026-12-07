import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  loadProxyUrl,
  saveProxyUrl,
  SyncClientError,
  syncPresto,
} from './apiClient.ts';
import { ConnectSignInScreen } from './components/onboarding/ConnectSignInScreen.tsx';
import {
  getOnboardingYearLabel,
  resolveGetStartedPeriod,
} from './components/onboarding/onboardingState.ts';
import { SyncReadyScreen } from './components/onboarding/SyncReadyScreen.tsx';
import { WrappedView } from './components/WrappedView.tsx';
import { createDemoDataset } from './demoData.ts';
import {
  initSoundBindings,
  preloadTtcDoorAudio,
  stopTtcDoorSounds,
  unlockTtcDoorAudio,
} from './lib/sound.ts';
import {
  clearStoredDataset,
  loadStoredDataset,
  mergeDatasets,
  saveStoredDataset,
} from './storage.ts';
import type { StoredDataset, SyncProgressEvent } from './types.ts';
import {
  computeWrappedSummary,
  getAvailableWrappedPeriods,
  getDefaultWrappedPeriod,
  type WrappedPeriod,
} from './wrappedStats.ts';

interface SyncSessionState {
  mode: 'real' | 'demo';
  progress: SyncProgressEvent | null;
  demoStep: number;
}

function getInitialRouteFromLocation(): {
  view: 'ready' | 'wrapped';
  period: WrappedPeriod | null;
} {
  if (typeof window === 'undefined') {
    return { view: 'ready', period: null };
  }
  const isWrapped =
    window.location.pathname === '/wrapped' || window.location.hash === '#wrapped';
  if (!isWrapped) {
    return { view: 'ready', period: null };
  }
  const rawPeriod = new URLSearchParams(window.location.search).get('period');
  if (
    rawPeriod === 'all' ||
    rawPeriod === 'last-12m' ||
    (rawPeriod !== null && /^year:\d{4}$/.test(rawPeriod))
  ) {
    return { view: 'wrapped', period: rawPeriod as WrappedPeriod };
  }
  return { view: 'wrapped', period: null };
}

export function App() {
  const [dataset, setDataset] = useState<StoredDataset | null>(() =>
    loadStoredDataset(),
  );
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string>(() =>
    loadProxyUrl(),
  );
  const [syncSession, setSyncSession] = useState<SyncSessionState | null>(null);
  const [activeView, setActiveView] = useState<'ready' | 'wrapped'>(
    () => getInitialRouteFromLocation().view,
  );
  const [wrappedPeriodOverride, setWrappedPeriodOverride] =
    useState<WrappedPeriod | null>(() => getInitialRouteFromLocation().period);
  const [wrappedLaunchKey, setWrappedLaunchKey] = useState<number>(0);
  const [referenceNow, setReferenceNow] = useState<number>(() => Date.now());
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
    const isDarkScreen =
      syncSession !== null || !dataset || activeView !== 'wrapped';
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', isDarkScreen ? '#141415' : '#F6F5F0');
  }, [activeView, dataset, syncSession]);

  useEffect(() => {
    if (syncSession?.mode !== 'demo') return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      const doneTimer = window.setTimeout(() => {
        setActiveView('ready');
        setSyncSession(null);
      }, 80);
      return () => window.clearTimeout(doneTimer);
    }

    const midTimer = window.setTimeout(() => {
      setSyncSession((prev) =>
        prev && prev.mode === 'demo' ? { ...prev, demoStep: 1 } : prev,
      );
    }, 320);

    const readyTimer = window.setTimeout(() => {
      setActiveView('ready');
      setSyncSession(null);
    }, 680);

    return () => {
      window.clearTimeout(midTimer);
      window.clearTimeout(readyTimer);
    };
  }, [syncSession?.mode]);

  const launchWrapped = useCallback((period: WrappedPeriod) => {
    unlockTtcDoorAudio();
    setWrappedPeriodOverride(period);
    setWrappedLaunchKey((k) => k + 1);
    setActiveView('wrapped');
    try {
      const targetUrl =
        period === 'all' ? '/wrapped?period=all' : '/wrapped';
      if (window.location.pathname + window.location.search !== targetUrl) {
        window.history.pushState({ view: 'wrapped', period }, '', targetUrl);
      }
    } catch {
      // Ignore history errors in restricted frames
    }
    window.scrollTo(0, 0);
  }, []);

  const exitToReady = useCallback(() => {
    stopTtcDoorSounds();
    setActiveView('ready');
    try {
      if (window.location.pathname + window.location.search !== '/') {
        window.history.pushState({ view: 'ready' }, '', '/');
      }
    } catch {
      // Ignore history errors in restricted frames
    }
    window.scrollTo(0, 0);
  }, []);

  const handleSignOut = useCallback(() => {
    stopTtcDoorSounds();
    clearStoredDataset();
    setDataset(null);
    setSyncSession(null);
    setConnectError(null);
    setWrappedPeriodOverride(null);
    setActiveView('ready');
    try {
      if (window.location.pathname + window.location.search !== '/') {
        window.history.pushState({ view: 'ready' }, '', '/');
      }
    } catch {
      // Ignore history errors in restricted frames
    }
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    function handlePopState() {
      const nextRoute = getInitialRouteFromLocation();
      setWrappedPeriodOverride(nextRoute.period);
      if (nextRoute.view === 'wrapped') {
        setWrappedLaunchKey((k) => k + 1);
      } else {
        stopTtcDoorSounds();
      }
      setActiveView(nextRoute.view);
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (
        e.key === 'Escape' &&
        dataset &&
        syncSession === null &&
        activeView === 'wrapped'
      ) {
        exitToReady();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeView, dataset, exitToReady, syncSession]);

  function handleSaveProxyUrl(nextUrl: string) {
    try {
      const normalized = saveProxyUrl(nextUrl);
      setProxyBaseUrl(normalized);
    } catch {
      // ConnectSignInScreen surfaces URL validation errors
    }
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
    setActiveView('ready');
    setSyncSession({
      mode: 'real',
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
          setSyncSession((prev) =>
            prev ? { ...prev, progress: ev } : prev,
          );
        },
      });
      const merged = mergeDatasets(dataset, incoming, false);
      setDataset(merged);
      saveStoredDataset(merged);
      setReferenceNow(Date.now());
      setActiveView('ready');
      setSyncSession(null);
    } catch (err) {
      setSyncSession(null);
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
    setActiveView('ready');
    setSyncSession({
      mode: 'demo',
      progress: null,
      demoStep: 0,
    });
    window.scrollTo(0, 0);
  }

  const nowDate = useMemo(() => new Date(referenceNow), [referenceNow]);

  const availablePeriods = useMemo(
    () => (dataset ? getAvailableWrappedPeriods(dataset.events, nowDate) : []),
    [dataset, nowDate],
  );

  const defaultPeriod = useMemo(
    () => (dataset ? getDefaultWrappedPeriod(dataset.events, nowDate) : 'all'),
    [dataset, nowDate],
  );

  const getStartedPeriod = useMemo(
    () => resolveGetStartedPeriod(availablePeriods, defaultPeriod, referenceNow),
    [availablePeriods, defaultPeriod, referenceNow],
  );

  const readySummary = useMemo(() => {
    if (!dataset || syncSession !== null) return null;
    return computeWrappedSummary(dataset.events, getStartedPeriod, nowDate);
  }, [dataset, getStartedPeriod, nowDate, syncSession]);

  const onboardingYearLabel = getOnboardingYearLabel(
    dataset ? getStartedPeriod : null,
    referenceNow,
  );

  if (syncSession === null && !dataset) {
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

  if (syncSession === null && dataset && activeView === 'wrapped') {
    return (
      <WrappedView
        key={wrappedLaunchKey}
        events={dataset.events}
        referenceNow={referenceNow}
        initialPeriod={wrappedPeriodOverride ?? getStartedPeriod}
        onExit={exitToReady}
      />
    );
  }

  return (
    <SyncReadyScreen
      phase={syncSession !== null ? 'syncing' : 'ready'}
      mode={syncSession ? syncSession.mode : dataset?.isDemo ? 'demo' : 'real'}
      yearLabel={onboardingYearLabel}
      progress={syncSession?.progress ?? null}
      demoStep={syncSession ? syncSession.demoStep : 3}
      summary={syncSession === null ? readySummary : null}
      onGetStarted={() => launchWrapped(getStartedPeriod)}
      onSeeAllTime={() => launchWrapped('all')}
      onSwitchAccount={handleSignOut}
    />
  );
}

export default App;
