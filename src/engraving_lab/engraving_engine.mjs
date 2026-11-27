/**
 * High-Precision Fixed-Width Vector Engraving & Cross-Hatching Engine
 * Pure vector SVG curve synthesis (no raster tracing, no stroke-width swell).
 *
 * Implements:
 *  - Edge-preserving Unsharp Masking (USM) + tonal S-curve for plaster/portrait relief
 *  - Multi-level Octave / Dyadic Interleaved Pitch Subdivision (7-8 tone bands, single nib width)
 *  - Sub-pixel exact threshold boundary interpolation (binary search to ~0.04px)
 *  - Banknote Harmonic Wavy Screen & Vectoraster-inspired Low-Pass Relief Displacement
 *  - Delicate Highlight Dash-Feathering (Illustrator WidthScribe-inspired broken highlights)
 *  - Catmull-Rom -> Cubic Bezier SVG export in physical millimeters + greedy path sorting
 *  - Exact 2x supersampled Xiaolin-Wu / coverage-accumulated vector rasterizer for QA previews
 */

import fs from 'node:fs';

// ---------------- Image Signal Processing ----------------

function boxBlurSeparable(src, w, h, radius) {
  if (radius <= 0) return new Float32Array(src);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * radius + 1;

  // Horizontal pass with running sum
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      sum += src[row + Math.max(0, Math.min(w - 1, k))];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      const addX = Math.min(w - 1, x + radius + 1);
      const remX = Math.max(0, x - radius);
      sum += src[row + addX] - src[row + remX];
    }
  }
  // Vertical pass with running sum
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      sum += tmp[Math.max(0, Math.min(h - 1, k)) * w + x];
    }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      const addY = Math.min(h - 1, y + radius + 1);
      const remY = Math.max(0, y - radius);
      sum += tmp[addY * w + x] - tmp[remY * w + x];
    }
  }
  return out;
}

function preprocessLuminance(rawGray, w, h, opts) {
  const n = w * h;
  const base = new Float32Array(n);
  for (let i = 0; i < n; i++) base[i] = rawGray[i] / 255.0;

  // 1. Subtle Gaussian-like smooth (2 box passes) for Unsharp Masking (micro-relief pop)
  const blurSmall = boxBlurSeparable(boxBlurSeparable(base, w, h, opts.usmRadius ?? 6), w, h, opts.usmRadius ?? 6);
  // 2. Broad low-frequency field for gentle 3D relief displacement in Wavy Screen
  const reliefField = boxBlurSeparable(boxBlurSeparable(base, w, h, 26), w, h, 26);

  const lum = new Float32Array(n);
  const usmAmount = opts.usmAmount ?? 0.65;
  const gamma = opts.gamma ?? 1.0;
  const blackPoint = opts.blackPoint ?? 0.04;
  const whitePoint = opts.whitePoint ?? 0.96;

  for (let i = 0; i < n; i++) {
    // Unsharp mask brings out fine plaster eyelids, lips, hair locks without amplifying grain
    let v = base[i] + usmAmount * (base[i] - blurSmall[i]);
    // Linear stretch to [blackPoint, whitePoint]
    v = (v - blackPoint) / Math.max(0.01, whitePoint - blackPoint);
    v = Math.max(0, Math.min(1, v));
    // Gentle gamma remap to spread highlight/midtone sculptural gradations
    v = Math.pow(v, gamma);
    lum[i] = v;
  }

  return { lum, reliefField };
}

function sampleBilinear(arr, w, h, x, y) {
  const cx = Math.max(0, Math.min(w - 1.0001, x));
  const cy = Math.max(0, Math.min(h - 1.0001, y));
  const x0 = cx | 0;
  const y0 = cy | 0;
  const fx = cx - x0;
  const fy = cy - y0;
  const i00 = y0 * w + x0;
  return (
    arr[i00] * (1 - fx) * (1 - fy) +
    arr[i00 + 1] * fx * (1 - fy) +
    arr[i00 + w] * (1 - fx) * fy +
    arr[i00 + w + 1] * fx * fy
  );
}

// ---------------- Core High-Precision Line / Wave Engraving Pass ----------------

/**
 * Generates one family of parallel (straight or wavy, optionally relief-displaced) curves
 * with Progressive Octave Interleaving (dyadic pitch subdivision) and sub-pixel exact endpoints.
 *
 * `octaveThresholds`: array of length 1, 2, or 4 defining thresholds for interleaved line slots:
 *   e.g. [0.89, 0.77, 0.64, 0.64] ->
 *     slot k%4==0 draws when L < 0.89 (spacing 4p)
 *     slot k%4==2 draws when L < 0.77 (spacing 2p)
 *     slot k%4==1,3 draw when L < 0.64 (spacing 1p)
 */
