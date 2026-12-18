import { useEffect, useState } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AgentMascotState {
  /** Whether the 3D Owl mascot plays idle/thinking/speaking animations. */
  animated: boolean;
  setAnimated: (animated: boolean) => void;
  toggleAnimated: () => void;
}

export const useAgentMascotStore = create<AgentMascotState>()(
  persist(
    (set) => ({
      animated: true,
      setAnimated: (animated) => set({ animated }),
      toggleAnimated: () => set((state) => ({ animated: !state.animated })),
    }),
    { name: "lumigap.agent.mascot" },
  ),
);

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Returns whether the mascot should actively animate: both user preference AND OS reduced-motion are respected.
 */
export function useMascotAnimated(): boolean {
  const animated = useAgentMascotStore((state) => state.animated);
  const [reducedMotion, setReducedMotion] = useState(readReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  return animated && !reducedMotion;
}
