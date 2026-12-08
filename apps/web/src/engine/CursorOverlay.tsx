import { useEffect, useRef, useState } from 'react';
import { PerfectCursor } from 'perfect-cursors';

export interface RemoteCursorState {
  participantId: string;
  displayName: string;
  docId: string;
  page: number;
  x: number;
  y: number;
  isLaser: boolean;
  updatedAt: number;
}

interface CursorOverlayProps {
  cursors: RemoteCursorState[];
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
  const pcRef = useRef<PerfectCursor | null>(null);
  const color = colorForParticipant(cursor.participantId);

  useEffect(() => {
    const el = elRef.current;
    const parent = el?.parentElement;
    if (el && parent) {
      el.style.transform = `translate3d(${cursor.x * parent.clientWidth}px, ${cursor.y * parent.clientHeight}px, 0)`;
    }

    const pc = new PerfectCursor((point: number[]) => {
      const node = elRef.current;
      const box = node?.parentElement;
      if (node && box) {
        node.style.transform = `translate3d(${point[0] * box.clientWidth}px, ${point[1] * box.clientHeight}px, 0)`;
      }
    });
    pcRef.current = pc;
    pc.addPoint([cursor.x, cursor.y]);
    return () => pc.dispose();
    // Mount once per participantId so PerfectCursor keeps smooth velocity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    pcRef.current?.addPoint([cursor.x, cursor.y]);
  }, [cursor.x, cursor.y]);

  const label = cursor.displayName?.trim() || 'Editor';

  return (
    <div
      ref={elRef}
      style={{ left: 0, top: 0, willChange: 'transform' }}
      className={`pointer-events-none absolute z-30 transition-opacity duration-300 ${
        fading ? 'opacity-30' : 'opacity-100'
      }`}
    >
      {cursor.isLaser ? (
        <div className="flex items-center gap-1.5 -translate-x-1/2 -translate-y-1/2">
          <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-red-500 ring-4 ring-red-500/30" />
          <span className="whitespace-nowrap rounded-md bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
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
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (cursors.length === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [cursors.length]);

  const visible = cursors.filter(
    (c) => c.docId === docId && c.page === page && now - c.updatedAt < 6500
  );

  if (visible.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {visible.map((c) => (
        <SingleRemoteCursor
          key={c.participantId}
          cursor={c}
          fading={now - c.updatedAt > 4800}
        />
      ))}
    </div>
  );
}
