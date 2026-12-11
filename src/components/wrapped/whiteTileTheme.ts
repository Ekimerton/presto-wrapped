import type { WrappedSlideId } from './slideshow.ts';

export interface ScatteredTileSpec {
  col: number; // 0..5
  row: number; // multiples of 36px
  tone: 'primary' | 'secondary';
  opacity: number;
}

export const TTC_LINE_BADGE_STYLE: Record<
  number,
  { bg: string; fg: string; name: string }
> = {
  1: { bg: '#F2C94C', fg: '#141415', name: 'Line 1 Yonge-University' },
  2: { bg: '#00853E', fg: '#FFFFFF', name: 'Line 2 Bloor-Danforth' },
  4: { bg: '#A8518A', fg: '#FFFFFF', name: 'Line 4 Sheppard' },
  5: { bg: '#F58220', fg: '#FFFFFF', name: 'Line 5 Eglinton' },
  6: { bg: '#6E7275', fg: '#FFFFFF', name: 'Line 6 Finch West' },
};

export const WHITE_TILE_MODE_COLORS = [
  '#F2C94C',
  '#1B3B6F',
  '#3C5D8F',
  '#7A94BA',
  '#BFCFE3',
  '#D9E3F0',
] as const;

const FLAIR_FARES_TILES: ScatteredTileSpec[] = [
  { col: 1, row: 1, tone: 'primary', opacity: 1 },
  { col: 4, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 0, row: 3, tone: 'primary', opacity: 1 },
  { col: 3, row: 3, tone: 'secondary', opacity: 0.55 },
  { col: 5, row: 4, tone: 'primary', opacity: 1 },
  { col: 2, row: 5, tone: 'primary', opacity: 0.75 },
  { col: 1, row: 18, tone: 'primary', opacity: 1 },
  { col: 4, row: 18, tone: 'secondary', opacity: 0.55 },
  { col: 3, row: 19, tone: 'primary', opacity: 1 },
  { col: 0, row: 20, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 21, tone: 'primary', opacity: 1 },
  { col: 2, row: 22, tone: 'primary', opacity: 1 },
];

const FLAIR_MODES_TILES: ScatteredTileSpec[] = [
  { col: 3, row: 1, tone: 'primary', opacity: 1 },
  { col: 1, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 2, tone: 'primary', opacity: 1 },
  { col: 2, row: 4, tone: 'secondary', opacity: 0.65 },
  { col: 4, row: 4, tone: 'primary', opacity: 1 },
  { col: 0, row: 5, tone: 'primary', opacity: 0.8 },
  { col: 2, row: 18, tone: 'primary', opacity: 1 },
  { col: 5, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 1, row: 20, tone: 'secondary', opacity: 0.65 },
  { col: 4, row: 20, tone: 'primary', opacity: 1 },
  { col: 3, row: 21, tone: 'primary', opacity: 1 },
  { col: 0, row: 22, tone: 'primary', opacity: 0.8 },
];

const FLAIR_STATIONS_TILES: ScatteredTileSpec[] = [
  { col: 2, row: 1, tone: 'primary', opacity: 1 },
  { col: 5, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 0, row: 3, tone: 'secondary', opacity: 0.65 },
  { col: 4, row: 3, tone: 'primary', opacity: 1 },
  { col: 1, row: 5, tone: 'primary', opacity: 1 },
  { col: 3, row: 5, tone: 'primary', opacity: 0.75 },
  { col: 0, row: 18, tone: 'primary', opacity: 1 },
  { col: 3, row: 19, tone: 'secondary', opacity: 0.65 },
  { col: 5, row: 19, tone: 'primary', opacity: 1 },
  { col: 2, row: 20, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 21, tone: 'primary', opacity: 1 },
  { col: 1, row: 22, tone: 'primary', opacity: 1 },
];

