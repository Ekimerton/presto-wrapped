import { useEffect, useState, type FormEvent } from 'react';
import { normalizeProxyBaseUrl, SyncClientError } from '@/apiClient.ts';

interface ConnectSignInScreenProps {
  yearLabel: string;
  initialEmail: string;
  proxyBaseUrl: string;
  errorMessage: string | null;
  onProxyBaseUrlChange: (nextUrl: string) => void;
  onStartRealSync: (credentials: {
    email: string;
    password: string;
    proxyBaseUrl: string;
  }) => void;
  onStartDemo: () => void;
}

export function ConnectSignInScreen({
  yearLabel,
  initialEmail,
  proxyBaseUrl,
  errorMessage,
  onProxyBaseUrlChange,
  onStartRealSync,
  onStartDemo,
}: ConnectSignInScreenProps) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [showProxyField, setShowProxyField] = useState(Boolean(proxyBaseUrl));
  const [proxyInput, setProxyInput] = useState(proxyBaseUrl);
  const [localError, setLocalError] = useState<string | null>(null);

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
    const submittedPassword = password;
    setPassword('');
    onProxyBaseUrlChange(normalizedProxy);
    onStartRealSync({
      email: cleanedEmail,
      password: submittedPassword,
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

  return (
    <div className="min-h-dvh w-full bg-[#141415] sm:flex sm:items-center sm:justify-center sm:bg-[#0D0D0E] sm:px-4 sm:py-6">
      <div className="font-wrapped-sans presto-dot-matrix relative flex min-h-dvh w-full flex-col overflow-x-hidden bg-[#141415] text-white sm:h-[844px] sm:min-h-[844px] sm:w-[390px] sm:overflow-y-auto sm:rounded-[28px] sm:shadow-[0_24px_70px_rgba(0,0,0,0.48)] sm:ring-1 sm:ring-white/10">
        <main className="flex flex-1 flex-col justify-start gap-12 px-6 pt-[calc(3rem+env(safe-area-inset-top,0px))] pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:pt-12 sm:pb-8">
          <div className="space-y-6">
            <div className="flex items-center">
              <div className="flex items-center gap-2.5">
                <svg
                  viewBox="0 0 120 26"
                  className="h-5 w-14 shrink-0"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M2 10 H24 L36 3 L48 21 H118"
                    stroke="#B5D36A"
                    strokeWidth="3.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M2 21 H28 L42 3 L54 12 H108"
                    stroke="#FFFFFF"
                    strokeWidth="3.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="font-display text-sm font-black tracking-tight text-white">
                  PRESTO <span className="text-[#B5D36A]">WRAPPED</span>
                </span>
              </div>
            </div>

            <div>
              <h1
                id="connect-heading"
                className="font-display text-[34px] leading-tight font-black tracking-tight text-white"
              >
                Tap in to unwrap your{' '}
                <span className="text-[#B5D36A]">{yearLabel}.</span>
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-white/70">
                Sign in with your PRESTO account to pull your year of rides. Zero
                password storage—processed once and forgotten.
              </p>
            </div>
          </div>

          <form className="space-y-5" onSubmit={handleSubmit} noValidate>
            {displayedError ? (
              <div
                id="sync-error-alert"
                role="alert"
                className="rounded-xl border border-red-400/35 bg-red-500/15 px-4 py-3 text-xs leading-relaxed text-red-200"
              >
                {displayedError}
              </div>
            ) : null}

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="presto-email"
                  className="font-wrapped-sans mb-1.5 block text-xs font-semibold text-white/75"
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
                  className="w-full rounded-xl border border-white/15 bg-[#1E1E1F] px-4 py-3 text-sm text-white transition-colors placeholder:text-white/40 focus:border-[#B5D36A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B5D36A]"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="presto-password"
                  className="font-wrapped-sans mb-1.5 block text-xs font-semibold text-white/75"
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
                    className="w-full rounded-xl border border-white/15 bg-[#1E1E1F] px-4 py-3 pr-14 text-sm text-white transition-colors placeholder:text-white/40 focus:border-[#B5D36A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B5D36A]"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    id="toggle-password-visibility"
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="font-wrapped-mono absolute right-3.5 text-xs font-semibold text-[#B5D36A] transition-colors hover:text-[#C7E37D]"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <button
                  id="login-info-btn"
                  type="button"
                  onClick={() => setInfoOpen(true)}
                  className="font-wrapped-mono mt-2 inline-flex items-center gap-1.5 text-xs text-[#B5D36A] underline underline-offset-4 transition-colors hover:text-[#C7E37D]"
                >
                  About your login info
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <button
                id="sync-submit-btn"
                type="submit"
                data-cuelume-tap
                disabled={!email.trim() || !password}
                className="font-display presto-lime-glow flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#B5D36A] py-3.5 text-base font-black tracking-tight text-[#141415] transition-colors hover:bg-[#C7E37D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Tap In &amp; Unwrap {yearLabel}</span>
                <span aria-hidden="true">→</span>
              </button>

              <button
                id="load-demo-btn"
                type="button"
                data-cuelume-tap
                onClick={onStartDemo}
                className="font-display flex w-full cursor-pointer items-center justify-center py-2.5 text-sm font-bold text-white/75 transition-colors hover:text-[#B5D36A]"
              >
                Or preview with sample {yearLabel} trips
              </button>
            </div>
          </form>
        </main>

        {infoOpen ? (
          <div
            id="login-info-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="login-info-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setInfoOpen(false);
            }}
          >
            <div className="w-full max-w-[340px] space-y-4 rounded-2xl border border-white/15 bg-[#1E1E1F] p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="login-info-title"
                  className="font-display text-xl leading-tight font-black text-white"
                >
                  About your login info
                </h2>
                <button
                  id="login-info-close-x"
                  type="button"
                  onClick={() => setInfoOpen(false)}
                  aria-label="Close"
                  className="font-wrapped-mono px-1 text-lg leading-none text-white/60 transition-colors hover:text-white"
                >
                  ×
                </button>
              </div>

              <div className="space-y-3 text-sm leading-relaxed text-white/80">
                <p>
                  Your email and password are sent once over HTTPS in memory to
                  pull your PRESTO tap history and are{' '}
                  <strong className="text-white">
                    never saved, logged, or stored
                  </strong>{' '}
                  on any server.
                </p>
                <p>
                  No long-lived refresh tokens are requested, and your trip
                  history stays locally in your browser.
                </p>
                <p className="font-medium text-[#B5D36A]">
                  Still, it’s always smart to be cautious with third-party tools.
                  If you’d rather not sign in, you can use the sample{' '}
                  {yearLabel} trips preview instead.
                </p>
              </div>

              <div className="border-t border-white/10 pt-3">
                <button
                  id="custom-proxy-toggle"
                  type="button"
                  aria-expanded={showProxyField}
                  onClick={() => setShowProxyField((prev) => !prev)}
                  className="font-wrapped-mono inline-flex items-center gap-1.5 text-xs text-white/70 transition-colors hover:text-[#B5D36A]"
                >
                  <span>{showProxyField ? '▾' : '▸'}</span>
                  <span>Use custom proxy URL (advanced)</span>
                </button>

                {showProxyField ? (
                  <div className="mt-2.5 space-y-2">
                    <label
                      htmlFor="custom-proxy-input"
                      className="block text-[11px] font-semibold text-white/70"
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
                      className="font-wrapped-mono w-full rounded-lg border border-white/15 bg-[#141415] px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-[#B5D36A] focus:outline-none"
                      value={proxyInput}
                      onChange={(e) => setProxyInput(e.target.value)}
                      onBlur={handleSaveProxyFromModal}
                    />
                    <p className="text-[11px] leading-snug text-white/50">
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
                className="font-display w-full cursor-pointer rounded-xl bg-[#B5D36A] py-3 text-sm font-black tracking-tight text-[#141415] transition-colors hover:bg-[#C7E37D]"
              >
                Got it
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