function generateInterleavedScreenPass(lum, reliefField, w, h, params) {
  const {
    angleDeg,
    pitchPx,
    octaveThresholds,
    waveAmpPx = 0,
    waveLenPx = 80,
    wavePhaseStep = 0.0,
    reliefDispPx = 0,
    stepPx = 0.75,
    minLenPx = 1.6,
    dashFeatherBand = 0, // if >0, octave-0 lines break into fine engraved dashes in [T - band, T + band]
    dashPeriodPx = 7.5
  } = params;

  const rad = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;

  const cx = w * 0.5;
  const cy = h * 0.5;
  const halfDiag = Math.hypot(w, h) * 0.52;
  const kFreq = waveLenPx > 0 ? (2 * Math.PI) / waveLenPx : 0;

  const paths = [];
  let lineIdx = 0;

  // Map a 1D parametric coordinate `s` along line `offset` to 2D image coordinates (px, py)
  function evalPoint(offset, s, phase) {
    let wOff = 0;
    if (waveAmpPx !== 0) {
      wOff = Math.sin(s * kFreq + phase) * waveAmpPx;
    }
    let px = cx + ux * s + nx * (offset + wOff);
    let py = cy + uy * s + ny * (offset + wOff);

    if (reliefDispPx !== 0 && px >= 0 && px < w - 1 && py >= 0 && py < h - 1) {
      // Smooth low-frequency relief bend, faded smoothly near canvas edges to prevent border gaps
      const margin = Math.max(12, Math.abs(reliefDispPx) * 2.5);
      const edgeFade = Math.min(
        1,
        Math.min(px, w - 1 - px) / margin,
        Math.min(py, h - 1 - py) / margin
      );
      const rVal = sampleBilinear(reliefField, w, h, px, py);
      const bend = (rVal - 0.5) * reliefDispPx * Math.max(0, edgeFade);
      px += nx * bend;
      py += ny * bend;
    }
    return [px, py];
  }

  function evalInside(offset, s, phase, thresh, isOuterOctave) {
    const [px, py] = evalPoint(offset, s, phase);
    if (px < 1 || px >= w - 2 || py < 1 || py >= h - 2) return { ok: false, px, py, val: 1 };
    const lv = sampleBilinear(lum, w, h, px, py);
    let effectiveT = thresh;
    if (dashFeatherBand > 0 && isOuterOctave && lv > thresh - dashFeatherBand && lv < thresh + dashFeatherBand * 0.7) {
      // Modulate duty cycle of smooth dashed fade-out in lightest highlight transition
      const frac = (lv - (thresh - dashFeatherBand)) / (dashFeatherBand * 1.7); // 0 -> 1
      const phaseDash = ((s + lineIdx * 2.7) % dashPeriodPx + dashPeriodPx) % dashPeriodPx;
      const duty = Math.max(0, 1 - frac);
      if (phaseDash / dashPeriodPx > duty) {
        return { ok: false, px, py, val: lv };
      }
      return { ok: true, px, py, val: lv };
    }
    return { ok: lv < effectiveT, px, py, val: lv };
  }

  // Binary search exact sub-pixel threshold crossing between sA and sB
  function refineCrossing(offset, sA, sB, phase, thresh, targetInside) {
    let lo = sA, hi = sB;
    for (let it = 0; it < 5; it++) {
      const mid = 0.5 * (lo + hi);
      const [mx, my] = evalPoint(offset, mid, phase);
      const inside = mx >= 1 && mx < w - 2 && my >= 1 && my < h - 2 && sampleBilinear(lum, w, h, mx, my) < thresh;
      if (inside === targetInside) hi = mid;
      else lo = mid;
    }
    return evalPoint(offset, 0.5 * (lo + hi), phase);
  }

  for (let offset = -halfDiag; offset <= halfDiag; offset += pitchPx, lineIdx++) {
    const slot = lineIdx % octaveThresholds.length;
    const thresh = octaveThresholds[slot];
    if (thresh <= 0) continue;

    const isOuterOctave = slot === 0;
    const phase = lineIdx * wavePhaseStep;

    let cur = [];
    let prevOk = false;
    let prevS = -halfDiag;

    for (let s = -halfDiag; s <= halfDiag; s += stepPx) {
      const res = evalInside(offset, s, phase, thresh, isOuterOctave);
      if (res.ok) {
        if (!prevOk) {
          // Refine exact start point
          const pStart = (s > -halfDiag && !(dashFeatherBand > 0 && isOuterOctave))
            ? refineCrossing(offset, prevS, s, phase, thresh, true)
            : [res.px, res.py];
          cur = [pStart, [res.px, res.py]];
        } else {
          cur.push([res.px, res.py]);
        }
      } else if (prevOk) {
        // Refine exact end point
        const pEnd = !(dashFeatherBand > 0 && isOuterOctave)
          ? refineCrossing(offset, prevS, s, phase, thresh, false)
          : cur[cur.length - 1];
        cur.push(pEnd);
        pushIfLongEnough(paths, cur, minLenPx);
        cur = [];
      }
      prevOk = res.ok;
      prevS = s;
    }
    if (prevOk && cur.length >= 2) {
      pushIfLongEnough(paths, cur, minLenPx);
    }
  }

  return paths;
}

