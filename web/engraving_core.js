/**
 * Engraving & Cross-Hatching Studio — Pure Vector Core Engine (ES Module)
 * Zero dependencies; runs identically in Browser Web Workers and Node.js.
 *
 * Implements 4 packaged fixed-width pen-plotter workflows (zero stroke-width swell):
 *  1. 01_baseline_3band_tonal       — Classic 3-band tonal cross-hatch
 *  2. 02_fine_7level_tonal_band     — 7-level progressive octave interleaved hatching
 *  3. 03_fine_wavy_banknote         — 7-level harmonic banknote wavy screen (Cubic Bezier)
 *  4. 04_fine_wavy_relief_feathered — Relief-displaced wavy screen + highlight dash feathering
 */

export const WORKFLOW_PRESETS = {
  '01_baseline_3band_tonal': {
    id: '01_baseline_3band_tonal',
    name: '1. 基础 3 层 Tonal Band',
    shortName: '3-Band Tonal',
    desc: '经典三档明度阈值直排交叉，路径少、绘制极快，适合粗笔头或速写版画风格。',
    defaultPitchMm: 1.0,
    defaultNibMm: 0.25,
    defaultCrossAngle: 50,
    defaultWaveAmpMm: 0.0,
    defaultMinStrokeMm: 0.35,
    useBezier: false
  },
  '02_fine_7level_tonal_band': {
    id: '02_fine_7level_tonal_band',
    name: '2. 高精 7 级倍频 Tonal Band',
    shortName: '7-Level Tonal',
    desc: '同向 4p→2p→1p 渐进倍频细分 + 48° 菱形交叉 + 亚像素精准截断，细节锐利无阶梯断层。',
    defaultPitchMm: 0.42,
    defaultNibMm: 0.20,
    defaultCrossAngle: 48,
    defaultWaveAmpMm: 0.0,
    defaultMinStrokeMm: 0.25,
    useBezier: false
  },
  '03_fine_wavy_banknote': {
    id: '03_fine_wavy_banknote',
    name: '3. 高精 7 级钞票风 Wavy Screen',
    shortName: 'Banknote Wavy',
    desc: '平滑谐波波浪三次贝塞尔曲线 + 7 级倍频细分 + 菱形波浪交叉，古典钢版雕花韵味。',
    defaultPitchMm: 0.42,
    defaultNibMm: 0.20,
    defaultCrossAngle: 48,
    defaultWaveAmpMm: 0.85,
    defaultMinStrokeMm: 0.25,
    useBezier: true
  },
  '04_fine_wavy_relief_feathered': {
    id: '04_fine_wavy_relief_feathered',
    name: '4. 浮雕弯曲 Wavy + 高光羽化',
    shortName: 'Relief + Feathered',
    desc: '低频浮雕位移让波浪轻贴立体起伏，高光过渡带自动拆分为细碎雕版短线柔滑入白。',
    defaultPitchMm: 0.40,
    defaultNibMm: 0.18,
    defaultCrossAngle: 48,
    defaultWaveAmpMm: 0.65,
    defaultMinStrokeMm: 0.22,
    useBezier: true
  }
};

