export interface PageDimension {
  page_index: number;
  width_pt: number;
  height_pt: number;
}

export interface PageLayoutSlot {
  page: number;
  width: number;
  height: number;
  top: number;
}

export interface VisiblePageWindow {
  startIndex: number;
  endIndex: number;
  activePage: number;
}

const DEFAULT_ASPECT_RATIO = 1.38;

export function computePageMetrics(
  pageCount: number,
  pagesMeta: PageDimension[] | undefined,
  baseWidth: number,
  gapPx = 20,
  topPaddingPx = 24,
  bottomPaddingPx = 48
): { layouts: PageLayoutSlot[]; totalHeight: number; maxWidth: number } {
  const safeCount = Math.max(0, pageCount);
  const metaMap = new Map<number, PageDimension>();
  if (pagesMeta) {
    for (const m of pagesMeta) {
      metaMap.set(m.page_index, m);
    }
  }

  const layouts: PageLayoutSlot[] = [];
  let cursorY = topPaddingPx;
  let maxWidth = baseWidth;

  for (let i = 0; i < safeCount; i++) {
    const meta = metaMap.get(i);
    const ratio =
      meta && meta.width_pt > 0 && meta.height_pt > 0
        ? meta.height_pt / meta.width_pt
        : DEFAULT_ASPECT_RATIO;
    const width = Math.max(120, Math.round(baseWidth));
    const height = Math.max(160, Math.round(width * ratio));
    layouts.push({
      page: i + 1,
      width,
      height,
      top: cursorY,
    });
    if (width > maxWidth) maxWidth = width;
    cursorY += height + (i < safeCount - 1 ? gapPx : 0);
  }

  const totalHeight = safeCount > 0 ? cursorY + bottomPaddingPx : topPaddingPx + bottomPaddingPx;
  return { layouts, totalHeight, maxWidth };
}

export function computeVisiblePageRange(
  layouts: PageLayoutSlot[],
  scrollTop: number,
  viewportHeight: number,
  overscan = 2
): VisiblePageWindow {
  const len = layouts.length;
  if (len === 0) {
    return { startIndex: 0, endIndex: 0, activePage: 1 };
  }

  const viewTop = Math.max(0, scrollTop);
  const viewBottom = viewTop + Math.max(1, viewportHeight);
  const activeAnchor = viewTop + Math.max(1, viewportHeight) * 0.35;

  // Binary search for first page whose bottom >= viewTop
  let lo = 0;
  let hi = len - 1;
  let firstVisible = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const slot = layouts[mid];
    if (slot.top + slot.height < viewTop) {
      lo = mid + 1;
    } else {
      firstVisible = mid;
      hi = mid - 1;
    }
  }

  let lastVisible = firstVisible;
  for (let i = firstVisible; i < len; i++) {
    if (layouts[i].top > viewBottom) break;
    lastVisible = i;
  }

  // Binary search for activePage covering activeAnchor
  lo = 0;
  hi = len - 1;
  let activeIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const slot = layouts[mid];
    if (slot.top <= activeAnchor) {
      activeIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(len - 1, lastVisible + overscan);
  const activePage = Math.max(1, Math.min(len, activeIdx + 1));

  return { startIndex, endIndex, activePage };
}
