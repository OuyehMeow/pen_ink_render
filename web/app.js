import {
  WORKFLOW_PRESETS,
  CMYK_CHANNELS,
  generateEngraving,
  buildInkscapeSvg,
  generateCmykEngraving,
  buildCmykInkscapeSvg
} from './engraving_core.js';

const INCH_TO_MM = 25.4;

const state = {
  colorMode: 'mono', // 'mono' | 'cmyk'
  cmykMode: 'rosette_dedicated', // 'rosette_dedicated' | 'full_crosshatch'
  gcr: 0.85,
  multipliers: { Y: 1.12, C: 1.0, M: 1.0, K: 0.90 },
  includeRegistration: true,

  preset: '03_fine_wavy_banknote',
  unit: 'in',
  subjectWidthMm: 108.0,
  marginMm: 6.0,
  nibMm: 0.20,
  pitchMm: 0.42,
  crossAngleDeg: 48,
  waveAmpMm: 0.85,
  whitePoint: 0.91,
  usmAmount: 0.80,
  minStrokeMm: 0.25,
  sortPaths: true,
  autoCrop: true,
  underlay: false,
  showTravel: false,
  zoomMode: 'fit',
  panX: 0,
  panY: 0,
  sourceName: 'sample_carved_medallion',
  rawImageCanvas: null,
  workCanvas: null,
  workGray: null,
  workRgba: null,
  workW: 0,
  workH: 0,
  lastResult: null,
  visibleLayers: new Set(),
  serverAvailable: false
};

const previewCanvas = document.getElementById('previewCanvas');
const previewCtx = previewCanvas.getContext('2d');
const canvasFrame = document.getElementById('canvasFrame');
const progressOverlay = document.getElementById('progressOverlay');
const progressText = document.getElementById('progressText');
const progressFill = document.getElementById('progressFill');
const toastEl = document.getElementById('toast');

let worker = null;
let workerAlive = false;
try {
  worker = new Worker('./worker.js', { type: 'module' });
  workerAlive = true;
} catch (_) {
  worker = null;
  workerAlive = false;
}

let activeJobId = 0;
let scheduleTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// ---------------- Procedural Built-in Samples (Mono + Full-Color CMYK Gamut) ----------------