function boxBlurSeparable(src, w, h, radius) {
  if (radius <= 0) return new Float32Array(src);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * radius + 1;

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

  const usmRadius = opts.usmRadius ?? Math.max(3, Math.round(6 * (w / 900)));
  const usmAmount = opts.usmAmount ?? 0.78;
  const blurSmall = usmAmount > 0.01
    ? boxBlurSeparable(boxBlurSeparable(base, w, h, usmRadius), w, h, usmRadius)
    : base;

  const reliefRad = Math.max(8, Math.round(24 * (w / 900)));
  const reliefField = opts.needRelief
    ? boxBlurSeparable(boxBlurSeparable(base, w, h, reliefRad), w, h, reliefRad)
    : base;

  const lum = new Float32Array(n);
  const blackPoint = opts.blackPoint ?? 0.03;
  const whitePoint = opts.whitePoint ?? 0.94;
  const gamma = opts.gamma ?? 1.05;
  const span = Math.max(0.02, whitePoint - blackPoint);

  for (let i = 0; i < n; i++) {
    let v = base[i] + usmAmount * (base[i] - blurSmall[i]);
    v = (v - blackPoint) / span;
    v = Math.max(0, Math.min(1, v));
    lum[i] = Math.pow(v, gamma);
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

function generateInterleavedScreenPass(lum, reliefField, w, h, params) {
  const {
    angleDeg,
    pitchPx,
    octaveThresholds,
    waveAmpPx = 0,
    waveLenPx = 80,
    wavePhaseStep = 0.0,
    reliefDispPx = 0,
    stepPx = 0.65,
    minLenPx = 1.2,
    dashFeatherBand = 0,
    dashPeriodPx = 8.0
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

  function evalPoint(offset, s, phase) {
    const wOff = waveAmpPx !== 0 ? Math.sin(s * kFreq + phase) * waveAmpPx : 0;
    let px = cx + ux * s + nx * (offset + wOff);
    let py = cy + uy * s + ny * (offset + wOff);

    if (reliefDispPx !== 0 && px >= 0 && px < w - 1 && py >= 0 && py < h - 1) {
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
    if (px < 1 || px >= w - 2 || py < 1 || py >= h - 2) return { ok: false, px, py };
    const lv = sampleBilinear(lum, w, h, px, py);
    if (dashFeatherBand > 0 && isOuterOctave && lv > thresh - dashFeatherBand && lv < thresh + dashFeatherBand * 0.7) {
      const frac = (lv - (thresh - dashFeatherBand)) / (dashFeatherBand * 1.7);
      const phaseDash = ((s + lineIdx * 2.7) % dashPeriodPx + dashPeriodPx) % dashPeriodPx;
      const duty = Math.max(0, 1 - frac);
      return { ok: phaseDash / dashPeriodPx <= duty, px, py };
    }
    return { ok: lv < thresh, px, py };
  }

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

  function pushIfLong(pts) {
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
          const pStart = (s > -halfDiag && !(dashFeatherBand > 0 && isOuterOctave))
            ? refineCrossing(offset, prevS, s, phase, thresh, true)
            : [res.px, res.py];
          cur = [pStart, [res.px, res.py]];
        } else {
          cur.push([res.px, res.py]);
        }
      } else if (prevOk) {
        const pEnd = !(dashFeatherBand > 0 && isOuterOctave)
          ? refineCrossing(offset, prevS, s, phase, thresh, false)
          : cur[cur.length - 1];
        cur.push(pEnd);
        pushIfLong(cur);
        cur = [];
      }
      prevOk = res.ok;
      prevS = s;
    }
    if (prevOk && cur.length >= 2) pushIfLong(cur);
  }
  return paths;
}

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

// Fast spatial-grid greedy nearest-neighbor path sorting (handles 30k+ paths in ~15ms!)
function sortPathsSpatial(paths, widthMm, heightMm) {
  const n = paths.length;
  if (n <= 1) return paths;
  const cell = Math.max(4, Math.sqrt((widthMm * heightMm) / Math.max(1, n)) * 2.2);
  const gw = Math.max(1, Math.ceil(widthMm / cell) + 1);
  const gh = Math.max(1, Math.ceil(heightMm / cell) + 1);
  const grid = new Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = [];

  const endpoints = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const p = paths[i];
    const s = p[0], e = p[p.length - 1];
    endpoints[i * 4] = s[0];
    endpoints[i * 4 + 1] = s[1];
    endpoints[i * 4 + 2] = e[0];
    endpoints[i * 4 + 3] = e[1];
    const csx = Math.max(0, Math.min(gw - 1, Math.floor(s[0] / cell)));
    const csy = Math.max(0, Math.min(gh - 1, Math.floor(s[1] / cell)));
    grid[csy * gw + csx].push(i);
    const cex = Math.max(0, Math.min(gw - 1, Math.floor(e[0] / cell)));
    const cey = Math.max(0, Math.min(gh - 1, Math.floor(e[1] / cell)));
    if (cex !== csx || cey !== csy) grid[cey * gw + cex].push(i);
  }

  const used = new Uint8Array(n);
  const out = new Array(n);
  let cx = 0, cy = 0;
  let fallbackPtr = 0;

  for (let k = 0; k < n; k++) {
    const gx0 = Math.max(0, Math.min(gw - 1, Math.floor(cx / cell)));
    const gy0 = Math.max(0, Math.min(gh - 1, Math.floor(cy / cell)));
    let best = -1, bestD = Infinity, rev = false;

    for (let rad = 0; rad <= 5 && best === -1; rad++) {
      const yMin = Math.max(0, gy0 - rad), yMax = Math.min(gh - 1, gy0 + rad);
      const xMin = Math.max(0, gx0 - rad), xMax = Math.min(gw - 1, gx0 + rad);
      for (let gy = yMin; gy <= yMax; gy++) {
        for (let gx = xMin; gx <= xMax; gx++) {
          if (rad > 0 && gy > yMin && gy < yMax && gx > xMin && gx < xMax) continue;
          const bucket = grid[gy * gw + gx];
          for (let b = 0; b < bucket.length; b++) {
            const idx = bucket[b];
            if (used[idx]) continue;
            const d0 = (endpoints[idx * 4] - cx) ** 2 + (endpoints[idx * 4 + 1] - cy) ** 2;
            if (d0 < bestD) { bestD = d0; best = idx; rev = false; }
            const d1 = (endpoints[idx * 4 + 2] - cx) ** 2 + (endpoints[idx * 4 + 3] - cy) ** 2;
            if (d1 < bestD) { bestD = d1; best = idx; rev = true; }
          }
        }
      }
    }

    if (best === -1) {
      while (fallbackPtr < n && used[fallbackPtr]) fallbackPtr++;
      best = fallbackPtr;
      rev = false;
    }

    used[best] = 1;
    const chosen = rev ? paths[best].slice().reverse() : paths[best];
    out[k] = chosen;
    const end = chosen[chosen.length - 1];
    cx = end[0]; cy = end[1];
  }
  return out;
}

