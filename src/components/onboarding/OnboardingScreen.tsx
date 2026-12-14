import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Loader2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { normalizeProxyBaseUrl, SyncClientError } from '@/apiClient.ts';
import { MobilePhoneFrame } from '@/components/MobilePhoneFrame.tsx';
import { CsvImportError, parsePrestoCsvFiles } from '@/csvImport.ts';
import type { SyncProgressEvent, SyncResponse } from '@/types.ts';
import type { WrappedSummary } from '@/wrappedStats.ts';
import {
  buildReadyWhimsyCopy,
  getOnboardingChecklistSteps,
  getSyncCardFillTarget,
  type OnboardingScreenMode,
} from './onboardingState.ts';
import { OnboardingPrestoCard } from './PrestoCardArt.tsx';

export type { OnboardingScreenMode };

export const GITHUB_REPO_URL = 'https://github.com/Ekimerton/presto-wrapped';

interface OnboardingScreenProps {
  mode: OnboardingScreenMode;
  isAuthenticating?: boolean;
  syncMode: 'real' | 'demo';
  yearLabel: string;
  initialEmail: string;
  initialEntryMethod?: 'csv' | 'credentials';
  isCsvImport?: boolean;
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
  onImportCsv?: (dataset: SyncResponse) => void;
  onClearError?: () => void;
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
  initialEntryMethod = 'csv',
  isCsvImport = false,
  proxyBaseUrl,
  errorMessage,
  progress,
  demoStep,
  summary,
  onProxyBaseUrlChange,
  onStartRealSync,
  onImportCsv,
  onClearError,
  onGetStarted,
  onSeeAllTime,
  onSwitchAccount,
}: OnboardingScreenProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const isLogin = mode === 'login';
  const isReady = mode === 'ready';

  const [entryMethod, setEntryMethod] = useState<'csv' | 'credentials'>(
    initialEntryMethod,
  );
  const [isDraggingCsv, setIsDraggingCsv] = useState(false);
  const [isParsingCsv, setIsParsingCsv] = useState(false);
  const [csvHelpOpen, setCsvHelpOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [showProxyField, setShowProxyField] = useState(Boolean(proxyBaseUrl));
  const [proxyInput, setProxyInput] = useState(proxyBaseUrl);
  const [localError, setLocalError] = useState<string | null>(null);
  const [prevMode, setPrevMode] = useState(mode);

  const activeEntryMethod = isAuthenticating ? 'credentials' : entryMethod;

  if (mode !== prevMode) {
    setPrevMode(mode);
    if (mode !== 'login') {
      setPassword('');
      setShowPassword(false);
    } else if (!isAuthenticating) {
      setEntryMethod(initialEntryMethod);
    }
  }

  useEffect(() => {
    if (!infoOpen && !csvHelpOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setInfoOpen(false);
        setCsvHelpOpen(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [infoOpen, csvHelpOpen]);

  async function handleCsvFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0 || isParsingCsv) return;
    setIsParsingCsv(true);
    setLocalError(null);
    onClearError?.();

    try {
      const result = await parsePrestoCsvFiles(files);
      onImportCsv?.(result.dataset);
    } catch (err) {
      setLocalError(
        err instanceof CsvImportError
          ? err.message
          : 'Could not read that CSV file. Please try exporting again from prestocard.ca.',
      );
    } finally {
      setIsParsingCsv(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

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
      backdropClassName="bg-[#111B13] sm:bg-[#090F0A]"
      frameClassName="font-wrapped-sans bg-[#111B13] text-[#F4F4F4]"
      desktopFrameClassName="shadow-[0_24px_70px_rgba(0,0,0,0.65)] ring-white/12"
    >
      <main className="flex min-h-0 flex-1 flex-col justify-start px-6 pt-[calc(2rem+env(safe-area-inset-top,0px))] pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pt-9 sm:pb-7 [@media(max-height:700px)]:pt-3 [@media(max-height:700px)]:pb-3">
        {/* Row 1: Persistent Brand Bar */}
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 [@media(max-height:700px)]:h-7">
          <img
            src="/logo-dark.png"
            alt="PRESTO Wrapped"
            className="h-8 w-auto shrink-0 select-none [@media(max-height:700px)]:h-7"
          />

          {isReady && onSwitchAccount ? (
            <button
              id="ready-switch-account-btn"
              type="button"
              onClick={onSwitchAccount}
              className="font-wrapped-mono cursor-pointer text-[11px] font-medium text-[#F4F4F4]/55 transition-colors hover:text-[#F4F4F4]"
            >
              {syncMode === 'demo'
                ? 'Connect real card'
                : isCsvImport
                  ? 'Start over'
                  : 'Sign out'}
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
              activeEntryMethod === 'csv' ? (
                <motion.div
                  key="csv-panel"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
                  }
                  transition={panelTransition}
                  className="space-y-3.5 [@media(max-height:700px)]:space-y-2"
                >
                  <p
                    id="csv-intro-copy"
                    className="text-sm leading-snug text-[#F4F4F4]/72 [@media(max-height:700px)]:text-xs"
                  >
                    Upload your PRESTO CSV to see your {yearLabel} transit recap.
                    Everything stays in your browser.
                  </p>

                  {displayedError ? (
                    <div
                      id="sync-error-alert"
                      role="alert"
                      className="rounded-xl border border-red-400/30 bg-red-950/60 px-3.5 py-2.5 text-xs leading-relaxed text-red-200"
                    >
                      {displayedError}
                    </div>
                  ) : null}

                  <input
                    ref={fileInputRef}
                    id="csv-file-input"
                    type="file"
                    accept=".csv,text/csv,text/plain"
                    multiple
                    className="sr-only"
                    onChange={(e) => void handleCsvFiles(e.target.files)}
                  />

                  <div
                    id="csv-dropzone"
                    onClick={() => {
                      if (!isParsingCsv) fileInputRef.current?.click();
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isParsingCsv) setIsDraggingCsv(true);
                    }}
                    onDragLeave={(e) => {
                      if (
                        e.currentTarget === e.target ||
                        !e.currentTarget.contains(e.relatedTarget as Node | null)
                      ) {
                        setIsDraggingCsv(false);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingCsv(false);
                      void handleCsvFiles(e.dataTransfer.files);
                    }}
                    className={
                      isDraggingCsv
                        ? 'cursor-pointer rounded-2xl border border-dashed border-[#A2ED86] bg-[#1D2F20] p-4 text-center transition-colors [@media(max-height:700px)]:p-3'
                        : 'cursor-pointer rounded-2xl border border-dashed border-[#A2ED86]/35 bg-[#18261B] p-4 text-center transition-colors hover:border-[#A2ED86]/70 [@media(max-height:700px)]:p-3'
                    }
                  >
                    <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#A2ED86]/12 text-[#A2ED86] [@media(max-height:700px)]:mb-1.5 [@media(max-height:700px)]:h-8 [@media(max-height:700px)]:w-8">
                      <Upload
                        className="h-5 w-5 [@media(max-height:700px)]:h-4 [@media(max-height:700px)]:w-4"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                    </div>

                    <p className="font-display text-sm font-bold text-[#F4F4F4]">
                      Drop your PRESTO .csv here
                    </p>
                    <p className="mt-0.5 text-xs text-[#F4F4F4]/55">
                      Transaction History or Transit Usage Report
                    </p>

                    <button
                      id="csv-upload-btn"
                      type="button"
                      data-cuelume-tap
                      disabled={isParsingCsv}
                      onClick={(e) => {
                        e.stopPropagation();
                        fileInputRef.current?.click();
                      }}
                      className={
                        isParsingCsv
                          ? 'font-display presto-lime-btn-shadow presto-btn-shimmer relative mt-3.5 flex w-full cursor-wait items-center justify-center gap-2 overflow-hidden rounded-xl bg-[#A2ED86] py-3 text-base font-black tracking-tight text-[#111B13] transition-colors [@media(max-height:700px)]:mt-2.5 [@media(max-height:700px)]:py-2.5'
                          : 'font-display presto-lime-btn-shadow mt-3.5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#A2ED86] py-3 text-base font-black tracking-tight text-[#111B13] transition-colors hover:bg-[#B5F39D] disabled:cursor-not-allowed disabled:opacity-55 [@media(max-height:700px)]:mt-2.5 [@media(max-height:700px)]:py-2.5'
                      }
                    >
                      {isParsingCsv ? (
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
                          <span className="relative z-10">Reading CSV…</span>
                        </>
                      ) : (
                        <span>Upload PRESTO CSV</span>
                      )}
                    </button>
                  </div>

                  <button
                    id="csv-help-btn"
                    type="button"
                    disabled={isParsingCsv}
                    onClick={() => setCsvHelpOpen(true)}
                    className="font-wrapped-mono inline-flex items-center gap-1.5 text-xs text-[#A2ED86] underline underline-offset-4 transition-colors hover:text-[#C2F5AE] disabled:opacity-45"
                  >
                    How do I download my CSV?
                  </button>

                  <div className="flex items-center gap-3 pt-0.5 [@media(max-height:700px)]:pt-0">
                    <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
                    <span className="font-wrapped-mono text-[11px] uppercase tracking-wider text-[#F4F4F4]/40">
                      or
                    </span>
                    <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
                  </div>

                  <button
                    id="switch-to-creds-btn"
                    type="button"
                    data-cuelume-tap
                    disabled={isParsingCsv}
                    onClick={() => {
                      setLocalError(null);
                      onClearError?.();
                      setEntryMethod('credentials');
                    }}
                    className="font-display flex w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#18261B] py-3 text-sm font-bold tracking-tight text-[#F4F4F4]/85 transition-colors hover:border-[#A2ED86]/45 hover:text-[#F4F4F4] disabled:cursor-not-allowed disabled:opacity-45 [@media(max-height:700px)]:py-2.5"
                  >
                    Log in with creds instead
                  </button>
                </motion.div>
              ) : (
                <motion.form
                  key="login-panel"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
                  }
                  transition={panelTransition}
                  className="space-y-3.5 [@media(max-height:700px)]:space-y-2"
                  onSubmit={handleSubmit}
                  noValidate
                >
                  <button
                    id="back-to-csv-btn"
                    type="button"
                    disabled={isAuthenticating}
                    onClick={() => {
                      setLocalError(null);
                      onClearError?.();
                      setEntryMethod('csv');
                    }}
                    className="font-wrapped-mono inline-flex items-center gap-1 text-xs text-[#A2ED86] underline underline-offset-4 transition-colors hover:text-[#C2F5AE] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    ← Back to CSV upload
                  </button>

                  <p
                    id="login-intro-copy"
                    className="text-sm leading-snug text-[#F4F4F4]/72 [@media(max-height:700px)]:text-xs"
                  >
                    Sign in with your PRESTO account to see your {yearLabel} transit recap.
                  </p>

                  {displayedError ? (
                    <div
                      id="sync-error-alert"
                      role="alert"
                      className="rounded-xl border border-red-400/30 bg-red-950/60 px-3.5 py-2.5 text-xs leading-relaxed text-red-200"
                    >
                      {displayedError}
                    </div>
                  ) : null}

                  <div className="space-y-3.5 [@media(max-height:700px)]:space-y-2">
                    <div>
                      <label
                        htmlFor="presto-email"
                        className="font-wrapped-sans mb-1.5 block text-xs font-bold text-[#F4F4F4]/85"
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
                        className="w-full rounded-xl border border-white/14 bg-[#18261B] px-4 py-3.5 text-base leading-6 text-[#F4F4F4] shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-colors placeholder:text-[#F4F4F4]/35 focus:border-[#A2ED86] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A2ED86]/30 disabled:opacity-65 [@media(max-height:700px)]:py-2.5"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="presto-password"
                        className="font-wrapped-sans mb-1.5 block text-xs font-bold text-[#F4F4F4]/85"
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
                          className="w-full rounded-xl border border-white/14 bg-[#18261B] px-4 py-3.5 pr-16 text-base leading-6 text-[#F4F4F4] shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-colors placeholder:text-[#F4F4F4]/35 focus:border-[#A2ED86] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A2ED86]/30 disabled:opacity-65 [@media(max-height:700px)]:py-2.5"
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
                          className="font-wrapped-mono absolute right-3.5 px-1 py-2 text-xs font-bold text-[#A2ED86] transition-colors hover:text-[#C2F5AE] disabled:opacity-45"
                        >
                          {showPassword ? 'Hide' : 'Show'}
                        </button>
                      </div>
                      <button
                        id="login-info-btn"
                        type="button"
                        disabled={isAuthenticating}
                        onClick={() => setInfoOpen(true)}
                        className="font-wrapped-mono mt-2 inline-flex items-center gap-1.5 text-xs text-[#A2ED86] underline underline-offset-4 transition-colors hover:text-[#C2F5AE] disabled:opacity-45"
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
                          ? 'font-display presto-lime-btn-shadow presto-btn-shimmer relative flex w-full cursor-wait items-center justify-center gap-2.5 overflow-hidden rounded-xl bg-[#A2ED86] py-3.5 text-base font-black tracking-tight text-[#111B13] transition-colors [@media(max-height:700px)]:py-3'
                          : 'font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#A2ED86] py-3.5 text-base font-black tracking-tight text-[#111B13] transition-colors hover:bg-[#B5F39D] disabled:cursor-not-allowed disabled:opacity-55 [@media(max-height:700px)]:py-3'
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
              )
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
                                ? 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#A2ED86]'
                                : step.status === 'active'
                                  ? 'font-wrapped-mono w-4 shrink-0 animate-pulse text-center font-bold text-[#A2ED86]'
                                  : 'font-wrapped-mono w-4 shrink-0 text-center font-bold text-[#F4F4F4]/25'
                            }
                            aria-hidden="true"
                          >
                            {glyph}
                          </span>
                          <span
                            className={
                              step.status === 'pending'
                                ? 'text-[#F4F4F4]/40'
                                : 'text-[#F4F4F4]/90'
                            }
                          >
                            {step.label}
                          </span>
                        </span>
                        <span
                          className={
                            step.status === 'done'
                              ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#A2ED86]'
                              : step.status === 'active'
                                ? 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#A2ED86]/90'
                                : 'font-wrapped-mono shrink-0 text-[11px] font-bold text-[#F4F4F4]/35'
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
                    className="mt-4 text-[14px] leading-relaxed text-[#F4F4F4]/70 [@media(max-height:700px)]:mt-2.5 [@media(max-height:700px)]:text-[13px]"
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
                        ? 'font-display presto-lime-btn-shadow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#A2ED86] py-3.5 text-base font-black tracking-tight text-[#111B13] transition-all hover:bg-[#B5F39D]'
                        : 'font-display flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-[#A2ED86]/20 py-3.5 text-base font-black tracking-tight text-[#F4F4F4]/45 transition-all'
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
                        ? 'font-display flex w-full cursor-pointer items-center justify-center py-2 text-xs font-bold text-[#F4F4F4]/65 transition-colors hover:text-[#A2ED86]'
                        : 'font-display pointer-events-none invisible flex w-full items-center justify-center py-2 text-xs font-bold text-[#F4F4F4]/65'
                    }
                  >
                    See all time wrapped
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <footer
          id="onboarding-footer"
          className="mt-auto shrink-0 pt-3 text-center text-[11px] leading-snug text-[#F4F4F4]/55 [@media(max-height:700px)]:pt-2"
        >
          <p className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
            <span>Not affiliated with PRESTO or Metrolinx.</span>
            <span aria-hidden="true" className="text-[#F4F4F4]/25">
              ·
            </span>
            <a
              id="onboarding-github-link"
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#F4F4F4]/75 underline decoration-white/25 underline-offset-4 transition-colors hover:text-[#A2ED86] hover:decoration-[#A2ED86]/60"
            >
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              >
                <path d="M12 0.297C5.37 0.297 0 5.67 0 12.297c0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61-.546-1.385-1.335-1.755-1.335-1.755-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
              </svg>
              <span>GitHub</span>
            </a>
          </p>
        </footer>
      </main>

      {infoOpen ? (
        <div
          id="login-info-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-5 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-info-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoOpen(false);
          }}
        >
          <div className="max-h-[calc(100dvh-2.5rem)] w-full max-w-[340px] space-y-4 overflow-y-auto rounded-2xl border border-white/14 bg-[#17241A] p-5 text-[#F4F4F4] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="login-info-title"
                className="font-display text-xl leading-tight font-black text-[#F4F4F4]"
              >
                About your login info
              </h2>
              <button
                id="login-info-close-x"
                type="button"
                onClick={() => setInfoOpen(false)}
                aria-label="Close"
                className="font-wrapped-mono px-1 text-lg leading-none text-[#F4F4F4]/55 transition-colors hover:text-[#F4F4F4]"
              >
                ×
              </button>
            </div>

            <div className="space-y-3 text-sm leading-relaxed text-[#F4F4F4]/75">
              <p>
                Your email and password are sent once over HTTPS in memory to
                pull your PRESTO tap history and are{' '}
                <strong className="text-[#F4F4F4]">
                  never saved, logged, or stored
                </strong>{' '}
                on any server.
              </p>
              <p>
                No long-lived refresh tokens are requested, and your trip
                history stays locally in your browser.
              </p>
              <p className="font-medium text-[#A2ED86]">
                Still, it’s always smart to be cautious with third-party tools.
              </p>
            </div>

            <div className="border-t border-white/12 pt-3">
              <button
                id="custom-proxy-toggle"
                type="button"
                aria-expanded={showProxyField}
                onClick={() => setShowProxyField((prev) => !prev)}
                className="font-wrapped-mono inline-flex items-center gap-1.5 text-xs text-[#F4F4F4]/65 transition-colors hover:text-[#A2ED86]"
              >
                <span>{showProxyField ? '▾' : '▸'}</span>
                <span>Use custom proxy URL (advanced)</span>
              </button>

              {showProxyField ? (
                <div className="mt-2.5 space-y-2">
                  <label
                    htmlFor="custom-proxy-input"
                    className="block text-[11px] font-semibold text-[#F4F4F4]/75"
                  >
                    Self-Hosted Cloudflare Proxy URL
                  </label>
                  <input
                    id="custom-proxy-input"
                    type="url"
                    inputMode="url"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://prestowrapped.com"
                    className="font-wrapped-mono w-full rounded-lg border border-white/15 bg-[#111B13] px-3 py-2 text-base text-[#F4F4F4] placeholder:text-[#F4F4F4]/35 focus:border-[#A2ED86] focus:outline-none sm:text-xs"
                    value={proxyInput}
                    onChange={(e) => setProxyInput(e.target.value)}
                    onBlur={handleSaveProxyFromModal}
                  />
                  <p className="text-[11px] leading-snug text-[#F4F4F4]/55">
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
              className="font-display w-full cursor-pointer rounded-xl bg-[#A2ED86] py-3 text-sm font-black tracking-tight text-[#111B13] transition-colors hover:bg-[#B5F39D]"
            >
              Got it
            </button>
          </div>
        </div>
      ) : null}

      {csvHelpOpen ? (
        <div
          id="csv-help-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-5 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="csv-help-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCsvHelpOpen(false);
          }}
        >
          <div className="max-h-[calc(100dvh-2.5rem)] w-full max-w-[340px] space-y-4 overflow-y-auto rounded-2xl border border-white/14 bg-[#17241A] p-5 text-[#F4F4F4] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="csv-help-title"
                className="font-display text-xl leading-tight font-black text-[#F4F4F4]"
              >
                How to download your CSV
              </h2>
              <button
                id="csv-help-close-x"
                type="button"
                onClick={() => setCsvHelpOpen(false)}
                aria-label="Close"
                className="font-wrapped-mono px-1 text-lg leading-none text-[#F4F4F4]/55 transition-colors hover:text-[#F4F4F4]"
              >
                ×
              </button>
            </div>

            <ol className="list-decimal space-y-2.5 pl-4 text-sm leading-relaxed text-[#F4F4F4]/80">
              <li>
                Sign in at{' '}
                <a
                  href="https://www.prestocard.ca/en/sign-in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#A2ED86] underline underline-offset-4 hover:text-[#C2F5AE]"
                >
                  prestocard.ca
                </a>{' '}
                and select your PRESTO card.
              </li>
              <li>
                Open{' '}
                <strong className="text-[#F4F4F4]">Transaction History</strong>{' '}
                or <strong className="text-[#F4F4F4]">Reports</strong> →{' '}
                <strong className="text-[#F4F4F4]">Transit Usage Report</strong>{' '}
                for {yearLabel}.
              </li>
              <li>
                Download as a <strong className="text-[#F4F4F4]">.csv</strong>{' '}
                file and drop it here. You can select multiple files if needed.
              </li>
            </ol>

            <p className="text-sm font-medium leading-relaxed text-[#A2ED86]">
              Your CSV is parsed right in your browser—no password or server
              upload required.
            </p>

            <button
              id="csv-help-close-btn"
              type="button"
              onClick={() => setCsvHelpOpen(false)}
              className="font-display w-full cursor-pointer rounded-xl bg-[#A2ED86] py-3 text-sm font-black tracking-tight text-[#111B13] transition-colors hover:bg-[#B5F39D]"
            >
              Got it
            </button>
          </div>
        </div>
      ) : null}
    </MobilePhoneFrame>
  );
}
