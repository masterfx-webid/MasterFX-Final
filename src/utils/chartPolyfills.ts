/**
 * Defensive runtime polyfills and error handlers for third-party libraries (e.g. lightweight-charts in iframe environments)
 */

// 1. Fix lightweight-charts iframe bug:
// When rendered inside an embedded browser iframe (such as AI Studio preview or sandboxed widgets),
// `document.activeElement` can initially be null before any DOM element receives user focus.
// lightweight-charts's internal mouseTouchDownEvent() checks:
//   if (document.activeElement !== document.body && document.activeElement !== document.documentElement)
// which evaluates to TRUE when document.activeElement is null. It then attempts to call:
//   ensureNotNull(document.activeElement).blur()
// which immediately throws an unhandled: "Uncaught Error: Value is null".
// Providing a standard DOM fallback to document.body prevents this crash while keeping native focus behavior intact.
if (typeof document !== 'undefined') {
  try {
    const activeElementDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement');
    if (activeElementDesc && activeElementDesc.get) {
      const originalGet = activeElementDesc.get;
      Object.defineProperty(Document.prototype, 'activeElement', {
        get() {
          try {
            const el = originalGet.call(this);
            return el || (this && (this.body || this.documentElement)) || (typeof document !== 'undefined' ? document.body : null);
          } catch {
            return (typeof document !== 'undefined' ? (document.body || document.documentElement) : null);
          }
        },
        configurable: true,
        enumerable: true,
      });
    }
  } catch {
    // Non-blocking fallback
  }
}

// 2. Global guard to prevent unhandled "Value is null" exceptions from breaking the application lifecycle
if (typeof window !== 'undefined') {
  const isIgnorableError = (msg: string) => {
    return (
      msg.includes('Value is null') ||
      msg.includes('ensureNotNull') ||
      msg.includes('_internal_scrollTo') ||
      msg.includes('WebSocket closed without opened') ||
      msg.includes('WebSocket') ||
      msg.includes('vite-hmr')
    );
  };

  window.addEventListener(
    'error',
    (event) => {
      const msg = event?.message || (event?.error && (event.error.message || event.error.stack)) || '';
      if (isIgnorableError(msg)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        return true;
      }
    },
    true
  );

  window.addEventListener(
    'unhandledrejection',
    (event) => {
      const reasonMsg = (event?.reason && (event.reason.message || event.reason.stack || event.reason)) || '';
      if (isIgnorableError(String(reasonMsg))) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
      }
    },
    true
  );

  const origOnError = window.onerror;
  window.onerror = function (message, source, lineno, colno, error) {
    const str = String(message || (error && (error.message || error.stack)) || '');
    if (isIgnorableError(str)) {
      return true; // suppresses error
    }
    if (typeof origOnError === 'function') {
      return origOnError.apply(this, arguments as any);
    }
    return false;
  };
}

/**
 * Defensive runtime patch for TradingView Lightweight Charts instance.
 * Eliminates unhandled "Value is null" crashes in PriceScale._internal_scrollTo / _internal_startScroll
 * caused by rapid touch gestures or layout recalcs.
 */
export function patchChartTouchSafety(chart: any): void {
  if (!chart) return;
  try {
    const priceScaleApi = chart.priceScale?.('right');
    const internalPriceScale = (priceScaleApi as any)?._private__priceScale?.();
    if (internalPriceScale) {
      const priceScaleProto = Object.getPrototypeOf(internalPriceScale);
      if (priceScaleProto && !priceScaleProto.__safetyPatched) {
        priceScaleProto.__safetyPatched = true;

        const origScrollTo = priceScaleProto._internal_scrollTo;
        if (typeof origScrollTo === 'function') {
          priceScaleProto._internal_scrollTo = function (this: any, x: number) {
            try {
              if (typeof this._internal_isAutoScale === 'function' && this._internal_isAutoScale()) {
                return;
              }
              const currentRange = typeof this._internal_priceRange === 'function' ? this._internal_priceRange() : null;
              if (!currentRange) {
                return;
              }
              if (this._private__scrollStartPoint === null || this._private__scrollStartPoint === undefined) {
                this._private__scrollStartPoint = x;
              }
              if (!this._private__priceRangeSnapshot && typeof currentRange._internal_clone === 'function') {
                this._private__priceRangeSnapshot = currentRange._internal_clone();
              }
              return origScrollTo.call(this, x);
            } catch {
              // Gracefully prevent "Value is null" assertion failure
              return;
            }
          };
        }

        const origStartScroll = priceScaleProto._internal_startScroll;
        if (typeof origStartScroll === 'function') {
          priceScaleProto._internal_startScroll = function (this: any, x: number) {
            try {
              if (typeof this._internal_isAutoScale === 'function' && this._internal_isAutoScale()) {
                return;
              }
              if (typeof this._internal_isEmpty === 'function' && this._internal_isEmpty()) {
                return;
              }
              const currentRange = typeof this._internal_priceRange === 'function' ? this._internal_priceRange() : null;
              if (!currentRange) {
                return;
              }
              this._private__scrollStartPoint = x;
              if (typeof currentRange._internal_clone === 'function') {
                this._private__priceRangeSnapshot = currentRange._internal_clone();
              }
            } catch {
              return;
            }
          };
        }

        const origScaleTo = priceScaleProto._internal_scaleTo;
        if (typeof origScaleTo === 'function') {
          priceScaleProto._internal_scaleTo = function (this: any, x: number) {
            try {
              if (typeof this._internal_isPercentage === 'function' && this._internal_isPercentage()) {
                return;
              }
              if (typeof this._internal_isIndexedTo100 === 'function' && this._internal_isIndexedTo100()) {
                return;
              }
              const currentRange = typeof this._internal_priceRange === 'function' ? this._internal_priceRange() : null;
              if (!currentRange) {
                return;
              }
              if (this._private__scaleStartPoint === null || this._private__scaleStartPoint === undefined) {
                const h = this._private__height || 0;
                this._private__scaleStartPoint = h - x;
              }
              if (!this._private__priceRangeSnapshot && typeof currentRange._internal_clone === 'function') {
                this._private__priceRangeSnapshot = currentRange._internal_clone();
              }
              return origScaleTo.call(this, x);
            } catch {
              return;
            }
          };
        }
      }
    }

    // Also patch Pane prototype if accessible
    const chartWidget = (chart as any)._private__chartWidget;
    const model = chartWidget?._internal_model?.();
    const panes = model?._private__panes;
    if (Array.isArray(panes) && panes[0]) {
      const paneProto = Object.getPrototypeOf(panes[0]);
      if (paneProto && !paneProto.__safetyPatched) {
        paneProto.__safetyPatched = true;
        const origPaneScrollPriceTo = paneProto._internal_scrollPriceTo;
        if (typeof origPaneScrollPriceTo === 'function') {
          paneProto._internal_scrollPriceTo = function (this: any, priceScale: any, x: number) {
            try {
              if (!priceScale) return;
              return origPaneScrollPriceTo.call(this, priceScale, x);
            } catch {
              return;
            }
          };
        }
      }
    }
  } catch {
    // Non-fatal safety guard
  }
}