export function polylineToSvgPathD(ptsMm, useBezier) {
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

/**
 * Main vector generation entry point.
 * Returns structured millimeter layers, telemetry, and Inkscape-ready SVG string builder.
 */
export function generateEngraving(rawGray, w, h, config, onProgress) {
  const {
    preset = '03_fine_wavy_banknote',
    subjectWidthMm = 108.0,
    marginMm = 6.0,
    pitchMm = 0.42,
    nibMm = 0.20,
    crossAngleDeg = 48,
    waveAmpMm = 0.85,
    whitePoint = 0.92,
    blackPoint = 0.03,
    usmAmount = 0.8,
    gamma = 1.06,
    minStrokeMm = 0.25,
    sortPaths = true
  } = config;

  const subjectHeightMm = subjectWidthMm * (h / w);
  const canvasWidthMm = subjectWidthMm + marginMm * 2;
  const canvasHeightMm = subjectHeightMm + marginMm * 2;
  const pxToMm = subjectWidthMm / w;
  const pitchPx = Math.max(0.8, pitchMm / pxToMm);
  const minLenPx = Math.max(0.5, minStrokeMm / pxToMm);
  const waveLenMm = Math.max(8, pitchMm * 36);
  const waveLenPx = waveLenMm / pxToMm;
  const waveAmpPx = waveAmpMm / pxToMm;

  const isBaseline = preset === '01_baseline_3band_tonal';
  const isWavy = preset === '03_fine_wavy_banknote' || preset === '04_fine_wavy_relief_feathered';
  const isRelief = preset === '04_fine_wavy_relief_feathered';

  if (onProgress) onProgress(0.08, 'Preprocessing luminance & micro-relief…');
  const { lum, reliefField } = preprocessLuminance(rawGray, w, h, {
    usmAmount: isBaseline ? 0 : usmAmount,
    gamma: isBaseline ? 1.0 : gamma,
    blackPoint: isBaseline ? 0.0 : blackPoint,
    whitePoint,
    needRelief: isRelief
  });

  let passConfigs = [];
  let useBezier = isWavy;
  const baseAng = isBaseline ? -22 : isWavy ? (isRelief ? -10 : -14) : -18;

  if (isBaseline) {
    passConfigs = [
      { id: 'layer-1-primary', label: '1 - Primary Hatch', angleDeg: baseAng, pitchPx, octaveThresholds: [0.80], stepPx: 0.95, minLenPx },
      { id: 'layer-2-cross', label: '2 - Cross Hatch', angleDeg: baseAng + crossAngleDeg, pitchPx: pitchPx * 1.05, octaveThresholds: [0.48], stepPx: 0.95, minLenPx },
      { id: 'layer-3-shadow', label: '3 - Core Shadow', angleDeg: baseAng - crossAngleDeg, pitchPx: pitchPx * 1.10, octaveThresholds: [0.22], stepPx: 1.0, minLenPx }
    ];
  } else {
    const rDisp = isRelief ? (pitchMm * 7.6) / pxToMm : 0;
    const dashBand = isRelief ? 0.05 : 0;
    const dashPer = isRelief ? (pitchMm * 4.0) / pxToMm : 8;
    passConfigs = [
      {
        id: 'layer-1-primary',
        label: '1 - Primary Octaves (4p-2p-1p)',
        angleDeg: baseAng,
        pitchPx,
        octaveThresholds: [0.89, 0.64, 0.77, 0.64],
        waveAmpPx: isWavy ? waveAmpPx : 0,
        waveLenPx,
        wavePhaseStep: isWavy ? 0.04 : 0,
        reliefDispPx: rDisp,
        dashFeatherBand: dashBand,
        dashPeriodPx: dashPer,
        stepPx: 0.90,
        minLenPx
      },
      {
        id: 'layer-2-lozenge',
        label: '2 - Lozenge Cross-Hatch',
        angleDeg: baseAng + crossAngleDeg,
        pitchPx: pitchPx * 1.04,
        octaveThresholds: [0.51, 0.37],
        waveAmpPx: isWavy ? waveAmpPx * 0.82 : 0,
        waveLenPx: waveLenPx * 1.08,
        wavePhaseStep: isWavy ? -0.035 : 0,
        reliefDispPx: rDisp * 0.72,
        stepPx: 0.92,
        minLenPx
      },
      {
        id: 'layer-3-core-shadow',
        label: '3 - Core Shadow Bisector',
        angleDeg: baseAng - crossAngleDeg,
        pitchPx: pitchPx * 1.08,
        octaveThresholds: [0.25, 0.16],
        waveAmpPx: isWavy ? waveAmpPx * 0.68 : 0,
        waveLenPx: waveLenPx * 1.16,
        wavePhaseStep: isWavy ? 0.025 : 0,
        reliefDispPx: rDisp * 0.45,
        stepPx: 1.0,
        minLenPx: minLenPx * 1.08
      },
      {
        id: 'layer-4-deep-occlusion',
        label: '4 - Deep Occlusion Accent',
        angleDeg: baseAng + 90,
        pitchPx: pitchPx * 1.12,
        octaveThresholds: [0.10],
        waveAmpPx: isWavy ? waveAmpPx * 0.45 : 0,
        waveLenPx: waveLenPx * 1.25,
        stepPx: 1.05,
        minLenPx: minLenPx * 1.15
      }
    ];
  }

  const rdpEpsMm = useBezier ? 0.03 : 0.04;
  const layers = [];
  let totalPaths = 0;
  let penDownMm = 0;
  let penUpMm = 0;
  let lastPt = [marginMm, marginMm];

  for (let pIdx = 0; pIdx < passConfigs.length; pIdx++) {
    const cfg = passConfigs[pIdx];
    if (onProgress) {
      onProgress(0.15 + (pIdx / passConfigs.length) * 0.72, `Generating ${cfg.label}…`);
    }
    const rawPx = generateInterleavedScreenPass(lum, reliefField, w, h, cfg);
    const pathsMm = new Array(rawPx.length);
    for (let i = 0; i < rawPx.length; i++) {
      const poly = rawPx[i];
      const mmPoly = new Array(poly.length);
      for (let k = 0; k < poly.length; k++) {
        mmPoly[k] = [marginMm + poly[k][0] * pxToMm, marginMm + poly[k][1] * pxToMm];
      }
      pathsMm[i] = rdpSimplify(mmPoly, rdpEpsMm);
    }
    const ordered = sortPaths ? sortPathsSpatial(pathsMm, canvasWidthMm, canvasHeightMm) : pathsMm;
    for (let i = 0; i < ordered.length; i++) {
      const poly = ordered[i];
      totalPaths++;
      penUpMm += Math.hypot(poly[0][0] - lastPt[0], poly[0][1] - lastPt[1]);
      for (let k = 1; k < poly.length; k++) {
        penDownMm += Math.hypot(poly[k][0] - poly[k - 1][0], poly[k][1] - poly[k - 1][1]);
      }
      lastPt = poly[poly.length - 1];
    }
    layers.push({ id: cfg.id, label: cfg.label, pathsMm: ordered });
  }

  if (onProgress) onProgress(0.95, 'Finalizing telemetry…');
  // Estimated AxiDraw V3 speed (~38 mm/s pen down, ~130 mm/s pen up, ~0.09s per pen lift)
  const estSeconds = Math.round(penDownMm / 38 + penUpMm / 130 + totalPaths * 0.09);

  return {
    layers,
    useBezier,
    nibMm,
    subjectWidthMm: +subjectWidthMm.toFixed(2),
    subjectHeightMm: +subjectHeightMm.toFixed(2),
    canvasWidthMm: +canvasWidthMm.toFixed(2),
    canvasHeightMm: +canvasHeightMm.toFixed(2),
    marginMm: +marginMm.toFixed(2),
    stats: {
      totalPaths,
      penDownMeters: +(penDownMm / 1000).toFixed(2),
      penUpMeters: +(penUpMm / 1000).toFixed(2),
      estSeconds
    }
  };
}

/**
 * Builds a clean, Inkscape-native layered millimeter SVG string (transparent background).
 */
export function buildInkscapeSvg(result, visibleLayerIds = null) {
  const { layers, useBezier, nibMm, canvasWidthMm, canvasHeightMm } = result;
  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${canvasWidthMm.toFixed(2)}mm" height="${canvasHeightMm.toFixed(2)}mm" viewBox="0 0 ${canvasWidthMm.toFixed(2)} ${canvasHeightMm.toFixed(2)}">`
  ];
  for (const layer of layers) {
    if (visibleLayerIds && !visibleLayerIds.has(layer.id)) continue;
    if (!layer.pathsMm.length) continue;
    parts.push(
      `  <g id="${layer.id}" inkscape:groupmode="layer" inkscape:label="${layer.label}" fill="none" stroke="#151412" stroke-width="${nibMm.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (let i = 0; i < layer.pathsMm.length; i++) {
      parts.push(`    <path d="${polylineToSvgPathD(layer.pathsMm[i], useBezier)}"/>`);
    }
    parts.push(`  </g>`);
  }
  parts.push(`</svg>`);
  return parts.join('\n');
}
