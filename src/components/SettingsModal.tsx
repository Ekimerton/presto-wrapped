import { useState } from 'react';
import {
  SyncClientError,
  checkProxyHealth,
  normalizeProxyBaseUrl,
} from '../apiClient.ts';
import { exportDatasetToJson, exportEventsToCsv } from '../storage.ts';
import type { PrestoEvent, StoredDataset } from '../types.ts';

interface SettingsModalProps {
  open: boolean;
  dataset: StoredDataset | null;
  filteredEvents: PrestoEvent[];
  proxyBaseUrl: string;
  onSaveProxyBaseUrl: (nextUrl: string) => void;
  onClearLocalData: () => void;
  onClose: () => void;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function SettingsModal({
  open,
  dataset,
  filteredEvents,
  proxyBaseUrl,
  onSaveProxyBaseUrl,
  onClearLocalData,
  onClose,
}: SettingsModalProps) {
  const [proxyInput, setProxyInput] = useState(proxyBaseUrl);
  const [testState, setTestState] = useState<{
    type: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ type: 'idle', message: '' });

  if (!open) return null;

  async function handleTestProxy() {
    setTestState({ type: 'testing', message: 'Testing endpoint…' });
    try {
      const normalized = normalizeProxyBaseUrl(proxyInput);
      onSaveProxyBaseUrl(normalized);
      const health = await checkProxyHealth(normalized);
      setTestState({
        type: 'ok',
        message: `Connected (${health.mode}, storage: ${health.storage}, provider: ${health.provider})`,
      });
    } catch (err) {
      const msg =
        err instanceof SyncClientError
          ? err.message
          : 'Health check failed.';
      setTestState({ type: 'error', message: msg });
    }
  }

  function handleSaveProxy() {
    try {
      const normalized = normalizeProxyBaseUrl(proxyInput);
      onSaveProxyBaseUrl(normalized);
      setProxyInput(normalized);
      setTestState({
        type: 'ok',
        message: normalized
          ? `Saved custom proxy (${normalized}).`
          : 'Reset to default same-origin proxy.',
      });
    } catch (err) {
      setTestState({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Invalid custom proxy URL.',
      });
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        <div className="modal-header">
          <h2 className="modal-title" id="settings-modal-title">
            Settings &amp; Privacy
          </h2>
          <button
            id="close-settings-btn"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close settings"
          >
            Done
          </button>
        </div>

        <section className="settings-section">
          <h3 className="settings-title">Self-Hosted Proxy URL</h3>
          <p className="settings-desc">
            Leave blank to use this site&apos;s built-in stateless{' '}
            <span className="mono">/api/sync</span> endpoint, or point PRESTO
            Wrapped to your own Cloudflare Pages/Workers deployment.
          </p>
          <input
            id="settings-proxy-input"
            type="url"
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            className="input-control mono"
            placeholder="https://presto-wrapped.pages.dev"
            value={proxyInput}
            onChange={(e) => setProxyInput(e.target.value)}
          />
          <div className="btn-row">
            <button
              id="test-proxy-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleTestProxy}
              disabled={testState.type === 'testing'}
            >
              {testState.type === 'testing' ? 'Testing…' : 'Test Connection'}
            </button>
            <button
              id="save-proxy-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleSaveProxy}
            >
              Save URL
            </button>
          </div>
          {testState.type === 'ok' ? (
            <div className="alert alert-success" role="status" id="proxy-test-status">
              {testState.message}
            </div>
          ) : null}
          {testState.type === 'error' ? (
            <div className="alert alert-error" role="alert" id="proxy-test-status">
              {testState.message}
            </div>
          ) : null}
        </section>

        <section className="settings-section">
          <h3 className="settings-title">Export Local History</h3>
          <p className="settings-desc">
            {dataset
              ? `Currently holding ${dataset.events.length} total events (${filteredEvents.length} shown) in browser localStorage.`
              : 'Connect a PRESTO card or load sample trips to export CSV/JSON.'}
          </p>
          <div className="btn-row">
            <button
              id="export-csv-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!dataset || filteredEvents.length === 0}
              onClick={() => {
                const csv = exportEventsToCsv(filteredEvents);
                triggerDownload(
                  `presto-history-${new Date().toISOString().slice(0, 10)}.csv`,
                  csv,
                  'text/csv;charset=utf-8;',
                );
              }}
            >
              Download CSV
            </button>
            <button
              id="export-json-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!dataset}
              onClick={() => {
                if (!dataset) return;
                triggerDownload(
                  `presto-history-${new Date().toISOString().slice(0, 10)}.json`,
                  exportDatasetToJson(dataset),
                  'application/json;charset=utf-8;',
                );
              }}
            >
              Download JSON
            </button>
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-title">Zero-Retention Architecture</h3>
          <p className="settings-desc">
            Your email and password are sent once over HTTPS, kept strictly in
            memory during the PRESTO B2C handshake, and never saved or logged.
            Responses set <span className="mono">Cache-Control: no-store</span>{' '}
            and omit <span className="mono">offline_access</span> so no refresh
            token is ever issued.
          </p>
          {dataset ? (
            <div className="btn-row">
              <button
                id="erase-local-data-btn"
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  onClearLocalData();
                  onClose();
                }}
              >
                Erase Local Data
              </button>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
