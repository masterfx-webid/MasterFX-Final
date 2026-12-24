import React, { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, ArrowDown } from 'lucide-react';

interface FloatingScrollButtonsProps {
  containerRef: React.RefObject<HTMLElement | null>;
  idPrefix: string;
  isActive?: boolean;
  bottomOffset?: string;
  embedded?: boolean;
}

/**
 * Floating Arrow Up / Down scroll controls shared across News, Calendar, TV, Community, and Profile tabs.
 */
export const FloatingScrollButtons: React.FC<FloatingScrollButtonsProps> = React.memo(({
  containerRef,
  idPrefix,
  isActive = true,
  bottomOffset = 'calc(76px + max(10px, env(safe-area-inset-bottom, 0px)))',
  embedded = false,
}) => {
  const [showScrollUp, setShowScrollUp] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    const nextUp = el.scrollTop > 80;
    const nextDown = maxScroll > 100 && el.scrollTop < maxScroll - 80;
    setShowScrollUp((prev) => (prev === nextUp ? prev : nextUp));
    setShowScrollDown((prev) => (prev === nextDown ? prev : nextDown));
  }, [containerRef]);

  useEffect(() => {
    if (!isActive) return;
    const el = containerRef.current;
    if (!el) return;

    const raf = requestAnimationFrame(updateScrollButtons);
    const timer = setTimeout(updateScrollButtons, 250);

    el.addEventListener('scroll', updateScrollButtons, { passive: true });
    window.addEventListener('resize', updateScrollButtons, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateScrollButtons);
      resizeObserver.observe(el);
      if (el.firstElementChild) {
        resizeObserver.observe(el.firstElementChild);
      }
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(updateScrollButtons);
      mutationObserver.observe(el, { childList: true, subtree: true });
    }

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      el.removeEventListener('scroll', updateScrollButtons);
      window.removeEventListener('resize', updateScrollButtons);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [containerRef, isActive, updateScrollButtons]);

  const scrollToTop = useCallback(() => {
    containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [containerRef]);

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [containerRef]);

  const btnSizeClass = embedded ? 'w-10 h-10' : 'w-9 h-9';

  const buttons = (
    <AnimatePresence>
      {showScrollUp && (
        <motion.button
          key={`${idPrefix}-scroll-up`}
          id={`btn_${idPrefix}_scroll_up`}
          initial={{ opacity: 0, scale: 0.85, y: 4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, y: 4 }}
          type="button"
          onClick={scrollToTop}
          aria-label="Gulir ke atas"
          title="Gulir ke atas"
          className={`pointer-events-auto ${btnSizeClass} rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] flex items-center justify-center cursor-pointer active:scale-95 transition-all shadow-md`}
        >
          <ArrowUp className="w-4 h-4" />
        </motion.button>
      )}
      {showScrollDown && (
        <motion.button
          key={`${idPrefix}-scroll-down`}
          id={`btn_${idPrefix}_scroll_down`}
          initial={{ opacity: 0, scale: 0.85, y: 4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, y: 4 }}
          type="button"
          onClick={scrollToBottom}
          aria-label="Gulir ke bawah"
          title="Gulir ke bawah"
          className={`pointer-events-auto ${btnSizeClass} rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] flex items-center justify-center cursor-pointer active:scale-95 transition-all shadow-md`}
        >
          <ArrowDown className="w-4 h-4" />
        </motion.button>
      )}
    </AnimatePresence>
  );

  if (embedded) {
    return (
      <div className="pointer-events-none flex flex-col items-center gap-2">
        {buttons}
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute right-3 sm:right-5 z-20 flex flex-col items-center gap-2"
      style={{ bottom: bottomOffset }}
    >
      {buttons}
    </div>
  );
});

FloatingScrollButtons.displayName = 'FloatingScrollButtons';
