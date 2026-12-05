import { useEffect, useId, useState } from "react";
import { cn } from "@/utils/cn";
import { useMascotAnimated } from "../hooks/use-agent-mascot";
import "./agent-mascot.css";

export type LumiOwlMood =
  | "idle"
  | "waving"
  | "reading"
  | "thinking"
  | "speaking"
  | "bouncing"
  | "happy"
  | "sad";

export type LumiOwlSize = "xs" | "sm" | "md" | "lg" | "xl";

type ActiveOwlMood = Exclude<LumiOwlMood, "idle">;
type IdleStep = { mood: "waving" | "reading" | "bouncing"; duration: number };

const DEFAULT_IDLE_STEP: IdleStep = { mood: "waving", duration: 3000 };
const IDLE_SEQUENCE: readonly IdleStep[] = [
  DEFAULT_IDLE_STEP,
  { mood: "reading", duration: 6800 },
  { mood: "bouncing", duration: 2200 },
  { mood: "reading", duration: 6800 },
];

const CLICK_REACTIONS: readonly ActiveOwlMood[] = ["happy", "bouncing", "waving"];

const SIZE_CLASSES: Record<LumiOwlSize, string> = {
  xs: "h-5 w-5",
  sm: "h-7 w-7",
  md: "h-10 w-10",
  lg: "h-[72px] w-[72px]",
  xl: "h-[88px] w-[88px]",
};

/**
 * LumiGap's unified 3D-shaded Chibi Professor Owl mascot:
 * - Hierarchical plush body rig: torso, neck, head, book, and feathered wings breathe and lean as one cohesive form.
 * - Continuous 2-layer feathered bird wings (arched covert blade + 3-feather primary fan on both sides)
 *   anchored seamlessly in blended shoulder sockets — no detached pieces or harsh opacity swaps.
 * - Supported moods:
 *   • "reading": serene folded wings, saccadic eye scan, curved page flip, warm golden page glow
 *   • "waving": right feathered wing lifts and flutters hello with gentle Duchenne smile
 *   • "thinking": right wingtip curls gently under chin, head tilts, pupils glance upward at thought bubbles
 *   • "speaking": multi-syllable beak cadence with warm professorial wing gestures
 *   • "bouncing": playful squash-and-stretch hop off the ground with synced dual-wing flaps
 *   • "happy": joyful crescent ^ ^ eyes, wide celebratory dual-wing cheer, and twinkling sparkles
 *   • "sad": tender drooping wings & ear tufts, slow sigh, downward watery gaze, and subtle tear shimmer
 * - "idle" cycles naturally between friendly waving, serene reading, and an occasional playful hop.
 * - Respects both the user's in-app toggle (`useAgentMascotStore`) and OS `prefers-reduced-motion`.
 */
