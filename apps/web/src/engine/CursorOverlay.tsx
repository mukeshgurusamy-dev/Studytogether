import { useEffect, useRef, useState } from 'react';
import {
  getAllEphemeralCursors,
  getEphemeralCursor,
  subscribeCursorPresence,
  type EphemeralCursor,
} from './live-presence';

export type RemoteCursorState = EphemeralCursor;

interface CursorOverlayProps {
  cursors?: RemoteCursorState[];
  docId: string;
  page: number;
}

const CURSOR_PALETTE = [
  '#2563EB', // Cobalt
  '#0D9488', // Teal
  '#7C3AED', // Violet
  '#EA580C', // Orange
  '#DB2777', // Pink
  '#059669', // Emerald
];

function colorForParticipant(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return CURSOR_PALETTE[Math.abs(hash) % CURSOR_PALETTE.length];
}

function SingleRemoteCursor({
  cursor,
  fading,
}: {
  cursor: RemoteCursorState;
  fading: boolean;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef({ x: cursor.x, y: cursor.y });
  const color = colorForParticipant(cursor.participantId);

  useEffect(() => {
    const el = elRef.current;
    const parent = el?.parentElement;
    if (el && parent) {
      el.style.transform = `translate3d(${currentRef.current.x * parent.clientWidth}px, ${currentRef.current.y * parent.clientHeight}px, 0)`;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const latest = getEphemeralCursor(cursor.participantId);
      const tgtX = latest ? latest.x : cursor.x;
      const tgtY = latest ? latest.y : cursor.y;

      // Framerate-independent exponential smoothing (k = 34 -> ultra-snappy on 60/120/144/240Hz)
      const alpha = 1 - Math.exp(-34 * dt);
      const curr = currentRef.current;
      curr.x += (tgtX - curr.x) * alpha;
      curr.y += (tgtY - curr.y) * alpha;

      const node = elRef.current;
      const box = node?.parentElement;
      if (node && box) {
        node.style.transform = `translate3d(${curr.x * box.clientWidth}px, ${curr.y * box.clientHeight}px, 0)`;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cursor.participantId]);

  const label = cursor.displayName?.trim() || 'Editor';

  return (
    <div
      ref={elRef}
      style={{ left: 0, top: 0, willChange: 'transform' }}
      className={`pointer-events-none absolute z-30 transition-opacity duration-500 ${
        fading ? 'opacity-25' : 'opacity-100'
      }`}
    >
      {cursor.isLaser ? (
        <div className="relative">
          <span className="block h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 ring-4 ring-red-500/35 shadow-sm" />
          <span className="absolute left-3 top-0 -translate-y-1/2 whitespace-nowrap rounded-md bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
            {label}
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-0.5">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            className="shrink-0 drop-shadow-xs"
          >
            <path
              d="M2.2 1.5L13.5 7.4L8.2 9.1L6.1 14.3L2.2 1.5Z"
              fill={color}
              stroke="#FFFFFF"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
          <span
            style={{ backgroundColor: color }}
            className="mt-2 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-sm"
          >
            {label}
          </span>
        </div>
      )}
    </div>
  );
}

export default function CursorOverlay({ cursors, docId, page }: CursorOverlayProps) {
  const [tickVersion, setTickVersion] = useState(0);

  useEffect(() => {
    return subscribeCursorPresence(() => setTickVersion((v) => v + 1));
  }, []);

  const allCursors = cursors && cursors.length > 0 ? cursors : getAllEphemeralCursors();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (allCursors.length === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [allCursors.length, tickVersion]);

  const visible = allCursors.filter(
    (c) => c.docId === docId && c.page === page && now - c.updatedAt < 10000
  );

  if (visible.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {visible.map((c) => (
        <SingleRemoteCursor
          key={c.participantId}
          cursor={c}
          fading={now - c.updatedAt > 7500}
        />
      ))}
    </div>
  );
}