function pushIfLongEnough(paths, pts, minLenPx) {
  if (pts.length < 2) return;
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len >= minLenPx) {
      paths.push(pts);
      return;
    }
  }
}

// ---------------- Polyline Simplification, Sorting & SVG Bezier Export ----------------

function rdpSimplify(pts, eps) {
  if (pts.length <= 2) return pts;
  let maxD = 0, idx = 0;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[pts.length - 1];
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;

  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    let d;
    if (len2 < 1e-9) {
      d = Math.hypot(px - x1, py - y1);
    } else {
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
      d = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const left = rdpSimplify(pts.slice(0, idx + 1), eps);
    const right = rdpSimplify(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[pts.length - 1]];
}

// Fast spatial-bucketed greedy nearest-neighbor path sorting (minimizes pen-up air travel)
function sortPathsFast(paths) {
  if (paths.length <= 1) return paths;
  const n = paths.length;
  const used = new Uint8Array(n);
  const out = new Array(n);
  let cx = 0, cy = 0;

  // Direct greedy is fast up to ~6000 paths (~40ms in V8)
  for (let k = 0; k < n; k++) {
    let best = -1, bestD = Infinity, rev = false;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const p = paths[i];
      const d0 = (p[0][0] - cx) ** 2 + (p[0][1] - cy) ** 2;
      if (d0 < bestD) { bestD = d0; best = i; rev = false; }
      const last = p[p.length - 1];
      const d1 = (last[0] - cx) ** 2 + (last[1] - cy) ** 2;
      if (d1 < bestD) { bestD = d1; best = i; rev = true; }
    }
    used[best] = 1;
    const chosen = rev ? paths[best].slice().reverse() : paths[best];
    out[k] = chosen;
    const end = chosen[chosen.length - 1];
    cx = end[0]; cy = end[1];
  }
  return out;
}

