export type EventCategory = 'ride' | 'transfer' | 'load' | 'other';

export type TapPhase = 'tap-on' | 'tap-off' | 'trip';

export type DateWindow = '30d' | '90d' | 'all';

export interface PrestoCard {
  dpan: string;
  fpan: string;
  visibleCardNumber: string;
  nickname: string | null;
  status: string;
  mediaType: string;
  balanceCents: number | null;
}

export interface PrestoEvent {
  id: string;
  cardId: string;
  cardNumber: string;
  time: string;
  discriminator: string;
  type: string;
  category: EventCategory;
  agency: string;
  location: string;
  tapOnLocation?: string | null;
  tapOffLocation?: string | null;
  tapPhase?: TapPhase | null;
  route?: string | null;
  rawDetails?: Record<string, string>;
  amountCents: number | null;
  balanceCents: number | null;
}

export interface SyncMeta {
  pagesFetched: number;
  hasMore: boolean;
  warnings?: string[];
  locationDiagnostics?: string[];
}

export interface SyncProgressEvent {
  stage: 'auth' | 'cards' | 'pages' | 'backfill' | 'enrich';
  message: string;
  eventsLoaded?: number;
  pagesFetched?: number;
}

export interface SyncResponse {
  cards: PrestoCard[];
  events: PrestoEvent[];
  syncedAt: string;
  meta?: SyncMeta;
}

export interface StoredDataset extends SyncResponse {
  isDemo: boolean;
}

export interface ApiErrorPayload {
  code?: string;
  error?: string;
}

export interface HealthResponse {
  ok: boolean;
  mode: string;
  storage: string;
  provider: string;
}
