import { useEffect, useId, useState } from "react";
import { cn } from "@/utils/cn";
import { useMascotAnimated } from "../hooks/use-agent-mascot";
import type { LumiOwlMood, LumiOwlSize } from "./lumi-owl-mascot";
import "./agent-mascot.css";

export type LumiMascotVariant = "owl" | "croc";
export type LumiCrocMood = LumiOwlMood;
export type LumiCrocSize = LumiOwlSize;

type ActiveCrocMood = Exclude<LumiCrocMood, "idle">;
type IdleStep = { mood: "waving" | "reading" | "bouncing"; duration: number };

const DEFAULT_IDLE_STEP: IdleStep = { mood: "waving", duration: 3000 };
const IDLE_SEQUENCE: readonly IdleStep[] = [
  DEFAULT_IDLE_STEP,
  { mood: "reading", duration: 6800 },
  { mood: "bouncing", duration: 2200 },
  { mood: "reading", duration: 6800 },
];

const CLICK_REACTIONS: readonly ActiveCrocMood[] = ["happy", "bouncing", "waving"];

const SIZE_CLASSES: Record<LumiCrocSize, string> = {
  xs: "h-5 w-5",
  sm: "h-7 w-7",
  md: "h-10 w-10",
  lg: "h-[72px] w-[72px]",
  xl: "h-[88px] w-[88px]",
};

/**
 * LumiGap's unified 3D-shaded Chibi Ops Crocodile mascot for the Admin Operations Assistant:
 * - Hierarchical plush body rig: torso, tail, neck, head, headset, telemetry tablet, and rounded paws move cohesively.
 * - Hinged lower jaw with multi-syllable speaking cadence so the mouth visibly animates when replying.
 * - Supports all 7 expressive moods: reading, waving, thinking, speaking, bouncing, happy, sad (+ auto idle).
 */