const FLAIR_RHYTHM_TILES: ScatteredTileSpec[] = [
  { col: 4, row: 1, tone: 'primary', opacity: 1 },
  { col: 1, row: 2, tone: 'primary', opacity: 1 },
  { col: 3, row: 3, tone: 'secondary', opacity: 0.55 },
  { col: 5, row: 4, tone: 'primary', opacity: 0.8 },
  { col: 0, row: 4, tone: 'primary', opacity: 1 },
  { col: 2, row: 5, tone: 'primary', opacity: 0.75 },
  { col: 4, row: 18, tone: 'primary', opacity: 1 },
  { col: 1, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 3, row: 20, tone: 'primary', opacity: 1 },
  { col: 5, row: 20, tone: 'secondary', opacity: 0.55 },
  { col: 0, row: 21, tone: 'primary', opacity: 1 },
  { col: 2, row: 22, tone: 'primary', opacity: 1 },
];

const FLAIR_PERSONA_TILES: ScatteredTileSpec[] = [
  { col: 0, row: 1, tone: 'primary', opacity: 1 },
  { col: 3, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 3, tone: 'primary', opacity: 1 },
  { col: 2, row: 4, tone: 'secondary', opacity: 0.55 },
  { col: 4, row: 5, tone: 'primary', opacity: 1 },
  { col: 1, row: 5, tone: 'primary', opacity: 0.75 },
  { col: 3, row: 18, tone: 'primary', opacity: 1 },
  { col: 0, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 19, tone: 'secondary', opacity: 0.55 },
  { col: 2, row: 20, tone: 'primary', opacity: 1 },
  { col: 5, row: 21, tone: 'primary', opacity: 1 },
  { col: 1, row: 22, tone: 'primary', opacity: 0.8 },
];

const FARES_CONTENT_TILES: ScatteredTileSpec[] = [
  { col: 1, row: 1, tone: 'primary', opacity: 1 },
  { col: 5, row: 1, tone: 'secondary', opacity: 0.55 },
  { col: 0, row: 2, tone: 'primary', opacity: 1 },
  { col: 3, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 1, row: 9, tone: 'secondary', opacity: 0.3 },
  { col: 5, row: 11, tone: 'primary', opacity: 0.18 },
  { col: 4, row: 15, tone: 'primary', opacity: 0.18 },
  { col: 1, row: 18, tone: 'primary', opacity: 1 },
  { col: 4, row: 18, tone: 'secondary', opacity: 0.55 },
  { col: 3, row: 19, tone: 'primary', opacity: 1 },
  { col: 0, row: 20, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 21, tone: 'primary', opacity: 1 },
  { col: 2, row: 22, tone: 'primary', opacity: 1 },
];

const TOP_MODE_TILES: ScatteredTileSpec[] = [
  { col: 1, row: 1, tone: 'primary', opacity: 1 },
  { col: 4, row: 1, tone: 'secondary', opacity: 0.65 },
  { col: 0, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 3, row: 2, tone: 'primary', opacity: 1 },
  { col: 5, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 0, row: 10, tone: 'secondary', opacity: 0.3 },
  { col: 4, row: 13, tone: 'primary', opacity: 0.18 },
  { col: 1, row: 18, tone: 'primary', opacity: 1 },
  { col: 4, row: 18, tone: 'secondary', opacity: 0.65 },
  { col: 2, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 20, tone: 'primary', opacity: 1 },
  { col: 0, row: 21, tone: 'primary', opacity: 1 },
  { col: 3, row: 22, tone: 'primary', opacity: 0.8 },
];

const MODES_CHART_TILES: ScatteredTileSpec[] = [
  { col: 3, row: 1, tone: 'primary', opacity: 1 },
  { col: 1, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 2, row: 2, tone: 'secondary', opacity: 0.65 },
  { col: 5, row: 2, tone: 'primary', opacity: 1 },
  { col: 0, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 5, row: 9, tone: 'secondary', opacity: 0.3 },
  { col: 0, row: 15, tone: 'primary', opacity: 0.18 },
  { col: 2, row: 18, tone: 'primary', opacity: 1 },
  { col: 5, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 1, row: 20, tone: 'secondary', opacity: 0.65 },
  { col: 4, row: 20, tone: 'primary', opacity: 1 },
  { col: 3, row: 21, tone: 'primary', opacity: 1 },
  { col: 0, row: 22, tone: 'primary', opacity: 0.8 },
];

