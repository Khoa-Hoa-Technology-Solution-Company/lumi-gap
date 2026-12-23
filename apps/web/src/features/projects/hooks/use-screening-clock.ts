import { useEffect, useRef, useState } from "react";
import type { ScreeningWorkspaceSummary } from "@trend/shared-types";

/** One clock per workspace: countdowns and actionable counters expire together. */
export function useScreeningClock(summary: ScreeningWorkspaceSummary | undefined, refetch: () => unknown) {
  const [now, setNow] = useState(Date.now);
  const callback = useRef(refetch);
  callback.current = refetch;
  const deadlines = [...summary?.workPapers?.filter(p => ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS"].includes(p.status)).map(p => p.consensusDeadline) ?? [],...summary?.automaticTasks?.filter(t => !t.endedAt).map(t => t.dueAt) ?? [],...summary?.myActiveClaims.map(c => c.dueAt) ?? [], ...summary?.myTrackedDisputes?.filter(d => d.needsMyStatement).map(d => d.deadline) ?? []]
    .filter((d): d is string => Boolean(d)).sort().join(",");
  useEffect(() => {
    let previous = Date.now();
    setNow(previous);
    if (!deadlines) return;
    const times = deadlines
      .split(",")
      .map(d => new Date(d).getTime())
      .filter(t => Number.isFinite(t) && t > previous);
    if (!times.length) return;
    const maxDeadline = Math.max(...times);
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const current = Date.now();
      setNow(current);
      if (times.some(d => d > previous && d <= current)) void callback.current();
      previous = current;
      if (current >= maxDeadline && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    timer = setInterval(tick, 1000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      if (timer !== null) clearInterval(timer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, [deadlines]);
  return now;
}
