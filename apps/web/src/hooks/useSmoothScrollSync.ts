import { useEffect, useRef, type RefObject } from 'react';
import { ROOM_LIMITS } from '@studytogether/shared';

export interface ScrollSyncTarget {
  scrollRatioY: number;
  scrollRatioX: number;
  updatedAt?: number;
}

interface UseSmoothScrollSyncOptions {
  containerRef: RefObject<HTMLElement | null>;
  isCreator: boolean;
  followPresenter: boolean;
  syncedScroll?: ScrollSyncTarget;
  onSendScroll?: (ratioY: number, ratioX: number) => void;
}

export function useSmoothScrollSync({
  containerRef,
  isCreator,
  followPresenter,
  syncedScroll,
  onSendScroll,
}: UseSmoothScrollSyncOptions) {
  const lastSentRef = useRef(0);
  const onSendRef = useRef(onSendScroll);
  onSendRef.current = onSendScroll;

  // Creator: stream normalized scroll ratio at ~30 Hz
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !isCreator || !onSendRef.current) return;

    const handleScroll = () => {
      const now = performance.now();
      if (now - lastSentRef.current < ROOM_LIMITS.CURSOR_THROTTLE_MS) return;
      lastSentRef.current = now;
      const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
      const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
      const ratioY = maxY > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxY)) : 0;
      const ratioX = maxX > 0 ? Math.min(1, Math.max(0, el.scrollLeft / maxX)) : 0;
      onSendRef.current?.(ratioY, ratioX);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, [containerRef, isCreator]);

  // Follower: smooth 60-240fps exponential-damped glide to presenter's exact scroll ratio
  useEffect(() => {
    const el = containerRef.current;
    if (!el || isCreator || !followPresenter || !syncedScroll) return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
      const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
      const targetY = syncedScroll.scrollRatioY * maxY;
      const targetX = syncedScroll.scrollRatioX * maxX;

      const diffY = targetY - el.scrollTop;
      const diffX = targetX - el.scrollLeft;

      if (Math.abs(diffY) < 0.8 && Math.abs(diffX) < 0.8) {
        el.scrollTop = targetY;
        el.scrollLeft = targetX;
        return;
      }

      const alpha = 1 - Math.exp(-18 * dt);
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
    syncedScroll?.updatedAt,
  ]);
}
