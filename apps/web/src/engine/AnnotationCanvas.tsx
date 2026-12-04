import { useEffect, useRef } from 'react';
import RBush from 'rbush';
import { ROOM_LIMITS } from '@studytogether/shared';
import { useRoomStore, type RoomOperation } from '../store/useRoomStore';
import { renderNormalizedStrokeToCanvas, type NormalizedPoint } from './ink-utils';

interface SpatialOpItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  opId: string;
}

interface AnnotationCanvasProps {
  docId: string;
  docVersion: number;
  page: number;
  canEdit: boolean;
  onCommitOp: (op: {
    opId: string;
    docId: string;
    docVersion: number;
    page: number;
    kind: 'stroke' | 'highlighter' | 'erase';
    payload: unknown;
  }) => void;
  onCursorMove: (x: number, y: number, isLaser: boolean) => void;
  onAskPin: (x: number, y: number) => void;
}

export default function AnnotationCanvas({
  docId,
  docVersion,
  page,
  canEdit,
  onCommitOp,
  onCursorMove,
  onAskPin,
}: AnnotationCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement>(null);

  // Hot-path refs (zero React re-renders during 120Hz pointermove)
  const isDrawingRef = useRef(false);
  const currentPointsRef = useRef<NormalizedPoint[]>([]);
  const lastCursorSentRef = useRef(0);
  const rbushRef = useRef(new RBush<SpatialOpItem>());

  const operations = useRoomStore((s) => s.operations);
  const questions = useRoomStore((s) => s.questions);

  const pageOps = operations.filter(
    (o) => o.docId === docId && o.docVersion === docVersion && o.page === page
  );
  const pageQuestions = questions.filter(
    (q) => q.doc_id === docId && q.doc_version === docVersion && q.page === page && q.anchor_x !== null
  );

  // Redraw static layer & rebuild RBush spatial index only when committed ops change
  useEffect(() => {
    const canvas = staticCanvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = container.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const tree = new RBush<SpatialOpItem>();
    const erasedIds = new Set<string>();
    for (const op of pageOps) {
      if (op.kind === 'erase') {
        const ids = (op.payload as { targetOpIds?: string[] })?.targetOpIds ?? [];
        ids.forEach((id) => erasedIds.add(id));
      }
    }

    for (const op of pageOps) {
      if (op.kind === 'erase' || erasedIds.has(op.opId)) continue;
      if (op.kind === 'stroke' || op.kind === 'highlighter') {
        const p = op.payload as { points: NormalizedPoint[]; color: string; size: number };
        renderNormalizedStrokeToCanvas(
          ctx,
          p.points,
          rect.width,
          rect.height,
          p.color,
          p.size,
          op.kind === 'highlighter'
        );
        let minX = 1, minY = 1, maxX = 0, maxY = 0;
        for (const [x, y] of p.points) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        tree.insert({ minX, minY, maxX, maxY, opId: op.opId });
      }
    }
    rbushRef.current = tree;
  }, [pageOps, docId, docVersion, page]);

  // Active 120Hz pointer loop
  useEffect(() => {
    const active = activeCanvasRef.current;
    const container = containerRef.current;
    if (!active || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = container.getBoundingClientRect();
    active.width = Math.max(1, Math.floor(rect.width * dpr));
    active.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = active.getContext('2d', { desynchronized: true });
    if (!ctx) return;

    let rafId = 0;
    const drawActiveFrame = () => {
      const r = container.getBoundingClientRect();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);

      if (isDrawingRef.current && currentPointsRef.current.length > 0) {
        const { color, strokeSize, tool } = useRoomStore.getState();
        renderNormalizedStrokeToCanvas(
          ctx,
          currentPointsRef.current,
          r.width,
          r.height,
          color,
          strokeSize,
          tool === 'highlighter'
        );
      }
      rafId = requestAnimationFrame(drawActiveFrame);
    };
    rafId = requestAnimationFrame(drawActiveFrame);

    const normalize = (clientX: number, clientY: number, pressure: number): NormalizedPoint => {
      const r = container.getBoundingClientRect();
      return [
        Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width))),
        Math.min(1, Math.max(0, (clientY - r.top) / Math.max(1, r.height))),
        pressure || 0.5,
      ];
    };

    const onPointerDown = (e: PointerEvent) => {
      const { tool } = useRoomStore.getState();
      const pt = normalize(e.clientX, e.clientY, e.pressure);

      if (tool === 'ask_pin') {
        onAskPin(pt[0], pt[1]);
        return;
      }
      if (!canEdit) return;

      if (tool === 'eraser') {
        const hits = rbushRef.current.search({
          minX: pt[0] - 0.02,
          minY: pt[1] - 0.02,
          maxX: pt[0] + 0.02,
          maxY: pt[1] + 0.02,
        });
        if (hits.length > 0) {
          onCommitOp({
            opId: crypto.randomUUID(),
            docId,
            docVersion,
            page,
            kind: 'erase',
            payload: { targetOpIds: hits.map((h) => h.opId) },
          });
        }
        return;
      }

      if (tool === 'pen' || tool === 'highlighter') {
        isDrawingRef.current = true;
        currentPointsRef.current = [pt];
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const { tool } = useRoomStore.getState();
      const now = performance.now();
      const pt = normalize(e.clientX, e.clientY, e.pressure);

      if (now - lastCursorSentRef.current >= ROOM_LIMITS.CURSOR_THROTTLE_MS) {
        lastCursorSentRef.current = now;
        onCursorMove(pt[0], pt[1], tool === 'laser');
      }

      if (!isDrawingRef.current) return;
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        currentPointsRef.current.push(normalize(ev.clientX, ev.clientY, ev.pressure));
      }
    };

    const onPointerUp = () => {
      if (!isDrawingRef.current) return;
      isDrawingRef.current = false;
      const pts = currentPointsRef.current;
      currentPointsRef.current = [];
      if (pts.length === 0) return;

      const { tool, color, strokeSize } = useRoomStore.getState();
      onCommitOp({
        opId: crypto.randomUUID(),
        docId,
        docVersion,
        page,
        kind: tool === 'highlighter' ? 'highlighter' : 'stroke',
        payload: { points: pts, color, size: strokeSize },
      });
    };

    active.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      cancelAnimationFrame(rafId);
      active.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [canEdit, docId, docVersion, page, onCommitOp, onCursorMove, onAskPin]);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none"
      style={{ touchAction: 'none' }}
    >
      <canvas ref={staticCanvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      <canvas ref={activeCanvasRef} className="absolute inset-0 h-full w-full cursor-crosshair" />

      {/* Spatial Question Pins */}
      {pageQuestions.map((q, idx) => (
        <div
          key={q.id}
          title={q.body}
          style={{
            left: `${(q.anchor_x ?? 0.5) * 100}%`,
            top: `${(q.anchor_y ?? 0.5) * 100}%`,
          }}
          className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full border border-white bg-[#2563EB] text-[11px] font-bold text-white shadow-sm"
        >
          {idx + 1}
        </div>
      ))}
    </div>
  );
}
