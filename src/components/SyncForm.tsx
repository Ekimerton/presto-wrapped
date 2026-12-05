import { useState, type FormEvent } from 'react';
import { SyncClientError, syncPresto } from '../apiClient.ts';
import type { SyncResponse } from '../types.ts';

interface SyncFormProps {
  proxyBaseUrl: string;
  onProxyBaseUrlChange: (nextUrl: string) => void;
  onSyncSuccess: (data: SyncResponse) => void;
  onLoadDemo?: () => void;
  submitLabel?: string;
}

export function SyncForm({
  proxyBaseUrl,
  onProxyBaseUrlChange,
  onSyncSuccess,
  onLoadDemo,
  submitLabel = 'Fetch PRESTO History',
}: SyncFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showProxyField, setShowProxyField] = useState(Boolean(proxyBaseUrl));
  const [proxyInput, setProxyInput] = useState(proxyBaseUrl);
  const [pending, setPending] = useState(false);
  const [progressMessage, setProgressMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setErrorMessage(null);
    setProgressMessage('Signing in to PRESTO…');
    setPending(true);

    try {
      const cleanedProxy = proxyInput.trim();
      onProxyBaseUrlChange(cleanedProxy);

      const result = await syncPresto({
        email,
        password,
        proxyBaseUrl: cleanedProxy,
        onProgress: (ev) => setProgressMessage(ev.message),
      });

      // Immediately clear credentials from component memory after pulling data.
      setPassword('');
      onSyncSuccess(result);
    } catch (err) {
      if (err instanceof SyncClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not sync your PRESTO card. Please try again.');
      }
    } finally {
      setPending(false);
      setProgressMessage(null);
    }
  }

  return (
    <div>
      <ul className="trust-list" aria-label="Zero-retention privacy guarantees">
        <li className="trust-item">
          <span className="trust-icon" aria-hidden="true">
            ✓
          </span>
          <span>
            <strong>Zero password storage:</strong> sent once over HTTPS in RAM
            and discarded right after fetching your trips.
          </span>
        </li>
        <li className="trust-item">
          <span className="trust-icon" aria-hidden="true">
            ✓
          </span>
          <span>
            <strong>No refresh tokens:</strong> omits{' '}
            <code className="mono">offline_access</code>, so no long-lived token
            is ever created.
          </span>
        </li>
        <li className="trust-item">
          <span className="trust-icon" aria-hidden="true">
            ✓
          </span>
          <span>
            <strong>Stored on your phone:</strong> trip history stays in local
            browser storage — never in a server database.
          </span>
        </li>
      </ul>

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {errorMessage ? (
          <div className="alert alert-error" role="alert" id="sync-error-alert">
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="field-group">
          <label className="field-label" htmlFor="presto-email">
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
            className="input-control"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="presto-password">
            PRESTO Password
          </label>
          <div className="input-wrap">
            <input
              id="presto-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••••••"
              className="input-control has-trailing"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              id="toggle-password-visibility"
              type="button"
              className="input-trailing-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <p className="field-hint">
            Requires a registered PRESTO account (unregistered cards don&apos;t
            expose full trip history).
          </p>
        </div>

        <button
          id="custom-proxy-toggle"
          type="button"
          className="disclosure-btn"
          aria-expanded={showProxyField}
          onClick={() => setShowProxyField((prev) => !prev)}
        >
          <span>{showProxyField ? '▾' : '▸'}</span>
          <span>Use custom proxy URL (optional)</span>
        </button>

        {showProxyField ? (
          <div className="field-group">
            <label className="field-label" htmlFor="custom-proxy-input">
              Self-Hosted Cloudflare Proxy URL
            </label>
            <input
              id="custom-proxy-input"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://presto-wrapped.pages.dev"
              className="input-control mono"
              value={proxyInput}
              onChange={(e) => setProxyInput(e.target.value)}
            />
            <p className="field-hint">
              Leave blank to use this site&apos;s stateless{' '}
              <span className="mono">/api/sync</span> endpoint.
            </p>
          </div>
        ) : null}

        <button
          id="sync-submit-btn"
          type="submit"
          className="btn btn-primary btn-block"
          disabled={pending || !email.trim() || !password}
        >
          {pending ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <span>{progressMessage || 'Pulling full PRESTO history…'}</span>
            </>
          ) : (
            submitLabel
          )}
        </button>
      </form>

      {onLoadDemo ? (
        <>
          <div className="connect-divider">or preview first</div>
          <button
            id="load-demo-btn"
            type="button"
            className="btn btn-secondary btn-block"
            onClick={onLoadDemo}
          >
            Try sample TTC trips
          </button>
        </>
      ) : null}
    </div>
  );
}
