import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { normalizeProxyBaseUrl, SyncClientError } from '@/apiClient.ts';
import { MobilePhoneFrame } from '@/components/MobilePhoneFrame.tsx';
import type { SyncProgressEvent } from '@/types.ts';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildReadyWhimsyCopy,
  getOnboardingChecklistSteps,
  getSyncCardFillTarget,
  type OnboardingScreenMode,
} from './onboardingState.ts';
import { OnboardingPrestoCard } from './PrestoCardArt.tsx';

export type { OnboardingScreenMode };

interface OnboardingScreenProps {
  mode: OnboardingScreenMode;
  isAuthenticating?: boolean;
  syncMode: 'real' | 'demo';
  yearLabel: string;
  initialEmail: string;
  proxyBaseUrl: string;
  errorMessage: string | null;
  progress: SyncProgressEvent | null;
  demoStep: number;
  summary: WrappedSummary | null;
  onProxyBaseUrlChange: (nextUrl: string) => void;
  onStartRealSync: (credentials: {
    email: string;
    password: string;
    proxyBaseUrl: string;
  }) => void;
  onGetStarted: () => void;
  onSeeAllTime: () => void;
  onSwitchAccount?: () => void;
}

export function OnboardingScreen({
  mode,
  isAuthenticating = false,
  syncMode,
  yearLabel,
  initialEmail,
  proxyBaseUrl,
  errorMessage,
  progress,
  demoStep,
  summary,
  onProxyBaseUrlChange,
  onStartRealSync,
  onGetStarted,
  onSeeAllTime,
  onSwitchAccount,
}: OnboardingScreenProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isLogin = mode === 'login';
  const isReady = mode === 'ready';

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [showProxyField, setShowProxyField] = useState(Boolean(proxyBaseUrl));
  const [proxyInput, setProxyInput] = useState(proxyBaseUrl);
  const [localError, setLocalError] = useState<string | null>(null);
  const [prevMode, setPrevMode] = useState(mode);

  if (mode !== prevMode) {
    setPrevMode(mode);
    if (mode !== 'login') {
      setPassword('');
      setShowPassword(false);
    }
  }

  useEffect(() => {
    if (!infoOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setInfoOpen(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [infoOpen]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAuthenticating) return;
    const cleanedEmail = email.trim();
    if (!cleanedEmail || !password) return;

    let normalizedProxy = '';
    try {
      normalizedProxy = normalizeProxyBaseUrl(proxyInput);
    } catch (err) {
      setLocalError(
        err instanceof SyncClientError
          ? err.message
          : 'Custom proxy URL must start with https:// or http://',
      );
      setInfoOpen(true);
      return;
    }

    setLocalError(null);
    onProxyBaseUrlChange(normalizedProxy);
    onStartRealSync({
      email: cleanedEmail,
      password,
      proxyBaseUrl: normalizedProxy,
    });
  }

  function handleSaveProxyFromModal() {
    try {
      const normalized = normalizeProxyBaseUrl(proxyInput);
      setProxyInput(normalized);
      onProxyBaseUrlChange(normalized);
      setLocalError(null);
    } catch (err) {
      setLocalError(
        err instanceof SyncClientError
          ? err.message
          : 'Custom proxy URL must start with https:// or http://',
      );
    }
  }

  const displayedError = localError || errorMessage;

  const readyWhimsyCopy = useMemo(() => {
    if (isReady && summary) {
      return buildReadyWhimsyCopy(summary);
    }
    return null;
  }, [isReady, summary]);

  const checklistPhase = isReady ? 'ready' : 'syncing';

  const steps = useMemo(
    () =>
      getOnboardingChecklistSteps({
        phase: checklistPhase,
        mode: syncMode,
        progress,
        demoStep,
        summary,
        yearLabel,
      }),
    [checklistPhase, syncMode, progress, demoStep, summary, yearLabel],
  );

  const fillTarget = useMemo(
    () =>
      getSyncCardFillTarget({
        phase: checklistPhase,
        mode: syncMode,
        progress,
        demoStep,
      }),
    [checklistPhase, syncMode, progress, demoStep],
  );

  const panelTransition = {
    duration: prefersReducedMotion ? 0 : 0.22,
    ease: [0.22, 1, 0.36, 1] as const,
  };

  return (
    <MobilePhoneFrame
      backdropClassName="bg-[#F6F5F0] sm:bg-[#E7E4DC]"
      frameClassName="font-wrapped-sans bg-[#F6F5F0] text-[#141415]"
      desktopFrameClassName="shadow-[0_24px_70px_rgba(20,20,21,0.18)] ring-[#141415]/10"
    >
      <main className="flex min-h-0 flex-1 flex-col justify-start px-6 pt-[calc(2rem+env(safe-area-inset-top,0px))] pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pt-9 sm:pb-7 [@media(max-height:700px)]:pt-3 [@media(max-height:700px)]:pb-3">
        {/* Row 1: Persistent Brand Bar */}
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 [@media(max-height:700px)]:h-7">
          <img
            src="/logo-light.png?v=2"
            alt="PRESTO Wrapped"
            className="h-8 w-auto shrink-0 select-none [@media(max-height:700px)]:h-7"
          />

          {isReady && onSwitchAccount ? (
            <button
              id="ready-switch-account-btn"
              type="button"
              onClick={onSwitchAccount}
              className="font-wrapped-mono cursor-pointer text-[11px] font-medium text-[#141415]/45 transition-colors hover:text-[#141415]/85"
            >
              {syncMode === 'demo' ? 'Connect real card' : 'Sign out'}
            </button>
          ) : null}
        </div>

        <h1 id="connect-heading" className="sr-only">
          PRESTO Wrapped {yearLabel}
        </h1>

        {/* Fixed Full-Width PRESTO Card Slot */}
        <div
          data-onboarding-card-slot
          className="mt-7 shrink-0 sm:mt-8 [@media(max-height:700px)]:mt-4"
        >
          <OnboardingPrestoCard
            mode={mode}
            yearLabel={yearLabel}
            fillTarget={fillTarget}
            onUnwrapClick={isReady ? onGetStarted : undefined}
          />
        </div>

        {/* Row 4: Lower Content Region */}
        <div className="mt-6 flex min-h-0 flex-1 flex-col sm:mt-7 [@media(max-height:700px)]:mt-2.5">
          <AnimatePresence mode="wait" initial={false}>
            {isLogin ? (
              <motion.form
                key="login-panel"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
                }
                transition={panelTransition}
                className="space-y-4 [@media(max-height:700px)]:space-y-2"
                onSubmit={handleSubmit}
                noValidate
              >
                <p
                  id="login-intro-copy"
                  className="text-sm leading-snug text-[#141415]/65 [@media(max-height:700px)]:text-xs"
                >
                  Sign in with your PRESTO account to see your {yearLabel} transit recap.
                </p>

                {displayedError ? (
                  <div
                    id="sync-error-alert"
                    role="alert"
                    className="rounded-xl border border-red-600/25 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-800"
                  >
                    {displayedError}
                  </div>
                ) : null}

                <div className="space-y-3.5 [@media(max-height:700px)]:space-y-2">
                  <div>
                    <label
                      htmlFor="presto-email"
                      className="font-wrapped-sans mb-1.5 block text-xs font-bold text-[#141415]/85"
                    >
                      PRESTO Account Email
                    </label>
                    <input
                      id="presto-email"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="you@example.com"
                      disabled={isAuthenticating}
                      className="w-full rounded-xl border border-[#141415]/12 bg-white px-4 py-3.5 text-base leading-6 text-[#141415] shadow-[0_1px_2px_rgba(20,20,21,0.04)] transition-colors placeholder:text-[#141415]/40 focus:border-[#1D5244] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5244]/30 disabled:opacity-65 [@media(max-height:700px)]:py-2.5"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="presto-password"
                      className="font-wrapped-sans mb-1.5 block text-xs font-bold text-[#141415]/85"
                    >
                      PRESTO Password
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="presto-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="••••••••••••"
                        disabled={isAuthenticating}
                        className="w-full rounded-xl border border-[#141415]/12 bg-white px-4 py-3.5 pr-16 text-base leading-6 text-[#141415] shadow-[0_1px_2px_rgba(20,20,21,0.04)] transition-colors placeholder:text-[#141415]/40 focus:border-[#1D5244] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5244]/30 disabled:opacity-65 [@media(max-height:700px)]:py-2.5"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      <button
                        id="toggle-password-visibility"
                        type="button"
                        disabled={isAuthenticating}
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="font-wrapped-mono absolute right-3.5 px-1 py-2 text-xs font-bold text-[#1D5244] transition-colors hover:text-[#155748] disabled:opacity-45"
                      >
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <button
                      id="login-info-btn"
                      type="button"
                      disabled={isAuthenticating}
                      onClick={() => setInfoOpen(true)}
                      className="font-wrapped-mono mt-2 inline-flex items-center gap-1.5 text-xs text-[#1D5244] underline underline-offset-4 transition-colors hover:text-[#155748] disabled:opacity-45"
                    >
                      About your login info
                    </button>
                  </div>
                </div>

                <div className="pt-0.5">
                  <button
                    id="sync-submit-btn"
                    type="submit"
                    data-cuelume-tap
                    aria-busy={isAuthenticating}
                    data-authenticating={isAuthenticating ? 'true' : undefined}
                    disabled={isAuthenticating || !email.trim() || !password}
                    className={
                      isAuthenticating
                        ? 'font-display presto-lime-btn-shadow presto-btn-shimmer relative flex w-full cursor-wait items-center justify-center gap-2.5 overflow-hidden rounded-xl bg-[#B2CC6D] py-3.5 text-base font-black tracking-tight text-[#141415] transition-colors [@media(max-height:700px)]:py-3'
                        : 'font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B2CC6D] py-3.5 text-base font-black tracking-tight text-[#141415] transition-colors hover:bg-[#C0D87C] disabled:cursor-not-allowed disabled:opacity-55 [@media(max-height:700px)]:py-3'
                    }
                  >
                    {isAuthenticating ? (
                      <>
                        <Loader2
                          className={
                            prefersReducedMotion
                              ? 'relative z-10 h-4 w-4 shrink-0'
                              : 'relative z-10 h-4 w-4 shrink-0 animate-spin'
                          }
                          strokeWidth={2.5}
                          aria-hidden="true"
                        />
                        <span className="relative z-10">Signing in…</span>
                      </>
                    ) : (
                      <>
                        <span>Tap In &amp; Unwrap {yearLabel}</span>
                        <span aria-hidden="true">→</span>
                      </>
                    )}
                  </button>
                </div>
              </motion.form>
            ) : (
              <motion.div
                key="sync-panel"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
                }
                transition={panelTransition}
                className="flex min-h-0 flex-1 flex-col"
              >
                <ul className="space-y-3 text-sm [@media(max-height:700px)]:space-y-2.5">
                  {steps.map((step) => {
                    const glyph =
                      step.status === 'done'
                        ? '✓'
                        : step.status === 'active'
                          ? '•'
                          : '○';
                    return (
                      <li
                        key={step.id}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span
                            className={
                              step.status === 'done'
                                ? 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#1D5244]'
                                : step.status === 'active'
                                  ? 'font-wrapped-mono w-4 shrink-0 animate-pulse text-center font-bold text-[#1D5244]'
                                  : 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#141415]/25'
                            }
                            aria-hidden="true"
                          >
                            {glyph}
                          </span>
                          <span
                            className={
                              step.status === 'pending'
                                ? 'text-[#141415]/40'
                                : 'text-[#141415]/85'
                            }
                          >
                            {step.label}
                          </span>
                        </span>
                        <span
                          className={
                            step.status === 'done'
                              ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#1D5244]'
                              : step.status === 'active'
                                ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#1D5244]/90'
                                : 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#141415]/35'
                          }
                        >
                          {step.badge}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {isReady && readyWhimsyCopy ? (
                  <motion.p
                    id="whimsy-line"
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 6 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={panelTransition}
                    className="mt-4 text-[14px] leading-relaxed text-[#141415]/65 [@media(max-height:700px)]:mt-2.5 [@media(max-height:700px)]:text-[13px]"
                  >
                    {readyWhimsyCopy}
                  </motion.p>
                ) : null}

                <div className="mt-auto space-y-2.5 pt-4 [@media(max-height:700px)]:pt-2">
                  <button
                    id="ready-get-started-btn"
                    type="button"
                    data-cuelume-tap
                    disabled={!isReady}
                    onClick={onGetStarted}
                    className={
                      isReady
                        ? 'font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B2CC6D] py-3.5 text-base font-black tracking-tight text-[#141415] transition-all hover:bg-[#C0D87C]'
                        : 'font-display flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[#B2CC6D]/35 py-3.5 text-base font-black tracking-tight text-[#141415]/50 transition-all'
                    }
                  >
                    {isReady ? (
                      <>
                        <span>Get Started</span>
                        <span aria-hidden="true">→</span>
                      </>
                    ) : (
                      <span>Syncing your rides…</span>
                    )}
                  </button>

                  <button
                    id="ready-all-time-btn"
                    type="button"
                    data-cuelume-tap
                    disabled={!isReady}
                    tabIndex={isReady ? 0 : -1}
                    aria-hidden={!isReady}
                    onClick={onSeeAllTime}
                    className={
                      isReady
                        ? 'font-display flex w-full cursor-pointer items-center justify-center py-2 text-xs font-bold text-[#141415]/60 transition-colors hover:text-[#1D5244]'
                        : 'font-display pointer-events-none invisible flex w-full items-center justify-center py-2 text-xs font-bold text-[#141415]/60'
                    }
                  >
                    See all time wrapped
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {infoOpen ? (
        <div
          id="login-info-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141415]/45 px-5 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-info-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoOpen(false);
          }}
        >
          <div className="max-h-[calc(100dvh-2.5rem)] w-full max-w-[340px] space-y-4 overflow-y-auto rounded-2xl border border-[#141415]/12 bg-white p-5 text-[#141415] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="login-info-title"
                className="font-display text-xl leading-tight font-black text-[#141415]"
              >
                About your login info
              </h2>
              <button
                id="login-info-close-x"
                type="button"
                onClick={() => setInfoOpen(false)}
                aria-label="Close"
                className="font-wrapped-mono px-1 text-lg leading-none text-[#141415]/55 transition-colors hover:text-[#141415]"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-sm leading-relaxed text-[#141415]/75">
              <p>
                Your email and password are sent once over HTTPS in memory to
                pull your PRESTO tap history and are{' '}
                <strong className="text-[#141415]">
                  never saved, logged, or stored
                </strong>{' '}
                on any server.
              </p>
              <p>
                No long-lived refresh tokens are requested, and your trip
                history stays locally in your browser.
              </p>
              <p className="font-medium text-[#1D5244]">
                Still, it’s always smart to be cautious with third-party tools.
              </p>
            </div>

            <div className="border-t border-[#141415]/10 pt-3">
              <button
                id="custom-proxy-toggle"
                type="button"
                aria-expanded={showProxyField}
                onClick={() => setShowProxyField((prev) => !prev)}
                className="font-wrapped-mono inline-flex items-center gap-1.5 text-xs text-[#141415]/65 transition-colors hover:text-[#1D5244]"
              >
                <span>{showProxyField ? '▾' : '▸'}</span>
                <span>Use custom proxy URL (advanced)</span>
              </button>

              {showProxyField ? (
                <div className="mt-2.5 space-y-2">
                  <label
                    htmlFor="custom-proxy-input"
                    className="block text-[11px] font-semibold text-[#141415]/70"
                  >
                    Self-Hosted Cloudflare Proxy URL
                  </label>
                  <input
                    id="custom-proxy-input"
                    type="url"
                    inputMode="url"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://presto-wrapped.pages.dev"
                    className="font-wrapped-mono w-full rounded-lg border border-[#141415]/15 bg-[#F6F5F0] px-3 py-2 text-base text-[#141415] placeholder:text-[#141415]/35 focus:border-[#1D5244] focus:outline-none sm:text-xs"
                    value={proxyInput}
                    onChange={(e) => setProxyInput(e.target.value)}
                    onBlur={handleSaveProxyFromModal}
                  />
                  <p className="text-[11px] leading-snug text-[#141415]/50">
                    Leave blank to use this site’s stateless{' '}
                    <span className="font-wrapped-mono">/api/sync</span>{' '}
                    endpoint.
                  </p>
                </div>
              ) : null}
            </div>

            <button
              id="login-info-close-btn"
              type="button"
              onClick={() => {
                handleSaveProxyFromModal();
                setInfoOpen(false);
              }}
              className="font-display w-full cursor-pointer rounded-xl bg-[#B2CC6D] py-3 text-sm font-black tracking-tight text-[#141415] transition-colors hover:bg-[#C0D87C]"
            >
              Got it
            </button>
          </div>
        </div>
      ) : null}
    </MobilePhoneFrame>
  );
}
