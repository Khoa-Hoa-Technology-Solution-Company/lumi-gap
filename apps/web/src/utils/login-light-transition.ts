import { prefersReducedMotion } from "@/utils/motion";

export interface LightTransitionOrigin {
  x: number;
  y: number;
}

const EXPAND_DURATION_MS = 640;
const NAVIGATE_AT_MS = 560;
const REVEAL_FADE_MS = 440;

let activeOverlay: HTMLDivElement | null = null;

function supportsWebAnimations(): boolean {
  return (
    typeof document !== "undefined" &&
    typeof window !== "undefined" &&
    typeof Element !== "undefined" &&
    typeof Element.prototype.animate === "function"
  );
}

function resolveOrigin(origin?: LightTransitionOrigin | null): LightTransitionOrigin {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y) && (origin.x > 0 || origin.y > 0)) {
    return {
      x: Math.max(0, Math.min(vw, origin.x)),
      y: Math.max(0, Math.min(vh, origin.y)),
    };
  }
  return { x: vw / 2, y: vh / 2 };
}

/**
 * Plays a LumiGap login-success light expansion starting as a subtle glimmer
 * at the user's click coordinates, expanding smoothly across the entire
 * viewport, committing navigation once covered, and dissolving softly onto the
 * destination page.
 *
 * Mounted on `document.body` so it survives unmounting `AuthLayout` / `LoginForm`.
 * Falls back immediately to `onNavigate()` under reduced motion or non-WAAPI
 * environments (e.g. jsdom).
 */
