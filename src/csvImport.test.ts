import { describe, expect, it } from 'vitest';
import {
  CsvImportError,
  MAX_CSV_FILE_BYTES,
  parsePrestoCsvFiles,
  parsePrestoCsvText,
} from './csvImport.ts';
import { easternWallClockToIso } from './lib/easternTime.ts';
import { exportEventsToCsv } from './storage.ts';
import { computeWrappedSummary } from './wrappedStats.ts';

describe('parsePrestoCsvText', () => {
  it('parses a classic PRESTO Transaction History CSV with BOM, preamble card number, negative fares, GO tap-on/off + credit adjustment, transfers, loads, and footer total', () => {
    const csv = [
      '\uFEFF"PRESTO Card Activity Report"',
      '"PRESTO Card Number:","312401 8492 1104 004"',
      '"Date Range:","01/01/2026 - 12/10/2026"',
      '',
      'Date,Transit Agency,Location,Type,Service Class,Discount,Amount,Balance',
      '05/14/2026 08:12:05 AM,Toronto Transit Commission,UNION STATION,Fare Payment,Regular,,-$3.30,$26.70',
      '05/14/2026 08:31:40 AM,Toronto Transit Commission,29 DUFFERIN - DUFFERIN ST AT QUEEN ST W,Transfer,Regular,-$3.30,$0.00,$26.70',
      '05/14/2026 05:15:00 PM,GO Transit,UNION STATION RAIL,Tap On,Regular,,-$4.40,$22.30',
      '05/14/2026 05:48:12 PM,GO Transit,PORT CREDIT GO,Tap Off,Regular,,-$1.85,$20.45',
      '05/15/2026 08:02:00 AM,GO Transit,UNION STATION RAIL,Tap On,Regular,,-$10.00,$10.45',
      '05/15/2026 08:29:10 AM,GO Transit,CLARKSON GO,Tap Off,Regular,,+$2.10,$12.55',
      '05/16/2026 11:00:00 AM,PRESTO,Online Load,Load Amount,Regular,,+$20.00,$32.55',
      '05/16/2026 11:05:00 AM,Toronto Transit Commission,UNION STATION,Refund,Regular,,+$3.30,$35.85',
      'Total,,,,,,,',
    ].join('\r\n');

    const res = parsePrestoCsvText(csv, { fileName: 'presto-2026.csv' });
    expect(res.fileCount).toBe(1);
    expect(res.skippedRows).toBe(1);
    expect(res.dataset.cards).toHaveLength(1);
    expect(res.dataset.cards[0]).toMatchObject({
      dpan: 'csv:31240184921104004',
      mediaType: 'CSV_IMPORT',
      status: 'ACTIVE',
      balanceCents: 3585,
    });
    expect(res.dataset.events).toHaveLength(8);

    // Events sorted newest-first
    const refundEv = res.dataset.events[0];
    expect(refundEv.category).toBe('other');
    expect(refundEv.amountCents).toBe(330);

    const loadEv = res.dataset.events[1];
    expect(loadEv.category).toBe('load');
    expect(loadEv.amountCents).toBe(2000);

    const clarksonTapOff = res.dataset.events[2];
    expect(clarksonTapOff.category).toBe('ride');
    expect(clarksonTapOff.tapPhase).toBe('tap-off');
    expect(clarksonTapOff.tapOffLocation).toBe('CLARKSON GO');
    expect(clarksonTapOff.amountCents).toBe(-210);

    const portCreditTapOff = res.dataset.events[4];
    expect(portCreditTapOff.tapPhase).toBe('tap-off');
    expect(portCreditTapOff.amountCents).toBe(185);

    const busTransfer = res.dataset.events[6];
    expect(busTransfer.category).toBe('transfer');
    expect(busTransfer.amountCents).toBe(0);
    expect(busTransfer.route).toBe('29 DUFFERIN');

    const subwayTap = res.dataset.events[7];
    expect(subwayTap.time).toBe(easternWallClockToIso(2026, 5, 14, 8, 12, 5));
    expect(subwayTap.category).toBe('ride');
    expect(subwayTap.amountCents).toBe(330);
    expect(subwayTap.tapOnLocation).toBe('UNION STATION');
  });

  it('handles DD/MM/YYYY detection, named months, separate Date+Time columns, semicolon delimiters, and French headers', () => {
    const frenchCsv = [
      'Date;Heure;Agence de transport;Emplacement;Type de transaction;Montant;Solde',
      '22/07/2026;07:45:00;TTC;ST GEORGE STATION;Paiement;3,30 $;16,70 $',
      '05 déc. 2026;18:20;GO Transit;UNION STATION RAIL;Tap On;4,40 $;12,30 $',
    ].join('\n');

    const frenchRes = parsePrestoCsvText(frenchCsv);
    expect(frenchRes.dataset.events).toHaveLength(2);
    expect(frenchRes.dataset.events[1].agency).toBe('Toronto Transit Commission');
    expect(frenchRes.dataset.events[1].time).toBe(
      easternWallClockToIso(2026, 7, 22, 7, 45, 0),
    );
    expect(frenchRes.dataset.events[1].amountCents).toBe(330);
    expect(frenchRes.dataset.events[1].balanceCents).toBe(1670);
    expect(frenchRes.dataset.events[0].agency).toBe('GO Transit');
    expect(frenchRes.dataset.events[0].time).toBe(
      easternWallClockToIso(2026, 12, 5, 18, 20, 0),
    );

    const namedAndIsoCsv = [
      'Date,Transit Agency,Location,Type,Amount,Balance',
      '"Dec 5, 2026 8:15 AM",YRT,FINCH GO BUS TERMINAL,Fare Payment,$3.88,$15.00',
      '2026-06-15T14:30:00Z,MiWay,SQUARE ONE,Transfer,$0.00,$15.00',
    ].join('\n');

    const namedRes = parsePrestoCsvText(namedAndIsoCsv);
    expect(namedRes.dataset.events).toHaveLength(2);
    expect(namedRes.dataset.events[0].agency).toBe('York Region Transit');
    expect(namedRes.dataset.events[0].time).toBe(
      easternWallClockToIso(2026, 12, 5, 8, 15, 0),
    );
    expect(namedRes.dataset.events[1].agency).toBe('MiWay');
    expect(namedRes.dataset.events[1].time).toBe('2026-06-15T14:30:00.000Z');
    expect(namedRes.dataset.events[1].category).toBe('transfer');
  });

  it('round-trips exportEventsToCsv output cleanly', () => {
    const t1 = easternWallClockToIso(2026, 4, 2, 9, 10, 0);
    const t2 = easternWallClockToIso(2026, 4, 2, 9, 40, 0);
    const csv = exportEventsToCsv([
      {
        id: 'ev-1',
        cardId: 'dpan-1',
        cardNumber: '312401 0000 0000 123',
        time: t1,
        discriminator: 'Usage',
        type: 'Fare Payment',
        category: 'ride',
        agency: 'Toronto Transit Commission',
        location: 'SPADINA STATION',
        tapOnLocation: 'SPADINA STATION',
        tapPhase: 'tap-on',
        route: 'Line 1 Yonge-University',
        amountCents: 330,
        balanceCents: 1670,
      },
      {
        id: 'ev-2',
        cardId: 'dpan-1',
        cardNumber: '312401 0000 0000 123',
        time: t2,
        discriminator: 'Usage',
        type: 'Free Transfer',
        category: 'transfer',
        agency: 'Toronto Transit Commission',
        location: '510 SPADINA - SPADINA AVE AT COLLEGE ST',
        tapOnLocation: 'SPADINA AVE AT COLLEGE ST',
        tapPhase: 'tap-on',
        route: '510 SPADINA',
        amountCents: 0,
        balanceCents: 1670,
      },
    ]);

    const parsed = parsePrestoCsvText(csv);
    expect(parsed.dataset.events).toHaveLength(2);
    expect(parsed.dataset.events[0].route).toBe('510 SPADINA');
    expect(parsed.dataset.events[0].category).toBe('transfer');
    expect(parsed.dataset.events[1].amountCents).toBe(330);
    expect(parsed.dataset.events[1].time).toBe(t1);
  });

  it('integrates parsed CSV events cleanly into computeWrappedSummary across timezones', () => {
    const csv = [
      '"PRESTO Card Number: 312401 8492 1104 004"',
      'Date,Transit Agency,Location,Type,Amount,Balance',
      '03/10/2026 06:40:00 AM,Toronto Transit Commission,UNION STATION,Fare Payment,-$3.30,$46.70',
      '03/10/2026 07:05:00 AM,Toronto Transit Commission,29 DUFFERIN - DUFFERIN ST AT BLOOR ST W,Transfer,$0.00,$46.70',
      '03/10/2026 05:30:00 PM,Toronto Transit Commission,DUFFERIN STATION,Fare Payment,-$3.30,$43.40',
      '03/11/2026 10:15:00 PM,GO Transit,UNION STATION RAIL,Tap On,-$4.40,$39.00',
      '03/11/2026 10:42:00 PM,GO Transit,OAKVILLE GO,Tap Off,-$3.10,$35.90',
    ].join('\n');

    const { dataset } = parsePrestoCsvText(csv);
    const summary = computeWrappedSummary(
      dataset.events,
      'year:2026',
      new Date('2026-12-13T18:00:00Z'),
    );

    expect(summary.totalTaps).toBe(5);
    expect(summary.totalSpentCents).toBe(1410);
    expect(summary.freeTransferCount).toBe(1);
    expect(summary.topSubwayStations[0]?.label).toBe('UNION STATION');
    expect(summary.topBusRoutes[0]?.label).toBe('29 DUFFERIN');
    expect(summary.earliestTap?.timeLabel).toMatch(/6:40\s*a\.?m\.?/i);
    expect(summary.latestTap?.timeLabel).toMatch(/10:42\s*p\.?m\.?/i);
  });

  it('throws clear errors on empty, unrecognized, or header-only CSV inputs', () => {
    expect(() => parsePrestoCsvText('   ')).toThrow(CsvImportError);
    expect(() =>
      parsePrestoCsvText('Foo,Bar,Baz\n1,2,3'),
    ).toThrow(CsvImportError);
    expect(() =>
      parsePrestoCsvText('Date,Transit Agency,Location,Type,Amount,Balance\nTotal,,,,,\n'),
    ).toThrow(CsvImportError);
  });
});

