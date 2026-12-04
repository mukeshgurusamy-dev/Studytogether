import { useEffect, useRef } from 'react';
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

function SingleRemoteCursor({ cursor }: { cursor: RemoteCursorState }) {
  const elRef = useRef<HTMLDivElement>(null);
  const pcRef = useRef<PerfectCursor | null>(null);

  useEffect(() => {
    const pc = new PerfectCursor((point: number[]) => {
      const el = elRef.current;
      const parent = el?.parentElement;
      if (el && parent) {
        el.style.transform = `translate3d(${point[0] * parent.clientWidth}px, ${point[1] * parent.clientHeight}px, 0)`;
      }
    });
    pcRef.current = pc;
    return () => pc.dispose();
  }, []);

  useEffect(() => {
    pcRef.current?.addPoint([cursor.x, cursor.y]);
  }, [cursor.x, cursor.y]);

  return (
    <div
      ref={elRef}
      style={{ left: 0, top: 0 }}
      className="pointer-events-none absolute z-20 transition-opacity duration-150"
    >
      {cursor.isLaser ? (
        <div className="flex items-center gap-1.5 -translate-x-1/2 -translate-y-1/2">
          <span className="h-3.5 w-3.5 rounded-full bg-red-500 ring-4 ring-red-500/30" />
          <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs">
            {cursor.displayName}
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full border border-white bg-[#2563EB] shadow-xs" />
          <span className="rounded bg-[#18181B] px-1.5 py-0.5 text-[10px] font-medium text-white shadow-xs">
            {cursor.displayName}
          </span>
        </div>
      )}
    </div>
  );
}

export default function CursorOverlay({ cursors, docId, page }: CursorOverlayProps) {
  const now = Date.now();
  const visible = cursors.filter(
    (c) => c.docId === docId && c.page === page && now - c.updatedAt < 4000
  );

  if (visible.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {visible.map((c) => (
        <SingleRemoteCursor key={c.participantId} cursor={c} />
      ))}
    </div>
  );
}
