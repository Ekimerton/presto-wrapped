import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  GITHUB_REPO_URL,
  OnboardingScreen,
  type OnboardingScreenMode,
} from './OnboardingScreen.tsx';

function makeSummary(overrides: Partial<WrappedSummary> = {}): WrappedSummary {
  return {
    period: 'year:2026',
    periodLabel: '2026 Year in Review',
    dateRangeLabel: 'Jan 1, 2026 – Dec 6, 2026',
    totalTrips: 310,
    totalTaps: 412,
    activeDays: 192,
    totalSpentCents: 112400,
    avgTripCents: 363,
    avgTapCents: 273,
    totalLoadedCents: 120000,
    loadCount: 12,
    freeTransferCount: 184,
    freeTransferPct: 45,
    estimatedTransferSavingsCents: 60720,
    uniqueStopsCount: 38,
    persona: { title: 'Daily Commuter', summary: 'Steady rider.' },
    secondaryPersona: { title: 'Subway Regular', summary: 'Steady subway rider.' },
    modeBreakdown: [],
    topSubwayStations: [],
    mostRiddenSubwayLine: null,
    topBusRoutes: [],
    topBusStops: [],
    topStreetcarRoutes: [],
    topStreetcarStops: [],
    topTrips: [],
    topAgencies: [],
    topRoutes: [],
    monthlyBreakdown: [],
    busiestMonth: null,
    leastPopularMonth: null,
    weekdayBreakdown: [],
    busiestWeekday: null,
    hourlyBreakdown: [],
    overnightTaps: 4,
    timeOfDayBuckets: [],
    avgTimeOfDayLabel: '9:00 a.m.',
    peakHourLabel: '8 AM–9 AM',
    peakHourTrips: 60,
    longestStreak: null,
    busiestDay: null,
    mostExpensiveTrip: null,
    earliestTap: null,
    latestTap: null,
    ...overrides,
  };
}

function renderOnboarding(options: {
  mode: OnboardingScreenMode;
  isAuthenticating?: boolean;
  initialEntryMethod?: 'csv' | 'credentials';
  isCsvImport?: boolean;
  progress?: { stage: 'auth' | 'cards' | 'pages' | 'backfill' | 'enrich'; message: string } | null;
  summary?: WrappedSummary | null;
}): string {
  return renderToStaticMarkup(
    <OnboardingScreen
      mode={options.mode}
      isAuthenticating={options.isAuthenticating}
      syncMode="real"
      yearLabel="2026"
      initialEmail="rider@example.com"
      initialEntryMethod={options.initialEntryMethod}
      isCsvImport={options.isCsvImport}
      proxyBaseUrl=""
      errorMessage={null}
      progress={options.progress ?? null}
      demoStep={3}
      summary={options.summary ?? null}
      onProxyBaseUrlChange={() => {}}
      onStartRealSync={() => {}}
      onGetStarted={() => {}}
      onSeeAllTime={() => {}}
      onSwitchAccount={() => {}}
    />,
  );
}

function extractElementTag(html: string, id: string): string {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(new RegExp(`<[^>]*\\bid="${escapedId}"[^>]*>`));
  expect(match, `Expected element with id="${id}"`).not.toBeNull();
  return match![0];
}

function extractButtonBlock(html: string, id: string): string {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(
    new RegExp(`<button[^>]*\\bid="${escapedId}"[^>]*>[\\s\\S]*?<\\/button>`),
  );
  expect(match, `Expected button with id="${id}"`).not.toBeNull();
  return match![0];
}