describe('parsePrestoCsvFiles', () => {
  it('merges and deduplicates overlapping multi-file CSV uploads and rejects oversized files', async () => {
    const csvA = [
      'Date,Transit Agency,Location,Type,Amount,Balance',
      '04/01/2026 08:00:00 AM,TTC,BLOOR STATION,Fare Payment,-$3.30,$20.00',
      '04/02/2026 09:00:00 AM,TTC,KING STATION,Fare Payment,-$3.30,$16.70',
    ].join('\n');
    const csvB = [
      'Date,Transit Agency,Location,Type,Amount,Balance',
      '04/02/2026 09:00:00 AM,TTC,KING STATION,Fare Payment,-$3.30,$16.70',
      '04/03/2026 10:00:00 AM,TTC,OSGOODE STATION,Fare Payment,-$3.30,$13.40',
    ].join('\n');

    const fileA = new File([csvA], 'jan-apr.csv', { type: 'text/csv' });
    const fileB = new File([csvB], 'apr-dec.csv', { type: 'text/csv' });
    const merged = await parsePrestoCsvFiles([fileA, fileB]);

    expect(merged.fileCount).toBe(2);
    expect(merged.dataset.events).toHaveLength(3);

    const oversized = {
      name: 'huge.csv',
      size: MAX_CSV_FILE_BYTES + 1,
      text: async () => '',
    } as unknown as File;
    await expect(parsePrestoCsvFiles([oversized])).rejects.toThrow(CsvImportError);
  });
});
