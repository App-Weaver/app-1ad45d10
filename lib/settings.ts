"use client";

import { useCallback, useEffect, useState } from "react";

const KEY = "solitaire:v1:settings";
const REDUCE = "(prefers-reduced-motion: reduce)";

interface Settings {
  animations: boolean;
}

function read(): Settings {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return { animations: parsed.animations !== false };
  } catch {
    return { animations: true };
  }
}

/** The player's animation setting, and whether the device asks for reduced motion (which always wins). */
export function useMotionSetting() {
  const [animations, setAnimations] = useState(true);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(REDUCE);
    // Browser-only preferences are read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAnimations(read().animations);
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const update = useCallback((on: boolean) => {
    setAnimations(on);
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...read(), animations: on }));
    } catch {
      /* storage unavailable */
    }
  }, []);

  return { animations, reduced, motion: animations && !reduced, setAnimations: update };
}
