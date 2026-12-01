import { useEffect, useState } from "react";
import { lecturerDeliveryStore, type LecturerDelivery } from "../services/lecturer-delivery-store";

const TERMINAL_DELIVERY_STATES = new Set(["SENT", "FAILED", "UNCERTAIN"]);

export function useLecturerDelivery(userId?: string) {
  const [job, setJob] = useState<LecturerDelivery>();

  useEffect(() => {
    let active = true;
    setJob(undefined);
    if (!userId) return;
    const refresh = () => {
      void lecturerDeliveryStore.read(userId).then((value) => {
        if (active) setJob(value);
      }).catch(() => { /* Enqueue reports storage failures in the form. */ });
    };
    refresh();
    window.addEventListener("lecturer-delivery-changed", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      window.removeEventListener("lecturer-delivery-changed", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [userId]);

  const hasActiveDelivery = Boolean(job && job.userId === userId && !TERMINAL_DELIVERY_STATES.has(job.state));

  // Poll IndexedDB only while a background upload/delivery is actively in flight.
  useEffect(() => {
    if (!userId || !hasActiveDelivery) return;
    let active = true;
    const timer = window.setInterval(() => {
      void lecturerDeliveryStore.read(userId).then((value) => {
        if (active) setJob(value);
      }).catch(() => {});
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [userId, hasActiveDelivery]);

  return job?.userId === userId ? job : undefined;
}
