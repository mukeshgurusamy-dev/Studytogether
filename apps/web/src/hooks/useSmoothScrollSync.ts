import { useEffect, useRef, type RefObject } from 'react';
import { ROOM_LIMITS } from '@studytogether/shared';

export interface ScrollSyncTarget {
  scrollRatioY: number;
  scrollRatioX: number;
  zoom?: number;
  updatedAt?: number;
}

interface UseSmoothScrollSyncOptions {
  containerRef: RefObject<HTMLElement | null>;
  isCreator: boolean;
  followPresenter: boolean;
  syncedScroll?: ScrollSyncTarget;
  onSendScroll?: (ratioY: number, ratioX: number) => void;
  /** Re-run DOM listener attachment whenever conditional children mount/swap (e.g. loading -> preview -> edit) */
  bindKey?: unknown;
}

export function useSmoothScrollSync({
  containerRef,
  isCreator,
  followPresenter,
  syncedScroll,
  onSendScroll,
  bindKey,
}: UseSmoothScrollSyncOptions) {
  const lastSentRef = useRef(0);
  const onSendRef = useRef(onSendScroll);
  onSendRef.current = onSendScroll;

  // Creator: stream normalized scroll ratio at ~30 Hz + guaranteed trailing flush so resting position is 100% exact
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !isCreator) return;

    let trailingTimer: number | undefined;

    const emitNow = () => {
      if (!onSendRef.current) return;
      const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
      const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
      const ratioY = maxY > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxY)) : 0;
      const ratioX = maxX > 0 ? Math.min(1, Math.max(0, el.scrollLeft / maxX)) : 0;
      onSendRef.current(ratioY, ratioX);
    };

    const handleScroll = () => {
      if (!onSendRef.current) return;
      const now = performance.now();
      const elapsed = now - lastSentRef.current;
      if (elapsed >= ROOM_LIMITS.CURSOR_THROTTLE_MS) {
        lastSentRef.current = now;
        if (trailingTimer !== undefined) {
          window.clearTimeout(trailingTimer);
          trailingTimer = undefined;
        }
        emitNow();
      } else if (trailingTimer === undefined) {
        trailingTimer = window.setTimeout(() => {
          trailingTimer = undefined;
          lastSentRef.current = performance.now();
          emitNow();
        }, ROOM_LIMITS.CURSOR_THROTTLE_MS + 8);
      }
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      if (trailingTimer !== undefined) window.clearTimeout(trailingTimer);
      el.removeEventListener('scroll', handleScroll);
    };
  }, [containerRef, isCreator, bindKey]);

  // Follower: smooth 60-240fps exponential-damped glide to presenter's exact scroll ratio
  useEffect(() => {
    const el = containerRef.current;
    if (!el || isCreator || !followPresenter || !syncedScroll) return;

    let rafId = 0;
    let lastTs = performance.now();
    const startedAt = lastTs;

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
      const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
      const targetY = syncedScroll.scrollRatioY * maxY;
      const targetX = syncedScroll.scrollRatioX * maxX;

      const diffY = targetY - el.scrollTop;
      const diffX = targetX - el.scrollLeft;

      // Keep settling for at least 180ms after zoom/content changes so layout resize finishes cleanly
      if (Math.abs(diffY) < 0.8 && Math.abs(diffX) < 0.8 && now - startedAt > 180) {
        el.scrollTop = targetY;
        el.scrollLeft = targetX;
        return;
      }

      const alpha = 1 - Math.exp(-20 * dt);
      el.scrollTop += diffY * alpha;
      el.scrollLeft += diffX * alpha;
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    containerRef,
    isCreator,
    followPresenter,
    syncedScroll?.scrollRatioY,
    syncedScroll?.scrollRatioX,
    syncedScroll?.zoom,
    syncedScroll?.updatedAt,
    bindKey,
  ]);
}
