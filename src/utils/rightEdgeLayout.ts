export interface RightEdgeObstructionBand {
  top: number;
  bottom: number;
  priority: 'hard' | 'soft';
}

export interface CollectRightEdgeOptions {
  ignoreIds?: string[];
  rightStripPx?: number;
}

export interface SolveRightEdgeTopOptions {
  viewportHeight: number;
  buttonHeight: number;
  preferredRatio?: number;
  obstructions: RightEdgeObstructionBand[];
  minMarginTop?: number;
  minMarginBottom?: number;
}

const DEFAULT_IGNORED_IDS = ['btn_server_iframe_edge_handle'];

const KNOWN_OBSTACLE_SELECTORS = [
  '.fintech-floating-header',
  '.fintech-floating-footer',
  '#chart_header_overlay',
  '#app_bottom_bar',
  '#mobile_bottom_nav',
  '#mobile_bottom_nav_inline',
  '#replay_bar',
  '#corner_arc_menu_dock',
  '#full_menu_drawer',
  '#chart_price_scale_al_buttons',
  '#connection_error_banner',
  '#cloudflare_credit_popup',
  '#cut_mode_notification_banner',
  '#price_scale_live_badge',
  '#drawing_crosshair_price_badge',
  '#order_pricescale_entry_badge',
  '#order_pricescale_tp_badge',
  '#order_pricescale_sl_badge',
  '.fintech-popover',
  '[data-right-edge-obstacle="true"]',
].join(', ');

const INTERACTIVE_CONTROL_SELECTORS = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '[role="switch"]',
  '[role="tab"]',
].join(', ');

const SHEET_DIALOG_SELECTORS = '[role="dialog"], .fintech-sheet, #server_iframe_drawer_container';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function isElementVisible(el: Element, ignoreSet: Set<string>): boolean {
  if (!el.isConnected) return false;

  for (const ignoredId of ignoreSet) {
    if (el.id === ignoredId || el.closest(`#${ignoredId}`)) {
      return false;
    }
  }

  // Never scan inside hidden preload iframe wrappers or host wrapper directly
  if (
    el.id === 'masterfx_server_iframe_host' ||
    el.id.startsWith('masterfx_server_iframe_preload_') ||
    el.closest('[id^="masterfx_server_iframe_preload_"]')
  ) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0.5 || rect.height <= 0.5) return false;

  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  const style = view.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const opacity = parseFloat(style.opacity || '1');
  if (Number.isFinite(opacity) && opacity <= 0.02) return false;

  return true;
}

function mergeBands(bands: RightEdgeObstructionBand[]): RightEdgeObstructionBand[] {
  if (bands.length <= 1) return bands;

  const byPriority = (priority: 'hard' | 'soft') => {
    const filtered = bands
      .filter((b) => b.priority === priority && b.bottom > b.top)
      .sort((a, b) => a.top - b.top);
    const merged: RightEdgeObstructionBand[] = [];
    for (const band of filtered) {
      const prev = merged[merged.length - 1];
      if (prev && band.top <= prev.bottom + 2) {
        prev.bottom = Math.max(prev.bottom, band.bottom);
      } else {
        merged.push({ ...band });
      }
    }
    return merged;
  };

  return [...byPriority('hard'), ...byPriority('soft')];
}

