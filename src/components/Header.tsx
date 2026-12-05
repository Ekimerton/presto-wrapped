interface HeaderProps {
  hasDataset: boolean;
  isDemo: boolean;
  onOpenSync: () => void;
  onOpenSettings: () => void;
}

export function Header({
  hasDataset,
  isDemo,
  onOpenSync,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="top-header">
      <div className="shell-inner top-header-inner">
        <div className="brand-group">
          <span className="brand-mark" aria-hidden="true">
            PW
          </span>
          <span className="brand-title">PRESTO Wrapped</span>
          {hasDataset && isDemo ? <span className="demo-tag">Sample</span> : null}
        </div>

        <div className="header-actions">
          {hasDataset ? (
            <button
              id="header-sync-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenSync}
            >
              Sync
            </button>
          ) : null}
          <button
            id="header-settings-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenSettings}
            aria-label="Settings and data export"
          >
            Settings
          </button>
        </div>
      </div>
    </header>
  );
}