describe('OnboardingScreen SSR rendering', () => {
  it('renders CSV upload as the default landing screen with a "Log in with creds instead" switch', () => {
    const html = renderOnboarding({ mode: 'login', isAuthenticating: false });

    expect(html).toMatch(
      /<p[^>]*\bid="csv-intro-copy"[^>]*>Upload your PRESTO CSV to see your 2026 transit recap\. Everything stays in your browser\.<\/p>/,
    );
    expect(html).toContain('id="csv-dropzone"');
    expect(html).toContain('id="csv-file-input"');
    expect(html).toContain('id="csv-help-btn"');
    expect(html).toContain('data-marquee-ribbon="upper"');
    expect(html).toContain('data-marquee-ribbon="lower"');
    expect(html).not.toContain('id="presto-password"');
    expect(html).not.toContain('role="progressbar"');

    const uploadBtn = extractButtonBlock(html, 'csv-upload-btn');
    expect(uploadBtn).toContain('Upload PRESTO CSV');

    const credsBtn = extractButtonBlock(html, 'switch-to-creds-btn');
    expect(credsBtn).toContain('Log in with creds instead');
  });

  it('renders credentials login form with back-to-CSV button when credentials entry method is active', () => {
    const html = renderOnboarding({
      mode: 'login',
      isAuthenticating: false,
      initialEntryMethod: 'credentials',
    });

    expect(extractButtonBlock(html, 'back-to-csv-btn')).toContain(
      'Back to CSV upload',
    );
    expect(html).toMatch(
      /<p[^>]*\bid="login-intro-copy"[^>]*>Sign in with your PRESTO account to see your 2026 transit recap\.<\/p>/,
    );
    expect(html).toContain('data-marquee-ribbon="upper"');
    expect(html).toContain('data-marquee-ribbon="lower"');
    expect(html).not.toContain('role="progressbar"');

    const emailTag = extractElementTag(html, 'presto-email');
    const passwordTag = extractElementTag(html, 'presto-password');
    expect(emailTag).not.toContain('disabled=');
    expect(passwordTag).not.toContain('disabled=');

    const submitBlock = extractButtonBlock(html, 'sync-submit-btn');
    expect(submitBlock).toContain('aria-busy="false"');
    expect(submitBlock).not.toContain('data-authenticating="true"');
    expect(submitBlock).toContain('Tap In &amp; Unwrap 2026');
  });

  it('forces credentials panel with loading animation and disabled fields during auth check', () => {
    const html = renderOnboarding({ mode: 'login', isAuthenticating: true });

    expect(html).toContain('id="login-intro-copy"');
    expect(html).toContain('data-marquee-ribbon="upper"');
    expect(html).toContain('data-marquee-ribbon="lower"');
    expect(html).not.toContain('role="progressbar"');

    for (const id of [
      'back-to-csv-btn',
      'presto-email',
      'presto-password',
      'toggle-password-visibility',
      'login-info-btn',
      'sync-submit-btn',
    ]) {
      expect(extractElementTag(html, id)).toContain('disabled=""');
    }

    const submitBlock = extractButtonBlock(html, 'sync-submit-btn');
    expect(submitBlock).toContain('aria-busy="true"');
    expect(submitBlock).toContain('data-authenticating="true"');
    expect(submitBlock).toContain('presto-btn-shimmer');
    expect(submitBlock).toContain('animate-spin');
    expect(submitBlock).toContain('Signing in…');
  });

  it('switches to progressbar checklist with DONE validation and LIVE transfers once cards stage arrives', () => {
    const html = renderOnboarding({
      mode: 'syncing',
      progress: { stage: 'cards', message: 'Found 1 card…' },
    });

    expect(html).toContain('role="progressbar"');
    expect(html).not.toContain('id="login-intro-copy"');
    expect(html).not.toContain('id="csv-intro-copy"');
    expect(html).not.toContain('data-marquee-ribbon');

    expect(html).toMatch(
      /<li[^>]*>[\s\S]*?Validating card at Union Station…[\s\S]*?DONE[\s\S]*?<\/li>/,
    );
    expect(html).toMatch(
      /<li[^>]*>[\s\S]*?Counting your free 2-hour transfers…[\s\S]*?LIVE[\s\S]*?<\/li>/,
    );
  });

  it('renders enabled Get Started button and Start over / Sign out top label when ready', () => {
    const credReadyHtml = renderOnboarding({
      mode: 'ready',
      summary: makeSummary(),
    });
    expect(credReadyHtml).not.toContain('id="login-intro-copy"');
    expect(credReadyHtml).not.toContain('id="csv-intro-copy"');
    expect(extractButtonBlock(credReadyHtml, 'ready-switch-account-btn')).toContain(
      'Sign out',
    );
    const readyBtnBlock = extractButtonBlock(credReadyHtml, 'ready-get-started-btn');
    expect(readyBtnBlock).toContain('Get Started');
    expect(readyBtnBlock).not.toContain('disabled=');

    const csvReadyHtml = renderOnboarding({
      mode: 'ready',
      isCsvImport: true,
      summary: makeSummary(),
    });
    expect(extractButtonBlock(csvReadyHtml, 'ready-switch-account-btn')).toContain(
      'Start over',
    );
  });

  it('renders non-affiliation disclaimer and GitHub repository link on login and ready screens', () => {
    for (const html of [
      renderOnboarding({ mode: 'login', isAuthenticating: false }),
      renderOnboarding({ mode: 'ready', summary: makeSummary() }),
    ]) {
      expect(html).toContain('id="onboarding-footer"');
      expect(html).toContain('Not affiliated with PRESTO or Metrolinx.');

      const linkTag = extractElementTag(html, 'onboarding-github-link');
      expect(linkTag).toContain(`href="${GITHUB_REPO_URL}"`);
      expect(linkTag).toContain('target="_blank"');
      expect(linkTag).toContain('rel="noopener noreferrer"');
      expect(html).toMatch(
        /<a[^>]*\bid="onboarding-github-link"[^>]*>[\s\S]*?GitHub[\s\S]*?<\/a>/,
      );
    }
  });
});
