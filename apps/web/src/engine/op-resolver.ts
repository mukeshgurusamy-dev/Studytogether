import type { RoomOperation } from '../store/useRoomStore';
import type { NormalizedPoint } from './ink-utils';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Resolves an ordered list of page operations into the final drawable elements
 * by filtering erased targets and folding `move` and `edit_text` ops in sequence order.
 * Because `move` and `edit_text` are separate append-only operations, undoing a move
 * restores the previous position without deleting the element, and redoing brings it back.
 */
export function resolveDrawableOperations(pageOps: RoomOperation[]): RoomOperation[] {
  const erasedIds = new Set<string>();
  for (const op of pageOps) {
    if (op.kind === 'erase') {
      const ids = (op.payload as { targetOpIds?: string[] } | undefined)?.targetOpIds ?? [];
      ids.forEach((id) => erasedIds.add(id));
    }
  }

  const ordered: RoomOperation[] = [];
  const byId = new Map<string, RoomOperation>();

  for (const op of pageOps) {
    if (op.kind === 'erase' || erasedIds.has(op.opId)) continue;

    if (op.kind === 'move') {
      const m = op.payload as { targetOpId?: string; dx?: number; dy?: number } | undefined;
      if (!m?.targetOpId || typeof m.dx !== 'number' || typeof m.dy !== 'number') continue;
      const target = byId.get(m.targetOpId);
      if (!target) continue;

      if (target.kind === 'stroke' || target.kind === 'highlighter') {
        const p = target.payload as { points: NormalizedPoint[]; color: string; size: number };
        target.payload = {
          ...p,
          points: p.points.map(([x, y, pr]) => [clamp01(x + m.dx!), clamp01(y + m.dy!), pr]),
        };
      } else if (target.kind === 'shape') {
        const s = target.payload as {
          shape: 'rect' | 'arrow';
          x1: number;
          y1: number;
          x2: number;
          y2: number;
          color: string;
          size: number;
        };
        target.payload = {
          ...s,
          x1: clamp01(s.x1 + m.dx),
          y1: clamp01(s.y1 + m.dy),
          x2: clamp01(s.x2 + m.dx),
          y2: clamp01(s.y2 + m.dy),
        };
      } else if (target.kind === 'text') {
        const t = target.payload as {
          x: number;
          y: number;
          text: string;
          color: string;
          fontSize: number;
        };
        target.payload = {
          ...t,
          x: clamp01(t.x + m.dx),
          y: clamp01(t.y + m.dy),
        };
      }
      continue;
    }

    if (op.kind === 'edit_text') {
      const e = op.payload as
        | { targetOpId?: string; text?: string; fontSize?: number; color?: string }
        | undefined;
      if (!e?.targetOpId || typeof e.text !== 'string') continue;
      const target = byId.get(e.targetOpId);
      if (target && target.kind === 'text') {
        const t = target.payload as {
          x: number;
          y: number;
          text: string;
          color: string;
          fontSize: number;
        };
        target.payload = {
          ...t,
          text: e.text,
          ...(typeof e.fontSize === 'number' ? { fontSize: e.fontSize } : {}),
          ...(typeof e.color === 'string' ? { color: e.color } : {}),
        };
      }
      continue;
    }

    if (op.kind === 'edit_style') {
      const e = op.payload as
        | { targetOpId?: string; size?: number; fontSize?: number; color?: string }
        | undefined;
      if (!e?.targetOpId) continue;
      const target = byId.get(e.targetOpId);
      if (!target) continue;
      if (target.kind === 'stroke' || target.kind === 'highlighter' || target.kind === 'shape') {
        const p = target.payload as { size: number; color: string; [k: string]: unknown };
        target.payload = {
          ...p,
          ...(typeof e.size === 'number' ? { size: e.size } : {}),
          ...(typeof e.color === 'string' ? { color: e.color } : {}),
        };
      } else if (target.kind === 'text') {
        const t = target.payload as { fontSize: number; color: string; [k: string]: unknown };
        target.payload = {
          ...t,
          ...(typeof e.fontSize === 'number' ? { fontSize: e.fontSize } : {}),
          ...(typeof e.color === 'string' ? { color: e.color } : {}),
        };
      }
      continue;
    }

    // Clone base drawable op so mutations during fold never mutate store objects
    const clone: RoomOperation = { ...op };
    ordered.push(clone);
    byId.set(clone.opId, clone);
  }

  return ordered;
}