export function LumiOwlMascot({
  mood = "idle",
  size = "sm",
  showSpeechWave = false,
  showThoughtBubbles = false,
  interactive = false,
  staticOnly = false,
  className,
}: {
  mood?: LumiOwlMood;
  size?: LumiOwlSize;
  showSpeechWave?: boolean;
  showThoughtBubbles?: boolean;
  /** When true, clicking the owl triggers a cheerful reaction (happy / bouncing / waving). */
  interactive?: boolean;
  /** Forces a calm static pose (used on older message bubbles or compact tabs). */
  staticOnly?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const prefAnimated = useMascotAnimated();
  const animated = prefAnimated && !staticOnly;
  const [idleIndex, setIdleIndex] = useState(0);
  const [clickCount, setClickCount] = useState(0);
  const [clickedMood, setClickedMood] = useState<ActiveOwlMood | null>(null);

  // Cycle idle gently: wave hello -> calm reading -> brief playful hop -> calm reading.
  const currentIdleStep = IDLE_SEQUENCE[idleIndex % IDLE_SEQUENCE.length] ?? DEFAULT_IDLE_STEP;

  useEffect(() => {
    if (!animated || mood !== "idle") return;
    const timer = window.setTimeout(() => {
      setIdleIndex((prev) => (prev + 1) % IDLE_SEQUENCE.length);
    }, currentIdleStep.duration);
    return () => window.clearTimeout(timer);
  }, [animated, mood, idleIndex, currentIdleStep.duration]);

  useEffect(() => {
    if (!clickedMood) return;
    const timer = window.setTimeout(() => setClickedMood(null), 2500);
    return () => window.clearTimeout(timer);
  }, [clickedMood]);

  const effectiveMood: ActiveOwlMood = clickedMood
    ? clickedMood
    : mood === "idle"
      ? (animated ? currentIdleStep.mood : "reading")
      : mood;

  const id = (name: string) => `${uid}-${name}`;

  const handleInteractiveClick = () => {
    if (!animated) return;
    const nextReaction = CLICK_REACTIONS[clickCount % CLICK_REACTIONS.length] ?? "happy";
    setClickCount((prev) => prev + 1);
    setClickedMood(nextReaction);
  };

  const content = (
    <span
      className={cn("lumi-owl-root", SIZE_CLASSES[size], className)}
      data-mood={effectiveMood}
      data-animated={animated ? "true" : "false"}
      aria-hidden={interactive ? undefined : "true"}
    >
      <svg viewBox="0 0 128 128" fill="none" className="lumi-owl-svg" aria-hidden="true">
        <defs>
          {/* Soft ground ambient shadow */}
          <radialGradient id={id("ground")} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0F172A" stopOpacity="0.2" />
            <stop offset="65%" stopColor="#0F172A" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
          </radialGradient>

          {/* Unified plush cobalt-blue body & head plumage */}
          <radialGradient id={id("plushBody")} cx="42%" cy="22%" r="78%">
            <stop offset="0%" stopColor="#6AA5FA" />
            <stop offset="36%" stopColor="#427CE0" />
            <stop offset="76%" stopColor="#2959B6" />
            <stop offset="100%" stopColor="#1B3D85" />
          </radialGradient>
          <radialGradient id={id("plushHead")} cx="40%" cy="24%" r="76%">
            <stop offset="0%" stopColor="#76B0FF" />
            <stop offset="40%" stopColor="#4681E4" />
            <stop offset="82%" stopColor="#2B5DBA" />
            <stop offset="100%" stopColor="#224A9A" />
          </radialGradient>

          {/* Broad wing covert gradient (matches torso cobalt smoothly at shoulder) */}
          <linearGradient id={id("wingCovert")} x1="20%" y1="5%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#4480E3" />
            <stop offset="52%" stopColor="#2F62C2" />
            <stop offset="100%" stopColor="#21499C" />
          </linearGradient>

          {/* Primary flight feathers (rich plush sapphire-indigo) */}
          <linearGradient id={id("wingPrimary")} x1="30%" y1="0%" x2="75%" y2="100%">
            <stop offset="0%" stopColor="#2855AF" />
            <stop offset="58%" stopColor="#1C3D86" />
            <stop offset="100%" stopColor="#132B62" />
          </linearGradient>

          {/* Seamless shoulder blend cushion */}
          <radialGradient id={id("shoulderBlend")} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#3C76DC" stopOpacity="0.94" />
            <stop offset="60%" stopColor="#356ED1" stopOpacity="0.56" />
            <stop offset="100%" stopColor="#2E61BF" stopOpacity="0" />
          </radialGradient>

          {/* Soft ivory-cream plush belly & facial disc */}
          <radialGradient id={id("cream")} cx="48%" cy="32%" r="70%">
            <stop offset="0%" stopColor="#FFFEFA" />
            <stop offset="62%" stopColor="#F7ECDA" />
            <stop offset="100%" stopColor="#E4D1B1" />
          </radialGradient>

          {/* Warm rosy-peach cheek blush */}
          <radialGradient id={id("blush")} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#F79B7A" stopOpacity="0.5" />
            <stop offset="65%" stopColor="#F79B7A" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#F79B7A" stopOpacity="0" />
          </radialGradient>

          {/* Soft ambient occlusion beneath head onto chest */}
          <radialGradient id={id("neckAO")} cx="50%" cy="35%" r="58%">
            <stop offset="0%" stopColor="#1A3570" stopOpacity="0.2" />
            <stop offset="70%" stopColor="#1A3570" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#1A3570" stopOpacity="0" />
          </radialGradient>

          {/* Spherical eye sclera & warm espresso iris */}
          <linearGradient id={id("sclera")} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#E8EDF7" />
            <stop offset="28%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#FAF7F0" />
          </linearGradient>
          <radialGradient id={id("iris")} cx="42%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#6A4226" />
            <stop offset="65%" stopColor="#3C2212" />
            <stop offset="100%" stopColor="#221107" />
          </radialGradient>

          {/* Warm LumiGap golden-amber (beak, feet, tassel, bookmark) */}
          <linearGradient id={id("gold")} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#FFD066" />
            <stop offset="52%" stopColor="#F4A336" />
            <stop offset="100%" stopColor="#CF7618" />
          </linearGradient>
          <linearGradient id={id("specGold")} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5D37A" />
            <stop offset="55%" stopColor="#D9A844" />
            <stop offset="100%" stopColor="#B88628" />
          </linearGradient>

          {/* Academic teal bow tie */}
          <linearGradient id={id("teal")} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#58CFC1" />
            <stop offset="58%" stopColor="#28A295" />
            <stop offset="100%" stopColor="#1A7D73" />
          </linearGradient>

          {/* Graduation mortarboard cap */}
          <linearGradient id={id("cap")} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#3E5780" />
            <stop offset="55%" stopColor="#26395B" />
            <stop offset="100%" stopColor="#16233A" />
          </linearGradient>

          {/* Cozy rounded book cover, warm pages & ambient reading glow */}
          <linearGradient id={id("bookCover")} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#EDE3CE" />
            <stop offset="100%" stopColor="#CFC0A2" />
          </linearGradient>
          <linearGradient id={id("bookPage")} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFDF9" />
            <stop offset="100%" stopColor="#EFE4CE" />
          </linearGradient>
          <radialGradient id={id("bookGlow")} cx="50%" cy="62%" r="55%">
            <stop offset="0%" stopColor="#FCD34D" stopOpacity="0.62" />
            <stop offset="60%" stopColor="#F59E0B" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
          </radialGradient>

          {/* Subtle tear shimmer for sad mood */}
          <linearGradient id={id("tearGrad")} x1="30%" y1="0%" x2="70%" y2="100%">
            <stop offset="0%" stopColor="#BCE3FF" />
            <stop offset="100%" stopColor="#60B2F5" />
          </linearGradient>

          {/* Soft drop shadow */}
          <filter id={id("softShadow")} x="-18%" y="-18%" width="136%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#0F172A" floodOpacity="0.14" />
          </filter>

          {/* Clipped spherical eye sockets for clean natural blinking and expressions */}
          <clipPath id={id("eyeClipL")}>
            <circle cx="52.4" cy="48.4" r="7.2" />
          </clipPath>
          <clipPath id={id("eyeClipR")}>
            <circle cx="75.6" cy="48.4" r="7.2" />
          </clipPath>
        </defs>

        {/* Ground contact shadow (shrinks softly when hopping) */}
        <ellipse className="owl-shadow" cx="64" cy="117" rx="28" ry="4.8" fill={`url(#${id("ground")})`} />

        {/* Subtle motion lines during playful hopping */}
        <g className="owl-hop-lines" stroke="#5C95F0" strokeWidth="1.5" strokeLinecap="round">
          <path d="M35 114 Q31 110 30 105" strokeOpacity="0.45" />
          <path d="M93 114 Q97 110 98 105" strokeOpacity="0.45" />
        </g>

        {/* FULL-CHARACTER JUMP RIG (feet + unified plush body hop cleanly together in bouncing/happy) */}
        <g className="owl-jump-rig">
          {/* Plump golden feet */}
          <g className="owl-feet">
            <g fill={`url(#${id("gold")})`}>
              <ellipse cx="47.2" cy="113.2" rx="4.2" ry="3.1" transform="rotate(-14 47.2 113.2)" />
              <ellipse cx="52.6" cy="114" rx="4.3" ry="3.3" />
              <ellipse cx="57.8" cy="113.2" rx="3.8" ry="2.9" transform="rotate(14 57.8 113.2)" />
              <ellipse cx="52.2" cy="112.7" rx="1.7" ry="0.9" fill="#FFF3C4" fillOpacity="0.5" />
            </g>
            <g fill={`url(#${id("gold")})`}>
              <ellipse cx="70.2" cy="113.2" rx="3.8" ry="2.9" transform="rotate(-14 70.2 113.2)" />
              <ellipse cx="75.4" cy="114" rx="4.3" ry="3.3" />
              <ellipse cx="80.8" cy="113.2" rx="4.2" ry="3.1" transform="rotate(14 80.8 113.2)" />
              <ellipse cx="75.1" cy="112.7" rx="1.7" ry="0.9" fill="#FFF3C4" fillOpacity="0.5" />
            </g>
          </g>

          {/* HIERARCHICAL UNIFIED BODY RIG (torso + neck + head + book + wings move as one plush piece) */}
          <g className="owl-body-pose">
            <g className="owl-body-breathe">
              {/* Unified plush pear torso & neck */}
              <path
                d="M 33.5 83 C 33.2 65, 45.2 54.5, 64 54.5 C 82.8 54.5, 94.8 65, 94.5 83 C 94.3 102.5, 82.5 113.8, 64 113.8 C 45.5 113.8, 33.7 102.5, 33.5 83 Z"
                fill={`url(#${id("plushBody")})`}
              />
              <path
                d="M 38.5 74 C 41.5 63.5, 51 57.5, 64 57.5 C 74 57.5, 82 61, 86.8 67.5"
                stroke="#8EC0FF"
                strokeWidth="2.2"
                strokeOpacity="0.22"
                strokeLinecap="round"
              />

              {/* Plush ivory belly */}
              <path
                d="M 40 88.5 C 40 73.5, 49.8 65.8, 64 65.8 C 78.2 65.8, 88 73.5, 88 88.5 C 88 103.5, 78.2 111.5, 64 111.5 C 49.8 111.5, 40 103.5, 40 88.5 Z"
                fill={`url(#${id("cream")})`}
              />

              {/* Soft plush belly feather scallops */}
              <path
                d="M 52 75.5 Q 55.5 78.2 59 75.5 M 60.5 76.8 Q 64 79.5 67.5 76.8 M 69 75.5 Q 72.5 78.2 76 75.5 M 47.5 85.5 Q 51.5 88.6 55.5 85.5 M 59.5 86.8 Q 64 90 68.5 86.8 M 72.5 85.5 Q 76.5 88.6 80.5 85.5 M 53 96.2 Q 57 99 61 96.2 M 67 96.2 Q 71 99 75 96.2"
                stroke="#D8C29C"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeOpacity="0.48"
              />

              {/* Soft ambient shadow under head and beneath book */}
              <ellipse cx="64" cy="67.5" rx="22" ry="7.2" fill={`url(#${id("neckAO")})`} />
              <ellipse cx="64" cy="99" rx="21" ry="7.2" fill="#C4AD85" fillOpacity="0.26" />

              {/* Academic teal bow tie */}
              <g filter={`url(#${id("softShadow")})`}>
                <path
                  d="M54.2 66.2C51.4 64.7 50.2 66.7 50.6 69.5C50.9 72.1 52.3 73.2 55.1 72L61.8 69.5L54.2 66.2Z"
                  fill={`url(#${id("teal")})`}
                />
                <path
                  d="M73.8 66.2C76.6 64.7 77.8 66.7 77.4 69.5C77.1 72.1 75.7 73.2 72.9 72L66.2 69.5L73.8 66.2Z"
                  fill={`url(#${id("teal")})`}
                />
                <rect x="61" y="66.6" width="6" height="5.4" rx="2.5" fill="#2BA194" />
                <ellipse cx="63.5" cy="68.3" rx="1.6" ry="0.9" fill="#8BE3D8" fillOpacity="0.45" />
              </g>

              {/* Cozy open hardcover book (tucks smoothly away during bouncing/happy) */}
              <g className="owl-book-pose">
                <g className="owl-book-motion" filter={`url(#${id("softShadow")})`}>
                  <ellipse className="owl-book-glow" cx="64" cy="77.5" rx="22" ry="10.5" fill={`url(#${id("bookGlow")})`} />
                  <path
                    d="M39 76.4 Q50.8 78 63.4 82.8 V101.4 Q51.2 96.8 40.4 94.5 Q38.8 85.5 39 76.4 Z"
                    fill={`url(#${id("bookCover")})`}
                  />
                  <path
                    d="M40.4 74.8 Q51.6 75.8 63.4 81.2 V98.4 Q52 93.8 41.2 92.2 Z"
                    fill={`url(#${id("bookPage")})`}
                  />
                  <path
                    d="M89 76.4 Q77.2 78 64.6 82.8 V101.4 Q76.8 96.8 87.6 94.5 Q89.2 85.5 89 76.4 Z"
                    fill={`url(#${id("bookCover")})`}
                  />
                  <path
                    d="M87.6 74.8 Q76.4 75.8 64.6 81.2 V98.4 Q76 93.8 86.8 92.2 Z"
                    fill={`url(#${id("bookPage")})`}
                  />
                  <rect x="61.9" y="81" width="4.2" height="20.4" rx="2.1" fill="#D5C6AA" />
                  <ellipse cx="64" cy="81.4" rx="2.3" ry="1.2" fill="#DE8E29" />
                  <path d="M70 79.8 H74.2 V92.2 L72.1 90.1 L70 92.2 Z" fill={`url(#${id("gold")})`} />
                  <path
                    d="M45.2 81.5 Q51.5 82.6 58 84.8 M45.6 85.6 Q51.2 86.6 57.2 88.6 M46.2 89.6 Q50.8 90.4 55.6 92"
                    stroke="#C5B496"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeOpacity="0.58"
                  />
                  <path
                    d="M70 84.8 Q76.5 82.6 82.8 81.5 M76.2 87.6 Q79.8 86.6 82.6 85.8"
                    stroke="#C5B496"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeOpacity="0.58"
                  />
                  <path
                    className="owl-page-flip"
                    d="M64 81.2 Q75.5 75.8 86.8 75 L86.1 92.1 Q75.5 93.8 64 98.4 Z"
                    fill="#FFFDF9"
                    stroke="#E1D4BB"
                    strokeWidth="0.9"
                  />
                </g>
              </g>

              {/* ARTICULATED HEAD GROUP (nested inside body rig so neck stays 100% fused) */}
              <g className="owl-head-pose">
                <g className="owl-head-motion">
                  {/* Expressive plush ear tufts */}
                  <g className="owl-ear-l">
                    <path
                      d="M41.5 34.5 C36.5 30.2 35.2 26.8 37.8 25.4 C41.2 24.2 46.8 27.6 49.5 32.5 Z"
                      fill={`url(#${id("plushHead")})`}
                    />
                  </g>
                  <g className="owl-ear-r">
                    <path
                      d="M86.5 34.5 C91.5 30.2 92.8 26.8 90.2 25.4 C86.8 24.2 81.2 27.6 78.5 32.5 Z"
                      fill={`url(#${id("plushHead")})`}
                    />
                  </g>

                  {/* Continuous plump head contour */}
                  <path
                    d="M 64 24.5 C 80.8 24.5, 92.8 34.5, 92.5 48.2 C 92.2 61.5, 81.2 69.5, 64 69.5 C 46.8 69.5, 35.8 61.5, 35.5 48.2 C 35.2 34.5, 47.2 24.5, 64 24.5 Z"
                    fill={`url(#${id("plushHead")})`}
                  />
                  <ellipse className="owl-chin-glow" cx="64" cy="65.5" rx="19" ry="5.5" fill={`url(#${id("bookGlow")})`} />

                  {/* Signature heart-shaped cream facial disc */}
                  <path
                    d="M 64 36.8 C 58.2 30.8, 43.8 31.8, 40.8 44.8 C 38.4 55.6, 47.8 66.2, 64 66.2 C 80.2 66.2, 89.6 55.6, 87.2 44.8 C 84.2 31.8, 69.8 30.8, 64 36.8 Z"
                    fill={`url(#${id("cream")})`}
                  />

                  {/* Warm rosy cheek blush */}
                  <g className="owl-blush">
                    <ellipse cx="44.2" cy="55.2" rx="5.2" ry="3.2" fill={`url(#${id("blush")})`} />
                    <ellipse cx="83.8" cy="55.2" rx="5.2" ry="3.2" fill={`url(#${id("blush")})`} />
                  </g>

                  {/* Gentle tear shimmer (visible during sad mood) */}
                  <path
                    className="owl-tear"
                    d="M47 52.8 C45.8 54.6 45.6 56.2 47 56.8 C48.4 56.2 48.2 54.6 47 52.8 Z"
                    fill={`url(#${id("tearGrad")})`}
                  />

                  {/* OPEN EXPRESSIVE EYES (clipped cleanly to eye sockets) */}
                  <g className="owl-eyes-open">
                    {/* Left Eye */}
                    <g clipPath={`url(#${id("eyeClipL")})`}>
                      <circle cx="52.4" cy="48.4" r="7.4" fill={`url(#${id("sclera")})`} />
                      <g className="owl-pupils-pose">
                        <g className="owl-pupils-motion">
                          <circle cx="52.7" cy="48.8" r="4.85" fill={`url(#${id("iris")})`} />
                          <circle cx="52.7" cy="48.8" r="2.95" fill="#180D06" />
                          <circle cx="50.8" cy="46.8" r="1.55" fill="#FFFFFF" />
                          <circle cx="54.4" cy="50.6" r="0.72" fill="#FFFFFF" fillOpacity="0.88" />
                        </g>
                      </g>
                      <ellipse className="owl-watery-glint" cx="52.4" cy="54.2" rx="4.4" ry="1.5" fill="#BAE6FD" fillOpacity="0.75" />
                      <path className="owl-eyelid-happy" d="M44 53.6 Q52.4 49.4 60.8 53.6 L60.8 58 L44 58 Z" fill="#F5E8CE" />
                      <g className="owl-eyelid-sad-l">
                        <path d="M43 40 L61 40 L61 44.5 Q52 46.8 43 49.5 Z" fill="#F4E7CC" />
                        <path d="M45 48.8 Q52.5 46.6 59.5 44.6" stroke="#7A5B3E" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                      <g className="owl-eyelid-top">
                        <rect x="44" y="40.5" width="16.8" height="16.2" rx="2" fill="#F4E7CC" />
                        <path d="M46.2 50.2 Q52.4 53.6 58.6 50.2" stroke="#7A5B3E" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                    </g>

                    {/* Right Eye */}
                    <g clipPath={`url(#${id("eyeClipR")})`}>
                      <circle cx="75.6" cy="48.4" r="7.4" fill={`url(#${id("sclera")})`} />
                      <g className="owl-pupils-pose">
                        <g className="owl-pupils-motion">
                          <circle cx="75.3" cy="48.8" r="4.85" fill={`url(#${id("iris")})`} />
                          <circle cx="75.3" cy="48.8" r="2.95" fill="#180D06" />
                          <circle cx="73.4" cy="46.8" r="1.55" fill="#FFFFFF" />
                          <circle cx="77" cy="50.6" r="0.72" fill="#FFFFFF" fillOpacity="0.88" />
                        </g>
                      </g>
                      <ellipse className="owl-watery-glint" cx="75.6" cy="54.2" rx="4.4" ry="1.5" fill="#BAE6FD" fillOpacity="0.75" />
                      <path className="owl-eyelid-happy" d="M67.2 53.6 Q75.6 49.4 84 53.6 L84 58 L67.2 58 Z" fill="#F5E8CE" />
                      <g className="owl-eyelid-sad-r">
                        <path d="M67 40 L85 40 L85 49.5 Q76 46.8 67 44.5 Z" fill="#F4E7CC" />
                        <path d="M68.5 44.6 Q75.5 46.6 83 48.8" stroke="#7A5B3E" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                      <g className="owl-eyelid-top">
                        <rect x="67.2" y="40.5" width="16.8" height="16.2" rx="2" fill="#F4E7CC" />
                        <path d="M69.4 50.2 Q75.6 53.6 81.8 50.2" stroke="#7A5B3E" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                    </g>
                  </g>

                  {/* Joyful crescent ^ ^ eyes (happy celebration mood) */}
                  <g className="owl-eyes-joy" stroke="#3B2314" strokeWidth="2.6" strokeLinecap="round" fill="none">
                    <path d="M46.6 50.4 Q52.4 43.2 58.2 50.4" />
                    <path d="M69.8 50.4 Q75.6 43.2 81.4 50.4" />
                  </g>

                  {/* Refined metallic gold professor spectacles */}
                  <g fill="none">
                    <circle cx="51.8" cy="48.6" r="10" fill="#FFFFFF" fillOpacity="0.08" />
                    <circle cx="76.2" cy="48.6" r="10" fill="#FFFFFF" fillOpacity="0.08" />
                    <g stroke={`url(#${id("specGold")})`} strokeWidth="1.85">
                      <circle cx="51.8" cy="48.6" r="10.2" />
                      <circle cx="76.2" cy="48.6" r="10.2" />
                      <path d="M62 48.2 Q64 46.8 66 48.2" strokeLinecap="round" />
                      <path d="M41.6 47.6 L36.4 46.3 M86.4 47.6 L91.6 46.3" strokeWidth="1.65" strokeLinecap="round" />
                    </g>
                    <path
                      d="M46.4 43.4 A6.5 6.5 0 0 1 51.6 41.2"
                      stroke="#FFFFFF"
                      strokeWidth="1.15"
                      strokeOpacity="0.72"
                      strokeLinecap="round"
                    />
                    <path
                      d="M70.8 43.4 A6.5 6.5 0 0 1 76.0 41.2"
                      stroke="#FFFFFF"
                      strokeWidth="1.15"
                      strokeOpacity="0.72"
                      strokeLinecap="round"
                    />
                  </g>

                  {/* Soft plump articulated beak */}
                  <g>
                    <g className="owl-mouth-interior">
                      <ellipse cx="64" cy="56.8" rx="3.7" ry="2.7" fill="#9A342B" />
                      <ellipse cx="64" cy="58" rx="2.1" ry="1.15" fill="#E97B73" />
                    </g>
                    <path
                      className="owl-beak-lower"
                      d="M60.6 55.3 C62 59.3 66 59.3 67.4 55.3 C65.2 56.5 62.8 56.5 60.6 55.3 Z"
                      fill="#D87D18"
                    />
                    <path
                      d="M64 49.4 C61.3 50.8 60.1 53.4 60.4 55.3 C62.5 56.7 65.5 56.7 67.6 55.3 C67.9 53.4 66.7 50.8 64 49.4 Z"
                      fill={`url(#${id("gold")})`}
                    />
                    <ellipse cx="63.1" cy="52.1" rx="1.15" ry="1.65" fill="#FFF4C8" fillOpacity="0.6" />
                  </g>

                  {/* Graduation mortarboard cap + 2-stage silk pendulum tassel */}
                  <g className="owl-cap" filter={`url(#${id("softShadow")})`}>
                    <path
                      d="M49.2 23.2 C49.2 20.4 78.8 20.4 78.8 23.2 L80 30.2 C69.8 32.5 58.2 32.5 48 30.2 Z"
                      fill={`url(#${id("cap")})`}
                    />
                    <path
                      d="M 62.4 11.4 Q 64 10.8 65.6 11.4 L 90.2 19.2 Q 91.6 19.7 90.2 20.2 L 65.6 26.5 Q 64 27 62.4 26.5 L 37.8 20.2 Q 36.4 19.7 37.8 19.2 Z"
                      fill={`url(#${id("cap")})`}
                    />
                    <path
                      d="M 63 11.8 Q 64 11.4 65 11.8 L 88.2 19.1 L 64 24.8 L 39.8 19.1 Z"
                      fill="#5A77A8"
                      fillOpacity="0.28"
                    />
                    <ellipse cx="64" cy="18.6" rx="2.3" ry="1.25" fill="#FFD066" />
                    <path d="M64 18.6 Q73 20.2 80.5 22.8" stroke="#F4A336" strokeWidth="1.55" strokeLinecap="round" />
                    <g className="owl-tassel-cord">
                      <path d="M80.5 22.8 V30.8" stroke="#F4A336" strokeWidth="1.6" strokeLinecap="round" />
                      <g className="owl-tassel-head">
                        <circle cx="80.5" cy="31.2" r="2" fill="#FFD066" />
                        <path
                          d="M78.6 32.6 H82.4 L83.1 39.6 C81.3 40.5 79.7 40.5 77.9 39.6 Z"
                          fill={`url(#${id("gold")})`}
                        />
                      </g>
                    </g>
                  </g>
                </g>
              </g>

              {/* LEFT FEATHERED OWL WING (broad covert arch + 3 soft primary flight feathers) */}
              <g className="owl-wing-l-pose">
                <g className="owl-wing-l-motion">
                  <g className="owl-wing-l-tip-pose">
                    <g className="owl-wing-l-tip-motion">
                      <path
                        d="M40 76 C32 78.2 25.5 85.8 28.6 94.4 C29.9 97.6 33.8 97.8 35.8 94.6 C37.8 91.2 40.5 85 41.5 79 Z"
                        fill={`url(#${id("wingPrimary")})`}
                      />
                      <path
                        d="M42 78 C35.5 81.2 31.6 89.2 34.8 96.8 C36.2 99.6 40 99.4 41.6 96 C43.2 92.6 44.6 86.5 44.4 80.5 Z"
                        fill={`url(#${id("wingPrimary")})`}
                      />
                      <path
                        d="M44 80 C39.2 83.6 37 90.8 40.4 97 C41.8 99.4 45.2 98.8 46.2 95.6 C47.2 92.2 47.6 86.5 46.4 81.5 Z"
                        fill={`url(#${id("wingPrimary")})`}
                      />
                      <path
                        d="M31.6 87.2 C30.8 90.2 31.2 93.2 32.8 94.8 M36.8 89.5 C36.4 92.5 37 95.2 38.4 96.6"
                        stroke="#6BA3F7"
                        strokeWidth="0.95"
                        strokeOpacity="0.32"
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                  <path
                    d="M 47.5 67.4 C 43.5 62.6, 34.5 64, 30.5 71 C 27.5 76.2, 26.8 82.6, 29.2 87.2 C 31.2 89.2, 33.8 88.2, 34.8 86.2 C 36.4 88.8, 39.6 89, 41.2 86.8 C 43 88.8, 46.2 88, 47 84.8 C 48.6 79.5, 49.4 72, 47.5 67.4 Z"
                    fill={`url(#${id("wingCovert")})`}
                  />
                  <path
                    d="M34.2 69.5 C30.5 74.2 29.5 79.8 30.8 84.4"
                    stroke="#85BCFF"
                    strokeWidth="1.35"
                    strokeOpacity="0.34"
                    strokeLinecap="round"
                  />
                </g>
              </g>

              {/* RIGHT FEATHERED OWL WING (continuous 2-layer bird wing across all moods) */}
              <g className="owl-wing-r-pose">
                <g className="owl-wing-r-motion">
                  <g className="owl-wing-r-tip-pose">
                    <g className="owl-wing-r-tip-motion">
                      <path
                        d="M88 76 C96 78.2 102.5 85.8 99.4 94.4 C98.1 97.6 94.2 97.8 92.2 94.6 C90.2 91.2 87.5 85 86.5 79 Z"
                        fill={`url(#${id("wingPrimary")})`}
                      />
                      <path
                        d="M86 78 C92.5 81.2 96.4 89.2 93.2 96.8 C91.8 99.6 88 99.4 86.4 96 C84.8 92.6 83.4 86.5 83.6 80.5 Z"
                        fill={`url(#${id("wingPrimary")})`}
                      />
                      <path
                        d="M84 80 C88.8 83.6 91 90.8 87.6 97 C86.2 99.4 82.8 98.8 81.8 95.6 C80.8 92.2 80.4 86.5 81.6 81.5 Z"
                        fill={`url(#${id("wingPrimary")})`}
                      />
                      <path
                        d="M96.4 87.2 C97.2 90.2 96.8 93.2 95.2 94.8 M91.2 89.5 C91.6 92.5 91 95.2 89.6 96.6"
                        stroke="#6BA3F7"
                        strokeWidth="0.95"
                        strokeOpacity="0.32"
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                  <path
                    d="M 80.5 67.4 C 84.5 62.6, 93.5 64, 97.5 71 C 100.5 76.2, 101.2 82.6, 98.8 87.2 C 96.8 89.2, 94.2 88.2, 93.2 86.2 C 91.6 88.8, 88.4 89, 86.8 86.8 C 85 88.8, 81.8 88, 81 84.8 C 79.4 79.5, 78.6 72, 80.5 67.4 Z"
                    fill={`url(#${id("wingCovert")})`}
                  />
                  <path
                    d="M93.8 69.5 C97.5 74.2 98.5 79.8 97.2 84.4"
                    stroke="#85BCFF"
                    strokeWidth="1.35"
                    strokeOpacity="0.34"
                    strokeLinecap="round"
                  />
                </g>
              </g>

              {/* Seamless shoulder-blend cushions (melt wing roots smoothly into torso) */}
              <circle cx="41.2" cy="70.2" r="6.8" fill={`url(#${id("shoulderBlend")})`} pointerEvents="none" />
              <circle cx="86.8" cy="70.2" r="6.8" fill={`url(#${id("shoulderBlend")})`} pointerEvents="none" />

              {/* Subtle wave arcs beside raised feathered wing */}
              <g className="owl-wave-arcs" stroke="#F4A336" strokeLinecap="round">
                <path d="M114.5 49 Q118.5 55.5 116.5 63" strokeWidth="2" strokeOpacity="0.82" />
                <path d="M119.5 47 Q124 55 121.8 64" strokeWidth="1.6" strokeOpacity="0.44" />
              </g>

              {/* Twinkling celebration sparkles (happy mood) */}
              <g className="owl-sparkles">
                <path
                  className="owl-sp-1"
                  d="M24 23.5 L25.3 27.7 L29.5 29 L25.3 30.3 L24 34.5 L22.7 30.3 L18.5 29 L22.7 27.7 Z"
                  fill="#FBBF24"
                />
                <path
                  className="owl-sp-2"
                  d="M105 22 L106.2 25.8 L110 27 L106.2 28.2 L105 32 L103.8 28.2 L100 27 L103.8 25.8 Z"
                  fill="#28A295"
                />
                <circle className="owl-sp-3" cx="31" cy="17" r="2.2" fill="#5C95F0" />
                <circle className="owl-sp-4" cx="96" cy="16" r="2" fill="#F4A336" />
              </g>
            </g>
          </g>
        </g>

        {/* Floating thought bubbles (visible when thinking) */}
        {(showThoughtBubbles || effectiveMood === "thinking") && (
          <g className="owl-thoughts">
            <circle className="owl-thought-1" cx="98.5" cy="26.5" r="2.2" fill="#28A295" />
            <circle className="owl-thought-2" cx="105" cy="19.5" r="3.4" fill="#3E77DC" />
            <circle className="owl-thought-3" cx="113.5" cy="11.8" r="4.6" fill="#F4A336" />
          </g>
        )}
      </svg>

      {animated && showSpeechWave && effectiveMood === "speaking" && (
        <span className="lumi-owl-speech-wave" aria-hidden="true">
          <span className="lumi-owl-speech-bar" />
          <span className="lumi-owl-speech-bar" />
          <span className="lumi-owl-speech-bar" />
        </span>
      )}
    </span>
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={handleInteractiveClick}
        aria-label="LumiGap Professor Owl"
        className="inline-flex cursor-pointer rounded-2xl p-0.5 transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {content}
      </button>
    );
  }

  return content;
}
