"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePracticePaused } from "./pause-context";
import { interact as interactClock, isIdle, newClock, tick, type ClockState } from "@/lib/learning/practice-clock";

type Activity = "listening" | "shadowing" | "expressions" | "recall";

/**
 * Tracks real practice time for an activity. The practice session is created lazily on the first
 * interaction (just opening a page records nothing). Time is flushed every 30 s and on page hide.
 */
export function usePracticeTimer(activity: Activity) {
  const [clock, setClock] = useState<ClockState>(() => newClock(0));
  const [idle, setIdle] = useState(false);
  const pausedByRunner = usePracticePaused();
  const pausedRef = useRef(pausedByRunner);
  useEffect(() => {
    pausedRef.current = pausedByRunner;
  }, [pausedByRunner]);
  const clockRef = useRef(clock);
  const sessionId = useRef<string | null>(null);
  const starting = useRef<Promise<string | null> | null>(null);
  const lastFlushed = useRef(0);

  const update = (fn: (c: ClockState) => ClockState) => {
    clockRef.current = fn(clockRef.current);
    setClock(clockRef.current);
  };

  const ensureSession = useCallback(async () => {
    if (sessionId.current) return sessionId.current;
    starting.current ??= fetch("/api/practice/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activity }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => (sessionId.current = b?.id ?? null))
      .catch(() => null);
    return starting.current;
  }, [activity]);

  const flush = useCallback(async (done = false) => {
    const id = sessionId.current;
    const seconds = clockRef.current.seconds;
    if (!id || (!done && seconds === lastFlushed.current)) return;
    lastFlushed.current = seconds;
    await fetch(`/api/practice/${id}/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activeSeconds: seconds, done }),
      keepalive: true,
    }).catch(() => {});
  }, []);

  /** Call on every meaningful learner action (answer, reveal, play, record…). */
  const interact = useCallback(() => {
    update((c) => interactClock(c, Date.now()));
    setIdle(false);
    void ensureSession();
  }, [ensureSession]);

  useEffect(() => {
    update(() => ({ ...newClock(Date.now()), lastInteraction: 0 })); // counts only after the first interaction
    const t = setInterval(() => {
      if (!sessionId.current) return;
      const now = Date.now();
      // The runner's pause is applied per tick and never stored, so resuming restores the clock's own state.
      update((c) => ({ ...tick({ ...c, paused: c.paused || pausedRef.current }, now, document.visibilityState === "visible"), paused: c.paused }));
      setIdle(isIdle(clockRef.current, now));
    }, 1000);
    const f = setInterval(() => void flush(false), 30_000);
    const hide = () => {
      const id = sessionId.current;
      if (id) navigator.sendBeacon(`/api/practice/${id}/progress`, new Blob([JSON.stringify({ activeSeconds: clockRef.current.seconds, done: true })], { type: "application/json" }));
    };
    window.addEventListener("pagehide", hide);
    return () => {
      clearInterval(t);
      clearInterval(f);
      window.removeEventListener("pagehide", hide);
      void flush(true);
    };
  }, [flush]);

  return {
    seconds: clock.seconds,
    idle,
    paused: clock.paused,
    interact,
    setPaused: (paused: boolean) => update((c) => ({ ...c, paused })),
    finish: () => flush(true),
  };
}
