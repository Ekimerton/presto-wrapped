import { beforeEach, describe, expect, it } from 'vitest';
import {
  STORAGE_KEY,
  clearStoredDataset,
  exportEventsToCsv,
  loadStoredDataset,
  mergeDatasets,
  saveStoredDataset,
} from './storage.ts';
import type { PrestoEvent, SyncResponse } from './types.ts';

function setupMockWindowStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, val);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  (globalThis as unknown as { window: { localStorage: typeof mockLocalStorage } }).window = {
    localStorage: mockLocalStorage,
  };
  return store;
}

describe('storage & export helpers', () => {
  beforeEach(() => {
    setupMockWindowStorage();
  });

  it('saves, loads, and clears stored dataset in localStorage', () => {
    expect(loadStoredDataset()).toBeNull();

    const dataset = {
      cards: [
        {
          dpan: 'dpan-1',
          fpan: '31240100001111004',
          visibleCardNumber: '312401 0000 1111 004',
          nickname: 'Commuter',
          status: 'ACTIVE',
          mediaType: 'CRDNC',
          balanceCents: 1500,
        },
      ],
      events: [],
      syncedAt: '2026-12-03T12:00:00Z',
      isDemo: false,
    };

    saveStoredDataset(dataset);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeTruthy();
    expect(loadStoredDataset()).toEqual(dataset);

    clearStoredDataset();
    expect(loadStoredDataset()).toBeNull();
  });

  it('deduplicates repeated events across syncs and replaces demo data with real syncs', () => {
    const evOlder: PrestoEvent = {
      id: 'dpan-1|2026-12-01T08:00:00Z|0',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T08:00:00Z',
      discriminator: 'Usage',
      type: 'Fare Payment',
      category: 'ride',
      agency: 'Toronto Transit Commission',
      location: 'SPADINA STATION',
      amountCents: 330,
      balanceCents: 2000,
    };

    const evNewer: PrestoEvent = {
      id: 'dpan-1|2026-12-02T09:00:00Z|0',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-02T09:00:00Z',
      discriminator: 'Usage',
      type: 'Fare Payment',
      category: 'ride',
      agency: 'Toronto Transit Commission',
      location: 'UNION STATION',
      amountCents: 330,
      balanceCents: 1670,
    };

    const demoDataset = mergeDatasets(
      null,
      {
        cards: [
          {
            dpan: 'demo-card',
            fpan: 'demo-card',
            visibleCardNumber: '312401 9999 9999 001',
            nickname: 'Demo',
            status: 'ACTIVE',
            mediaType: 'CRDNC',
            balanceCents: 1000,
          },
        ],
        events: [evOlder],
        syncedAt: '2026-12-01T10:00:00Z',
      },
      true,
    );

    const realSync1: SyncResponse = {
      cards: [
        {
          dpan: 'dpan-1',
          fpan: '31240100001111004',
          visibleCardNumber: '312401 0000 1111 004',
          nickname: null,
          status: 'ACTIVE',
          mediaType: 'CRDNC',
          balanceCents: 2000,
        },
      ],
      events: [evOlder],
      syncedAt: '2026-12-01T12:00:00Z',
    };

    // Merging a real sync over demo data should drop the demo card
    const afterFirstReal = mergeDatasets(demoDataset, realSync1, false);
    expect(afterFirstReal.isDemo).toBe(false);
    expect(afterFirstReal.cards.map((c) => c.dpan)).toEqual(['dpan-1']);

    // Second real sync overlaps evOlder (with a different generated id) and adds evNewer
    const realSync2: SyncResponse = {
      cards: [
        {
          dpan: 'dpan-1',
          fpan: '31240100001111004',
          visibleCardNumber: '312401 0000 1111 004',
          nickname: null,
          status: 'ACTIVE',
          mediaType: 'CRDNC',
          balanceCents: 1670,
        },
      ],
      events: [
        { ...evOlder, id: 'different-index-id' },
        evNewer,
      ],
      syncedAt: '2026-12-02T12:00:00Z',
    };

    const merged = mergeDatasets(afterFirstReal, realSync2, false);
    expect(merged.events).toHaveLength(2);
    expect(merged.events[0].location).toBe('UNION STATION');
    expect(merged.events[1].location).toBe('SPADINA STATION');
    expect(merged.cards[0].balanceCents).toBe(1670);
  });

  it('escapes commas, quotes, and newlines in CSV export per RFC 4180', () => {
    const events: PrestoEvent[] = [
      {
        id: '1',
        cardId: 'dpan-1',
        cardNumber: '312401 0000 1111 004',
        time: '2026-12-02T09:00:00Z',
        discriminator: 'Usage',
        type: 'Fare, "Special"\nTap',
        category: 'ride',
        agency: 'Toronto Transit Commission',
        location: 'Queen St, West',
        tapOnLocation: 'Queen St, West',
        tapOffLocation: 'Union Station',
        route: '501 QUEEN',
        amountCents: 330,
        balanceCents: 1670,
      },
    ];

    const csv = exportEventsToCsv(events);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'Time,Card Number,Agency,Location,Tap On,Tap Off,Route,Category,Type,Amount (CAD),Balance (CAD)',
    );
    expect(csv).toContain('"Queen St, West","Queen St, West",Union Station,501 QUEEN');
    expect(csv).toContain('"Fare, ""Special""\nTap"');
    expect(csv).toContain('3.30,16.70');
  });

  it('upgrades existing generic events in-place without duplicating them when re-sync adds tap locations', () => {
    const initialSync: SyncResponse = {
      cards: [
        {
          dpan: 'dpan-1',
          fpan: '31240100001111004',
          visibleCardNumber: '312401 0000 1111 004',
          nickname: null,
          status: 'ACTIVE',
          mediaType: 'CRDNC',
          balanceCents: 2000,
        },
      ],
      events: [
        {
          id: 'dpan-1|2026-12-03T14:20:00Z|0',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T14:20:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride',
          agency: 'PRESTO',
          location: 'PRESTO',
          amountCents: 625,
          balanceCents: 2000,
        },
      ],
      syncedAt: '2026-12-03T15:00:00Z',
      meta: { pagesFetched: 1, hasMore: false },
    };

    const firstStored = mergeDatasets(null, initialSync, false);
    saveStoredDataset(firstStored);
    expect(loadStoredDataset()?.meta).toEqual({ pagesFetched: 1, hasMore: false });

    const enrichedSync: SyncResponse = {
      cards: initialSync.cards,
      events: [
        {
          id: 'dpan-1|2026-12-03T14:20:00Z|9',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T14:20:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride',
          agency: 'GO Transit',
          location: 'UNION STATION RAIL → PORT CREDIT GO',
          tapOnLocation: 'UNION STATION RAIL',
          tapOffLocation: 'PORT CREDIT GO',
          tapPhase: 'trip',
          route: 'Lakeshore West',
          amountCents: 625,
          balanceCents: 2000,
        },
      ],
      syncedAt: '2026-12-04T08:00:00Z',
      meta: { pagesFetched: 3, hasMore: true },
    };

    const merged = mergeDatasets(firstStored, enrichedSync, false);
    expect(merged.events).toHaveLength(1);
    expect(merged.events[0].agency).toBe('GO Transit');
    expect(merged.events[0].location).toBe('UNION STATION RAIL → PORT CREDIT GO');
    expect(merged.events[0].tapOnLocation).toBe('UNION STATION RAIL');
    expect(merged.events[0].tapOffLocation).toBe('PORT CREDIT GO');
    expect(merged.events[0].tapPhase).toBe('trip');
    expect(merged.events[0].route).toBe('Lakeshore West');
    expect(merged.meta).toEqual({ pagesFetched: 3, hasMore: true });
  });

  it('upgrades legacy stored $0.00 ride events to transfer on load while preserving tap-off, pass, load, and paid rides', () => {
    const legacyDataset = {
      cards: [
        {
          dpan: 'dpan-1',
          fpan: '31240100001111004',
          visibleCardNumber: '312401 0000 1111 004',
          nickname: null,
          status: 'ACTIVE',
          mediaType: 'CRDNC',
          balanceCents: 2000,
        },
      ],
      events: [
        {
          id: 'zero-ride',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T15:06:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride' as const,
          agency: 'Toronto Transit Commission',
          location: 'ST GEORGE STATION',
          tapPhase: 'tap-on' as const,
          amountCents: 0,
          balanceCents: 2000,
        },
        {
          id: 'zero-tap-off',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T14:45:00Z',
          discriminator: 'Usage',
          type: 'Tap Off',
          category: 'ride' as const,
          agency: 'GO Transit',
          location: 'PORT CREDIT GO',
          tapPhase: 'tap-off' as const,
          amountCents: 0,
          balanceCents: 2000,
        },
        {
          id: 'zero-pass',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T12:00:00Z',
          discriminator: 'Usage',
          type: 'Pass Usage',
          category: 'ride' as const,
          agency: 'Toronto Transit Commission',
          location: 'UNION STATION',
          tapPhase: 'tap-on' as const,
          amountCents: 0,
          balanceCents: 2000,
        },
        {
          id: 'zero-load',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T10:00:00Z',
          discriminator: 'Load',
          type: 'Card Load',
          category: 'load' as const,
          agency: 'PRESTO System',
          location: 'PRESTO Load',
          amountCents: 0,
          balanceCents: 2000,
        },
        {
          id: 'paid-ride',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T09:00:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride' as const,
          agency: 'Toronto Transit Commission',
          location: 'TMU STATION',
          tapPhase: 'tap-on' as const,
          amountCents: 330,
          balanceCents: 2000,
        },
      ],
      syncedAt: '2026-12-03T16:00:00Z',
      isDemo: false,
    };

    saveStoredDataset(legacyDataset);
    const loaded = loadStoredDataset();
    expect(loaded?.events.map((e) => [e.id, e.category])).toEqual([
      ['zero-ride', 'transfer'],
      ['zero-tap-off', 'ride'],
      ['zero-pass', 'ride'],
      ['zero-load', 'load'],
      ['paid-ride', 'ride'],
    ]);
  });

  it('upgrades existing generic and synthetic Stop #<id> events to station names on re-sync', () => {
    const initialSync: SyncResponse = {
      cards: [
        {
          dpan: 'dpan-1',
          fpan: '31240100001111004',
          visibleCardNumber: '312401 0000 1111 004',
          nickname: null,
          status: 'ACTIVE',
          mediaType: 'CRDNC',
          balanceCents: 2000,
        },
      ],
      events: [
        {
          id: 'ev-generic',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T14:20:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride',
          agency: 'Toronto Transit Commission',
          location: 'Toronto Transit Commission',
          amountCents: 330,
          balanceCents: 2000,
        },
        {
          id: 'ev-stop-id',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T15:20:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride',
          agency: 'Toronto Transit Commission',
          location: 'Stop #18511 (Toronto Transit Commission)',
          amountCents: 330,
          balanceCents: 1670,
        },
      ],
      syncedAt: '2026-12-03T16:00:00Z',
    };

    const existing = mergeDatasets(null, initialSync, false);

    const upgradedSync: SyncResponse = {
      cards: initialSync.cards,
      events: [
        {
          id: 'ev-generic-new',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T14:20:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride',
          agency: 'Toronto Transit Commission',
          location: 'DUNDAS STATION',
          tapOnLocation: 'DUNDAS STATION',
          tapPhase: 'tap-on',
          amountCents: 330,
          balanceCents: 2000,
        },
        {
          id: 'ev-stop-id-new',
          cardId: 'dpan-1',
          cardNumber: '312401 0000 1111 004',
          time: '2026-12-03T15:20:00Z',
          discriminator: 'Usage',
          type: 'Fare Payment',
          category: 'ride',
          agency: 'Toronto Transit Commission',
          location: 'DUNDAS STATION',
          tapOnLocation: 'DUNDAS STATION',
          tapPhase: 'tap-on',
          amountCents: 330,
          balanceCents: 1670,
        },
      ],
      syncedAt: '2026-12-04T10:00:00Z',
    };

    const merged = mergeDatasets(existing, upgradedSync, false);
    expect(merged.events).toHaveLength(2);
    expect(merged.events[0].location).toBe('DUNDAS STATION');
    expect(merged.events[0].tapOnLocation).toBe('DUNDAS STATION');
    expect(merged.events[1].location).toBe('DUNDAS STATION');
    expect(merged.events[1].tapOnLocation).toBe('DUNDAS STATION');
  });

  it('collapses legacy numeric type (14/16) duplicates regardless of order and preserves resolved names on loadStoredDataset and mergeDatasets', () => {
    const legacyTransfer: PrestoEvent = {
      id: 'legacy-16',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T08:15:00Z',
      discriminator: 'Usage',
      type: '16',
      category: 'ride',
      agency: 'York Region Transit',
      location: 'York Region Transit',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '17254' },
      amountCents: 0,
      balanceCents: 2000,
    };
    const resolvedTransfer: PrestoEvent = {
      id: 'resolved-16',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T08:15:00Z',
      discriminator: 'Usage',
      type: 'Transfer',
      category: 'transfer',
      agency: 'York Region Transit',
      location: 'FINCH GO BUS TERMINAL PLATFORM 12',
      tapOnLocation: 'FINCH GO BUS TERMINAL PLATFORM 12',
      tapPhase: 'tap-on',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '17254' },
      amountCents: 0,
      balanceCents: 2000,
    };

    const legacyFare: PrestoEvent = {
      id: 'legacy-14',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T17:30:00Z',
      discriminator: 'Usage',
      type: '14',
      category: 'ride',
      agency: 'York Region Transit',
      location: 'Stop #18511 (York Region Transit)',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
      amountCents: 388,
      balanceCents: 1612,
    };
    const resolvedFare: PrestoEvent = {
      id: 'resolved-14',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T17:30:00Z',
      discriminator: 'Usage',
      type: 'Fare Payment',
      category: 'ride',
      agency: 'York Region Transit',
      location: 'ESNA PARK DR STOP # 1319',
      tapOnLocation: 'ESNA PARK DR STOP # 1319',
      tapPhase: 'tap-on',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
      amountCents: 388,
      balanceCents: 1612,
    };

    const card = {
      dpan: 'dpan-1',
      fpan: '31240100001111004',
      visibleCardNumber: '312401 0000 1111 004',
      nickname: null,
      status: 'ACTIVE',
      mediaType: 'CRDNC',
      balanceCents: 1612,
    };

    // Put resolved copy BEFORE legacy numeric copy to verify richness scoring picks resolved copy either way
    saveStoredDataset({
      cards: [card],
      events: [resolvedFare, legacyFare, resolvedTransfer, legacyTransfer],
      syncedAt: '2026-12-02T10:00:00Z',
      isDemo: false,
    });

    const healed = loadStoredDataset();
    expect(healed?.events).toHaveLength(2);
    expect(healed?.events[0].location).toBe('ESNA PARK DR STOP # 1319');
    expect(healed?.events[0].type).toBe('Fare Payment');
    expect(healed?.events[1].location).toBe('FINCH GO BUS TERMINAL PLATFORM 12');
    expect(healed?.events[1].type).toBe('Transfer');
    expect(healed?.events[1].category).toBe('transfer');

    // Verify mergeDatasets also collapses legacy numeric cached event against incoming named event
    const merged = mergeDatasets(
      {
        cards: [card],
        events: [legacyTransfer, legacyFare],
        syncedAt: '2026-12-01T20:00:00Z',
        isDemo: false,
      },
      {
        cards: [card],
        events: [resolvedTransfer, resolvedFare],
        syncedAt: '2026-12-02T12:00:00Z',
      },
      false,
    );
    expect(merged.events).toHaveLength(2);
    expect(merged.events[0].location).toBe('ESNA PARK DR STOP # 1319');
    expect(merged.events[1].location).toBe('FINCH GO BUS TERMINAL PLATFORM 12');
  });

  it('merges same-card/time/balance twins when amountCents differed between tripPrice and deductedFare', () => {
    const preMigrationEvent: PrestoEvent = {
      id: 'pre-mig',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T18:00:00Z',
      discriminator: 'Usage',
      type: '14',
      category: 'ride',
      agency: 'York Region Transit',
      location: 'York Region Transit',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
      amountCents: 55,
      balanceCents: 1557,
    };
    const postMigrationEvent: PrestoEvent = {
      id: 'post-mig',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T18:00:00Z',
      discriminator: 'Usage',
      type: 'Fare Payment',
      category: 'transfer',
      agency: 'York Region Transit',
      location: 'ESNA PARK DR STOP # 1319',
      tapOnLocation: 'ESNA PARK DR STOP # 1319',
      tapPhase: 'tap-on',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
      amountCents: 0,
      balanceCents: 1557,
    };

    const card = {
      dpan: 'dpan-1',
      fpan: '31240100001111004',
      visibleCardNumber: '312401 0000 1111 004',
      nickname: null,
      status: 'ACTIVE',
      mediaType: 'CRDNC',
      balanceCents: 1557,
    };

    saveStoredDataset({
      cards: [card],
      events: [preMigrationEvent, postMigrationEvent],
      syncedAt: '2026-12-02T12:00:00Z',
      isDemo: false,
    });

    const loaded = loadStoredDataset();
    expect(loaded?.events).toHaveLength(1);
    expect(loaded?.events[0].location).toBe('ESNA PARK DR STOP # 1319');
    expect(loaded?.events[0].amountCents).toBe(0);
    expect(loaded?.events[0].category).toBe('transfer');
    expect(loaded?.events[0].type).toBe('Fare Payment');
  });

  it('backfills unresolved Stop #<id> events from learned (agency, locationId) mappings in loadStoredDataset and mergeDatasets', () => {
    const oldUnresolved: PrestoEvent = {
      id: 'old-2024',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2024-06-15T09:00:00Z',
      discriminator: 'Usage',
      type: 'Fare Payment',
      category: 'ride',
      agency: 'York Region Transit',
      location: 'Stop #18511 (York Region Transit)',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
      amountCents: 388,
      balanceCents: 3000,
    };
    const newerResolved: PrestoEvent = {
      id: 'new-2026',
      cardId: 'dpan-1',
      cardNumber: '312401 0000 1111 004',
      time: '2026-12-01T09:00:00Z',
      discriminator: 'Usage',
      type: 'Fare Payment',
      category: 'ride',
      agency: 'York Region Transit',
      location: 'ESNA PARK DR STOP # 1319',
      tapOnLocation: 'ESNA PARK DR STOP # 1319',
      tapPhase: 'tap-on',
      rawDetails: { 'deviceInfo.deviceTopology.locationId': '18511' },
      amountCents: 388,
      balanceCents: 1612,
    };

    const card = {
      dpan: 'dpan-1',
      fpan: '31240100001111004',
      visibleCardNumber: '312401 0000 1111 004',
      nickname: null,
      status: 'ACTIVE',
      mediaType: 'CRDNC',
      balanceCents: 1612,
    };

    saveStoredDataset({
      cards: [card],
      events: [oldUnresolved, newerResolved],
      syncedAt: '2026-12-02T12:00:00Z',
      isDemo: false,
    });

    const loaded = loadStoredDataset();
    expect(loaded?.events).toHaveLength(2);
    expect(loaded?.events[1].location).toBe('ESNA PARK DR STOP # 1319');
    expect(loaded?.events[1].tapOnLocation).toBe('ESNA PARK DR STOP # 1319');

    const merged = mergeDatasets(
      {
        cards: [card],
        events: [oldUnresolved],
        syncedAt: '2024-06-15T12:00:00Z',
        isDemo: false,
      },
      {
        cards: [card],
        events: [newerResolved],
        syncedAt: '2026-12-02T12:00:00Z',
      },
      false,
    );
    expect(merged.events).toHaveLength(2);
    expect(merged.events[1].location).toBe('ESNA PARK DR STOP # 1319');
  });
});
