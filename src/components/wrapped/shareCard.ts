import logoDarkDataUrl from '@/assets/logo-dark.png?inline';
import type { WrappedPeriod, WrappedSummary } from '@/wrappedStats.ts';

export const DEFAULT_SHARE_URL = 'https://prestowrapped.com';

export function resolveShareUrl(): string {
  if (typeof window !== 'undefined') {
    const origin = window.location?.origin;
    if (origin && origin !== 'null' && /^https?:\/\//i.test(origin)) {
      return origin;
    }
  }
  return DEFAULT_SHARE_URL;
}

export interface ShareCardClockParts {
  clock: string;
  meridiem: string;
}

export interface ShareCardHighlight {
  label: string;
  value: string;
}

export interface ShareCardData {
  yearLines: [string, string];
  totalTapsText: string;
  faresPaid: {
    sign: string;
    dollars: string;
    cents: string;
  };
  earliestTap: ShareCardClockParts | null;
  latestTap: ShareCardClockParts | null;
  topStation: ShareCardHighlight | null;
  topBusRoute: ShareCardHighlight | null;
  personas: {
    label: string;
    lines: string[];
  };
  filename: string;
  footerDomain: string;
}

const CANVAS_BG = '#111B13';
const CANVAS_INK = '#F4F4F4';
const CANVAS_ACCENT = '#A2ED86';
const DISPLAY_FONT_FAMILY =
  "'Red Hat Display', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

function stripStationSuffixUpper(raw: string): string {
  const firstSegment = raw.split('→')[0]?.trim() || raw.trim();
  const stripped = firstSegment
    .replace(/\s+(?:SUBWAY\s+)?STATION$/i, '')
    .replace(/\s+STN$/i, '')
    .trim();
  return (stripped || firstSegment).toUpperCase();
}

function parseClockParts(timeLabel: string | undefined): ShareCardClockParts | null {
  if (!timeLabel) return null;
  const trimmed = timeLabel.trim();
  if (!trimmed) return null;
  const match = /^(\d{1,2}:\d{2})\s*([ap]\.?m\.?)/i.exec(trimmed);
  if (match) {
    return {
      clock: match[1],
      meridiem: match[2].toLowerCase().startsWith('p') ? 'PM' : 'AM',
    };
  }
  return { clock: trimmed, meridiem: '' };
}

export function buildShareCardData(
  summary: WrappedSummary,
  effectivePeriod: WrappedPeriod,
): ShareCardData {
  let yearLines: [string, string];
  let filename = 'presto-wrapped.png';

  if (effectivePeriod.startsWith('year:')) {
    const year = effectivePeriod.slice(5);
    filename = `presto-wrapped-${year}.png`;
    yearLines =
      /^\d{4}$/.test(year) ? [year.slice(0, 2), year.slice(2, 4)] : [year, ''];
  } else if (effectivePeriod === 'last-12m') {
    filename = 'presto-wrapped-12m.png';
    yearLines = ['12', 'MO'];
  } else {
    yearLines = ['ALL', 'TIME'];
  }

  const totalCents = Math.round(
    Number.isFinite(summary.totalSpentCents) ? summary.totalSpentCents : 0,
  );
  const sign = totalCents < 0 ? '-' : '';
  const absCents = Math.abs(totalCents);
  const dollars = Math.floor(absCents / 100).toLocaleString('en-CA');
  const cents = `.${String(absCents % 100).padStart(2, '0')}`;

  const topStationItem = summary.topSubwayStations[0];
  const topTripItem = summary.topTrips[0];
  const topStation: ShareCardHighlight | null = topStationItem
    ? {
        label: 'TOP STATION',
        value: stripStationSuffixUpper(topStationItem.label),
      }
    : topTripItem
      ? {
          label: 'TOP STOP',
          value: stripStationSuffixUpper(topTripItem.label),
        }
      : null;

  const topBusItem = summary.topBusRoutes[0];
  const topBusStopItem = summary.topBusStops[0];
  const topStreetcarItem = summary.topStreetcarRoutes[0];
  const topBusRoute: ShareCardHighlight | null = topBusItem
    ? {
        label: 'TOP BUS ROUTE',
        value: topBusItem.label.trim().toUpperCase(),
      }
    : topBusStopItem
      ? {
          label: 'TOP BUS STOP',
          value: stripStationSuffixUpper(topBusStopItem.label),
        }
      : topStreetcarItem
        ? {
            label: 'TOP STREETCAR',
            value: topStreetcarItem.label.trim().toUpperCase(),
          }
        : null;

  const primaryPersona = summary.persona.title.trim().toUpperCase();
  const secondaryPersona = summary.secondaryPersona.title.trim().toUpperCase();
  const hasTwoPersonas =
    Boolean(secondaryPersona) && secondaryPersona !== primaryPersona;

  return {
    yearLines,
    totalTapsText: summary.totalTaps.toLocaleString('en-CA'),
    faresPaid: { sign, dollars, cents },
    earliestTap: parseClockParts(summary.earliestTap?.timeLabel),
    latestTap: parseClockParts(summary.latestTap?.timeLabel),
    topStation,
    topBusRoute,
    personas: {
      label: hasTwoPersonas ? 'YOUR PRESTO-NALITIES' : 'YOUR PRESTO-NALITY',
      lines: hasTwoPersonas
        ? [primaryPersona, secondaryPersona]
        : [primaryPersona || 'TRANSIT RIDER'],
    },
    filename,
    footerDomain: 'PRESTOWRAPPED.COM',
  };
}

