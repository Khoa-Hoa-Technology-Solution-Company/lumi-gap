import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useTheme } from "next-themes";

const MEDIUM_INTENSITY = 1.02;

const VERTEX_SHADER = /* glsl */ `
  precision highp float;

  in vec3 position;
  in vec2 uv;

  out vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  in vec2 vUv;
  out vec4 fragColor;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uDark;
  uniform float uIntensity;
  uniform sampler2D uKnowledgeTex;
  uniform sampler2D uDetailTex;

  vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                       -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x  = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * snoise(p);
      p = r * p * 2.02 + vec2(11.4, 5.7);
      a *= 0.5;
    }
    return v;
  }

  mat2 rot2(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
  }

  float sdEquilateralTriangle(vec2 p, float r) {
    const float k = sqrt(3.0);
    p.x = abs(p.x) - r;
    p.y = p.y + r / k;
    if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
    p.x -= clamp(p.x, -2.0 * r, 0.0);
    return -length(p) * sign(p.y);
  }

  void main() {
    vec2 res = uResolution;
    float aspect = res.x / max(res.y, 1.0);
    vec2 p = (vUv - 0.5) * 2.0;
    p.x *= aspect;

    vec2 mouseP = (uMouse - 0.5) * 2.0;
    mouseP.x *= aspect;

    // Anchor the physical optical prism on the left flank (adapts smoothly to narrow screens)
    vec2 prismPos = vec2(-min(aspect * 0.72, 1.12), 0.14);

    // Aim vector directly from Prism -> Cursor (360-degree tracking)
    vec2 toMouse = mouseP - prismPos;
    float mouseFromPrism = length(toMouse);
    vec2 beamDir = (mouseFromPrism > 0.05) ? normalize(toMouse) : vec2(1.0, -0.05);
    vec2 beamPerp = vec2(-beamDir.y, beamDir.x);

    // Local coordinates relative to the prism & aimed beam axis
    vec2 rel = p - prismPos;
    float along = dot(rel, beamDir);
    float across = dot(rel, beamPerp);
    float rFromPrism = length(rel);

    // 1) Incident pure beam entering prism from the outer-left
    vec2 inDir = normalize(vec2(1.0, -0.22));
    vec2 inPerp = vec2(-inDir.y, inDir.x);
    float inAlong = dot(rel, inDir);
    float inAcross = dot(rel, inPerp);
    float inMask = smoothstep(0.06, -0.10, inAlong);
    float inBeamCore = exp(-inAcross * inAcross * 360.0) * inMask;
    float inBeamHalo = exp(-inAcross * inAcross * 22.0) * inMask;

    // 2) Refracted cone beam aimed directly toward the cursor
    float forwardMask = smoothstep(-0.04, 0.16, along);
    float coneWidth = 0.11 + max(along, 0.0) * 0.34;
    float normAcross = across / coneWidth;

    float beamEnvelope = exp(-normAcross * normAcross * 1.45) * forwardMask * exp(-max(along, 0.0) * 0.16);
    float beamCore = exp(-normAcross * normAcross * 3.8) * forwardMask * exp(-max(along, 0.0) * 0.22);

    // 3) Optical focus lens around the cursor (elevates & magnifies where the user points)
    float dCursor = length(p - mouseP);
    float cursorCore  = exp(-dCursor * dCursor * 5.2);
    float cursorWide  = exp(-dCursor * dCursor * 1.85);
    float cursorFocus = smoothstep(0.40, 0.05, dCursor);
    float lensInner   = smoothstep(0.36, 0.24, dCursor);

    float lensRing = smoothstep(0.011, 0.002, abs(dCursor - 0.34)) * 0.62;
    vec2 cRel = p - mouseP;
    float tickBand = smoothstep(0.032, 0.012, abs(dCursor - 0.34));
    float tickH = smoothstep(0.007, 0.0015, abs(cRel.y)) * step(0.30, abs(cRel.x)) * tickBand;
    float tickV = smoothstep(0.007, 0.0015, abs(cRel.x)) * step(0.30, abs(cRel.y)) * tickBand;
    float lensReticle = clamp(lensRing + (tickH + tickV) * 0.75, 0.0, 1.0);

    // Combined illumination mask (beam stays at full strength)
    float illumination = clamp(beamEnvelope * 0.92 + cursorWide * 0.95, 0.0, 1.0);
    float sharpReveal  = smoothstep(0.08, 0.72, clamp(beamEnvelope * 0.95 + cursorCore * 1.15, 0.0, 1.0));

    // 4) Optical dispersion caustics & interference waves inside the beam
    float caustic = fbm(vec2(normAcross * 2.8 + uTime * 0.08, along * 1.45 - uTime * 0.20));
    float bandCobalt = exp(-pow((normAcross - 0.42 - caustic * 0.16) * 2.5, 2.0)) * forwardMask;
    float bandTeal   = exp(-pow((normAcross + 0.00 - caustic * 0.14) * 2.3, 2.0)) * forwardMask;
    float bandAmber  = exp(-pow((normAcross + 0.44 - caustic * 0.16) * 2.5, 2.0)) * forwardMask;

    float waveArc = smoothstep(0.014, 0.002, abs(fract(rFromPrism * 3.6 - uTime * 0.22) - 0.5) / 3.6)
                  * beamEnvelope * exp(-rFromPrism * 0.45);

    // 5) Sample hidden research-gap textures with smooth optical lens magnification
    vec2 lensUv = mix(vUv, uMouse, 0.055 * cursorFocus);

    float edgeDisp = (1.0 - sharpReveal) * smoothstep(0.02, 0.40, illumination) * 0.0042;
    vec2 dispVec = beamPerp * edgeDisp;

    vec3 kCenter   = texture(uKnowledgeTex, lensUv).rgb;
    float kR_shift = texture(uKnowledgeTex, lensUv + dispVec).r;
    float kG_shift = texture(uKnowledgeTex, lensUv - dispVec).g;

    vec2 pxStep = (1.6 / res);
    vec3 kBlur = (
      texture(uKnowledgeTex, lensUv + vec2( pxStep.x,  pxStep.y)).rgb +
      texture(uKnowledgeTex, lensUv + vec2(-pxStep.x,  pxStep.y)).rgb +
      texture(uKnowledgeTex, lensUv + vec2( pxStep.x, -pxStep.y)).rgb +
      texture(uKnowledgeTex, lensUv + vec2(-pxStep.x, -pxStep.y)).rgb
    ) * 0.25;

    vec2 glowStep = (4.5 / res);
    vec3 kGlow = (
      texture(uKnowledgeTex, lensUv + vec2( glowStep.x, 0.0)).rgb +
      texture(uKnowledgeTex, lensUv + vec2(-glowStep.x, 0.0)).rgb +
      texture(uKnowledgeTex, lensUv + vec2(0.0,  glowStep.y)).rgb +
      texture(uKnowledgeTex, lensUv + vec2(0.0, -glowStep.y)).rgb
    ) * 0.25;

    float knowledgeBase = mix(kCenter.r, max(kCenter.r, kR_shift * 0.75), 0.55);
    float gapBase       = mix(kCenter.g, max(kCenter.g, kG_shift * 0.75), 0.55);
    float knowledgeInk  = clamp(knowledgeBase + kBlur.r * 0.34 * cursorFocus, 0.0, 1.0);
    float gapHighlight  = clamp(gapBase       + kBlur.g * 0.42 * cursorFocus, 0.0, 1.0);
    float microGrid     = kCenter.b;

    vec3 dCenter = texture(uDetailTex, lensUv).rgb;
    float detailInk = dCenter.r;
    float detailGap = dCenter.g;

    float prismFringe = abs(kR_shift - kCenter.r) * smoothstep(0.05, 0.45, illumination);

    // 6) Minimalist glass optical prism geometry
    float prismAngle = atan(beamDir.y, beamDir.x) * 0.35;
    vec2 prismLocal = rot2(-prismAngle) * rel;
    float sdPrism = sdEquilateralTriangle(prismLocal, 0.165);
    float prismFill = smoothstep(0.006, -0.006, sdPrism);
    float prismRim  = smoothstep(0.011, 0.0015, abs(sdPrism));
    float sdShadow = sdEquilateralTriangle(rot2(-prismAngle) * (rel - vec2(0.028, -0.032)), 0.175);
    float prismShadow = smoothstep(0.08, -0.02, sdShadow) * (1.0 - prismFill);

    vec2 exitSlitPos = prismPos + beamDir * 0.085;
    float slitGlow = exp(-dot(p - exitSlitPos, p - exitSlitPos) * 36.0);

    // 7A. High-contrast Light Mode (shaded drafting paper -> sunlit beam & cursor lens)
    vec3 lightCol;
    {
      float cornerShade = dot(vUv - 0.5, vUv - 0.5);
      vec3 shadedPaper = mix(vec3(0.875, 0.902, 0.935), vec3(0.815, 0.852, 0.900), clamp(cornerShade * 1.45, 0.0, 1.0));

      vec3 sunlitPaper = vec3(0.992, 0.996, 1.000);
      lightCol = mix(shadedPaper, sunlitPaper, clamp(illumination * 0.92 * uIntensity, 0.0, 0.98));

      vec3 lCobalt = vec3(0.03, 0.46, 0.84);
      vec3 lTeal   = vec3(0.02, 0.56, 0.54);
      vec3 lAmber  = vec3(0.86, 0.50, 0.06);

      float spectralWeight = (bandCobalt * 0.24 + bandTeal * 0.14 + bandAmber * 0.24) * exp(-max(along, 0.0) * 0.22);
      vec3 spectralTint = (lCobalt * bandCobalt + lTeal * bandTeal * 0.75 + lAmber * bandAmber)
                        / max(bandCobalt + bandTeal * 0.75 + bandAmber, 0.001);
      lightCol = mix(lightCol, spectralTint, clamp(spectralWeight * 0.55 * uIntensity, 0.0, 0.34));

      lightCol = mix(lightCol, vec3(1.0), clamp((beamCore * 0.35 + cursorCore * 0.36 + lensInner * 0.24), 0.0, 0.72));
      lightCol = mix(lightCol, lCobalt, clamp(waveArc * 0.26 * uIntensity, 0.0, 0.32));

      lightCol = mix(lightCol, vec3(0.14, 0.44, 0.78), clamp(inBeamHalo * 0.22 * uIntensity, 0.0, 0.28));
      lightCol = mix(lightCol, vec3(1.0), clamp(inBeamCore * 0.95, 0.0, 1.0));

      float gridAlpha = mix(0.07, 0.24, illumination) * uIntensity;
      float inkAlpha  = (mix(0.045, 0.84, sharpReveal) + 0.16 * cursorFocus) * uIntensity;
      float gapAlpha  = (mix(0.035, 0.92, sharpReveal) + 0.18 * cursorFocus) * uIntensity;

      vec3 blueprintInk = mix(vec3(0.09, 0.30, 0.52), vec3(0.02, 0.12, 0.28), cursorFocus);
      vec3 gapAmberInk  = mix(vec3(0.80, 0.40, 0.04), vec3(0.76, 0.22, 0.02), cursorFocus);
      vec3 gridSlate    = vec3(0.32, 0.44, 0.58);

      lightCol = mix(lightCol, vec3(1.00, 0.86, 0.52), clamp(kGlow.g * 0.72 * cursorFocus * uIntensity, 0.0, 0.52));
      lightCol = mix(lightCol, vec3(0.78, 0.92, 1.00), clamp(kGlow.r * 0.35 * cursorFocus * uIntensity, 0.0, 0.26));

      lightCol = mix(lightCol, gridSlate,    clamp(microGrid * gridAlpha, 0.0, 0.32));
      lightCol = mix(lightCol, lTeal,        clamp(prismFringe * 0.55 * uIntensity, 0.0, 0.45));
      lightCol = mix(lightCol, blueprintInk, clamp(knowledgeInk * inkAlpha, 0.0, 0.96));
      lightCol = mix(lightCol, gapAmberInk,  clamp(gapHighlight * gapAlpha, 0.0, 0.98));

      float detailReveal = smoothstep(0.18, 0.85, cursorFocus);
      lightCol = mix(lightCol, vec3(0.03, 0.36, 0.44), clamp(detailInk * detailReveal * 0.92 * uIntensity, 0.0, 0.92));
      lightCol = mix(lightCol, vec3(0.80, 0.24, 0.03), clamp(detailGap * detailReveal * 0.98 * uIntensity, 0.0, 0.96));

      lightCol = mix(lightCol, lCobalt, clamp(lensReticle * 0.45 * uIntensity, 0.0, 0.48));

      lightCol = mix(lightCol, vec3(0.42, 0.50, 0.62), clamp(prismShadow * 0.36, 0.0, 0.4));
      vec3 glassTint = mix(vec3(0.95, 0.98, 1.0), vec3(0.78, 0.90, 0.99), smoothstep(-0.12, 0.14, prismLocal.y));
      lightCol = mix(lightCol, glassTint, prismFill * 0.82);
      lightCol = mix(lightCol, lCobalt, clamp(slitGlow * 0.38 * uIntensity, 0.0, 0.42));
      lightCol = mix(lightCol, vec3(0.09, 0.24, 0.42), clamp(prismRim * 0.85, 0.0, 0.92));
    }

    // 7B. Observatory Dark Mode (deep obsidian -> luminous prism reveal)
    vec3 darkCol;
    {
      float cornerShade = dot(vUv - 0.5, vUv - 0.5);
      darkCol = mix(vec3(0.038, 0.056, 0.098), vec3(0.018, 0.028, 0.055), clamp(cornerShade * 1.4, 0.0, 1.0));

      vec3 dCobalt = vec3(0.24, 0.72, 1.00);
      vec3 dTeal   = vec3(0.14, 0.86, 0.78);
      vec3 dAmber  = vec3(0.98, 0.74, 0.34);
      vec3 dGold   = vec3(1.00, 0.90, 0.58);
      vec3 dPure   = vec3(0.92, 0.98, 1.00);

      vec3 dSpectrum = dCobalt * bandCobalt * 0.55 + dTeal * bandTeal * 0.45 + dAmber * bandAmber * 0.42;
      darkCol += dSpectrum * exp(-max(along, 0.0) * 0.20) * 0.50 * uIntensity;
      darkCol += vec3(0.08, 0.22, 0.38) * (beamCore * 0.36 + cursorWide * 0.26 + lensInner * 0.18) * uIntensity;
      darkCol += mix(dCobalt, dTeal, 0.5) * waveArc * 0.45 * uIntensity;

      darkCol += dPure * (inBeamCore * 0.85 + inBeamHalo * 0.18) * uIntensity;

      float gridAlpha = mix(0.05, 0.22, illumination) * uIntensity;
      float inkAlpha  = (mix(0.03, 0.90, sharpReveal) + 0.35 * cursorFocus) * uIntensity;
      float gapAlpha  = (mix(0.025, 1.05, sharpReveal) + 0.45 * cursorFocus) * uIntensity;

      darkCol += vec3(0.22, 0.42, 0.64) * microGrid * gridAlpha;
      darkCol += dTeal * prismFringe * 0.65 * uIntensity;

      darkCol += dCobalt * kGlow.r * 0.42 * cursorFocus * uIntensity;
      darkCol += dAmber  * kGlow.g * 0.68 * cursorFocus * uIntensity;

      darkCol += mix(vec3(0.45, 0.82, 1.00), dPure, cursorFocus * 0.72) * knowledgeInk * inkAlpha;
      darkCol += mix(dAmber, dGold, cursorFocus * 0.70) * gapHighlight * gapAlpha;

      float detailReveal = smoothstep(0.18, 0.85, cursorFocus);
      darkCol += mix(dTeal, dPure, 0.35) * detailInk * detailReveal * 0.95 * uIntensity;
      darkCol += dGold * detailGap * detailReveal * 1.10 * uIntensity;

      darkCol += mix(dCobalt, dPure, 0.35) * lensReticle * 0.48 * uIntensity;

      darkCol += vec3(0.32, 0.68, 0.96) * prismFill * 0.15;
      darkCol += mix(dCobalt, dPure, 0.6) * slitGlow * 0.62 * uIntensity;
      darkCol += vec3(0.78, 0.94, 1.00) * prismRim * 0.78;
    }

    vec3 finalCol = mix(lightCol, darkCol, uDark);
    fragColor = vec4(finalCol, 1.0);
  }
`;