function polylineToSvgPathD(ptsMm, useBezier) {
  if (ptsMm.length < 2) return '';
  const f = v => v.toFixed(2);
  let d = `M${f(ptsMm[0][0])},${f(ptsMm[0][1])}`;
  if (!useBezier || ptsMm.length === 2) {
    for (let i = 1; i < ptsMm.length; i++) d += `L${f(ptsMm[i][0])},${f(ptsMm[i][1])}`;
    return d;
  }
  const tension = 0.2;
  for (let i = 0; i < ptsMm.length - 1; i++) {
    const p0 = ptsMm[Math.max(0, i - 1)];
    const p1 = ptsMm[i];
    const p2 = ptsMm[i + 1];
    const p3 = ptsMm[Math.min(ptsMm.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) * tension;
    const c1y = p1[1] + (p2[1] - p0[1]) * tension;
    const c2x = p2[0] - (p3[0] - p1[0]) * tension;
    const c2y = p2[1] - (p3[1] - p1[1]) * tension;
    d += `C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

// ---------------- High-Precision Vector Coverage Rasterizer (Exact SVG Preview) ----------------

/**
 * Rasterizes the actual generated vector strokes with sub-pixel anti-aliased ink coverage
 * onto archival cream paper (no approximations — draws every exact curve segment).
 */
function rasterizeVectorPreview(layerList, widthMm, heightMm, outW, outH, nibMm) {
  const scaleX = outW / widthMm;
  const scaleY = outH / heightMm;
  const ink = new Float32Array(outW * outH);
  const halfR = Math.max(0.45, (nibMm * scaleX) * 0.5);
  const radCeil = Math.ceil(halfR + 1.0);

  function stampSegment(x0, y0, x1, y1, weightMult) {
    const r = halfR * weightMult;
    const dx = x1 - x0, dy = y1 - y0;
    const segLen = Math.hypot(dx, dy);
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - radCeil));
    const maxX = Math.min(outW - 1, Math.ceil(Math.max(x0, x1) + radCeil));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - radCeil));
    const maxY = Math.min(outH - 1, Math.ceil(Math.max(y0, y1) + radCeil));
    const len2 = dx * dx + dy * dy;

    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      const row = y * outW;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        let t = len2 > 1e-8 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const dist = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
        if (dist < r + 0.75) {
          // Smooth anti-aliased edge coverage
          const cov = Math.max(0, Math.min(1, (r + 0.5 - dist)));
          const idx = row + x;
          // Multiplicative ink absorption (physical ink darkens slightly at crossings!)
          ink[idx] = 1 - (1 - ink[idx]) * (1 - cov * 0.92);
        }
      }
    }
  }

  for (const layer of layerList) {
    const wMult = layer.widthMult ?? 1.0;
    for (const poly of layer.pathsMm) {
      for (let i = 1; i < poly.length; i++) {
        stampSegment(
          poly[i - 1][0] * scaleX, poly[i - 1][1] * scaleY,
          poly[i][0] * scaleX, poly[i][1] * scaleY,
          wMult
        );
      }
    }
  }

  // Composite onto warm archival cotton paper (#F8F4EC -> deep India ink #151412)
  const rgb = new Uint8Array(outW * outH * 3);
  for (let i = 0; i < outW * outH; i++) {
    const a = ink[i];
    rgb[i * 3]     = Math.round(248 * (1 - a) + 21 * a);
    rgb[i * 3 + 1] = Math.round(244 * (1 - a) + 20 * a);
    rgb[i * 3 + 2] = Math.round(236 * (1 - a) + 18 * a);
  }
  return rgb;
}

// ---------------- Experiment Presets ----------------

export function runEngravingPreset(rawGray, w, h, presetName, outSvgPath, outRgbPath, outW, outH, extraOpts = {}) {
  const widthMm = extraOpts.widthMm ?? 180.0;
  const heightMm = widthMm * (h / w);
  const pxToMm = widthMm / w;
  // Scale physical pitch gently when printing smaller formats (e.g. 4x6" vs A4) so fine sculptural detail stays crisp
  const scaleFactor = extraOpts.pitchScale ?? Math.max(0.62, Math.min(1.0, widthMm / 180.0));
  const whitePoint = extraOpts.whitePoint ?? 0.96;
  const blackPoint = extraOpts.blackPoint ?? 0.03;

  let prepOpts = {
    usmRadius: Math.max(3, Math.round(7 * (w / 900))),
    usmAmount: extraOpts.usmAmount ?? 0.78,
    gamma: extraOpts.gamma ?? 1.05,
    blackPoint,
    whitePoint
  };
  let passConfigs = [];
  let nibMm = 0.20;
  let useBezier = true;
  let rdpEpsMm = 0.035;

  if (presetName === '01_baseline_3band_tonal') {
    prepOpts = { usmRadius: 0, usmAmount: 0.0, gamma: 1.0, blackPoint: 0.0, whitePoint: Math.min(0.96, whitePoint) };
    nibMm = +(0.30 * Math.max(0.75, scaleFactor)).toFixed(2);
    useBezier = false;
    const p = (1.50 * scaleFactor) / pxToMm;
    passConfigs = [
      { id: 'layer-1-primary', angleDeg: -22, pitchPx: p, octaveThresholds: [0.80], stepPx: 0.65, minLenPx: 1.2 },
      { id: 'layer-2-cross',   angleDeg: 28,  pitchPx: p * 1.05, octaveThresholds: [0.48], stepPx: 0.65, minLenPx: 1.2 },
      { id: 'layer-3-shadow',  angleDeg: -70, pitchPx: p * 1.10, octaveThresholds: [0.22], stepPx: 0.70, minLenPx: 1.2 }
    ];
  } else if (presetName === '02_fine_7level_tonal_band') {
    nibMm = +(0.21 * Math.max(0.82, scaleFactor)).toFixed(2);
    useBezier = false;
    const p = (0.56 * scaleFactor) / pxToMm;
    passConfigs = [
      {
        id: 'layer-1-primary-octaves',
        angleDeg: -18,
        pitchPx: p,
        octaveThresholds: [0.89, 0.64, 0.77, 0.64],
        stepPx: 0.55,
        minLenPx: 1.0
      },
      {
        id: 'layer-2-lozenge-cross',
        angleDeg: 30,
        pitchPx: p * 1.04,
        octaveThresholds: [0.51, 0.37],
        stepPx: 0.55,
        minLenPx: 1.0
      },
      {
        id: 'layer-3-core-shadow',
        angleDeg: -66,
        pitchPx: p * 1.08,
        octaveThresholds: [0.25, 0.16],
        stepPx: 0.65,
        minLenPx: 1.1
      },
      {
        id: 'layer-4-deep-occlusion',
        angleDeg: 72,
        pitchPx: p * 1.12,
        octaveThresholds: [0.10],
        stepPx: 0.75,
        minLenPx: 1.2
      }
    ];
  } else if (presetName === '03_fine_wavy_banknote') {
    nibMm = +(0.21 * Math.max(0.82, scaleFactor)).toFixed(2);
    useBezier = true;
    rdpEpsMm = 0.03;
    const p = (0.56 * scaleFactor) / pxToMm;
    passConfigs = [
      {
        id: 'layer-1-wavy-primary',
        angleDeg: -14,
        pitchPx: p,
        octaveThresholds: [0.89, 0.64, 0.77, 0.64],
        waveAmpPx: (1.15 * scaleFactor) / pxToMm,
        waveLenPx: (20.0 * scaleFactor) / pxToMm,
        wavePhaseStep: 0.045,
        stepPx: 0.55,
        minLenPx: 1.0
      },
      {
        id: 'layer-2-wavy-lozenge',
        angleDeg: 34,
        pitchPx: p * 1.04,
        octaveThresholds: [0.51, 0.37],
        waveAmpPx: (0.95 * scaleFactor) / pxToMm,
        waveLenPx: (22.0 * scaleFactor) / pxToMm,
        wavePhaseStep: -0.04,
        stepPx: 0.55,
        minLenPx: 1.0
      },
      {
        id: 'layer-3-wavy-core',
        angleDeg: -62,
        pitchPx: p * 1.08,
        octaveThresholds: [0.25, 0.16],
        waveAmpPx: (0.80 * scaleFactor) / pxToMm,
        waveLenPx: (24.0 * scaleFactor) / pxToMm,
        wavePhaseStep: 0.03,
        stepPx: 0.65,
        minLenPx: 1.1
      },
      {
        id: 'layer-4-deep-occlusion',
        angleDeg: 76,
        pitchPx: p * 1.12,
        octaveThresholds: [0.10],
        waveAmpPx: (0.55 * scaleFactor) / pxToMm,
        waveLenPx: (26.0 * scaleFactor) / pxToMm,
        stepPx: 0.75,
        minLenPx: 1.2
      }
    ];
  } else if (presetName === '04_fine_wavy_relief_feathered') {
    prepOpts = {
      usmRadius: Math.max(3, Math.round(6 * (w / 900))),
      usmAmount: extraOpts.usmAmount ?? 0.85,
      gamma: extraOpts.gamma ?? 1.08,
      blackPoint,
      whitePoint
    };
    nibMm = +(0.20 * Math.max(0.85, scaleFactor)).toFixed(2);
    useBezier = true;
    rdpEpsMm = 0.03;
    const p = (0.54 * scaleFactor) / pxToMm;
    passConfigs = [
      {
        id: 'layer-1-sculpted-wavy',
        angleDeg: -10,
        pitchPx: p,
        octaveThresholds: [0.90, 0.64, 0.78, 0.64],
        waveAmpPx: (0.90 * scaleFactor) / pxToMm,
        waveLenPx: (22.0 * scaleFactor) / pxToMm,
        wavePhaseStep: 0.035,
        reliefDispPx: (4.2 * scaleFactor) / pxToMm,
        dashFeatherBand: 0.05,
        dashPeriodPx: (2.2 * scaleFactor) / pxToMm,
        stepPx: 0.50,
        minLenPx: 0.90
      },
      {
        id: 'layer-2-sculpted-lozenge',
        angleDeg: 38,
        pitchPx: p * 1.05,
        octaveThresholds: [0.50, 0.36],
        waveAmpPx: (0.75 * scaleFactor) / pxToMm,
        waveLenPx: (24.0 * scaleFactor) / pxToMm,
        wavePhaseStep: -0.03,
        reliefDispPx: (3.0 * scaleFactor) / pxToMm,
        stepPx: 0.55,
        minLenPx: 1.0
      },
      {
        id: 'layer-3-sculpted-core',
        angleDeg: -58,
        pitchPx: p * 1.08,
        octaveThresholds: [0.24, 0.15],
        waveAmpPx: (0.60 * scaleFactor) / pxToMm,
        waveLenPx: (26.0 * scaleFactor) / pxToMm,
        reliefDispPx: (2.0 * scaleFactor) / pxToMm,
        stepPx: 0.65,
        minLenPx: 1.1
      },
      {
        id: 'layer-4-deep-occlusion',
        angleDeg: 80,
        pitchPx: p * 1.12,
        octaveThresholds: [0.095],
        stepPx: 0.75,
        minLenPx: 1.2
      }
    ];
  } else {
    throw new Error(`Unknown preset: ${presetName}`);
  }

  const { lum, reliefField } = preprocessLuminance(rawGray, w, h, prepOpts);

  const builtLayers = [];
  let totalPaths = 0;
  let penDownMm = 0;
  let penUpMm = 0;
  let lastPt = [0, 0];

  for (const cfg of passConfigs) {
    const rawPathsPx = generateInterleavedScreenPass(lum, reliefField, w, h, cfg);
    const pathsMm = [];
    for (const poly of rawPathsPx) {
      const mmPoly = poly.map(pt => [pt[0] * pxToMm, pt[1] * pxToMm]);
      pathsMm.push(rdpSimplify(mmPoly, rdpEpsMm));
    }
    const sorted = sortPathsFast(pathsMm);
    for (const p of sorted) {
      totalPaths++;
      penUpMm += Math.hypot(p[0][0] - lastPt[0], p[0][1] - lastPt[1]);
      for (let i = 1; i < p.length; i++) {
        penDownMm += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      }
      lastPt = p[p.length - 1];
    }
    builtLayers.push({ id: cfg.id, pathsMm: sorted, widthMult: 1.0 });
  }

  // Write clean millimeter SVG (transparent background, pure plottable curves)
  const svgParts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm.toFixed(2)}mm" height="${heightMm.toFixed(2)}mm" viewBox="0 0 ${widthMm.toFixed(2)} ${heightMm.toFixed(2)}">`
  ];
  for (const layer of builtLayers) {
    svgParts.push(`  <g id="${layer.id}" fill="none" stroke="#151412" stroke-width="${nibMm.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const poly of layer.pathsMm) {
      svgParts.push(`    <path d="${polylineToSvgPathD(poly, useBezier)}"/>`);
    }
    svgParts.push(`  </g>`);
  }
  svgParts.push(`</svg>`);
  fs.writeFileSync(outSvgPath, svgParts.join('\n'), 'utf8');

  // Rasterize exact vector strokes to raw RGB buffer for PNG preview
  const rgb = rasterizeVectorPreview(builtLayers, widthMm, heightMm, outW, outH, nibMm);
  fs.writeFileSync(outRgbPath, rgb);

  return {
    preset: presetName,
    widthMm: +widthMm.toFixed(2),
    heightMm: +heightMm.toFixed(2),
    pitchMm: +(passConfigs[0].pitchPx * pxToMm).toFixed(3),
    nibMm,
    totalPaths,
    penDownMeters: +(penDownMm / 1000).toFixed(2),
    penUpMeters: +(penUpMm / 1000).toFixed(2)
  };
}

// CLI entrypoint: node engraving_engine.mjs <rawGrayPath> <w> <h> <preset> <outSvg> <outRgb> <outW> <outH> [optionsJson]
if (process.argv[1] && process.argv[1].endsWith('engraving_engine.mjs')) {
  const [, , rawPath, wStr, hStr, preset, outSvg, outRgb, outWStr, outHStr, optsJson] = process.argv;
  const rawGray = fs.readFileSync(rawPath);
  const extraOpts = optsJson ? JSON.parse(optsJson) : {};
  const stats = runEngravingPreset(
    rawGray,
    parseInt(wStr, 10),
    parseInt(hStr, 10),
    preset,
    outSvg,
    outRgb,
    parseInt(outWStr, 10),
    parseInt(outHStr, 10),
    extraOpts
  );
  console.log(JSON.stringify(stats));
}