const STATIONS_CONTENT_TILES: ScatteredTileSpec[] = [
  { col: 0, row: 1, tone: 'secondary', opacity: 0.65 },
  { col: 2, row: 1, tone: 'primary', opacity: 1 },
  { col: 4, row: 2, tone: 'primary', opacity: 1 },
  { col: 5, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 2, row: 9, tone: 'primary', opacity: 0.15 },
  { col: 4, row: 13, tone: 'secondary', opacity: 0.25 },
  { col: 0, row: 18, tone: 'primary', opacity: 1 },
  { col: 3, row: 19, tone: 'secondary', opacity: 0.65 },
  { col: 5, row: 19, tone: 'primary', opacity: 1 },
  { col: 2, row: 20, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 21, tone: 'primary', opacity: 1 },
  { col: 1, row: 22, tone: 'primary', opacity: 1 },
];

const RHYTHM_CHART_TILES: ScatteredTileSpec[] = [
  { col: 4, row: 1, tone: 'primary', opacity: 1 },
  { col: 0, row: 2, tone: 'primary', opacity: 1 },
  { col: 1, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 3, row: 2, tone: 'secondary', opacity: 0.55 },
  { col: 1, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 4, row: 9, tone: 'primary', opacity: 0.15 },
  { col: 2, row: 15, tone: 'secondary', opacity: 0.3 },
  { col: 4, row: 18, tone: 'primary', opacity: 1 },
  { col: 1, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 3, row: 20, tone: 'primary', opacity: 1 },
  { col: 5, row: 20, tone: 'secondary', opacity: 0.55 },
  { col: 0, row: 21, tone: 'primary', opacity: 1 },
  { col: 2, row: 22, tone: 'primary', opacity: 1 },
];

const EARLIEST_LATEST_TILES: ScatteredTileSpec[] = [
  { col: 1, row: 1, tone: 'primary', opacity: 1 },
  { col: 5, row: 1, tone: 'secondary', opacity: 0.55 },
  { col: 2, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 2, tone: 'primary', opacity: 1 },
  { col: 0, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 5, row: 10, tone: 'secondary', opacity: 0.3 },
  { col: 3, row: 14, tone: 'primary', opacity: 0.15 },
  { col: 1, row: 18, tone: 'primary', opacity: 1 },
  { col: 4, row: 18, tone: 'secondary', opacity: 0.55 },
  { col: 2, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 20, tone: 'primary', opacity: 1 },
  { col: 0, row: 21, tone: 'primary', opacity: 1 },
  { col: 3, row: 22, tone: 'primary', opacity: 0.8 },
];

const PERSONA_CONTENT_TILES: ScatteredTileSpec[] = [
  { col: 0, row: 1, tone: 'primary', opacity: 1 },
  { col: 5, row: 1, tone: 'primary', opacity: 1 },
  { col: 2, row: 2, tone: 'secondary', opacity: 0.55 },
  { col: 3, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 7, tone: 'primary', opacity: 0.15 },
  { col: 5, row: 9, tone: 'primary', opacity: 0.15 },
  { col: 0, row: 15, tone: 'secondary', opacity: 0.3 },
  { col: 3, row: 18, tone: 'primary', opacity: 1 },
  { col: 0, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 4, row: 19, tone: 'secondary', opacity: 0.55 },
  { col: 2, row: 20, tone: 'primary', opacity: 1 },
  { col: 5, row: 21, tone: 'primary', opacity: 1 },
  { col: 1, row: 22, tone: 'primary', opacity: 0.8 },
];

