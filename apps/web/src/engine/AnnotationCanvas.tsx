import { useEffect, useMemo, useRef } from 'react';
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
    kind: 'stroke' | 'highlighter' | 'shape' | 'text' | 'erase';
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
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const shapeEndRef = useRef<{ x: number; y: number } | null>(null);
  const lastCursorSentRef = useRef(0);
  const rbushRef = useRef(new RBush<SpatialOpItem>());

  const operations = useRoomStore((s) => s.operations);
  const questions = useRoomStore((s) => s.questions);
  const activeTool = useRoomStore((s) => s.tool);

  // Keep latest callbacks in refs so parent re-renders (e.g. remote cursor ticks)
  // never tear down the 120Hz rAF loop or wipe the active canvas.
  const onCommitOpRef = useRef(onCommitOp);
  const onCursorMoveRef = useRef(onCursorMove);
  const onAskPinRef = useRef(onAskPin);
  onCommitOpRef.current = onCommitOp;
  onCursorMoveRef.current = onCursorMove;
  onAskPinRef.current = onAskPin;

  const pageOps = useMemo(
    () =>
      operations.filter(
        (o) => o.docId === docId && o.docVersion === docVersion && o.page === page
      ),
    [operations, docId, docVersion, page]
  );
  const pageQuestions = useMemo(
    () =>
      questions.filter(
        (q) =>
          q.doc_id === docId &&
          q.doc_version === docVersion &&
          q.page === page &&
          q.anchor_x !== null
      ),
    [questions, docId, docVersion, page]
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
      } else if (op.kind === 'shape') {
        const s = op.payload as {
          shape: 'rect' | 'arrow';
          x1: number;
          y1: number;
          x2: number;
          y2: number;
          color: string;
          size: number;
        };
        const x1 = s.x1 * rect.width;
        const y1 = s.y1 * rect.height;
        const x2 = s.x2 * rect.width;
        const y2 = s.y2 * rect.height;
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (s.shape === 'rect') {
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        } else {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const head = 10 + s.size;
          ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
        }
        ctx.restore();
        tree.insert({
          minX: Math.min(s.x1, s.x2),
          minY: Math.min(s.y1, s.y2),
          maxX: Math.max(s.x1, s.x2),
          maxY: Math.max(s.y1, s.y2),
          opId: op.opId,
        });
      } else if (op.kind === 'text') {
        const t = op.payload as {
          x: number;
          y: number;
          text: string;
          color: string;
          fontSize: number;
        };
        const px = t.x * rect.width;
        const py = t.y * rect.height;
        ctx.save();
        ctx.fillStyle = t.color;
        ctx.font = `600 ${t.fontSize}px Inter, system-ui, sans-serif`;
        ctx.fillText(t.text, px, py);
        ctx.restore();
        tree.insert({
          minX: Math.max(0, t.x - 0.02),
          minY: Math.max(0, t.y - 0.03),
          maxX: Math.min(1, t.x + 0.15),
          maxY: Math.min(1, t.y + 0.02),
          opId: op.opId,
        });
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

    const ctx = active.getContext('2d', { alpha: true });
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
      } else if (isDrawingRef.current && shapeStartRef.current && shapeEndRef.current) {
        const { color, strokeSize, tool } = useRoomStore.getState();
        const x1 = shapeStartRef.current.x * r.width;
        const y1 = shapeStartRef.current.y * r.height;
        const x2 = shapeEndRef.current.x * r.width;
        const y2 = shapeEndRef.current.y * r.height;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = strokeSize;
        if (tool === 'rect') {
          ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        } else if (tool === 'arrow') {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.restore();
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
        onAskPinRef.current(pt[0], pt[1]);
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
          onCommitOpRef.current({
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
      } else if (tool === 'arrow' || tool === 'rect') {
        isDrawingRef.current = true;
        shapeStartRef.current = { x: pt[0], y: pt[1] };
        shapeEndRef.current = { x: pt[0], y: pt[1] };
      } else if (tool === 'text') {
        const text = window.prompt('Enter label text:');
        if (text && text.trim()) {
          const { color } = useRoomStore.getState();
          onCommitOpRef.current({
            opId: crypto.randomUUID(),
            docId,
            docVersion,
            page,
            kind: 'text',
            payload: { x: pt[0], y: pt[1], text: text.trim(), color, fontSize: 16 },
          });
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const { tool } = useRoomStore.getState();
      const now = performance.now();
      const pt = normalize(e.clientX, e.clientY, e.pressure);

      if ((canEdit || tool === 'laser') && now - lastCursorSentRef.current >= ROOM_LIMITS.CURSOR_THROTTLE_MS) {
        lastCursorSentRef.current = now;
        onCursorMoveRef.current(pt[0], pt[1], tool === 'laser');
      }

      if (!isDrawingRef.current) return;
      if (tool === 'arrow' || tool === 'rect') {
        shapeEndRef.current = { x: pt[0], y: pt[1] };
        return;
      }
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        currentPointsRef.current.push(normalize(ev.clientX, ev.clientY, ev.pressure));
      }
    };

    const onPointerUp = () => {
      if (!isDrawingRef.current) return;
      isDrawingRef.current = false;
      const { tool, color, strokeSize } = useRoomStore.getState();

      if ((tool === 'arrow' || tool === 'rect') && shapeStartRef.current && shapeEndRef.current) {
        const s = shapeStartRef.current;
        const end = shapeEndRef.current;
        shapeStartRef.current = null;
        shapeEndRef.current = null;
        onCommitOpRef.current({
          opId: crypto.randomUUID(),
          docId,
          docVersion,
          page,
          kind: 'shape',
          payload: { shape: tool, x1: s.x, y1: s.y, x2: end.x, y2: end.y, color, size: strokeSize },
        });
        return;
      }

      const pts = currentPointsRef.current;
      currentPointsRef.current = [];
      if (pts.length === 0) return;

      onCommitOpRef.current({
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
  }, [canEdit, docId, docVersion, page]);

  const cursorClass =
    activeTool === 'ask_pin'
      ? 'cursor-crosshair'
      : !canEdit
      ? 'cursor-default'
      : activeTool === 'select'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'text'
      ? 'cursor-text'
      : activeTool === 'eraser'
      ? 'cursor-cell'
      : activeTool === 'laser'
      ? 'cursor-pointer'
      : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none"
      style={{ touchAction: 'none' }}
    >
      <canvas ref={staticCanvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      <canvas ref={activeCanvasRef} className={`absolute inset-0 h-full w-full ${cursorClass}`} />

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