export function LumiCrocMascot({
  mood = "idle",
  size = "sm",
  showSpeechWave = false,
  showThoughtBubbles = false,
  interactive = false,
  staticOnly = false,
  className,
}: {
  mood?: LumiCrocMood;
  size?: LumiCrocSize;
  showSpeechWave?: boolean;
  showThoughtBubbles?: boolean;
  /** When true, clicking the crocodile triggers a cheerful reaction (happy / bouncing / waving). */
  interactive?: boolean;
  /** Forces a calm static pose (used on older message bubbles or compact icons). */
  staticOnly?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const prefAnimated = useMascotAnimated();
  const animated = prefAnimated && !staticOnly;
  const [idleIndex, setIdleIndex] = useState(0);
  const [clickCount, setClickCount] = useState(0);
  const [clickedMood, setClickedMood] = useState<ActiveCrocMood | null>(null);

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

  const effectiveMood: ActiveCrocMood = clickedMood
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
      className={cn("lumi-owl-root lumi-croc-root", SIZE_CLASSES[size], className)}
      data-mood={effectiveMood}
      data-animated={animated ? "true" : "false"}
      data-mascot="croc"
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

          {/* Unified plush emerald-jade crocodile skin */}
          <radialGradient id={id("crocBody")} cx="40%" cy="22%" r="78%">
            <stop offset="0%" stopColor="#72E5AE" />
            <stop offset="38%" stopColor="#32B982" />
            <stop offset="76%" stopColor="#1D8760" />
            <stop offset="100%" stopColor="#125C43" />
          </radialGradient>
          <radialGradient id={id("crocHead")} cx="38%" cy="22%" r="76%">
            <stop offset="0%" stopColor="#82EDBA" />
            <stop offset="42%" stopColor="#38C189" />
            <stop offset="82%" stopColor="#1F8D64" />
            <stop offset="100%" stopColor="#166A4B" />
          </radialGradient>
          <linearGradient id={id("crocTail")} x1="0%" y1="20%" x2="100%" y2="80%">
            <stop offset="0%" stopColor="#269A6E" />
            <stop offset="65%" stopColor="#1B7D58" />
            <stop offset="100%" stopColor="#125C43" />
          </linearGradient>

          {/* Rounded plush arm/paw gradient matching torso tone */}
          <linearGradient id={id("crocArm")} x1="20%" y1="5%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#35BD86" />
            <stop offset="58%" stopColor="#229469" />
            <stop offset="100%" stopColor="#166B4C" />
          </linearGradient>
          <radialGradient id={id("shoulderBlend")} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#2EB27D" stopOpacity="0.94" />
            <stop offset="62%" stopColor="#269D6E" stopOpacity="0.56" />
            <stop offset="100%" stopColor="#1F8B61" stopOpacity="0" />
          </radialGradient>

          {/* Soft dorsal scutes */}
          <linearGradient id={id("scute")} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#A7F3C9" />
            <stop offset="100%" stopColor="#259268" />
          </linearGradient>

          {/* Warm butter-cream plush belly & lower jaw */}
          <radialGradient id={id("belly")} cx="48%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#FFFDF5" />
            <stop offset="64%" stopColor="#F4EBCF" />
            <stop offset="100%" stopColor="#DDD0A6" />
          </radialGradient>

          {/* Warm rosy-peach cheek blush */}
          <radialGradient id={id("blush")} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FB9274" stopOpacity="0.48" />
            <stop offset="65%" stopColor="#FB9274" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#FB9274" stopOpacity="0" />
          </radialGradient>

          {/* Soft neck ambient shadow */}
          <radialGradient id={id("neckAO")} cx="50%" cy="35%" r="58%">
            <stop offset="0%" stopColor="#0E4734" stopOpacity="0.24" />
            <stop offset="70%" stopColor="#0E4734" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#0E4734" stopOpacity="0" />
          </radialGradient>

          {/* Spherical eye sclera & warm amber-brown iris */}
          <linearGradient id={id("sclera")} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#E9F2EE" />
            <stop offset="28%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#FAF8F2" />
          </linearGradient>
          <radialGradient id={id("iris")} cx="42%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#7C4D1E" />
            <stop offset="62%" stopColor="#3F240D" />
            <stop offset="100%" stopColor="#211005" />
          </radialGradient>

          {/* Sleek Admin Ops headset & telemetry tablet */}
          <linearGradient id={id("headset")} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#475A7B" />
            <stop offset="55%" stopColor="#283854" />
            <stop offset="100%" stopColor="#162136" />
          </linearGradient>
          <linearGradient id={id("tabletFrame")} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#344767" />
            <stop offset="100%" stopColor="#1A263D" />
          </linearGradient>
          <linearGradient id={id("tabletScreen")} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#10293B" />
            <stop offset="100%" stopColor="#0B1C2B" />
          </linearGradient>
          <radialGradient id={id("tabletGlow")} cx="50%" cy="62%" r="55%">
            <stop offset="0%" stopColor="#34D399" stopOpacity="0.54" />
            <stop offset="60%" stopColor="#14B8A6" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#14B8A6" stopOpacity="0" />
          </radialGradient>

          {/* Golden-amber ops tie / badge accent */}
          <linearGradient id={id("amber")} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#FFD166" />
            <stop offset="55%" stopColor="#F59E2D" />
            <stop offset="100%" stopColor="#C97214" />
          </linearGradient>

          {/* Subtle tear shimmer */}
          <linearGradient id={id("tearGrad")} x1="30%" y1="0%" x2="70%" y2="100%">
            <stop offset="0%" stopColor="#BCE3FF" />
            <stop offset="100%" stopColor="#60B2F5" />
          </linearGradient>

          {/* Soft drop shadow */}
          <filter id={id("softShadow")} x="-18%" y="-18%" width="136%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#0F172A" floodOpacity="0.16" />
          </filter>

          {/* Clipped spherical eye sockets */}
          <clipPath id={id("eyeClipL")}>
            <circle cx="51.2" cy="39.8" r="6.7" />
          </clipPath>
          <clipPath id={id("eyeClipR")}>
            <circle cx="76.8" cy="39.8" r="6.7" />
          </clipPath>
        </defs>

        {/* Ground contact shadow */}
        <ellipse className="croc-shadow" cx="64" cy="117" rx="29" ry="4.8" fill={`url(#${id("ground")})`} />

        {/* Subtle motion lines during playful hopping */}
        <g className="croc-hop-lines" stroke="#32B982" strokeWidth="1.5" strokeLinecap="round">
          <path d="M34 114 Q30 110 29 105" strokeOpacity="0.48" />
          <path d="M94 114 Q98 110 99 105" strokeOpacity="0.48" />
        </g>

        {/* FULL-CHARACTER JUMP RIG */}
        <g className="croc-jump-rig">
          {/* Plump planted croc feet */}
          <g className="croc-feet">
            <g fill={`url(#${id("crocArm")})`}>
              <ellipse cx="46.8" cy="113.2" rx="4.4" ry="3.2" transform="rotate(-12 46.8 113.2)" />
              <ellipse cx="52.4" cy="114" rx="4.5" ry="3.4" />
              <ellipse cx="57.8" cy="113.2" rx="3.9" ry="3" transform="rotate(12 57.8 113.2)" />
              <ellipse cx="52" cy="112.6" rx="1.7" ry="0.9" fill="#B7F7D8" fillOpacity="0.42" />
            </g>
            <g fill={`url(#${id("crocArm")})`}>
              <ellipse cx="70.2" cy="113.2" rx="3.9" ry="3" transform="rotate(-12 70.2 113.2)" />
              <ellipse cx="75.6" cy="114" rx="4.5" ry="3.4" />
              <ellipse cx="81.2" cy="113.2" rx="4.4" ry="3.2" transform="rotate(12 81.2 113.2)" />
              <ellipse cx="75.2" cy="112.6" rx="1.7" ry="0.9" fill="#B7F7D8" fillOpacity="0.42" />
            </g>
          </g>

          {/* UNIFIED HIERARCHICAL BODY RIG */}
          <g className="croc-body-pose">
            <g className="croc-body-breathe">
              {/* Cute plush wagging crocodile tail (anchored behind lower right hip) */}
              <g className="croc-tail">
                <path
                  d="M 82 95 C 93 97, 106 94.5, 113.5 87.5 C 115.6 85.5, 117.6 87.6, 115.8 90.8 C 111.5 98.8, 100.5 106.5, 83.5 107.2 Z"
                  fill={`url(#${id("crocTail")})`}
                />
                {/* Soft plush dorsal scutes on tail */}
                <circle cx="99.5" cy="93.4" r="2.7" fill={`url(#${id("scute")})`} />
                <circle cx="107.5" cy="90.2" r="2.2" fill={`url(#${id("scute")})`} />
              </g>

              {/* Unified plush pear torso & neck */}
              <path
                d="M 33.5 84 C 33.2 66.5, 45.2 56.5, 64 56.5 C 82.8 56.5, 94.8 66.5, 94.5 84 C 94.3 102.8, 82.5 113.8, 64 113.8 C 45.5 113.8, 33.7 102.8, 33.5 84 Z"
                fill={`url(#${id("crocBody")})`}
              />
              <path
                d="M 38.5 75.5 C 41.5 65, 51 59.2, 64 59.2 C 74 59.2, 82 62.6, 86.8 69"
                stroke="#A7F3D0"
                strokeWidth="2.1"
                strokeOpacity="0.24"
                strokeLinecap="round"
              />

              {/* Warm butter-cream plush belly with soft crocodile ridges */}
              <path
                d="M 41 89.2 C 41 74.8, 50.2 67.5, 64 67.5 C 77.8 67.5, 87 74.8, 87 89.2 C 87 103.8, 77.8 111.5, 64 111.5 C 50.2 111.5, 41 103.8, 41 89.2 Z"
                fill={`url(#${id("belly")})`}
              />
              <path
                d="M 48.5 79.5 Q 64 82.5 79.5 79.5 M 46.5 88.5 Q 64 91.8 81.5 88.5 M 48.5 97.5 Q 64 100.5 79.5 97.5 M 53.5 105 Q 64 107.2 74.5 105"
                stroke="#D1C292"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeOpacity="0.52"
              />

              {/* Soft ambient shadow under head and beneath tablet */}
              <ellipse cx="64" cy="69" rx="22" ry="7" fill={`url(#${id("neckAO")})`} />
              <ellipse cx="64" cy="99" rx="20" ry="6.8" fill="#B8A979" fillOpacity="0.26" />

              {/* Crisp golden-amber ops tie */}
              <g filter={`url(#${id("softShadow")})`}>
                <path
                  d="M60.6 67.2 H67.4 L66.2 71.2 H61.8 Z"
                  fill={`url(#${id("amber")})`}
                />
                <path
                  d="M61.8 71 L66.2 71 L67.6 78.6 L64 81.4 L60.4 78.6 Z"
                  fill={`url(#${id("amber")})`}
                />
                <ellipse cx="64" cy="68.8" rx="1.6" ry="0.8" fill="#FFF3C4" fillOpacity="0.55" />
              </g>

              {/* LIVE TELEMETRY OPS TABLET (tucks smoothly away during bouncing/happy) */}
              <g className="croc-tablet-pose">
                <g className="croc-tablet-motion" filter={`url(#${id("softShadow")})`}>
                  <ellipse className="croc-tablet-glow" cx="64" cy="79" rx="21" ry="9.5" fill={`url(#${id("tabletGlow")})`} />
                  <rect x="42.5" y="77.2" width="43" height="24.5" rx="4.6" fill={`url(#${id("tabletFrame")})`} />
                  <rect x="45.2" y="79.8" width="37.6" height="19.3" rx="2.6" fill={`url(#${id("tabletScreen")})`} />
                  {/* Live telemetry waveform & status dots */}
                  <circle cx="48.8" cy="83.2" r="1.15" fill="#34D399" />
                  <circle cx="52.4" cy="83.2" r="1.15" fill="#FBBF24" />
                  <circle cx="56" cy="83.2" r="1.15" fill="#60A5FA" />
                  <path
                    className="croc-pulse-line"
                    d="M48 93.2 L54 93.2 L57.5 87.4 L61.5 95.2 L65.5 85.8 L69.5 92.6 L73.5 90.4 L79.5 90.4"
                    stroke="#34D399"
                    strokeWidth="1.65"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Screen scan shimmer */}
                  <rect className="croc-scan-bar" x="46" y="81" width="6" height="17" rx="2" fill="#6EE7B7" fillOpacity="0.16" />
                </g>
              </g>

              {/* ARTICULATED CROCODILE HEAD GROUP (nested in body rig so neck stays 100% fused) */}
              <g className="croc-head-pose">
                <g className="croc-head-motion">
                  {/* Soft rounded dorsal head scutes on top crown */}
                  <g className="croc-crest">
                    <ellipse cx="64" cy="24.8" rx="4.2" ry="3.2" fill={`url(#${id("scute")})`} />
                  </g>

                  {/* Raised rounded chibi eye-ridges (signature cute croc silhouette!) */}
                  <circle cx="51.2" cy="39.4" r="11.2" fill={`url(#${id("crocHead")})`} />
                  <circle cx="76.8" cy="39.4" r="11.2" fill={`url(#${id("crocHead")})`} />

                  {/* Main plump cranium & rounded cheeks */}
                  <path
                    d="M 64 26.8 C 80 26.8, 91.5 36.2, 91 49.4 C 90.6 60.4, 80.5 67.8, 64 67.8 C 47.5 67.8, 37.4 60.4, 37 49.4 C 36.5 36.2, 48 26.8, 64 26.8 Z"
                    fill={`url(#${id("crocHead")})`}
                  />

                  {/* Subtle green telemetry bounce glow onto lower chin */}
                  <ellipse className="croc-chin-glow" cx="64" cy="65.2" rx="18" ry="5" fill={`url(#${id("tabletGlow")})`} />

                  {/* Warm rosy cheek blush */}
                  <g className="croc-blush">
                    <ellipse cx="42.8" cy="52" rx="4.8" ry="2.9" fill={`url(#${id("blush")})`} />
                    <ellipse cx="85.2" cy="52" rx="4.8" ry="2.9" fill={`url(#${id("blush")})`} />
                  </g>

                  {/* Gentle tear shimmer (sad mood) */}
                  <path
                    className="croc-tear"
                    d="M46 44.6 C44.8 46.4 44.6 48 46 48.6 C47.4 48 47.2 46.4 46 44.6 Z"
                    fill={`url(#${id("tearGrad")})`}
                  />

                  {/* OPEN EXPRESSIVE EYES (clipped inside eye sockets) */}
                  <g className="croc-eyes-open">
                    {/* Left Eye */}
                    <g clipPath={`url(#${id("eyeClipL")})`}>
                      <circle cx="51.2" cy="39.8" r="6.9" fill={`url(#${id("sclera")})`} />
                      <g className="croc-pupils-pose">
                        <g className="croc-pupils-motion">
                          <circle cx="51.5" cy="40.1" r="4.5" fill={`url(#${id("iris")})`} />
                          <circle cx="51.5" cy="40.1" r="2.7" fill="#170C05" />
                          <circle cx="49.7" cy="38.2" r="1.45" fill="#FFFFFF" />
                          <circle cx="53.1" cy="41.8" r="0.68" fill="#FFFFFF" fillOpacity="0.88" />
                        </g>
                      </g>
                      <ellipse className="croc-watery-glint" cx="51.2" cy="45.2" rx="4" ry="1.4" fill="#BAE6FD" fillOpacity="0.78" />
                      <path className="croc-eyelid-happy" d="M43.5 44.6 Q51.2 40.8 58.9 44.6 L58.9 48.5 L43.5 48.5 Z" fill="#35BC85" />
                      <g className="croc-eyelid-sad-l">
                        <path d="M42.5 32 L59.5 32 L59.5 36.4 Q51 38.6 42.5 41.2 Z" fill="#35BC85" />
                        <path d="M44.5 40.4 Q51.2 38.3 58 36.5" stroke="#12553D" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                      <g className="croc-eyelid-top">
                        <rect x="43.5" y="32.4" width="15.4" height="15" rx="2" fill="#35BC85" />
                        <path d="M45.6 41.4 Q51.2 44.6 56.8 41.4" stroke="#12553D" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                    </g>

                    {/* Right Eye */}
                    <g clipPath={`url(#${id("eyeClipR")})`}>
                      <circle cx="76.8" cy="39.8" r="6.9" fill={`url(#${id("sclera")})`} />
                      <g className="croc-pupils-pose">
                        <g className="croc-pupils-motion">
                          <circle cx="76.5" cy="40.1" r="4.5" fill={`url(#${id("iris")})`} />
                          <circle cx="76.5" cy="40.1" r="2.7" fill="#170C05" />
                          <circle cx="74.7" cy="38.2" r="1.45" fill="#FFFFFF" />
                          <circle cx="78.1" cy="41.8" r="0.68" fill="#FFFFFF" fillOpacity="0.88" />
                        </g>
                      </g>
                      <ellipse className="croc-watery-glint" cx="76.8" cy="45.2" rx="4" ry="1.4" fill="#BAE6FD" fillOpacity="0.78" />
                      <path className="croc-eyelid-happy" d="M69.1 44.6 Q76.8 40.8 84.5 44.6 L84.5 48.5 L69.1 48.5 Z" fill="#35BC85" />
                      <g className="croc-eyelid-sad-r">
                        <path d="M68.5 32 L85.5 32 L85.5 41.2 Q77 38.6 68.5 36.4 Z" fill="#35BC85" />
                        <path d="M70 36.5 Q76.8 38.3 83.5 40.4" stroke="#12553D" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                      <g className="croc-eyelid-top">
                        <rect x="69.1" y="32.4" width="15.4" height="15" rx="2" fill="#35BC85" />
                        <path d="M71.2 41.4 Q76.8 44.6 82.4 41.4" stroke="#12553D" strokeWidth="1.25" strokeLinecap="round" />
                      </g>
                    </g>
                  </g>

                  {/* Joyful crescent ^ ^ eyes (happy celebration mood) */}
                  <g className="croc-eyes-joy" stroke="#134C37" strokeWidth="2.5" strokeLinecap="round" fill="none">
                    <path d="M45.8 41.6 Q51.2 35 56.6 41.6" />
                    <path d="M71.4 41.6 Q76.8 35 82.2 41.6" />
                  </g>

                  {/* ARTICULATED FRIENDLY CROCODILE SNOUT & HINGED TALKING JAW */}
                  <g>
                    {/* Open mouth interior & soft coral tongue (visible during speaking, waving, happy, bouncing!) */}
                    <g className="croc-mouth-interior">
                      <ellipse cx="64" cy="58.6" rx="12.6" ry="5.2" fill="#8E3238" />
                      <ellipse cx="64" cy="61" rx="7.6" ry="2.6" fill="#E87A82" />
                    </g>

                    {/* Hinged lower jaw (articulates clearly open/close when speaking!) */}
                    <g className="croc-jaw-lower">
                      <path
                        d="M 47.5 56.8 C 51 64.2, 77 64.2, 80.5 56.8 C 74.5 60.4, 53.5 60.4, 47.5 56.8 Z"
                        fill={`url(#${id("belly")})`}
                      />
                      <path
                        d="M 49.5 59.5 Q 64 65.2 78.5 59.5"
                        stroke="#1E8A62"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeOpacity="0.65"
                      />
                    </g>

                    {/* Soft broad upper crocodile snout */}
                    <path
                      d="M 44.5 53.4 C 44.5 46.8, 52.8 45.2, 64 45.2 C 75.2 45.2, 83.5 46.8, 83.5 53.4 C 83.5 57.6, 75.5 59.8, 64 59.8 C 52.5 59.8, 44.5 57.6, 44.5 53.4 Z"
                      fill={`url(#${id("crocHead")})`}
                    />
                    {/* Soft snout highlight */}
                    <ellipse cx="64" cy="48.4" rx="11" ry="2.4" fill="#B7F7D8" fillOpacity="0.34" />
                    {/* Cute tiny rounded nostrils */}
                    <ellipse cx="57.4" cy="49.8" rx="1.6" ry="1.15" transform="rotate(-12 57.4 49.8)" fill="#125C43" />
                    <ellipse cx="70.6" cy="49.8" rx="1.6" ry="1.15" transform="rotate(12 70.6 49.8)" fill="#125C43" />

                    {/* Friendly smile seam & two tiny adorable rounded ivory corner teeth */}
                    <path
                      d="M 47.2 55.6 Q 64 60.4 80.8 55.6"
                      stroke="#146146"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                    <path d="M52.2 56.6 L54.2 59.5 L56.2 57.2 Z" fill="#FFFDF8" />
                    <path d="M75.8 56.6 L73.8 59.5 L71.8 57.2 Z" fill="#FFFDF8" />
                  </g>

                  {/* ADMIN OPS HEADSET (snug band + earcup + live mic boom near cheek) */}
                  <g className="croc-headset" filter={`url(#${id("softShadow")})`}>
                    {/* Curved top band */}
                    <path
                      d="M 38.8 44.5 C 37.8 25.5, 50.5 18.5, 64 18.5 C 77.5 18.5, 90.2 25.5, 89.2 44.5"
                      stroke={`url(#${id("headset")})`}
                      strokeWidth="3.2"
                      strokeLinecap="round"
                    />
                    {/* Left & right padded earcups */}
                    <rect x="34.6" y="42.5" width="5.4" height="10.4" rx="2.7" fill={`url(#${id("headset")})`} />
                    <rect x="88" y="42.5" width="5.4" height="10.4" rx="2.7" fill={`url(#${id("headset")})`} />
                    <circle cx="90.7" cy="47.7" r="1.4" fill="#34D399" className="croc-mic-led" />
                    {/* Curved mic boom reaching gently toward mouth corner */}
                    <path
                      d="M 89.6 51.2 Q 87.5 58.6 78.8 59.2"
                      stroke="#253652"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <ellipse cx="77.8" cy="59.2" rx="2.4" ry="1.65" fill="#18253A" />
                    <circle cx="77.2" cy="59.1" r="0.7" fill="#34D399" className="croc-mic-led" />
                  </g>
                </g>
              </g>

              {/* LEFT UNIFIED PLUSH CROC PAW (anchored seamlessly at shoulder 41, 73) */}
              <g className="croc-arm-l-pose">
                <g className="croc-arm-l-motion">
                  <g className="croc-arm-l-tip-pose">
                    <g className="croc-arm-l-tip-motion">
                      <path
                        d="M 46.5 70.5 C 42.5 65.8, 34 67.2, 31 74 C 28.2 80.5, 29.8 89.2, 35.8 93.4 C 39.2 95.8, 44.5 94.8, 46.8 90.2 C 48.6 86.6, 48.8 81.2, 47.6 76.2 Z"
                        fill={`url(#${id("crocArm")})`}
                      />
                      {/* Soft 3-toe paw scallops */}
                      <circle cx="34.4" cy="91.2" r="2.2" fill="#23966A" />
                      <circle cx="38.2" cy="93.2" r="2.3" fill="#23966A" />
                      <circle cx="42.2" cy="92.4" r="2.1" fill="#23966A" />
                      <path
                        d="M33.8 74.5 C31.6 79 31.8 84.4 34.4 88.2"
                        stroke="#8EEFC1"
                        strokeWidth="1.3"
                        strokeOpacity="0.34"
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                </g>
              </g>

              {/* RIGHT UNIFIED PLUSH CROC PAW (anchored seamlessly at shoulder 87, 73) */}
              <g className="croc-arm-r-pose">
                <g className="croc-arm-r-motion">
                  <g className="croc-arm-r-tip-pose">
                    <g className="croc-arm-r-tip-motion">
                      <path
                        d="M 81.5 70.5 C 85.5 65.8, 94 67.2, 97 74 C 99.8 80.5, 98.2 89.2, 92.2 93.4 C 88.8 95.8, 83.5 94.8, 81.2 90.2 C 79.4 86.6, 79.2 81.2, 80.4 76.2 Z"
                        fill={`url(#${id("crocArm")})`}
                      />
                      <circle cx="93.6" cy="91.2" r="2.2" fill="#23966A" />
                      <circle cx="89.8" cy="93.2" r="2.3" fill="#23966A" />
                      <circle cx="85.8" cy="92.4" r="2.1" fill="#23966A" />
                      <path
                        d="M94.2 74.5 C96.4 79 96.2 84.4 93.6 88.2"
                        stroke="#8EEFC1"
                        strokeWidth="1.3"
                        strokeOpacity="0.34"
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                </g>
              </g>

              {/* Seamless shoulder-blend cushions */}
              <circle cx="41.4" cy="72.4" r="6.6" fill={`url(#${id("shoulderBlend")})`} pointerEvents="none" />
              <circle cx="86.6" cy="72.4" r="6.6" fill={`url(#${id("shoulderBlend")})`} pointerEvents="none" />

              {/* Subtle wave arcs beside raised waving paw */}
              <g className="croc-wave-arcs" stroke="#F59E2D" strokeLinecap="round">
                <path d="M111.5 47 Q115.8 53 114.2 60" strokeWidth="2" strokeOpacity="0.82" />
                <path d="M116.5 45 Q121.2 52.5 119.4 61" strokeWidth="1.6" strokeOpacity="0.44" />
              </g>

              {/* Twinkling celebration sparkles (happy mood) */}
              <g className="croc-sparkles">
                <path
                  className="croc-sp-1"
                  d="M24 23.5 L25.3 27.7 L29.5 29 L25.3 30.3 L24 34.5 L22.7 30.3 L18.5 29 L22.7 27.7 Z"
                  fill="#FBBF24"
                />
                <path
                  className="croc-sp-2"
                  d="M105 22 L106.2 25.8 L110 27 L106.2 28.2 L105 32 L103.8 28.2 L100 27 L103.8 25.8 Z"
                  fill="#34D399"
                />
                <circle className="croc-sp-3" cx="31" cy="17" r="2.2" fill="#38BDF8" />
                <circle className="croc-sp-4" cx="96" cy="16" r="2" fill="#F59E2D" />
              </g>
            </g>
          </g>
        </g>

        {/* Floating thought bubbles (thinking mood) */}
        {(showThoughtBubbles || effectiveMood === "thinking") && (
          <g className="croc-thoughts">
            <circle className="croc-thought-1" cx="98.5" cy="26.5" r="2.2" fill="#32B982" />
            <circle className="croc-thought-2" cx="105" cy="19.5" r="3.4" fill="#38BDF8" />
            <circle className="croc-thought-3" cx="113.5" cy="11.8" r="4.6" fill="#F59E2D" />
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
        aria-label="LumiGap Ops Crocodile"
        className="inline-flex cursor-pointer rounded-2xl p-0.5 transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {content}
      </button>
    );
  }

  return content;
}
