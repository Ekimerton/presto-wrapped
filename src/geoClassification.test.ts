import { describe, expect, it } from 'vitest';
import {
  classifyEventZones,
  classifyStopZone,
  detectCampusHub,
} from './geoClassification.ts';
import type { PrestoEvent } from './types.ts';

function makeEvent(
  overrides: Partial<PrestoEvent> & { id: string },
): PrestoEvent {
  return {
    cardId: 'card-1',
    cardNumber: '312401 0000 1234 004',
    time: '2026-06-15T13:00:00.000Z',
    discriminator: 'Usage',
    type: 'Fare Payment',
    category: 'ride',
    agency: 'Toronto Transit Commission',
    location: 'UNION STATION',
    amountCents: 330,
    balanceCents: 2000,
    ...overrides,
  };
}

describe('geoClassification', () => {
  it('classifies TTC subway stations across downtown and outer boroughs', () => {
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'UNION STATION',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'ST GEORGE STATION - NORTH ENTRANCE',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'EGLINTON STATION',
      }),
    ).toBe('midtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'DUFFERIN STATION',
      }),
    ).toBe('west-end');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'PAPE STATION',
      }),
    ).toBe('east-end');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'KIPLING STATION BAY 4',
      }),
    ).toBe('etobicoke');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'FINCH STATION',
      }),
    ).toBe('north-york');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'KENNEDY STATION',
      }),
    ).toBe('scarborough');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'VAUGHAN METROPOLITAN CENTRE',
      }),
    ).toBe('york-region');
  });

  it('classifies TTC bus and streetcar stops accurately across cross-zone corridors using GTFS coordinates', () => {
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'DUFFERIN ST AT QUEEN ST W',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'DUFFERIN ST AT FINCH AVE W',
      }),
    ).toBe('north-york');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'QUEEN ST W AT SPADINA AVE',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'QUEEN ST E AT WOODBINE AVE',
      }),
    ).toBe('east-end');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'BLOOR ST W AT YONGE ST',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'BLOOR ST W AT KIPLING AVE',
      }),
    ).toBe('etobicoke');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'MEADOWVALE RD AT SHEPPARD AVE E',
      }),
    ).toBe('scarborough');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: '504 KING - King St W at Spadina Ave',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'DISTILLERY LOOP',
      }),
    ).toBe('downtown');
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'HUMBER LOOP',
      }),
    ).toBe('etobicoke');
    // Falls back to TTC route zone when stop name is generic
    expect(
      classifyStopZone({
        agency: 'Toronto Transit Commission',
        stopText: 'Toronto Transit Commission',
        routeLabel: '86 SCARBOROUGH',
      }),
    ).toBe('scarborough');
  });

  it('classifies regional agencies, UP Express, GO stations, and paired trip events', () => {
    expect(classifyStopZone({ agency: 'MiWay', stopText: 'SQUARE ONE' })).toBe(
      'mississauga',
    );
    expect(
      classifyStopZone({
        agency: 'Brampton Transit',
        stopText: 'BRAMALEA TERMINAL',
      }),
    ).toBe('brampton');
    expect(
      classifyStopZone({
        agency: 'York Region Transit',
        stopText: 'RICHMOND HILL CENTRE',
      }),
    ).toBe('york-region');
    expect(
      classifyStopZone({
        agency: 'Durham Region Transit',
        stopText: 'OSHAWA CENTRE',
      }),
    ).toBe('durham');
    expect(
      classifyStopZone({
        agency: 'Oakville Transit',
        stopText: 'OAKVILLE GO',
      }),
    ).toBe('halton');
    expect(
      classifyStopZone({
        agency: 'Hamilton Street Railway',
        stopText: 'MACNAB TERMINAL',
      }),
    ).toBe('hamilton');
    expect(
      classifyStopZone({ agency: 'OC Transpo', stopText: 'RIDEAU STATION' }),
    ).toBe('ottawa');

    expect(
      classifyStopZone({
        agency: 'UP Express',
        stopText: 'PEARSON TERMINAL 1',
      }),
    ).toBe('mississauga');
    expect(
      classifyStopZone({ agency: 'UP Express', stopText: 'UNION STATION' }),
    ).toBe('downtown');
    expect(
      classifyStopZone({ agency: 'UP Express', stopText: 'BLOOR STATION' }),
    ).toBe('west-end');

    expect(
      classifyStopZone({ agency: 'GO Transit', stopText: 'UNION STATION RAIL' }),
    ).toBe('downtown');
    expect(
      classifyStopZone({ agency: 'GO Transit', stopText: 'UNIONVILLE GO' }),
    ).toBe('york-region');
    expect(
      classifyStopZone({ agency: 'GO Transit', stopText: 'PORT CREDIT GO' }),
    ).toBe('mississauga');
    expect(
      classifyStopZone({ agency: 'GO Transit', stopText: 'PICKERING GO' }),
    ).toBe('durham');

    const paired = classifyEventZones(
      makeEvent({
        id: 'go-paired',
        agency: 'GO Transit',
        location: 'PORT CREDIT GO → UNION STATION RAIL',
        tapOnLocation: 'PORT CREDIT GO',
        tapOffLocation: 'UNION STATION RAIL',
        tapPhase: 'trip',
      }),
    );
    expect(paired.onZone).toBe('mississauga');
    expect(paired.offZone).toBe('downtown');
    expect(paired.primaryZone).toBe('mississauga');
  });

  it('detects university and college campus hubs without false positives on generic downtown stations', () => {
    expect(detectCampusHub('ST GEORGE STATION')).toBe('U of T');
    expect(detectCampusHub('QUEENS PARK STATION')).toBe('U of T');
    expect(detectCampusHub('YORK UNIVERSITY STATION')).toBe('York University');
    expect(detectCampusHub('PIONEER VILLAGE STATION')).toBe('York University');
    expect(detectCampusHub('TMU STATION')).toBe('TMU');
    expect(detectCampusHub('HUMBER COLLEGE BLVD AT HIGHWAY 27')).toBe(
      'Humber College',
    );
    expect(detectCampusHub('KING STATION')).toBeNull();
    expect(detectCampusHub('DUNDAS STATION')).toBeNull();
  });
});