function buildSampleCanvas(kind) {
  const w = 480, h = 600;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  if (kind === 'color') {
    // Rich full-CMYK procedural botanical still-life (turquoise/cobalt vase, magenta peony, yellow sunflower, emerald leaves)
    ctx.fillStyle = '#fbf9f5';
    ctx.fillRect(0, 0, w, h);

    // Emerald leaves (C + Y)
    const drawLeaf = (cx, cy, rx, ry, ang, col) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      const g = ctx.createLinearGradient(-rx, 0, rx, 0);
      g.addColorStop(0, '#134e24');
      g.addColorStop(0.55, col);
      g.addColorStop(1, '#79b836');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawLeaf(145, 250, 74, 24, -0.45, '#2b7a2e');
    drawLeaf(135, 300, 68, 22, -0.18, '#236b27');
    drawLeaf(335, 255, 72, 23, 0.42, '#2d8232');
    drawLeaf(325, 308, 62, 20, 0.12, '#1e5c22');
    drawLeaf(245, 220, 56, 20, -1.45, '#2a772e');

    // Magenta Peony (M + warm highlight)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const g = ctx.createRadialGradient(185 + Math.cos(a) * 26, 175 + Math.sin(a) * 22, 6, 185 + Math.cos(a) * 26, 175 + Math.sin(a) * 22, 42);
      g.addColorStop(0, '#ff6db8');
      g.addColorStop(0.65, '#d81572');
      g.addColorStop(1, '#7a0a40');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(185 + Math.cos(a) * 28, 175 + Math.sin(a) * 24, 34, 24, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffd11a';
    ctx.beginPath(); ctx.arc(185, 175, 16, 0, Math.PI * 2); ctx.fill();

    // Golden Sunflower (Y + K center)
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      ctx.save();
      ctx.translate(308 + Math.cos(a) * 44, 208 + Math.sin(a) * 44);
      ctx.rotate(a);
      const g = ctx.createLinearGradient(-22, 0, 22, 0);
      g.addColorStop(0, '#d97706');
      g.addColorStop(0.55, '#facc15');
      g.addColorStop(1, '#fef08a');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, 0, 26, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    const sc = ctx.createRadialGradient(300, 200, 4, 308, 208, 30);
    sc.addColorStop(0, '#4a2511'); sc.addColorStop(1, '#140c08');
    ctx.fillStyle = sc;
    ctx.beginPath(); ctx.arc(308, 208, 27, 0, Math.PI * 2); ctx.fill();

    // Cobalt & Turquoise Ceramic Vase (C + M + K shadow + white specular)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(192, 316); ctx.bezierCurveTo(186, 355, 148, 385, 154, 448);
    ctx.bezierCurveTo(160, 505, 195, 535, 240, 535);
    ctx.bezierCurveTo(285, 535, 320, 505, 326, 448);
    ctx.bezierCurveTo(332, 385, 294, 355, 288, 316);
    ctx.closePath();
    const vg = ctx.createLinearGradient(150, 316, 330, 535);
    vg.addColorStop(0, '#0ea5e9');
    vg.addColorStop(0.32, '#0284c7');
    vg.addColorStop(0.55, '#1d4ed8');
    vg.addColorStop(0.85, '#1e3a8a');
    vg.addColorStop(1, '#0f172a');
    ctx.fillStyle = vg;
    ctx.fill();
    // Turquoise drip glaze top band
    ctx.clip();
    const tg = ctx.createLinearGradient(165, 316, 305, 395);
    tg.addColorStop(0, '#67e8f9'); tg.addColorStop(0.6, '#06b6d4'); tg.addColorStop(1, '#0e7490');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.rect(140, 314, 200, 68);
    ctx.fill();
    // Gloss specular highlight
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.beginPath(); ctx.ellipse(196, 425, 14, 44, -0.18, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Red Pomegranate (M + Y) & Lemon Slice (Y)
    const pg = ctx.createRadialGradient(328, 466, 8, 344, 484, 52);
    pg.addColorStop(0, '#fb7185'); pg.addColorStop(0.45, '#dc2626'); pg.addColorStop(1, '#6b0f1a');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(344, 484, 46, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.arc(286, 514, 32, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath(); ctx.arc(286, 514, 25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde047';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(286, 514);
      ctx.arc(286, 514, 21, a + 0.08, a + 0.68); ctx.closePath(); ctx.fill();
    }
    return c;
  }

  // Monochrome procedural subjects ('sphere' or 'relief')
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const lx = -0.58, ly = -0.55, lz = 0.60;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2 - 1;
      const ny = (y / h) * 2 - 1;
      let lum = 0.98;
      if (kind === 'sphere') {
        const sx = nx / 0.68, sy = (ny + 0.08) / 0.56, r2 = sx * sx + sy * sy;
        if (ny > 0.36) {
          const gd = ((nx - 0.22) / 0.68) ** 2 + ((ny - 0.56) / 0.14) ** 2;
          if (gd < 1.0) lum = 0.25 + 0.73 * Math.pow(gd, 1.3);
        }
        if (r2 <= 1.0) {
          const sz = Math.sqrt(Math.max(0, 1 - r2));
          const diff = Math.max(0, sx * lx + sy * ly + sz * lz);
          const bounce = Math.max(0, sx * 0.6 + sy * 0.7 + sz * 0.2) * 0.22 * (1 - diff);
          const hl = Math.hypot(lx, ly, lz + 1);
          const spec = Math.pow(Math.max(0, (sx * lx + sy * ly + sz * (lz + 1)) / hl), 28) * 0.45;
          lum = 0.08 + 0.78 * Math.pow(diff, 0.88) + bounce + spec;
        }
      } else {
        const rx = nx / 0.76, ry = ny / 0.62, r = Math.hypot(rx, ry), ang = Math.atan2(ry, rx);
        if (r < 0.96 + 0.055 * Math.cos(ang * 16)) {
          const hf = (rr, aa) => Math.max(
            Math.exp(-((rr - 0.84) ** 2) / 0.008) * 0.55,
            Math.exp(-((rr - 0.67) ** 2) / 0.0018) * (0.45 + 0.45 * Math.cos(aa * 36)),
            rr < 0.62 ? (0.5 + 0.4 * Math.cos(aa * 12) * Math.sin((rr / 0.62) * Math.PI)) * 0.75 : 0,
            rr < 0.26 ? Math.sqrt(Math.max(0, 1 - (rr / 0.26) ** 2)) * 0.95 : 0
          );
          const h1 = hf(r, ang), h2 = hf(r + 0.012, ang + 0.045);
          lum = Math.max(0.06, Math.min(0.96, 0.24 + h1 * 0.55 + (h1 - h2) * 5.2 + Math.cos(ang + 2.35) * 0.22));
        }
      }
      const v = Math.max(0, Math.min(255, Math.round(lum * 255)));
      const idx = (y * w + x) * 4;
      d[idx] = d[idx + 1] = d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------------- Image Cropping & RGBA + Grayscale Prep ----------------

function prepareWorkingImage() {
  const src = state.rawImageCanvas;
  if (!src) return;
  const sw = src.width, sh = src.height;
  const rgba = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;

  let x0 = 0, y0 = 0, x1 = sw - 1, y1 = sh - 1;
  if (state.autoCrop) {
    const thresh = Math.min(244, Math.round(state.whitePoint * 255) - 5);
    let bx0 = sw, by0 = sh, bx1 = 0, by1 = 0;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4;
        const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (lum < thresh || sat > 22) {
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
      }
    }
    if (bx1 > bx0 + 8 && by1 > by0 + 8) {
      x0 = bx0; y0 = by0; x1 = bx1; y1 = by1;
    }
  }

  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const targetMax = 720;
  const scale = cw >= ch ? targetMax / cw : targetMax / ch;
  const outW = Math.max(120, Math.round(cw * Math.min(2.0, scale)));
  const outH = Math.max(120, Math.round(ch * Math.min(2.0, scale)));

  const work = document.createElement('canvas');
  work.width = outW;
  work.height = outH;
  const wCtx = work.getContext('2d', { willReadFrequently: true });
  wCtx.fillStyle = '#ffffff';
  wCtx.fillRect(0, 0, outW, outH);
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = 'high';
  wCtx.drawImage(src, x0, y0, cw, ch, 0, 0, outW, outH);

  const wData = wCtx.getImageData(0, 0, outW, outH).data;
  const gray = new Uint8Array(outW * outH);
  for (let i = 0; i < outW * outH; i++) {
    gray[i] = Math.round(0.2126 * wData[i * 4] + 0.7152 * wData[i * 4 + 1] + 0.0722 * wData[i * 4 + 2]);
  }

  state.workCanvas = work;
  state.workGray = gray;
  state.workRgba = new Uint8Array(wData.buffer.slice(0));
  state.workW = outW;
  state.workH = outH;
  syncSizeInputsFromWidth();
}

// ---------------- Worker Orchestration (Mono + CMYK, with Automatic Fallback) ----------------

function scheduleGenerate(delayMs = 90) {
  clearTimeout(scheduleTimer);
  scheduleTimer = setTimeout(triggerGenerate, delayMs);
}

function handleGenerationResult(result) {
  progressOverlay.classList.remove('visible');
  state.lastResult = result;
  const ids = new Set(result.layers.map(l => l.id));
  if (state.visibleLayers.size === 0 || [...state.visibleLayers].every(id => !ids.has(id))) {
    state.visibleLayers = new Set(ids);
  }
  renderLayerChecklist(result.layers);
  updateTelemetry(result);
  updateVpypeSnippet(result);
  renderPreviewCanvas();
}

function buildEngineConfig() {
  const base = {
    preset: state.preset,
    subjectWidthMm: state.subjectWidthMm,
    marginMm: state.marginMm,
    pitchMm: state.pitchMm,
    nibMm: state.nibMm,
    crossAngleDeg: state.crossAngleDeg,
    waveAmpMm: state.waveAmpMm,
    whitePoint: state.whitePoint,
    usmAmount: state.usmAmount,
    minStrokeMm: state.minStrokeMm,
    sortPaths: state.sortPaths
  };
  if (state.colorMode === 'cmyk') {
    return {
      ...base,
      cmykMode: state.cmykMode,
      gcr: state.gcr,
      kStart: 0.05,
      multipliers: { ...state.multipliers },
      channelsPerPixel: 4
    };
  }
  return base;
}

function runMainThreadFallback(jobId, config) {
  setTimeout(() => {
    if (jobId !== activeJobId) return;
    try {
      const result = state.colorMode === 'cmyk'
        ? generateCmykEngraving(state.workRgba, state.workW, state.workH, config)
        : generateEngraving(state.workGray, state.workW, state.workH, config);
      if (jobId === activeJobId) handleGenerationResult(result);
    } catch (err) {
      progressOverlay.classList.remove('visible');
      showToast(`生成出错: ${err.message || err}`);
    }
  }, 16);
}

function triggerGenerate() {
  if (!state.workGray || !state.workRgba) return;
  activeJobId++;
  const jobId = activeJobId;
  progressOverlay.classList.add('visible');
  progressText.textContent = state.colorMode === 'cmyk' ? '正在执行 CMYK 四色拆色…' : '正在计算矢量曲线…';
  progressFill.style.width = '6%';

  const config = buildEngineConfig();
  if (worker && workerAlive) {
    if (state.colorMode === 'cmyk') {
      const copy = new Uint8Array(state.workRgba);
      worker.postMessage(
        { type: 'generate_cmyk', jobId, payload: { rgbaBuffer: copy.buffer, width: state.workW, height: state.workH, config } },
        [copy.buffer]
      );
    } else {
      const copy = new Uint8Array(state.workGray);
      worker.postMessage(
        { type: 'generate', jobId, payload: { grayBuffer: copy.buffer, width: state.workW, height: state.workH, config } },
        [copy.buffer]
      );
    }
  } else {
    runMainThreadFallback(jobId, config);
  }
}

let pendingSvgAction = null;

if (worker) {
  worker.onerror = () => {
    workerAlive = false;
    triggerGenerate();
  };
  worker.onmessage = (e) => {
    const msg = e.data;
    if (msg.type === 'progress') {
      if (msg.jobId !== activeJobId) return;
      progressText.textContent = msg.stage;
      progressFill.style.width = `${Math.round(msg.progress * 100)}%`;
    } else if (msg.type === 'done') {
      if (msg.jobId !== activeJobId) return;
      handleGenerationResult(msg.result);
    } else if (msg.type === 'svg_ready') {
      const svgText = msg.svg;
      if (pendingSvgAction === 'download') {
        downloadSvgFile(svgText, msg.channelKey);
      } else if (pendingSvgAction === 'server') {
        saveSvgToServer(svgText, msg.channelKey);
      }
      pendingSvgAction = null;
    } else if (msg.type === 'error') {
      progressOverlay.classList.remove('visible');
      showToast(`生成出错: ${msg.message}`);
    }
  };
}

// ---------------- Crisp Vector Canvas Preview Renderer (with Subtractive CMYK Multiply) ----------------

function renderPreviewCanvas() {
  const res = state.lastResult;
  if (!res) return;

  const { canvasWidthMm, canvasHeightMm, marginMm, subjectWidthMm, subjectHeightMm, layers, nibMm, isCmyk } = res;
  const frameRect = canvasFrame.getBoundingClientRect();
  const availW = Math.max(320, frameRect.width - 36);
  const availH = Math.max(320, frameRect.height - 36);
  const aspect = canvasWidthMm / canvasHeightMm;

  let cssW, cssH;
  if (availW / availH > aspect) { cssH = availH; cssW = cssH * aspect; }
  else { cssW = availW; cssH = cssW / aspect; }

  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const zoomMul = state.zoomMode === 'fit' ? 1 : Number(state.zoomMode);
  const renderScale = Math.max(dpr, Math.min(3.0, (1280 / Math.max(cssW, cssH)) * Math.max(1, zoomMul * 0.75)));
  const pxW = Math.round(cssW * renderScale);
  const pxH = Math.round(cssH * renderScale);

  previewCanvas.width = pxW;
  previewCanvas.height = pxH;
  previewCanvas.style.width = `${Math.round(cssW)}px`;
  previewCanvas.style.height = `${Math.round(cssH)}px`;
  applyCanvasTransform();

  const mmToPx = pxW / canvasWidthMm;
  const ctx = previewCtx;

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#f8f4ec';
  ctx.fillRect(0, 0, pxW, pxH);

  if (state.underlay && state.workCanvas) {
    ctx.save();
    ctx.globalAlpha = 0.26;
    ctx.drawImage(state.workCanvas, marginMm * mmToPx, marginMm * mmToPx, subjectWidthMm * mmToPx, subjectHeightMm * mmToPx);
    ctx.restore();
  }

  // Registration crosshairs preview in CMYK mode
  if (isCmyk && state.includeRegistration && marginMm >= 3) {
    const r = Math.min(3.0, Math.max(1.8, marginMm * 0.45)) * mmToPx;
    const o = Math.max(2.0, marginMm * 0.5) * mmToPx;
    const corners = [[o, o], [pxW - o, o], [o, pxH - o], [pxW - o, pxH - o]];
    ctx.save();
    ctx.strokeStyle = 'rgba(120, 114, 105, 0.55)';
    ctx.lineWidth = Math.max(0.8, 0.15 * mmToPx);
    ctx.beginPath();
    for (const [cx, cy] of corners) {
      ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    }
    ctx.stroke();
    ctx.restore();
  } else if (marginMm > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(156, 66, 33, 0.16)';
    ctx.lineWidth = Math.max(1, renderScale * 0.6);
    ctx.setLineDash([4 * renderScale, 4 * renderScale]);
    ctx.strokeRect(marginMm * mmToPx, marginMm * mmToPx, subjectWidthMm * mmToPx, subjectHeightMm * mmToPx);
    ctx.restore();
  }

  if (state.showTravel) {
    ctx.save();
    ctx.strokeStyle = 'rgba(197, 48, 48, 0.32)';
    ctx.lineWidth = Math.max(0.6, 0.14 * mmToPx);
    ctx.beginPath();
    let lx = marginMm, ly = marginMm, first = true;
    for (const layer of layers) {
      if (!state.visibleLayers.has(layer.id)) continue;
      for (const poly of layer.pathsMm) {
        if (!first) { ctx.moveTo(lx * mmToPx, ly * mmToPx); ctx.lineTo(poly[0][0] * mmToPx, poly[0][1] * mmToPx); }
        first = false;
        lx = poly[poly.length - 1][0]; ly = poly[poly.length - 1][1];
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Draw strokes — use true multiplicative subtractive overprint in CMYK mode!
  ctx.save();
  ctx.lineWidth = Math.max(0.55, nibMm * mmToPx);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isCmyk) ctx.globalCompositeOperation = 'multiply';

  for (const layer of layers) {
    if (!state.visibleLayers.has(layer.id)) continue;
    ctx.strokeStyle = layer.stroke || '#151412';
    ctx.globalAlpha = isCmyk ? (layer.key === 'K' ? 0.92 : 0.86) : 1.0;
    ctx.beginPath();
    for (let i = 0; i < layer.pathsMm.length; i++) {
      const poly = layer.pathsMm[i];
      if (poly.length < 2) continue;
      ctx.moveTo(poly[0][0] * mmToPx, poly[0][1] * mmToPx);
      for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k][0] * mmToPx, poly[k][1] * mmToPx);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function applyCanvasTransform() {
  const z = state.zoomMode === 'fit' ? 1 : Number(state.zoomMode);
  previewCanvas.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${z})`;
}

// ---------------- UI Updates & Telemetry ----------------

function updateBleedIndicator() {
  const ratio = state.pitchMm / Math.max(0.05, state.nibMm);
  const badge = document.getElementById('bleedBadge');
  const status = document.getElementById('bleedStatus');
  document.getElementById('bleedRatio').textContent = `Pitch/Nib = ${ratio.toFixed(2)}×`;
  badge.classList.remove('ok', 'warn', 'danger');
  if (ratio < 1.35) { badge.classList.add('danger'); status.textContent = '⚠ 过密：交叉暗部易渗墨起毛'; }
  else if (ratio < 1.75) { badge.classList.add('warn'); status.textContent = '精细高密：建议配 250g+ 光滑白卡'; }
  else { badge.classList.add('ok'); status.textContent = '防渗墨状态：理想雕版密度'; }
}

function updateTelemetry(res) {
  const swIn = (res.subjectWidthMm / INCH_TO_MM).toFixed(2);
  const shIn = (res.subjectHeightMm / INCH_TO_MM).toFixed(2);
  document.getElementById('statSubject').textContent = `${res.subjectWidthMm.toFixed(0)}×${res.subjectHeightMm.toFixed(0)}mm (${swIn}"×${shIn}")`;
  document.getElementById('statCanvas').textContent = `${res.canvasWidthMm.toFixed(1)}×${res.canvasHeightMm.toFixed(1)} mm`;
  document.getElementById('statPaths').textContent = res.stats.totalPaths.toLocaleString();
  document.getElementById('statDistance').textContent = `${res.stats.penDownMeters}m / ${res.stats.penUpMeters}m`;
  const s = res.stats.estSeconds, mins = Math.floor(s / 60);
  document.getElementById('statTime').textContent = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : mins > 0 ? `${mins}m ${s % 60}s` : `${s}s`;
}

function getExportFilename(channelKey = null) {
  const safeName = state.sourceName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 28) || 'engraving';
  const wIn = (state.subjectWidthMm / INCH_TO_MM).toFixed(1);
  const tag = state.colorMode === 'cmyk' ? `cmyk_${state.preset}` : state.preset;
  const suffix = channelKey ? `_${channelKey}` : '';
  return `${safeName}_${tag}_${wIn}in${suffix}.svg`;
}

function updateVpypeSnippet() {
  const fn = getExportFilename();
  const minF = Math.max(0.25, state.minStrokeMm).toFixed(2);
  const cmd = state.colorMode === 'cmyk'
    ? `vpype read "${fn}" filter --min-length ${minF}mm linemerge -t 0.25mm linesort write --layer-label "%_name%" "plot_${fn}"`
    : `vpype read "${fn}" filter --min-length ${minF}mm linemerge --tolerance 0.25mm linesort write "plot_${fn}"`;
  document.getElementById('vpypeSnippet').textContent = cmd;
}

function renderLayerChecklist(layers) {
  const box = document.getElementById('layerChecklist');
  box.innerHTML = '';
  for (const l of layers) {
    const lbl = document.createElement('label');
    lbl.className = 'layer-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.visibleLayers.has(l.id);
    cb.addEventListener('change', () => {
      if (cb.checked) state.visibleLayers.add(l.id);
      else state.visibleLayers.delete(l.id);
      renderPreviewCanvas();
    });
    if (l.stroke) {
      const dot = document.createElement('span');
      dot.className = 'swatch-dot';
      dot.style.background = l.stroke;
      lbl.append(cb, dot);
    } else {
      lbl.append(cb);
    }
    const span = document.createElement('span');
    span.textContent = l.key
      ? `${l.key} ${l.angleDeg}° (${l.pathsMm.length})`
      : `${l.label.split(' ')[0]} ${l.id.replace(/^layer-\d+-/, '')} (${l.pathsMm.length})`;
    lbl.append(span);
    box.appendChild(lbl);
  }
}

function syncSizeInputsFromWidth() {
  const aspect = state.workW && state.workH ? state.workW / state.workH : 0.8;
  const subjH = state.subjectWidthMm / aspect;
  const inW = document.getElementById('inputWidth');
  const inH = document.getElementById('inputHeight');
  if (state.unit === 'in') {
    document.getElementById('lblWidth').textContent = '主体宽度 (inch)';
    document.getElementById('lblHeight').textContent = '主体高度 (inch)';
    inW.value = (state.subjectWidthMm / INCH_TO_MM).toFixed(2);
    inH.value = (subjH / INCH_TO_MM).toFixed(2);
  } else {
    document.getElementById('lblWidth').textContent = '主体宽度 (mm)';
    document.getElementById('lblHeight').textContent = '主体高度 (mm)';
    inW.value = state.subjectWidthMm.toFixed(1);
    inH.value = subjH.toFixed(1);
  }
}

function syncColorModeUi() {
  const isCmyk = state.colorMode === 'cmyk';
  document.getElementById('btnModeMono').classList.toggle('active', !isCmyk);
  document.getElementById('btnModeCmyk').classList.toggle('active', isCmyk);
  document.getElementById('cmykPanel').classList.toggle('hidden', !isCmyk);
  document.getElementById('btnDownloadSplit4').style.display = isCmyk ? 'inline-flex' : 'none';
  document.getElementById('btnDownloadSvg').textContent = isCmyk
    ? '下载 4 色分层 Inkscape SVG（含套准线）'
    : '下载 Inkscape 分层 SVG';
}

function renderWorkflowCards() {
  const list = document.getElementById('workflowList');
  list.innerHTML = '';
  Object.values(WORKFLOW_PRESETS).forEach((wf) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'workflow-card' + (wf.id === state.preset ? ' active' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(wf.id === state.preset));
    btn.innerHTML = `<div class="wf-name">${wf.name}</div><div class="wf-desc">${wf.desc}</div>`;
    btn.addEventListener('click', () => {
      state.preset = wf.id;
      state.pitchMm = wf.defaultPitchMm;
      state.nibMm = wf.defaultNibMm;
      state.crossAngleDeg = wf.defaultCrossAngle;
      state.waveAmpMm = wf.defaultWaveAmpMm;
      state.minStrokeMm = wf.defaultMinStrokeMm;
      syncControlsFromState();
      renderWorkflowCards();
      scheduleGenerate(20);
    });
    list.appendChild(btn);
  });
}

function syncControlsFromState() {
  document.getElementById('rangeMargin').value = state.marginMm;
  document.getElementById('valMargin').textContent = `${state.marginMm.toFixed(1)} mm`;
  document.getElementById('rangeNib').value = state.nibMm;
  document.getElementById('valNib').textContent = `${state.nibMm.toFixed(2)} mm`;
  document.querySelectorAll('.nib-chip').forEach(c => {
    c.classList.toggle('active', Math.abs(parseFloat(c.dataset.nib) - state.nibMm) < 0.005);
  });
  document.getElementById('rangePitch').value = state.pitchMm;
  document.getElementById('valPitch').textContent = `${state.pitchMm.toFixed(2)} mm`;
  document.getElementById('rangeWhitePoint').value = state.whitePoint;
  document.getElementById('valWhitePoint').textContent = state.whitePoint.toFixed(2);
  document.getElementById('rangeUsm').value = state.usmAmount;
  document.getElementById('valUsm').textContent = state.usmAmount.toFixed(2);
  document.getElementById('rangeCrossAngle').value = state.crossAngleDeg;
  document.getElementById('valCrossAngle').textContent = `${state.crossAngleDeg}°`;
  document.getElementById('rangeWaveAmp').value = state.waveAmpMm;
  document.getElementById('valWaveAmp').textContent = `${state.waveAmpMm.toFixed(2)} mm`;
  document.getElementById('rangeMinStroke').value = state.minStrokeMm;
  document.getElementById('valMinStroke').textContent = `${state.minStrokeMm.toFixed(2)} mm`;
  document.getElementById('rangeGcr').value = Math.round(state.gcr * 100);
  document.getElementById('valGcr').textContent = `${Math.round(state.gcr * 100)}%`;
  updateBleedIndicator();
}

// ---------------- Export Handlers ----------------

function requestSvgExport(action, channelKey = null) {
  if (!state.lastResult) return;
  if (worker && workerAlive && !channelKey) {
    pendingSvgAction = action;
    worker.postMessage({
      type: 'export_svg',
      jobId: activeJobId,
      payload: {
        result: state.lastResult,
        visibleIds: [...state.visibleLayers],
        channelKey,
        includeRegistration: state.includeRegistration
      }
    });
  } else {
    const svgText = state.lastResult.isCmyk
      ? buildCmykInkscapeSvg(state.lastResult, {
          visibleLayerIds: channelKey ? null : state.visibleLayers,
          channelKey,
          includeRegistration: state.includeRegistration
        })
      : buildInkscapeSvg(state.lastResult, state.visibleLayers);
    if (action === 'download') downloadSvgFile(svgText, channelKey);
    else if (action === 'server') saveSvgToServer(svgText, channelKey);
  }
}

function downloadSplitCmykChannels() {
  if (!state.lastResult || !state.lastResult.isCmyk) return;
  CMYK_CHANNELS.forEach((ch, idx) => {
    setTimeout(() => {
      const svgText = buildCmykInkscapeSvg(state.lastResult, {
        channelKey: ch.key,
        includeRegistration: state.includeRegistration
      });
      downloadSvgFile(svgText, ch.key);
    }, idx * 240);
  });
  showToast('正在依次下载 4 份独立通道 SVG：Y → C → M → K');
}

function downloadSvgFile(svgText, channelKey = null) {
  const filename = getExportFilename(channelKey);
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  if (!channelKey) showToast(`已导出 Inkscape 分层 SVG：${filename}`);
}

async function saveSvgToServer(svgText, channelKey = null) {
  const filename = getExportFilename(channelKey);
  try {
    const res = await fetch('/api/save-export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, svg: svgText })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    showToast(`已保存至服务端数据目录：${data.saved_path}`);
  } catch (err) {
    showToast(`服务端保存失败: ${err.message}`);
  }
}

async function probeServerHealth() {
  try {
    const res = await fetch('/api/health');
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'ok') {
        state.serverAvailable = true;
        document.getElementById('btnSaveServer').style.display = 'inline-flex';
      }
    }
  } catch (_) {}
}

// ---------------- File Loading & Events ----------------

function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('请上传 JPG / PNG / WebP 图片文件');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      state.rawImageCanvas = c;
      state.sourceName = file.name.replace(/\.[^.]+$/, '');
      document.getElementById('fileName').textContent = file.name;
      document.getElementById('fileMeta').textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
      prepareWorkingImage();
      scheduleGenerate(20);
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function loadBuiltInSample(kind) {
  state.rawImageCanvas = buildSampleCanvas(kind);
  state.sourceName = kind === 'color' ? 'sample_cmyk_bouquet' : kind === 'sphere' ? 'sample_plaster_sphere' : 'sample_carved_medallion';
  document.getElementById('fileName').textContent =
    kind === 'color' ? '内置：全色域花卉花瓶（CMYK 测试）' : kind === 'sphere' ? '内置：石膏光影球体' : '内置：巴洛克玫瑰浮雕';
  document.getElementById('fileMeta').textContent = '480 × 600 px（程序生成参考图）';
  if (kind === 'color' && state.colorMode !== 'cmyk') {
    state.colorMode = 'cmyk';
    state.visibleLayers.clear();
    syncColorModeUi();
  }
  prepareWorkingImage();
  scheduleGenerate(20);
}

document.getElementById('fileInput').addEventListener('change', (e) => {
  if (e.target.files?.[0]) loadImageFile(e.target.files[0]);
});
['dragenter', 'dragover'].forEach(ev => canvasFrame.addEventListener(ev, (e) => { e.preventDefault(); canvasFrame.classList.add('drag-over'); }));
['dragleave', 'drop'].forEach(ev => canvasFrame.addEventListener(ev, (e) => { e.preventDefault(); canvasFrame.classList.remove('drag-over'); }));
canvasFrame.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.[0]) loadImageFile(e.dataTransfer.files[0]); });

document.getElementById('btnSampleColor').addEventListener('click', () => loadBuiltInSample('color'));
document.getElementById('btnSampleSphere').addEventListener('click', () => loadBuiltInSample('sphere'));
document.getElementById('btnSampleRelief').addEventListener('click', () => loadBuiltInSample('relief'));

document.getElementById('btnModeMono').addEventListener('click', () => {
  if (state.colorMode === 'mono') return;
  state.colorMode = 'mono';
  state.visibleLayers.clear();
  syncColorModeUi();
  scheduleGenerate(20);
});
document.getElementById('btnModeCmyk').addEventListener('click', () => {
  if (state.colorMode === 'cmyk') return;
  state.colorMode = 'cmyk';
  state.visibleLayers.clear();
  syncColorModeUi();
  scheduleGenerate(20);
});

document.querySelectorAll('.cmyk-mode-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    state.cmykMode = btn.dataset.cmode;
    document.querySelectorAll('.cmyk-mode-chip').forEach(b => b.classList.toggle('active', b === btn));
    scheduleGenerate(20);
  });
});

document.getElementById('rangeGcr').addEventListener('input', (e) => {
  const pct = parseInt(e.target.value, 10);
  state.gcr = pct / 100;
  document.getElementById('valGcr').textContent = `${pct}%`;
  scheduleGenerate(90);
});

[['multY', 'Y'], ['multC', 'C'], ['multM', 'M'], ['multK', 'K']].forEach(([id, key]) => {
  document.getElementById(id).addEventListener('change', (e) => {
    const v = parseFloat(e.target.value);
    if (!Number.isFinite(v)) return;
    state.multipliers[key] = Math.max(0.2, Math.min(1.6, v));
    scheduleGenerate(60);
  });
});

document.getElementById('chkRegMarks').addEventListener('change', (e) => {
  state.includeRegistration = e.target.checked;
  renderPreviewCanvas();
});

document.getElementById('chkAutoCrop').addEventListener('change', (e) => {
  state.autoCrop = e.target.checked;
  prepareWorkingImage();
  scheduleGenerate(30);
});

function setUnit(u) {
  state.unit = u;
  document.getElementById('unitIn').classList.toggle('active', u === 'in');
  document.getElementById('unitMm').classList.toggle('active', u === 'mm');
  syncSizeInputsFromWidth();
}
document.getElementById('unitIn').addEventListener('click', () => setUnit('in'));
document.getElementById('unitMm').addEventListener('click', () => setUnit('mm'));

document.getElementById('inputWidth').addEventListener('change', (e) => {
  const val = parseFloat(e.target.value);
  if (!Number.isFinite(val) || val <= 0) return;
  state.subjectWidthMm = Math.max(15, Math.min(600, state.unit === 'in' ? val * INCH_TO_MM : val));
  syncSizeInputsFromWidth();
  scheduleGenerate(60);
});
document.getElementById('inputHeight').addEventListener('change', (e) => {
  const val = parseFloat(e.target.value);
  if (!Number.isFinite(val) || val <= 0) return;
  const aspect = state.workW && state.workH ? state.workW / state.workH : 0.8;
  state.subjectWidthMm = Math.max(15, Math.min(600, (state.unit === 'in' ? val * INCH_TO_MM : val) * aspect));
  syncSizeInputsFromWidth();
  scheduleGenerate(60);
});

document.querySelectorAll('.size-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    const boxW = btn.dataset.wIn ? parseFloat(btn.dataset.wIn) * INCH_TO_MM : parseFloat(btn.dataset.wMm);
    const boxH = btn.dataset.hIn ? parseFloat(btn.dataset.hIn) * INCH_TO_MM : parseFloat(btn.dataset.hMm);
    const aspect = state.workW && state.workH ? state.workW / state.workH : 0.8;
    state.subjectWidthMm = Math.min(boxW, boxH * aspect);
    syncSizeInputsFromWidth();
    scheduleGenerate(30);
  });
});

function wireSlider(id, valId, key, fmt, onChangeExtra) {
  const el = document.getElementById(id), out = document.getElementById(valId);
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    state[key] = v;
    out.textContent = fmt(v);
    if (onChangeExtra) onChangeExtra(v);
    scheduleGenerate(90);
  });
}

wireSlider('rangeMargin', 'valMargin', 'marginMm', v => `${v.toFixed(1)} mm`);
wireSlider('rangeNib', 'valNib', 'nibMm', v => `${v.toFixed(2)} mm`, () => {
  document.querySelectorAll('.nib-chip').forEach(c => c.classList.toggle('active', Math.abs(parseFloat(c.dataset.nib) - state.nibMm) < 0.005));
  updateBleedIndicator();
});
wireSlider('rangePitch', 'valPitch', 'pitchMm', v => `${v.toFixed(2)} mm`, updateBleedIndicator);
wireSlider('rangeWhitePoint', 'valWhitePoint', 'whitePoint', v => v.toFixed(2), () => { if (state.autoCrop) prepareWorkingImage(); });
wireSlider('rangeUsm', 'valUsm', 'usmAmount', v => v.toFixed(2));
wireSlider('rangeCrossAngle', 'valCrossAngle', 'crossAngleDeg', v => `${Math.round(v)}°`);
wireSlider('rangeWaveAmp', 'valWaveAmp', 'waveAmpMm', v => `${v.toFixed(2)} mm`);
wireSlider('rangeMinStroke', 'valMinStroke', 'minStrokeMm', v => `${v.toFixed(2)} mm`);

document.querySelectorAll('.nib-chip').forEach(chip => {
  chip.addEventListener('click', () => { state.nibMm = parseFloat(chip.dataset.nib); syncControlsFromState(); scheduleGenerate(40); });
});
document.getElementById('chkSortPaths').addEventListener('change', (e) => { state.sortPaths = e.target.checked; scheduleGenerate(30); });
document.getElementById('chkUnderlay').addEventListener('change', (e) => { state.underlay = e.target.checked; renderPreviewCanvas(); });
document.getElementById('chkTravel').addEventListener('change', (e) => { state.showTravel = e.target.checked; renderPreviewCanvas(); });

document.querySelectorAll('.zoom-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.zoomMode = btn.dataset.zoom;
    if (state.zoomMode === 'fit') { state.panX = 0; state.panY = 0; }
    document.querySelectorAll('.zoom-btn').forEach(b => b.classList.toggle('active', b === btn));
    renderPreviewCanvas();
  });
});
document.getElementById('btnResetPan').addEventListener('click', () => { state.panX = 0; state.panY = 0; applyCanvasTransform(); });

let dragging = false, dragSX = 0, dragSY = 0, basePX = 0, basePY = 0;
canvasFrame.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true; dragSX = e.clientX; dragSY = e.clientY; basePX = state.panX; basePY = state.panY;
  canvasFrame.classList.add('panning'); canvasFrame.setPointerCapture(e.pointerId);
});
canvasFrame.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  state.panX = basePX + (e.clientX - dragSX); state.panY = basePY + (e.clientY - dragSY);
  applyCanvasTransform();
});
canvasFrame.addEventListener('pointerup', () => { dragging = false; canvasFrame.classList.remove('panning'); });

document.getElementById('btnDownloadSvg').addEventListener('click', () => requestSvgExport('download'));
document.getElementById('btnDownloadTop').addEventListener('click', () => requestSvgExport('download'));
document.getElementById('btnDownloadSplit4').addEventListener('click', downloadSplitCmykChannels);
document.getElementById('btnSaveServer').addEventListener('click', () => requestSvgExport('server'));
document.getElementById('btnCopyVpype').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(document.getElementById('vpypeSnippet').textContent); showToast('已复制 vpype 预处理命令'); }
  catch (_) { showToast('请手动选中下方命令复制'); }
});

window.addEventListener('resize', () => { if (state.lastResult) renderPreviewCanvas(); });

renderWorkflowCards();
syncControlsFromState();
syncColorModeUi();
probeServerHealth();
loadBuiltInSample('color');
