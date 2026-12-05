import type { DateWindow, EventCategory } from '../types.ts';

export type CategoryFilter = 'all' | EventCategory;

interface FilterBarProps {
  category: CategoryFilter;
  onCategoryChange: (next: CategoryFilter) => void;
  dateWindow: DateWindow;
  onDateWindowChange: (next: DateWindow) => void;
  query: string;
  onQueryChange: (next: string) => void;
}

const CATEGORY_OPTIONS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ride', label: 'Rides' },
  { id: 'transfer', label: 'Transfers' },
  { id: 'load', label: 'Loads' },
];

const WINDOW_OPTIONS: Array<{ id: DateWindow; label: string }> = [
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: 'all', label: 'All' },
];

export function FilterBar({
  category,
  onCategoryChange,
  dateWindow,
  onDateWindowChange,
  query,
  onQueryChange,
}: FilterBarProps) {
  return (
    <section className="filter-bar" aria-label="Filter trip history">
      <div className="filter-row">
        <div className="chip-scroll" role="group" aria-label="Transaction category">
          {CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              id={`cat-filter-${opt.id}`}
              type="button"
              className="filter-pill"
              aria-pressed={category === opt.id}
              onClick={() => onCategoryChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="range-group" role="group" aria-label="Date range">
          {WINDOW_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              id={`range-filter-${opt.id}`}
              type="button"
              className="range-pill"
              aria-pressed={dateWindow === opt.id}
              onClick={() => onDateWindowChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="search-wrap">
        <label htmlFor="history-search-input" className="sr-only">
          Search stations, routes, or transit agencies
        </label>
        <svg
          className="search-icon"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          id="history-search-input"
          type="search"
          className="search-input"
          placeholder="Search station, route, or agency (e.g. Union, TTC, GO)…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
        {query ? (
          <button
            id="clear-search-btn"
            type="button"
            className="search-clear"
            onClick={() => onQueryChange('')}
            aria-label="Clear search"
          >
            Clear
          </button>
        ) : null}
      </div>
    </section>
  );
}