const PERSONA_SECONDARY_CONTENT_TILES: ScatteredTileSpec[] = [
  { col: 1, row: 1, tone: 'primary', opacity: 1 },
  { col: 4, row: 1, tone: 'secondary', opacity: 0.55 },
  { col: 0, row: 2, tone: 'primary', opacity: 0.8 },
  { col: 5, row: 2, tone: 'primary', opacity: 1 },
  { col: 4, row: 8, tone: 'primary', opacity: 0.15 },
  { col: 5, row: 11, tone: 'secondary', opacity: 0.25 },
  { col: 0, row: 16, tone: 'primary', opacity: 0.15 },
  { col: 2, row: 18, tone: 'primary', opacity: 1 },
  { col: 5, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 1, row: 19, tone: 'secondary', opacity: 0.55 },
  { col: 3, row: 20, tone: 'primary', opacity: 1 },
  { col: 0, row: 21, tone: 'primary', opacity: 1 },
  { col: 4, row: 22, tone: 'primary', opacity: 0.8 },
];

const FLAIR_INTRO_TILES: ScatteredTileSpec[] = [
  { col: 2, row: 1, tone: 'primary', opacity: 1 },
  { col: 4, row: 2, tone: 'secondary', opacity: 0.8 },
  { col: 0, row: 3, tone: 'primary', opacity: 1 },
  { col: 5, row: 3, tone: 'secondary', opacity: 1 },
  { col: 3, row: 4, tone: 'primary', opacity: 0.7 },
  { col: 1, row: 5, tone: 'primary', opacity: 0.75 },
  { col: 1, row: 18, tone: 'secondary', opacity: 0.85 },
  { col: 4, row: 18, tone: 'primary', opacity: 1 },
  { col: 3, row: 19, tone: 'primary', opacity: 0.8 },
  { col: 0, row: 20, tone: 'primary', opacity: 1 },
  { col: 5, row: 21, tone: 'secondary', opacity: 1 },
  { col: 2, row: 22, tone: 'primary', opacity: 1 },
];

const INTRO_CONTENT_TILES: ScatteredTileSpec[] = [
  { col: 2, row: 1, tone: 'primary', opacity: 1 },
  { col: 4, row: 1, tone: 'secondary', opacity: 1 },
  { col: 0, row: 2, tone: 'primary', opacity: 0.75 },
  { col: 3, row: 2, tone: 'primary', opacity: 1 },
  { col: 4, row: 7, tone: 'primary', opacity: 0.25 },
  { col: 1, row: 9, tone: 'secondary', opacity: 0.12 },
  { col: 5, row: 11, tone: 'primary', opacity: 0.25 },
  { col: 4, row: 15, tone: 'secondary', opacity: 0.14 },
  { col: 1, row: 18, tone: 'primary', opacity: 1 },
  { col: 4, row: 18, tone: 'secondary', opacity: 0.8 },
  { col: 3, row: 19, tone: 'primary', opacity: 1 },
  { col: 0, row: 20, tone: 'secondary', opacity: 1 },
  { col: 5, row: 21, tone: 'primary', opacity: 1 },
  { col: 2, row: 22, tone: 'secondary', opacity: 1 },
];

const TILE_LAYOUTS: Record<WrappedSlideId, ScatteredTileSpec[]> = {
  'flair-intro': FLAIR_INTRO_TILES,
  intro: INTRO_CONTENT_TILES,
  'flair-fares': FLAIR_FARES_TILES,
  taps: FARES_CONTENT_TILES,
  spend: FARES_CONTENT_TILES,
  transfers: FARES_CONTENT_TILES,
  'flair-modes': FLAIR_MODES_TILES,
  'top-mode': TOP_MODE_TILES,
  modes: MODES_CHART_TILES,
  'flair-stations': FLAIR_STATIONS_TILES,
  subway: STATIONS_CONTENT_TILES,
  bus: STATIONS_CONTENT_TILES,
  streetcar: STATIONS_CONTENT_TILES,
  'flair-rhythm': FLAIR_RHYTHM_TILES,
  'time-of-day': RHYTHM_CHART_TILES,
  'earliest-latest': EARLIEST_LATEST_TILES,
  months: RHYTHM_CHART_TILES,
  'flair-persona': FLAIR_PERSONA_TILES,
  persona: PERSONA_CONTENT_TILES,
  'persona-secondary': PERSONA_SECONDARY_CONTENT_TILES,
  finale: PERSONA_CONTENT_TILES,
};