function drawKnowledgeCanvases(
  knowledgeCanvas: HTMLCanvasElement,
  detailCanvas: HTMLCanvasElement,
  vw: number,
  vh: number,
) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.max(960, Math.min(2400, Math.floor(vw * dpr)));
  const H = Math.max(600, Math.min(1600, Math.floor(vh * dpr)));
  knowledgeCanvas.width = W;
  knowledgeCanvas.height = H;
  detailCanvas.width = W;
  detailCanvas.height = H;

  const ctx = knowledgeCanvas.getContext("2d");
  const dctx = detailCanvas.getContext("2d");
  if (!ctx || !dctx) return;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, W, H);

  dctx.clearRect(0, 0, W, H);
  dctx.fillStyle = "#000000";
  dctx.fillRect(0, 0, W, H);

  const S = H / 900;
  const px = (nx: number) => nx * W;
  const py = (ny: number) => ny * H;

  const BLUEPRINT = (a = 1.0) => `rgba(255, 0, 0, ${a})`;
  const GAP_MARK = (a = 1.0) => `rgba(0, 255, 0, ${a})`;
  const GRID_INK = (a = 1.0) => `rgba(0, 0, 255, ${a})`;

  // A. Fine academic drafting grid (Blue channel)
  ctx.save();
  const step = Math.round(52 * S);
  ctx.strokeStyle = GRID_INK(0.32);
  ctx.lineWidth = Math.max(1, 0.9 * S);
  ctx.beginPath();
  for (let x = step; x < W; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = step; y < H; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  ctx.strokeStyle = BLUEPRINT(0.42);
  ctx.lineWidth = Math.max(1, 1.1 * S);
  const cr = 5 * S;
  ctx.beginPath();
  for (let x = step * 2; x < W; x += step * 3) {
    for (let y = step * 2; y < H; y += step * 3) {
      ctx.moveTo(x - cr, y);
      ctx.lineTo(x + cr, y);
      ctx.moveTo(x, y - cr);
      ctx.lineTo(x, y + cr);
    }
  }
  ctx.stroke();
  ctx.restore();

  const drawGapCallout = (
    cx: number,
    cy: number,
    w: number,
    h: number,
    label: string,
    subtitle?: string,
  ) => {
    ctx.save();
    ctx.strokeStyle = GAP_MARK(0.95);
    ctx.lineWidth = 1.7 * S;
    ctx.setLineDash([7 * S, 5 * S]);
    ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
    ctx.setLineDash([]);

    const b = 10 * S;
    ctx.lineWidth = 2.4 * S;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy - h / 2 + b);
    ctx.lineTo(cx - w / 2, cy - h / 2);
    ctx.lineTo(cx - w / 2 + b, cy - h / 2);
    ctx.moveTo(cx + w / 2 - b, cy - h / 2);
    ctx.lineTo(cx + w / 2, cy - h / 2);
    ctx.lineTo(cx + w / 2, cy - h / 2 + b);
    ctx.moveTo(cx - w / 2, cy + h / 2 - b);
    ctx.lineTo(cx - w / 2, cy + h / 2);
    ctx.lineTo(cx - w / 2 + b, cy + h / 2);
    ctx.moveTo(cx + w / 2 - b, cy + h / 2);
    ctx.lineTo(cx + w / 2, cy + h / 2);
    ctx.lineTo(cx + w / 2, cy + h / 2 - b);
    ctx.stroke();

    ctx.fillStyle = GAP_MARK(1.0);
    ctx.font = `700 ${Math.round(11.5 * S)}px ui-monospace, SFMono-Regular, monospace`;
    ctx.fillText(label, cx - w / 2 + 2 * S, cy - h / 2 - 8 * S);
    if (subtitle) {
      ctx.font = `500 ${Math.round(11 * S)}px Inter, -apple-system, sans-serif`;
      ctx.fillText(subtitle, cx - w / 2 + 2 * S, cy + h / 2 + 16 * S);
    }
    ctx.restore();
  };

  const drawMiniPaper = (
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    isGap = false,
  ) => {
    ctx.save();
    const stroke = isGap ? GAP_MARK(0.98) : BLUEPRINT(0.86);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (isGap ? 2.0 : 1.4) * S;
    if (isGap) ctx.setLineDash([5 * S, 4 * S]);

    const fold = 10 * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - fold, y);
    ctx.lineTo(x + w, y + fold);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.stroke();

    if (isGap) {
      ctx.fillStyle = GAP_MARK(1.0);
      ctx.font = `700 ${Math.round(20 * S)}px Georgia, serif`;
      ctx.fillText("?", x + w * 0.42, y + h * 0.56);
      ctx.font = `700 ${Math.round(10 * S)}px ui-monospace, monospace`;
      ctx.fillText(title, x + 7 * S, y + h - 10 * S);
    } else {
      ctx.fillStyle = BLUEPRINT(0.92);
      ctx.font = `700 ${Math.round(10 * S)}px ui-monospace, monospace`;
      ctx.fillText(title, x + 8 * S, y + 17 * S);
      ctx.strokeStyle = BLUEPRINT(0.5);
      ctx.lineWidth = 1.2 * S;
      for (let i = 0; i < 4; i++) {
        const ly = y + (28 + i * 9) * S;
        const lw = (i === 3 ? 0.55 : 0.78) * w;
        ctx.beginPath();
        ctx.moveTo(x + 8 * S, ly);
        ctx.lineTo(x + 8 * S + lw, ly);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  const drawArrow = (x1: number, y1: number, x2: number, y2: number, isGap = false) => {
    ctx.save();
    ctx.strokeStyle = isGap ? GAP_MARK(0.95) : BLUEPRINT(0.75);
    ctx.fillStyle = isGap ? GAP_MARK(0.95) : BLUEPRINT(0.75);
    ctx.lineWidth = (isGap ? 1.8 : 1.4) * S;
    if (isGap) ctx.setLineDash([5 * S, 4 * S]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    const ang = Math.atan2(y2 - y1, x2 - x1);
    const hl = 7 * S;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - hl * Math.cos(ang - 0.42), y2 - hl * Math.sin(ang - 0.42));
    ctx.lineTo(x2 - hl * Math.cos(ang + 0.42), y2 - hl * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  // B. Left-Upper: Academic Paper Excerpt with Highlighted "Limitations / Gap"
  ctx.save();
  {
    const x0 = px(0.11);
    const y0 = py(0.11);
    const pw = 225 * S;
    const ph = 188 * S;

    ctx.strokeStyle = BLUEPRINT(0.38);
    ctx.lineWidth = 1.2 * S;
    ctx.strokeRect(x0 + 10 * S, y0 - 8 * S, pw, ph);

    ctx.strokeStyle = BLUEPRINT(0.88);
    ctx.lineWidth = 1.6 * S;
    ctx.strokeRect(x0, y0, pw, ph);

    ctx.fillStyle = BLUEPRINT(0.92);
    ctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    ctx.fillText("PEER-REVIEWED PAPER  ·  SEC 5.2", x0 + 14 * S, y0 + 22 * S);

    ctx.strokeStyle = BLUEPRINT(0.45);
    ctx.lineWidth = 1.0 * S;
    ctx.beginPath();
    ctx.moveTo(x0 + 14 * S, y0 + 30 * S);
    ctx.lineTo(x0 + pw - 14 * S, y0 + 30 * S);
    ctx.stroke();

    ctx.strokeStyle = BLUEPRINT(0.48);
    ctx.lineWidth = 1.6 * S;
    for (let i = 0; i < 5; i++) {
      const ly = y0 + (46 + i * 11) * S;
      ctx.beginPath();
      ctx.moveTo(x0 + 14 * S, ly);
      ctx.lineTo(x0 + 104 * S, ly);
      ctx.moveTo(x0 + 118 * S, ly);
      ctx.lineTo(x0 + pw - 14 * S, ly);
      ctx.stroke();
    }

    ctx.fillStyle = BLUEPRINT(0.82);
    ctx.font = `600 ${Math.round(10 * S)}px ui-monospace, monospace`;
    ctx.fillText("[12]  [19]  [27]", x0 + 14 * S, y0 + 108 * S);

    const gx = x0 + 12 * S;
    const gy = y0 + 120 * S;
    const gw = pw - 24 * S;
    const gh = 54 * S;
    ctx.strokeStyle = GAP_MARK(0.98);
    ctx.lineWidth = 1.8 * S;
    ctx.setLineDash([5 * S, 4 * S]);
    ctx.strokeRect(gx, gy, gw, gh);
    ctx.setLineDash([]);

    ctx.fillStyle = GAP_MARK(1.0);
    ctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    ctx.fillText("LIMITATIONS & FUTURE WORK", gx + 8 * S, gy + 17 * S);
    ctx.font = `italic 600 ${Math.round(11.5 * S)}px Georgia, serif`;
    ctx.fillText("“Remains under-explored across", gx + 8 * S, gy + 33 * S);
    ctx.fillText(" real-world longitudinal cohorts...”", gx + 8 * S, gy + 47 * S);

    ctx.beginPath();
    ctx.moveTo(x0 + pw, gy + gh * 0.5);
    ctx.lineTo(x0 + pw + 26 * S, gy + gh * 0.5);
    ctx.stroke();
    ctx.font = `700 ${Math.round(11 * S)}px ui-monospace, monospace`;
    ctx.fillText("GAP #01", x0 + pw + 32 * S, gy + gh * 0.5 + 4 * S);
  }
  ctx.restore();

  // C. Right-Upper: Literature Topic Map with Empty Unexplored Frontier (Gap)
  ctx.save();
  {
    const cx = px(0.79);
    const cy = py(0.25);

    const clusters = [
      { x: cx - 108 * S, y: cy - 52 * S, r: 58 * S, label: "TOPIC CLUSTER A", sub: "64 studies" },
      { x: cx + 102 * S, y: cy - 42 * S, r: 54 * S, label: "TOPIC CLUSTER B", sub: "51 studies" },
      { x: cx + 14 * S, y: cy + 88 * S, r: 56 * S, label: "TOPIC CLUSTER C", sub: "39 studies" },
    ];

    const pts: Array<[number, number]> = [
      [-0.45, -0.25],
      [0.25, -0.4],
      [-0.15, 0.25],
      [0.42, 0.18],
      [-0.4, 0.35],
      [0.05, -0.05],
    ];

    for (const cl of clusters) {
      ctx.strokeStyle = BLUEPRINT(0.65);
      ctx.lineWidth = 1.4 * S;
      ctx.beginPath();
      ctx.arc(cl.x, cl.y, cl.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = BLUEPRINT(0.55);
      ctx.lineWidth = 1.1 * S;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const ptA = pts[i]!;
        const ptB = pts[(i + 1) % pts.length]!;
        ctx.moveTo(cl.x + ptA[0] * cl.r, cl.y + ptA[1] * cl.r);
        ctx.lineTo(cl.x + ptB[0] * cl.r, cl.y + ptB[1] * cl.r);
      }
      ctx.stroke();

      ctx.fillStyle = BLUEPRINT(0.92);
      for (const [dx, dy] of pts) {
        ctx.beginPath();
        ctx.arc(cl.x + dx * cl.r, cl.y + dy * cl.r, 3.2 * S, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
      ctx.fillText(cl.label, cl.x - 46 * S, cl.y - cl.r - 8 * S);
      ctx.font = `500 ${Math.round(10 * S)}px Inter, sans-serif`;
      ctx.fillText(cl.sub, cl.x - 24 * S, cl.y + cl.r + 14 * S);
    }

    const gx = cx + 2 * S;
    const gy = cy - 4 * S;
    ctx.strokeStyle = GAP_MARK(0.95);
    ctx.lineWidth = 1.7 * S;
    ctx.setLineDash([5 * S, 5 * S]);
    for (const cl of clusters) {
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(cl.x, cl.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(gx, gy, 24 * S, 0, Math.PI * 2);
    ctx.strokeStyle = GAP_MARK(1.0);
    ctx.lineWidth = 2.0 * S;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(gx, gy, 4 * S, 0, Math.PI * 2);
    ctx.fillStyle = GAP_MARK(1.0);
    ctx.fill();

    drawGapCallout(gx, gy, 94 * S, 64 * S, "[ UNEXPLORED GAP ]", "No bridging studies");
  }
  ctx.restore();

  // D. Right-Lower: Citation Lineage with a Broken Link & Missing Study Card
  ctx.save();
  {
    const ox = px(0.65);
    const oy = py(0.66);
    const cw = 72 * S;
    const ch = 82 * S;
    const gapX = 104 * S;

    ctx.fillStyle = BLUEPRINT(0.92);
    ctx.font = `700 ${Math.round(11 * S)}px ui-monospace, monospace`;
    ctx.fillText("CITATION TRAIL  —  MISSING LINK IN LITERATURE", ox, oy - 18 * S);

    drawMiniPaper(ox, oy, cw, ch, "2019 [1]", false);
    drawArrow(ox + cw + 4 * S, oy + ch * 0.45, ox + gapX - 6 * S, oy + ch * 0.45, false);

    drawMiniPaper(ox + gapX, oy - 12 * S, cw, ch, "2022 [4]", false);
    drawArrow(ox + gapX + cw + 4 * S, oy + ch * 0.35, ox + gapX * 2 - 6 * S, oy + ch * 0.45, true);

    drawMiniPaper(ox + gapX * 2, oy + 4 * S, cw + 8 * S, ch + 4 * S, "GAP STUDY", true);

    ctx.fillStyle = GAP_MARK(1.0);
    ctx.font = `700 ${Math.round(11 * S)}px ui-monospace, monospace`;
    ctx.fillText("▲ YOUR CONTRIBUTION", ox + gapX * 2 - 12 * S, oy + ch + 26 * S);

    drawMiniPaper(ox + gapX * 0.45, oy + ch + 26 * S, cw, ch * 0.85, "2023 [9]", false);
    drawArrow(ox + gapX * 0.45 + cw + 4 * S, oy + ch + 58 * S, ox + gapX * 2 - 4 * S, oy + ch * 0.82, true);

    ctx.fillStyle = BLUEPRINT(0.75);
    ctx.font = `italic 500 ${Math.round(11.5 * S)}px Georgia, serif`;
    ctx.fillText("Conflicting findings → needs empirical bridge", ox, oy + ch + 114 * S);
  }
  ctx.restore();

  // E. Left-Lower: Systematic Review Literature Gap Matrix
  ctx.save();
  {
    const x0 = px(0.08);
    const y0 = py(0.67);
    const cw = 64 * S;
    const ch = 32 * S;
    const colLabels = ["Survey", "Field", "Longit.", "Cross-C"];
    const rowLabels = ["Method A", "Method B", "Method C", "Emerging"];

    ctx.fillStyle = BLUEPRINT(0.92);
    ctx.font = `700 ${Math.round(11 * S)}px ui-monospace, monospace`;
    ctx.fillText("SYSTEMATIC REVIEW  —  GAP MATRIX", x0, y0 - 26 * S);

    ctx.font = `600 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    colLabels.forEach((lbl, c) => {
      ctx.fillText(lbl, x0 + 68 * S + c * cw + 6 * S, y0 - 8 * S);
    });

    const cells = [
      [1, 1, 1, 0],
      [1, 1, 0, 1],
      [1, 0, 2, 1],
      [0, 1, 2, 2],
    ];

    for (let r = 0; r < 4; r++) {
      const cy = y0 + r * ch;
      ctx.fillStyle = BLUEPRINT(0.84);
      ctx.font = `600 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
      ctx.fillText(rowLabels[r]!, x0, cy + 20 * S);

      for (let c = 0; c < 4; c++) {
        const cx = x0 + 68 * S + c * cw;
        const v = cells[r]![c]!;
        if (v === 2) {
          ctx.strokeStyle = GAP_MARK(1.0);
          ctx.lineWidth = 2.0 * S;
          ctx.setLineDash([4 * S, 3 * S]);
          ctx.strokeRect(cx + 1.5, cy + 1.5, cw - 3, ch - 3);
          ctx.setLineDash([]);
          ctx.fillStyle = GAP_MARK(1.0);
          ctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
          ctx.fillText("GAP", cx + 19 * S, cy + 20 * S);
        } else {
          ctx.strokeStyle = BLUEPRINT(0.6);
          ctx.lineWidth = 1.1 * S;
          ctx.strokeRect(cx, cy, cw, ch);
          if (v === 1) {
            ctx.strokeStyle = BLUEPRINT(0.9);
            ctx.lineWidth = 1.8 * S;
            ctx.beginPath();
            ctx.moveTo(cx + 24 * S, cy + 16 * S);
            ctx.lineTo(cx + 29 * S, cy + 21 * S);
            ctx.lineTo(cx + 39 * S, cy + 11 * S);
            ctx.stroke();
          } else {
            ctx.fillStyle = BLUEPRINT(0.45);
            ctx.font = `500 ${Math.round(11 * S)}px ui-monospace, monospace`;
            ctx.fillText("sparse", cx + 12 * S, cy + 19 * S);
          }
        }
      }
    }
  }
  ctx.restore();

  // F. Center (behind form — revealed when form is hidden or beam sweeps center)
  ctx.save();
  {
    const tx = px(0.5);
    const ty = py(0.14);
    ctx.fillStyle = BLUEPRINT(0.88);
    ctx.font = `700 ${Math.round(11 * S)}px ui-monospace, monospace`;
    ctx.fillText("FROM LITERATURE NOISE  →  CLEAR RESEARCH GAP", tx - 156 * S, ty);

    const mx = px(0.5);
    const my = py(0.5);
    ctx.strokeStyle = BLUEPRINT(0.68);
    ctx.lineWidth = 1.5 * S;
    ctx.beginPath();
    ctx.arc(mx - 48 * S, my, 74 * S, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx + 48 * S, my, 74 * S, 0, Math.PI * 2);
    ctx.stroke();

    drawGapCallout(mx, my, 58 * S, 86 * S, "LUMIGAP", "Bridge the Gap");

    ctx.fillStyle = BLUEPRINT(0.88);
    ctx.font = `600 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    ctx.fillText("KNOWN", mx - 104 * S, my - 4 * S);
    ctx.fillText("CORPUS", mx - 108 * S, my + 11 * S);
    ctx.fillText("OPEN", mx + 52 * S, my - 4 * S);
    ctx.fillText("QUESTIONS", mx + 44 * S, my + 11 * S);

    const bx = px(0.5);
    const by = py(0.88);
    const steps = ["1. Review Papers", "2. Map Evidence", "3. Spot Gap", "4. Hypothesis", "5. Publish"];
    const totalW = 460 * S;
    const sx0 = bx - totalW / 2;

    ctx.strokeStyle = BLUEPRINT(0.65);
    ctx.lineWidth = 1.4 * S;
    ctx.beginPath();
    ctx.moveTo(sx0, by);
    ctx.lineTo(sx0 + totalW, by);
    ctx.stroke();

    steps.forEach((st, idx) => {
      const x = sx0 + (idx / (steps.length - 1)) * totalW;
      const isGapStep = idx === 2;
      ctx.beginPath();
      ctx.arc(x, by, (isGapStep ? 6.5 : 4.2) * S, 0, Math.PI * 2);
      ctx.fillStyle = isGapStep ? GAP_MARK(1.0) : BLUEPRINT(0.92);
      ctx.fill();

      ctx.fillStyle = isGapStep ? GAP_MARK(1.0) : BLUEPRINT(0.85);
      ctx.font = `${isGapStep ? 700 : 600} ${Math.round(10.5 * S)}px ui-monospace, monospace`;
      ctx.fillText(st, x - 34 * S, by + 20 * S);
    });
  }
  ctx.restore();

  // G. Scholarly Research-Gap Marginalia
  ctx.save();
  const notes = [
    { x: 0.31, y: 0.31, t: "“Methodological blind spot”", gap: true },
    { x: 0.3, y: 0.52, t: "Peer-Reviewed Synthesis", gap: false },
    { x: 0.34, y: 0.72, t: "“Limited sample diversity”", gap: false },
    { x: 0.62, y: 0.43, t: "[ Empirical Gap ]", gap: true },
    { x: 0.63, y: 0.54, t: "Cross-Disciplinary Citation", gap: false },
    { x: 0.41, y: 0.24, t: "Evidence Mapping", gap: false },
    { x: 0.57, y: 0.78, t: "“Contradictory results →”", gap: true },
    { x: 0.14, y: 0.48, t: "Unanswered Question?", gap: true },
  ];
  for (const n of notes) {
    ctx.fillStyle = n.gap ? GAP_MARK(0.95) : BLUEPRINT(0.82);
    ctx.font = n.gap
      ? `700 ${Math.round(11.5 * S)}px ui-monospace, monospace`
      : `italic 600 ${Math.round(12 * S)}px Georgia, serif`;
    ctx.fillText(n.t, px(n.x), py(n.y));
  }
  ctx.restore();

  // =========================================================================
  // Deep-Inspection Layer (uDetailTex) — Pops into clarity under cursor lens
  // =========================================================================
  dctx.save();
  {
    const x0 = px(0.11);
    const y0 = py(0.11);
    dctx.strokeStyle = GAP_MARK(0.95);
    dctx.lineWidth = 2.0 * S;
    dctx.beginPath();
    dctx.moveTo(x0 + 20 * S, y0 + 157 * S);
    dctx.lineTo(x0 + 204 * S, y0 + 157 * S);
    dctx.moveTo(x0 + 20 * S, y0 + 171 * S);
    dctx.lineTo(x0 + 188 * S, y0 + 171 * S);
    dctx.stroke();

    dctx.fillStyle = BLUEPRINT(0.95);
    dctx.font = `600 ${Math.round(10 * S)}px ui-monospace, monospace`;
    dctx.fillText("• Sample size n = 38 only", x0 + 6 * S, y0 + 206 * S);
    dctx.fillText("• Single-site cross-sectional", x0 + 6 * S, y0 + 221 * S);
    dctx.fillStyle = GAP_MARK(1.0);
    dctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    dctx.fillText("→ OPPORTUNITY: Multi-year study", x0 + 6 * S, y0 + 238 * S);
  }
  dctx.restore();

  dctx.save();
  {
    const cx = px(0.79);
    const cy = py(0.25);
    const gx = cx + 2 * S;
    const gy = cy - 4 * S;

    dctx.strokeStyle = GAP_MARK(0.9);
    dctx.lineWidth = 1.4 * S;
    dctx.beginPath();
    dctx.arc(gx, gy, 36 * S, 0, Math.PI * 2);
    dctx.stroke();

    dctx.beginPath();
    dctx.moveTo(gx - 44 * S, gy);
    dctx.lineTo(gx - 28 * S, gy);
    dctx.moveTo(gx + 28 * S, gy);
    dctx.lineTo(gx + 44 * S, gy);
    dctx.moveTo(gx, gy - 44 * S);
    dctx.lineTo(gx, gy - 28 * S);
    dctx.moveTo(gx, gy + 28 * S);
    dctx.lineTo(gx, gy + 44 * S);
    dctx.stroke();

    dctx.fillStyle = BLUEPRINT(0.95);
    dctx.font = `600 ${Math.round(9.5 * S)}px ui-monospace, monospace`;
    dctx.fillText("2019–2024", cx - 148 * S, cy - 118 * S);
    dctx.fillText("2020–2025", cx + 70 * S, cy - 104 * S);
    dctx.fillText("2022–2025", cx + 52 * S, cy + 148 * S);

    dctx.fillStyle = GAP_MARK(1.0);
    dctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    dctx.fillText("NOVELTY: HIGH · 0 PAPERS", gx - 78 * S, gy + 66 * S);
  }
  dctx.restore();

  dctx.save();
  {
    const ox = px(0.65);
    const oy = py(0.66);
    const cw = 72 * S;
    const ch = 82 * S;
    const gapX = 104 * S;

    dctx.fillStyle = BLUEPRINT(0.95);
    dctx.font = `italic 600 ${Math.round(10 * S)}px Georgia, serif`;
    dctx.fillText("supports", ox + cw + 4 * S, oy + ch * 0.35);

    dctx.fillStyle = GAP_MARK(1.0);
    dctx.font = `700 ${Math.round(10 * S)}px ui-monospace, monospace`;
    dctx.fillText("broken link!", ox + gapX + cw - 4 * S, oy + ch * 0.24);
    dctx.fillText("contradicts!", ox + gapX * 1.15, oy + ch + 84 * S);

    dctx.strokeStyle = GAP_MARK(0.92);
    dctx.lineWidth = 1.4 * S;
    dctx.strokeRect(ox + gapX * 2 + 5 * S, oy + 9 * S, cw - 2 * S, ch - 6 * S);
    dctx.font = `600 ${Math.round(9.5 * S)}px ui-monospace, monospace`;
    dctx.fillText("Fill gap here", ox + gapX * 2 + 4 * S, oy + ch + 42 * S);
  }
  dctx.restore();

  dctx.save();
  {
    const x0 = px(0.08);
    const y0 = py(0.67);
    const cw = 64 * S;
    const ch = 32 * S;
    const counts = [
      ["18", "14", "9", "2"],
      ["22", "11", "1", "7"],
      ["15", "2", "0!", "6"],
      ["1", "8", "0!", "0!"],
    ];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const cx = x0 + 68 * S + c * cw;
        const cy = y0 + r * ch;
        const txt = counts[r]![c]!;
        const isZero = txt === "0!";
        dctx.fillStyle = isZero ? GAP_MARK(1.0) : BLUEPRINT(0.88);
        dctx.font = `${isZero ? 700 : 600} ${Math.round(9.5 * S)}px ui-monospace, monospace`;
        dctx.fillText(isZero ? "0 studies" : `(${txt})`, cx + (isZero ? 7 : 40) * S, cy + (isZero ? 30 : 27) * S);
      }
    }
    dctx.fillStyle = GAP_MARK(1.0);
    dctx.font = `700 ${Math.round(10.5 * S)}px ui-monospace, monospace`;
    dctx.fillText("★ 3 high-priority methodological gaps detected", x0, y0 + 4 * ch + 22 * S);
  }
  dctx.restore();

  dctx.save();
  {
    const mx = px(0.5);
    const my = py(0.5);
    dctx.strokeStyle = GAP_MARK(0.95);
    dctx.lineWidth = 1.6 * S;
    dctx.beginPath();
    dctx.arc(mx, my, 20 * S, 0, Math.PI * 2);
    dctx.stroke();

    const extraNotes = [
      { x: 0.31, y: 0.335, t: "↳ Needs mixed-methods validation", gap: true },
      { x: 0.62, y: 0.455, t: "↳ Theoretical & population void", gap: true },
      { x: 0.14, y: 0.505, t: "↳ Open research frontier", gap: true },
      { x: 0.57, y: 0.805, t: "↳ Replication study needed", gap: true },
      { x: 0.34, y: 0.745, t: "↳ Expand geographic cohorts", gap: false },
    ];
    for (const en of extraNotes) {
      dctx.fillStyle = en.gap ? GAP_MARK(1.0) : BLUEPRINT(0.92);
      dctx.font = `600 ${Math.round(10 * S)}px ui-monospace, monospace`;
      dctx.fillText(en.t, px(en.x), py(en.y));
    }
  }
  dctx.restore();
}

function configureCanvasTexture(tex: THREE.CanvasTexture) {
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = true;
  tex.needsUpdate = true;
}

export function ThreePrismBackground() {
  const mountRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const targetDarkRef = useRef(resolvedTheme === "dark" ? 1.0 : 0.0);

  useEffect(() => {
    targetDarkRef.current = resolvedTheme === "dark" ? 1.0 : 0.0;
  }, [resolvedTheme]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Keep the layout's flat CSS ground if WebGL2 cannot start (e.g. jsdom or disabled GPU).
    const canvas = document.createElement("canvas");
    let renderer: THREE.WebGLRenderer;
    try {
      const context = canvas.getContext("webgl2", {
        alpha: false,
        antialias: true,
        powerPreference: "high-performance",
      });
      if (!context) return;
      renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    } catch {
      return;
    }

    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const knowledgeCanvas = document.createElement("canvas");
    const detailCanvas = document.createElement("canvas");
    drawKnowledgeCanvases(
      knowledgeCanvas,
      detailCanvas,
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );

    const knowledgeTex = new THREE.CanvasTexture(knowledgeCanvas);
    const detailTex = new THREE.CanvasTexture(detailCanvas);
    configureCanvasTexture(knowledgeTex);
    configureCanvasTexture(detailTex);

    const initialDark = targetDarkRef.current;
    const uniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2(0.76, 0.62) },
      uDark: { value: initialDark },
      uIntensity: { value: MEDIUM_INTENSITY },
      uKnowledgeTex: { value: knowledgeTex },
      uDetailTex: { value: detailTex },
    };

    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.Mesh(geometry, material);
    scene.add(quad);

    const syncSize = (rebuildTextures = false) => {
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      uniforms.uResolution.value.set(Math.floor(width * dpr), Math.floor(height * dpr));

      if (rebuildTextures) {
        drawKnowledgeCanvases(knowledgeCanvas, detailCanvas, width, height);
        knowledgeTex.needsUpdate = true;
        detailTex.needsUpdate = true;
      }
    };

    syncSize(false);

    let hasPointerMoved = false;
    const mouse = { x: 0.76, y: 0.62 };
    const targetMouse = { x: 0.76, y: 0.62 };
    let darkSmooth = initialDark;

    const handlePointerMove = (e: PointerEvent) => {
      hasPointerMoved = true;
      const width = Math.max(window.innerWidth, 1);
      const height = Math.max(window.innerHeight, 1);
      targetMouse.x = e.clientX / width;
      targetMouse.y = 1.0 - e.clientY / height;
    };
    window.addEventListener("pointermove", handlePointerMove);

    let resizeTimer: number | null = null;
    const handleResize = () => {
      syncSize(false);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        syncSize(true);
      }, 150);
    };
    window.addEventListener("resize", handleResize);

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const startTime = performance.now();
    let animationFrameId = 0;

    const animate = (now: number) => {
      const elapsed = reducedMotion ? 1.5 : (now - startTime) * 0.001;

      if (!hasPointerMoved && !reducedMotion) {
        targetMouse.x = 0.54 + Math.cos(elapsed * 0.42) * 0.3;
        targetMouse.y = 0.52 + Math.sin(elapsed * 0.84) * 0.28;
      }

      mouse.x += (targetMouse.x - mouse.x) * 0.09;
      mouse.y += (targetMouse.y - mouse.y) * 0.09;
      darkSmooth += (targetDarkRef.current - darkSmooth) * 0.12;

      uniforms.uTime.value = elapsed;
      uniforms.uMouse.value.set(mouse.x, mouse.y);
      uniforms.uDark.value = darkSmooth;

      renderer.render(scene, camera);
      animationFrameId = window.requestAnimationFrame(animate);
    };

    animationFrameId = window.requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("resize", handleResize);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      window.cancelAnimationFrame(animationFrameId);
      geometry.dispose();
      material.dispose();
      knowledgeTex.dispose();
      detailTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      ref={mountRef}
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
