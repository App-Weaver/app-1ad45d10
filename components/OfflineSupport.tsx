"use client";

import { useEffect } from "react";

/** Registers the service worker that lets the game load and play offline. */
export default function OfflineSupport({ owner }: { owner: string }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        if (cancelled) return;
        const target = registration.active;
        if (!target) return;
        target.postMessage({ type: "owner", owner, page: window.location.pathname });
        // Assets fetched before the worker took control aren't in its cache yet.
        const urls = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((u) => u.startsWith(window.location.origin));
        target.postMessage({ type: "cache-assets", urls });
      })
      .catch(() => {
        /* offline support is best-effort */
      });
    return () => {
      cancelled = true;
    };
  }, [owner]);
  return null;
}
