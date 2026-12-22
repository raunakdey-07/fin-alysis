"use client";

import { useRef } from "react";

/** A finger has to travel this far sideways before it counts as a drag. */
const DRAG_SLOP_PX = 6;

export interface PointLike {
  x: number;
  y: number;
}

/** Whether a finger that moved from `from` to `to` is dragging, not scrolling the page. */
export function isSidewaysDrag(from: PointLike, to: PointLike): boolean {
  const across = Math.abs(to.x - from.x);
  return across >= DRAG_SLOP_PX && across > Math.abs(to.y - from.y);
}

/**
 * Dragging along a scale, the same with a mouse, a finger or a pen.
 *
 * A native range input is not enough. On an iPhone it moves only when the
 * finger starts exactly on its thumb, which is invisible here, so the scales
 * did nothing when tapped. And elsewhere a finger that landed on a scale while
 * scrolling the page changed the number.
 *
 * So: a mouse or pen moves the marker from the first press, and a finger moves
 * it on a tap or a sideways drag, never while scrolling. The element needs
 * `touch-pan-y`, which leaves vertical swipes to the browser. Keyboards and
 * screen readers keep using the range input underneath.
 */
export function useScrub(onScrub: (fraction: number) => void, options: { hover?: boolean } = {}) {
  const press = useRef<{ start: PointLike; dragging: boolean } | null>(null);

  const report = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    onScrub(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)));
  };

  return {
    onPointerDown(event: React.PointerEvent<HTMLElement>) {
      if (event.button !== 0 || !event.isPrimary) return;
      const dragging = event.pointerType !== "touch";
      press.current = { start: { x: event.clientX, y: event.clientY }, dragging };
      if (dragging) {
        event.currentTarget.setPointerCapture(event.pointerId);
        report(event);
      }
    },
    onPointerMove(event: React.PointerEvent<HTMLElement>) {
      const current = press.current;
      if (!current) {
        if (options.hover && event.pointerType === "mouse") report(event);
        return;
      }
      if (!current.dragging) {
        if (!isSidewaysDrag(current.start, { x: event.clientX, y: event.clientY })) return;
        current.dragging = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      report(event);
    },
    onPointerUp(event: React.PointerEvent<HTMLElement>) {
      // A tap: the finger never dragged, and the browser never took over to scroll.
      if (press.current && !press.current.dragging) report(event);
      press.current = null;
    },
    onPointerCancel() {
      press.current = null;
    },
  };
}