export function getScatteredTilesForSlide(
  slideId: WrappedSlideId,
): ScatteredTileSpec[] {
  return TILE_LAYOUTS[slideId];
}

export const CONTENT_ANCHOR_TOP_PX = 4 * 36;
export const COMPACT_CONTENT_ANCHOR_TOP_PX = 3 * 36 + 12;

export interface WhiteTileVerticalLayout {
  totalRows: number;
  bandStartRow: number;
  band1TopPx: number;
  band2TopPx: number;
  band3TopPx: number;
  nowArrivingTopPx: number;
  contentTopPaddingPx: number;
  bottomRowShift: number;
  isCompactViewport: boolean;
}

export function computeWhiteTileVerticalLayout(
  stageHeight: number,
  headerHeight = 34,
  bottomInset = 0,
): WhiteTileVerticalLayout {
  const safeHeight =
    Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : 844;
  const safeHeader =
    Number.isFinite(headerHeight) && headerHeight >= 0 ? headerHeight : 34;
  const safeBottom =
    Number.isFinite(bottomInset) && bottomInset >= 0 ? bottomInset : 0;

  const totalRows = Math.max(12, Math.floor(safeHeight / 36));
  const usableBottom = Math.max(safeHeader + 360, safeHeight - safeBottom);
  const targetMidY = (safeHeader + usableBottom) / 2;

  const minRow = Math.max(3, Math.ceil((safeHeader + 60) / 36));
  const maxRow = Math.max(minRow, Math.floor((usableBottom - 324) / 36));
  const rawRow = Math.round((targetMidY - 136) / 36);
  const bandStartRow = Math.min(maxRow, Math.max(minRow, rawRow));
  const contentAnchorTopPx =
    usableBottom < 600 ? COMPACT_CONTENT_ANCHOR_TOP_PX : CONTENT_ANCHOR_TOP_PX;

  return {
    totalRows,
    bandStartRow,
    band1TopPx: bandStartRow * 36,
    band2TopPx: (bandStartRow + 2) * 36,
    band3TopPx: (bandStartRow + 8) * 36,
    nowArrivingTopPx: bandStartRow * 36 - 52,
    contentTopPaddingPx: Math.max(12, contentAnchorTopPx - safeHeader),
    bottomRowShift: Math.min(0, totalRows - 23),
    isCompactViewport: safeHeight < 760,
  };
}

export function resolveVisibleTilesForLayout(
  tiles: ScatteredTileSpec[],
  isFlair: boolean,
  layout: WhiteTileVerticalLayout,
): ScatteredTileSpec[] {
  const result: ScatteredTileSpec[] = [];

  if (isFlair) {
    for (const tile of tiles) {
      if (tile.row < 18) {
        if (tile.row <= layout.bandStartRow - 3) {
          result.push(tile);
        }
      } else {
        const shiftedRow = tile.row + layout.bottomRowShift;
        if (
          shiftedRow >= layout.bandStartRow + 9 &&
          shiftedRow < layout.totalRows
        ) {
          result.push({ ...tile, row: shiftedRow });
        }
      }
    }
    return result;
  }

  for (const tile of tiles) {
    if (tile.row < 18) {
      if (!layout.isCompactViewport || tile.row < layout.totalRows - 2) {
        result.push(tile);
      }
    } else if (!layout.isCompactViewport) {
      result.push(tile);
    } else {
      const shiftedRow = tile.row + layout.bottomRowShift;
      if (shiftedRow >= layout.totalRows - 2 && shiftedRow < layout.totalRows) {
        result.push({ ...tile, row: shiftedRow });
      }
    }
  }

  return result;
}