export function collectRightEdgeObstructions(
  doc: Document = document,
  options: CollectRightEdgeOptions = {}
): RightEdgeObstructionBand[] {
  const win = doc.defaultView;
  if (!win) return [];

  const vw = win.innerWidth || doc.documentElement?.clientWidth || 0;
  const vh = win.innerHeight || doc.documentElement?.clientHeight || 0;
  if (vw <= 0 || vh <= 0) return [];

  const rightStripPx = options.rightStripPx ?? 68;
  const rightStripLeft = Math.max(0, vw - rightStripPx);
  const ignoreSet = new Set<string>([...DEFAULT_IGNORED_IDS, ...(options.ignoreIds || [])]);

  const rawBands: RightEdgeObstructionBand[] = [];

  const pushBand = (
    rawTop: number,
    rawBottom: number,
    priority: 'hard' | 'soft',
    padY = 6
  ) => {
    const top = clamp(Math.floor(rawTop - padY), 0, vh);
    const bottom = clamp(Math.ceil(rawBottom + padY), 0, vh);
    if (bottom - top >= 2) {
      rawBands.push({ top, bottom, priority });
    }
  };

  // 1. Open modals, bottom sheets, dialogs
  const sheets = doc.querySelectorAll(SHEET_DIALOG_SELECTORS);
  for (let i = 0; i < sheets.length; i++) {
    const el = sheets[i];
    if (!isElementVisible(el, ignoreSet)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.right < rightStripLeft || rect.left > vw) continue;

    const isFullScreenModal = rect.top <= 12 && rect.bottom >= vh - 12 && rect.width >= vw * 0.85;
    if (isFullScreenModal) {
      // For full-screen overlays, let their internal header/footer/buttons define hard bands
      continue;
    }

    // Protect sheet header & top border strongly so the right-edge handle clears close buttons
    pushBand(rect.top, Math.min(rect.bottom, rect.top + 68), 'hard', 8);
    // Keep sheet body soft so backdrop space above/below a sheet is strongly preferred
    pushBand(rect.top, rect.bottom, 'soft', 6);
  }

  // 2. Known headers, footers, docks, chart HUDs, and price-scale badges
  const knownObstacles = doc.querySelectorAll(KNOWN_OBSTACLE_SELECTORS);
  for (let i = 0; i < knownObstacles.length; i++) {
    const el = knownObstacles[i];
    if (!isElementVisible(el, ignoreSet)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.right < rightStripLeft || rect.left > vw) continue;

    // Avoid huge wrapper containers > 140px tall unless explicitly marked as an obstacle
    if (
      rect.height > 140 &&
      el.getAttribute('data-right-edge-obstacle') !== 'true' &&
      !el.matches('#full_menu_drawer, #chart_header_overlay, #corner_arc_menu_dock')
    ) {
      continue;
    }

    pushBand(rect.top, rect.bottom, 'hard', 6);
  }

  // 3. Compact interactive controls & capsule controls near the right edge
  const controls = doc.querySelectorAll(INTERACTIVE_CONTROL_SELECTORS);
  for (let i = 0; i < controls.length; i++) {
    const el = controls[i];
    if (!isElementVisible(el, ignoreSet)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.right < rightStripLeft || rect.left > vw) continue;

    const isCompactOrChrome =
      rect.width <= Math.min(260, vw * 0.62) ||
      rect.height <= 54 ||
      Boolean(
        el.closest('header, nav, footer, .fintech-capsule, .fintech-floating-header, .fintech-floating-footer')
      );

    if (!isCompactOrChrome) continue;
    pushBand(rect.top, rect.bottom, 'hard', 6);
  }

  return mergeBands(rawBands);
}

function measureOverlapPx(aTop: number, aBottom: number, bTop: number, bBottom: number): number {
  const overlap = Math.min(aBottom, bBottom) - Math.max(aTop, bTop);
  return overlap > 0 ? overlap : 0;
}

export function solveSafeRightEdgeTop({
  viewportHeight,
  buttonHeight,
  preferredRatio = 0.44,
  obstructions,
  minMarginTop = 12,
  minMarginBottom = 12,
}: SolveRightEdgeTopOptions): number {
  if (viewportHeight <= 0) return 0;

  const minTop = clamp(minMarginTop, 0, Math.max(0, viewportHeight - buttonHeight));
  const maxTop = Math.max(minTop, viewportHeight - buttonHeight - minMarginBottom);
  const preferredTop = clamp(
    Math.round(viewportHeight * preferredRatio - buttonHeight / 2),
    minTop,
    maxTop
  );

  if (!obstructions || obstructions.length === 0) {
    return preferredTop;
  }

  const candidates = new Set<number>([preferredTop, minTop, maxTop]);

  for (const band of obstructions) {
    candidates.add(clamp(Math.floor(band.top - buttonHeight - 8), minTop, maxTop));
    candidates.add(clamp(Math.ceil(band.bottom + 8), minTop, maxTop));
  }

  for (let y = minTop; y <= maxTop; y += 16) {
    candidates.add(y);
  }

  let bestTop = preferredTop;
  let bestScore: [number, number, number] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];

  for (const candidateTop of candidates) {
    const candidateBottom = candidateTop + buttonHeight;
    let hardOverlap = 0;
    let softOverlap = 0;

    for (const band of obstructions) {
      const ov = measureOverlapPx(candidateTop, candidateBottom, band.top, band.bottom);
      if (ov <= 0) continue;
      if (band.priority === 'hard') {
        hardOverlap += ov;
      } else {
        softOverlap += ov;
      }
    }

    const distance = Math.abs(candidateTop - preferredTop);

    const isBetter =
      hardOverlap < bestScore[0] - 0.5 ||
      (Math.abs(hardOverlap - bestScore[0]) <= 0.5 &&
        (softOverlap < bestScore[1] - 0.5 ||
          (Math.abs(softOverlap - bestScore[1]) <= 0.5 && distance < bestScore[2])));

    if (isBetter) {
      bestTop = candidateTop;
      bestScore = [hardOverlap, softOverlap, distance];
    }
  }

  return Math.round(bestTop);
}