function loadImageNoCors(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode();
        }
      } catch {
        // Proceed if naturalWidth/naturalHeight are already populated
      }
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error(`Image decoded with zero dimensions: ${src}`));
      }
    };
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

let cachedLogoPromise: Promise<HTMLImageElement> | null = null;

async function fetchAsDataUrl(url: string): Promise<string> {
  const resp = await fetch(url, { credentials: 'same-origin' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} for ${url}`);
  }
  const blob = await resp.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('FileReader did not return a data URL'));
      }
    };
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

async function loadShareCardLogo(): Promise<HTMLImageElement> {
  if (cachedLogoPromise) {
    return cachedLogoPromise;
  }
  const attempt = (async () => {
    try {
      return await loadImageNoCors(logoDarkDataUrl);
    } catch {
      // Fall through to same-origin fetch -> data URL
    }
    if (typeof fetch === 'function' && typeof FileReader !== 'undefined') {
      try {
        const fetchedDataUrl = await fetchAsDataUrl('/logo-dark.png');
        return await loadImageNoCors(fetchedDataUrl);
      } catch {
        // Fall through to direct same-origin load without crossOrigin
      }
    }
    return loadImageNoCors('/logo-dark.png');
  })();

  cachedLogoPromise = attempt.catch((err) => {
    cachedLogoPromise = null;
    throw err;
  });
  return cachedLogoPromise;
}

export function preloadShareCardLogo(): void {
  if (typeof Image === 'undefined') return;
  void loadShareCardLogo().catch(() => {
    // Ignore preload errors; renderShareCardBlob retries on demand.
  });
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxPx: number,
  minPx: number,
  weight = 900,
): number {
  let size = maxPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size}px ${DISPLAY_FONT_FAMILY}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 2;
  }
  return minPx;
}

export function computeSuperscriptMetrics(
  baselineY: number,
  mainPx: number,
  supRatio: number,
  supLiftEm: number,
): { supPx: number; supY: number } {
  const supPx = Math.round(mainPx * supRatio);
  const supY = baselineY - Math.round(supPx * supLiftEm);
  return { supPx, supY };
}

function drawSuperscriptStat(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  baselineY: number,
  opts: {
    prefix?: string;
    main: string;
    suffix?: string;
    maxWidth: number;
    maxMainPx: number;
    minMainPx: number;
    supRatio: number;
    supLiftEm?: number;
    align?: 'center' | 'left';
  },
) {
  let mainPx = opts.maxMainPx;
  const {
    prefix = '',
    main,
    suffix = '',
    maxWidth,
    minMainPx,
    supRatio,
    supLiftEm = 0.34,
    align = 'center',
  } = opts;

  while (mainPx >= minMainPx) {
    const { supPx, supY } = computeSuperscriptMetrics(
      baselineY,
      mainPx,
      supRatio,
      supLiftEm,
    );
    ctx.font = `900 ${supPx}px ${DISPLAY_FONT_FAMILY}`;
    const prefixW = prefix ? ctx.measureText(prefix).width + 4 : 0;
    const suffixW = suffix ? ctx.measureText(suffix).width + 6 : 0;
    ctx.font = `900 ${mainPx}px ${DISPLAY_FONT_FAMILY}`;
    const mainW = ctx.measureText(main).width;
    if (prefixW + mainW + suffixW <= maxWidth || mainPx === minMainPx) {
      const totalW = prefixW + mainW + suffixW;
      let cursorX = align === 'left' ? anchorX : anchorX - totalW / 2;

      ctx.fillStyle = CANVAS_INK;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      if (prefix) {
        ctx.font = `900 ${supPx}px ${DISPLAY_FONT_FAMILY}`;
        ctx.fillText(prefix, cursorX, supY);
        cursorX += prefixW;
      }

      ctx.font = `900 ${mainPx}px ${DISPLAY_FONT_FAMILY}`;
      ctx.fillText(main, cursorX, baselineY);
      cursorX += mainW + (suffix ? 6 : 0);

      if (suffix) {
        ctx.font = `900 ${supPx}px ${DISPLAY_FONT_FAMILY}`;
        ctx.fillText(suffix, cursorX, supY);
      }
      return;
    }
    mainPx -= 4;
  }
}

export async function renderShareCardBlob(
  data: ShareCardData,
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      if (typeof document.fonts.load === 'function') {
        await Promise.allSettled([
          document.fonts.load('800 34px "Red Hat Display"'),
          document.fonts.load('900 132px "Red Hat Display"'),
        ]);
      }
      await document.fonts.ready;
    } catch {
      // Proceed cleanly even if custom font loading settles with fallback
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }

  // 1. Solid dark matte card background
  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 2. Top Header: dark-mode logo (left) + stacked year (right)
  try {
    const logoImg = await loadShareCardLogo();
    const logoH = 148;
    const logoW = Math.round((logoImg.naturalWidth / logoImg.naturalHeight) * logoH);
    ctx.drawImage(logoImg, 80, 84, logoW, logoH);
  } catch {
    ctx.fillStyle = CANVAS_INK;
    ctx.font = `900 58px ${DISPLAY_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('PRESTO', 80, 84);

    // Draw W-ribbon fallback next to RAPPED
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = CANVAS_INK;
    ctx.beginPath();
    ctx.moveTo(84, 166);
    ctx.lineTo(108, 166);
    ctx.lineTo(136, 198);
    ctx.lineTo(164, 166);
    ctx.lineTo(188, 166);
    ctx.stroke();

    ctx.strokeStyle = CANVAS_ACCENT;
    ctx.beginPath();
    ctx.moveTo(84, 186);
    ctx.lineTo(108, 186);
    ctx.lineTo(136, 218);
    ctx.lineTo(164, 186);
    ctx.lineTo(188, 186);
    ctx.stroke();

    ctx.fillStyle = CANVAS_ACCENT;
    ctx.fillText('RAPPED', 198, 152);
  }

  ctx.fillStyle = CANVAS_INK;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  const isTwoCharYear =
    data.yearLines[0].length <= 2 && data.yearLines[1].length <= 2;
  const yearFontPx = isTwoCharYear ? 92 : 68;
  const yearStartY = isTwoCharYear ? 76 : 90;
  const yearStepPx = isTwoCharYear ? 82 : 68;
  ctx.font = `900 ${yearFontPx}px ${DISPLAY_FONT_FAMILY}`;
  ctx.fillText(data.yearLines[0], 1000, yearStartY);
  if (data.yearLines[1]) {
    ctx.fillText(data.yearLines[1], 1000, yearStartY + yearStepPx);
  }

  // 3. Top double stripe (white + green, edge-to-edge)
  ctx.fillStyle = CANVAS_INK;
  ctx.fillRect(0, 286, 1080, 16);
  ctx.fillStyle = CANVAS_ACCENT;
  ctx.fillRect(0, 314, 1080, 16);

  // 4. 2x2 Stat Grid
  const col1X = 80;
  const col2X = 560;
  const colWidth = 440;
  const row1Y = 530;
  const row2Y = 820;

  // Top-left: Total Taps
  const tapsFontPx = fitFontSize(ctx, data.totalTapsText, colWidth, 132, 72);
  ctx.fillStyle = CANVAS_INK;
  ctx.font = `900 ${tapsFontPx}px ${DISPLAY_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(data.totalTapsText, col1X, row1Y);

  ctx.fillStyle = CANVAS_ACCENT;
  ctx.font = `800 34px ${DISPLAY_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('TOTAL TAPS', col1X, row1Y + 34);

  // Top-right: Fares Paid
  drawSuperscriptStat(ctx, col2X, row1Y, {
    prefix: `${data.faresPaid.sign}$`,
    main: data.faresPaid.dollars,
    suffix: data.faresPaid.cents,
    maxWidth: colWidth,
    maxMainPx: 132,
    minMainPx: 68,
    supRatio: 0.52,
    supLiftEm: 0.34,
    align: 'left',
  });

  ctx.fillStyle = CANVAS_ACCENT;
  ctx.font = `800 34px ${DISPLAY_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('FARES PAID', col2X, row1Y + 34);

  // Bottom-left: Earliest Tap
  if (data.earliestTap) {
    drawSuperscriptStat(ctx, col1X, row2Y, {
      main: data.earliestTap.clock,
      suffix: data.earliestTap.meridiem,
      maxWidth: colWidth,
      maxMainPx: 120,
      minMainPx: 68,
      supRatio: 0.42,
      supLiftEm: 0.36,
      align: 'left',
    });
  } else {
    ctx.fillStyle = CANVAS_INK;
    ctx.font = `900 120px ${DISPLAY_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('—', col1X, row2Y);
  }

  ctx.fillStyle = CANVAS_ACCENT;
  ctx.font = `800 34px ${DISPLAY_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('EARLIEST TAP', col1X, row2Y + 34);

  // Bottom-right: Latest Tap
  if (data.latestTap) {
    drawSuperscriptStat(ctx, col2X, row2Y, {
      main: data.latestTap.clock,
      suffix: data.latestTap.meridiem,
      maxWidth: colWidth,
      maxMainPx: 120,
      minMainPx: 68,
      supRatio: 0.42,
      supLiftEm: 0.36,
      align: 'left',
    });
  } else {
    ctx.fillStyle = CANVAS_INK;
    ctx.font = `900 120px ${DISPLAY_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('—', col2X, row2Y);
  }

  ctx.fillStyle = CANVAS_ACCENT;
  ctx.font = `800 34px ${DISPLAY_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('LATEST TAP', col2X, row2Y + 34);

  // 5. Left-aligned Highlights Stack
  const highlightBlocks: Array<{ label: string; lines: string[] }> = [];
  if (data.topStation) {
    highlightBlocks.push({
      label: data.topStation.label,
      lines: [data.topStation.value],
    });
  }
  if (data.topBusRoute) {
    highlightBlocks.push({
      label: data.topBusRoute.label,
      lines: [data.topBusRoute.value],
    });
  }
  highlightBlocks.push({
    label: data.personas.label,
    lines: data.personas.lines,
  });

  const stackTopY = 1020;
  const blockHeights = highlightBlocks.map((block) => {
    const valPx = Math.max(
      ...block.lines.map((line) => fitFontSize(ctx, line, 920, 62, 38)),
    );
    return 44 + block.lines.length * (valPx + 10);
  });
  const totalBlockH = blockHeights.reduce((acc, h) => acc + h, 0);
  const availSpan = 1665 - stackTopY;
  const blockGap =
    highlightBlocks.length > 1
      ? Math.max(40, Math.min(72, Math.floor((availSpan - totalBlockH) / highlightBlocks.length)))
      : 56;

  let cursorY = stackTopY;
  for (const block of highlightBlocks) {
    ctx.fillStyle = CANVAS_ACCENT;
    ctx.font = `800 34px ${DISPLAY_FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(block.label, 80, cursorY);
    cursorY += 46;

    for (const line of block.lines) {
      const linePx = fitFontSize(ctx, line, 920, 62, 38);
      ctx.fillStyle = CANVAS_INK;
      ctx.font = `900 ${linePx}px ${DISPLAY_FONT_FAMILY}`;
      ctx.fillText(line, 80, cursorY);
      cursorY += linePx + 10;
    }

    cursorY += blockGap;
  }

  // 6. Bottom double stripe (white + green, edge-to-edge)
  ctx.fillStyle = CANVAS_INK;
  ctx.fillRect(0, 1742, 1080, 16);
  ctx.fillStyle = CANVAS_ACCENT;
  ctx.fillRect(0, 1770, 1080, 16);

  // 7. Footer domain
  ctx.fillStyle = CANVAS_INK;
  ctx.font = `900 34px ${DISPLAY_FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(data.footerDomain, 1000, 1862);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not export share image PNG'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export async function shareOrDownloadWrappedCard(
  summary: WrappedSummary,
  effectivePeriod: WrappedPeriod,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const data = buildShareCardData(summary, effectivePeriod);
  const blob = await renderShareCardBlob(data);
  const file = new File([blob], data.filename, { type: 'image/png' });

  const shareUrl = resolveShareUrl();

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    const withText: ShareData = {
      files: [file],
      title: 'PRESTO Wrapped',
      text: shareUrl,
    };
    const filesOnly: ShareData = {
      files: [file],
      title: 'PRESTO Wrapped',
    };

    const payloads: ShareData[] = [];
    if (!navigator.canShare || navigator.canShare(withText)) {
      payloads.push(withText);
    }
    if (!navigator.canShare || navigator.canShare(filesOnly)) {
      payloads.push(filesOnly);
    }

    for (const payload of payloads) {
      try {
        await navigator.share(payload);
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = data.filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return 'downloaded';
}
