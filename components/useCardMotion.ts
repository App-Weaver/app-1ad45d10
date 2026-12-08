"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { GameState } from "@/lib/solitaire";

interface Spot {
  x: number;
  y: number;
  up: boolean;
}

const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/**
 * FLIP animation for cards: after each board change every card (found by its
 * `data-card` id) glides from where it was to where it is now, and cards that
 * turn face up flip over. Cards that were in the stock start from the stock.
 * Positions are measured relative to `root`, so banners appearing above the
 * board don't make cards jump.
 */
export function useCardMotion(
  root: RefObject<HTMLElement | null>,
  view: GameState | null,
  enabled: boolean,
  /** Viewport rects to start from instead of the previous spot (e.g. where a drag was dropped). */
  startRects: RefObject<Map<string, DOMRect>>,
) {
  const prev = useRef<{ spots: Map<string, Spot>; stock: Set<string>; stockSpot: Spot | null } | null>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !view) {
      prev.current = null;
      return;
    }
    const base = el.getBoundingClientRect();
    const spotOf = (r: DOMRect, up = false): Spot => ({ x: r.left - base.left, y: r.top - base.top, up });
    const nodes = el.querySelectorAll<HTMLElement>("[data-card]");
    const spots = new Map<string, Spot>();
    const before = prev.current;
    const overrides = startRects.current;

    nodes.forEach((node) => {
      const id = node.dataset.card!;
      const now = spotOf(node.getBoundingClientRect(), node.dataset.up === "1");
      spots.set(id, now);
      if (!enabled || !before) return;
      const dropped = overrides.get(id);
      const from = dropped ? spotOf(dropped, now.up) : (before.spots.get(id) ?? (before.stock.has(id) ? before.stockSpot : null));
      if (!from) return;
      const dx = from.x - now.x;
      const dy = from.y - now.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        node.style.zIndex = "40";
        const anim = node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], {
          duration: Math.min(340, 170 + dist * 0.25),
          easing: EASE,
        });
        const reset = () => {
          node.style.zIndex = "";
        };
        anim.onfinish = reset;
        anim.oncancel = reset;
      }
      const wasDown = before.spots.has(id) ? !before.spots.get(id)!.up : before.stock.has(id);
      if (now.up && wasDown) {
        node.firstElementChild?.animate(
          [{ transform: "perspective(600px) rotateY(-90deg)" }, { transform: "perspective(600px) rotateY(0deg)" }],
          { duration: 260, easing: "ease-out", delay: dist > 1 ? 60 : 0, fill: "backwards" },
        );
      }
    });

    const stockEl = el.querySelector<HTMLElement>("[data-stock]");
    prev.current = {
      spots,
      stock: new Set(view.stock.map((c) => c.id)),
      stockSpot: stockEl ? spotOf(stockEl.getBoundingClientRect()) : null,
    };
    overrides.clear();
  }, [root, view, enabled, startRects]);

  // Card sizes change with the window; re-measure so the next move starts from the right place.
  useEffect(() => {
    const onResize = () => {
      prev.current = null;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
}