export function runLoginLightTransition(
  origin: LightTransitionOrigin | null | undefined,
  onNavigate: () => void,
): boolean {
  if (prefersReducedMotion() || !supportsWebAnimations()) {
    onNavigate();
    return false;
  }

  // Clean up any leftover overlay from a rapid repeat call.
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }

  const { x, y } = resolveOrigin(origin);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxRadius = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)) * 1.15;
  const isDark = document.documentElement.classList.contains("dark");

  const overlay = document.createElement("div");
  overlay.setAttribute("data-lumi-login-transition", "true");
  overlay.setAttribute("aria-hidden", "true");
  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    zIndex: "9999",
    pointerEvents: "none",
    overflow: "hidden",
  });

  // 1) Subtle glimmer star spark at the exact click point ("ánh sáng le lói")
  const spark = document.createElement("div");
  Object.assign(spark.style, {
    position: "absolute",
    left: `${x}px`,
    top: `${y}px`,
    width: "44px",
    height: "44px",
    marginLeft: "-22px",
    marginTop: "-22px",
    borderRadius: "9999px",
    background: isDark
      ? "radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(125,211,252,0.92) 32%, rgba(253,224,71,0.45) 62%, rgba(56,189,248,0) 100%)"
      : "radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(56,189,248,0.88) 34%, rgba(245,158,11,0.42) 64%, rgba(56,189,248,0) 100%)",
    boxShadow: isDark
      ? "0 0 28px 10px rgba(125, 211, 252, 0.72), 0 0 56px 18px rgba(251, 191, 36, 0.28)"
      : "0 0 24px 8px rgba(56, 189, 248, 0.55), 0 0 46px 14px rgba(245, 158, 11, 0.28)",
    willChange: "transform, opacity",
  });

  // Crosshair optical rays for the initial glimmer
  const rayH = document.createElement("div");
  Object.assign(rayH.style, {
    position: "absolute",
    left: `${x}px`,
    top: `${y}px`,
    width: "140px",
    height: "2px",
    marginLeft: "-70px",
    marginTop: "-1px",
    background: isDark
      ? "linear-gradient(90deg, transparent, rgba(255,255,255,0.95), rgba(125,211,252,0.95), transparent)"
      : "linear-gradient(90deg, transparent, rgba(2,132,199,0.75), rgba(255,255,255,1), rgba(217,119,6,0.75), transparent)",
    willChange: "transform, opacity",
  });

  const rayV = document.createElement("div");
  Object.assign(rayV.style, {
    position: "absolute",
    left: `${x}px`,
    top: `${y}px`,
    width: "2px",
    height: "140px",
    marginLeft: "-1px",
    marginTop: "-70px",
    background: isDark
      ? "linear-gradient(180deg, transparent, rgba(255,255,255,0.95), rgba(253,224,71,0.9), transparent)"
      : "linear-gradient(180deg, transparent, rgba(20,184,166,0.75), rgba(255,255,255,1), rgba(2,132,199,0.75), transparent)",
    willChange: "transform, opacity",
  });

  // 2) Prismatic leading wave ring expanding ahead of the light veil
  const baseSize = 120;
  const targetScale = Math.max(1, (maxRadius * 2) / baseSize);

  const prismRing = document.createElement("div");
  Object.assign(prismRing.style, {
    position: "absolute",
    left: `${x - baseSize / 2}px`,
    top: `${y - baseSize / 2}px`,
    width: `${baseSize}px`,
    height: `${baseSize}px`,
    borderRadius: "9999px",
    border: isDark ? "2px solid rgba(186, 230, 253, 0.85)" : "2px solid rgba(56, 189, 248, 0.78)",
    boxShadow: isDark
      ? "0 0 26px 8px rgba(56, 189, 248, 0.55), inset 0 0 24px 6px rgba(251, 191, 36, 0.35)"
      : "0 0 24px 8px rgba(56, 189, 248, 0.42), inset 0 0 20px 6px rgba(245, 158, 11, 0.28)",
    willChange: "transform, opacity",
  });

  // 3) Expanding luminous light veil filling the whole screen before route swap
  const lightVeil = document.createElement("div");
  Object.assign(lightVeil.style, {
    position: "absolute",
    left: `${x - baseSize / 2}px`,
    top: `${y - baseSize / 2}px`,
    width: `${baseSize}px`,
    height: `${baseSize}px`,
    borderRadius: "9999px",
    background: isDark
      ? "radial-gradient(circle, rgba(248,252,255,0.98) 0%, rgba(186,230,253,0.96) 40%, rgba(56,189,248,0.92) 78%, rgba(14,116,144,0.88) 100%)"
      : "radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(240,249,255,0.99) 48%, rgba(224,242,254,0.96) 82%, rgba(254,243,199,0.94) 100%)",
    boxShadow: isDark
      ? "0 0 42px 16px rgba(56, 189, 248, 0.45)"
      : "0 0 36px 14px rgba(56, 189, 248, 0.25)",
    willChange: "transform, opacity",
  });

  overlay.append(lightVeil, prismRing, rayH, rayV, spark);
  document.body.appendChild(overlay);
  activeOverlay = overlay;

  let navigated = false;
  const commitNavigation = () => {
    if (navigated) return;
    navigated = true;
    onNavigate();
  };

  try {
    // Stage 1: Glimmer spark pulses open from the click point
    spark.animate(
      [
        { transform: "scale(0.15)", opacity: 0 },
        { transform: "scale(1.15)", opacity: 1, offset: 0.28 },
        { transform: "scale(1.9)", opacity: 0.9, offset: 0.58 },
        { transform: "scale(2.8)", opacity: 0 },
      ],
      { duration: 480, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );

    rayH.animate(
      [
        { transform: "scaleX(0.05)", opacity: 0 },
        { transform: "scaleX(1.15)", opacity: 0.95, offset: 0.32 },
        { transform: "scaleX(2.4)", opacity: 0 },
      ],
      { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );

    rayV.animate(
      [
        { transform: "scaleY(0.05)", opacity: 0 },
        { transform: "scaleY(1.15)", opacity: 0.95, offset: 0.32 },
        { transform: "scaleY(2.4)", opacity: 0 },
      ],
      { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );

    // Stage 2: Prismatic halo wave sweeps outward
    prismRing.animate(
      [
        { transform: "scale(0.05)", opacity: 0 },
        { transform: "scale(0.45)", opacity: 0.95, offset: 0.18 },
        { transform: `scale(${targetScale * 1.06})`, opacity: 0.35, offset: 0.85 },
        { transform: `scale(${targetScale * 1.12})`, opacity: 0 },
      ],
      { duration: EXPAND_DURATION_MS + 60, delay: 70, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );

    // Stage 2b: Luminous light veil expands smoothly from the glimmer to cover the full viewport
    const veilAnim = lightVeil.animate(
      [
        { transform: "scale(0.02)", opacity: 0.15 },
        { transform: "scale(0.22)", opacity: 0.92, offset: 0.22 },
        { transform: `scale(${targetScale})`, opacity: 1 },
      ],
      { duration: EXPAND_DURATION_MS, delay: 90, easing: "cubic-bezier(0.32, 0.72, 0.12, 1)", fill: "forwards" },
    );

    // Stage 3: Navigate to destination right as light covers the viewport
    const navTimer = window.setTimeout(commitNavigation, NAVIGATE_AT_MS);

    // Stage 4: Gently dissolve the light veil to reveal the home page
    void veilAnim.finished
      .then(() => {
        window.clearTimeout(navTimer);
        commitNavigation();
        const fadeAnim = overlay.animate(
          [
            { opacity: 1 },
            { opacity: 0 },
          ],
          { duration: REVEAL_FADE_MS, delay: 60, easing: "cubic-bezier(0.2, 0.65, 0.3, 1)", fill: "forwards" },
        );
        return fadeAnim.finished;
      })
      .catch(() => {
        window.clearTimeout(navTimer);
        commitNavigation();
      })
      .finally(() => {
        if (activeOverlay === overlay) {
          activeOverlay = null;
        }
        overlay.remove();
      });

    return true;
  } catch {
    commitNavigation();
    if (activeOverlay === overlay) {
      activeOverlay = null;
    }
    overlay.remove();
    return false;
  }
}
