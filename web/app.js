import { WORKFLOW_PRESETS, generateEngraving, buildInkscapeSvg } from './engraving_core.js';

const INCH_TO_MM = 25.4;

const state = {
  preset: '03_fine_wavy_banknote',
  unit: 'in', // 'in' | 'mm'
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
  sourceName: 'sculpted_medallion',
  rawImageCanvas: null, // original uploaded/sample canvas
  workCanvas: null,     // cropped + scaled grayscale working canvas
  workGray: null,       // Uint8Array
  workW: 0,
  workH: 0,
  lastResult: null,
  visibleLayers: new Set(),
  serverAvailable: false
};

// DOM References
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
  showToast._t = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

// ---------------- Procedural Built-in Test Samples ----------------

function buildSampleCanvas(kind) {
  const w = 480, h = 600;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const lx = -0.58, ly = -0.55, lz = 0.60;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2 - 1;
      const ny = (y / h) * 2 - 1;
      let lum = 0.98;

      if (kind === 'sphere') {
        const sx = nx / 0.68;
        const sy = (ny + 0.08) / 0.56;
        const r2 = sx * sx + sy * sy;
        if (ny > 0.36) {
          const gx = (nx - 0.22) / 0.68;
          const gy = (ny - 0.56) / 0.14;
          const gd = gx * gx + gy * gy;
          if (gd < 1.0) lum = 0.25 + 0.73 * Math.pow(gd, 1.3);
        }
        if (r2 <= 1.0) {
          const sz = Math.sqrt(Math.max(0, 1 - r2));
          const diff = Math.max(0, sx * lx + sy * ly + sz * lz);
          const bounce = Math.max(0, sx * 0.6 + sy * 0.7 + sz * 0.2) * 0.22 * (1 - diff);
          const hx = lx, hy = ly, hz = lz + 1;
          const hl = Math.hypot(hx, hy, hz);
          const spec = Math.pow(Math.max(0, (sx * hx + sy * hy + sz * hz) / hl), 28) * 0.45;
          lum = 0.08 + 0.78 * Math.pow(diff, 0.88) + bounce + spec;
        }
      } else {
        const rx = nx / 0.76;
        const ry = ny / 0.62;
        const r = Math.hypot(rx, ry);
        const ang = Math.atan2(ry, rx);
        if (r < 1.04) {
          const scallop = 0.96 + 0.055 * Math.cos(ang * 16);
          if (r < scallop) {
            const outerRing = Math.exp(-((r - 0.84) ** 2) / 0.008) * 0.55;
            const beadRing = Math.exp(-((r - 0.67) ** 2) / 0.0018) * (0.45 + 0.45 * Math.cos(ang * 36));
            const petalWave = r < 0.62 ? (0.5 + 0.4 * Math.cos(ang * 12) * Math.sin((r / 0.62) * Math.PI)) : 0;
            const centerDome = r < 0.26 ? Math.sqrt(Math.max(0, 1 - (r / 0.26) ** 2)) * 0.95 : 0;
            const hVal = Math.max(outerRing, beadRing, petalWave * 0.75, centerDome);
            const dr = 0.012;
            const r2 = r + dr;
            const o2 = Math.exp(-((r2 - 0.84) ** 2) / 0.008) * 0.55;
            const b2 = Math.exp(-((r2 - 0.67) ** 2) / 0.0018) * (0.45 + 0.45 * Math.cos((ang + 0.04) * 36));
            const p2 = r2 < 0.62 ? (0.5 + 0.4 * Math.cos((ang + 0.05) * 12) * Math.sin((r2 / 0.62) * Math.PI)) : 0;
            const c2 = r2 < 0.26 ? Math.sqrt(Math.max(0, 1 - (r2 / 0.26) ** 2)) * 0.95 : 0;
            const hVal2 = Math.max(o2, b2, p2 * 0.75, c2);
            const grad = (hVal - hVal2) * 5.2;
            const dirLight = Math.cos(ang + 2.35) * 0.22;
            lum = Math.max(0.06, Math.min(0.96, 0.24 + hVal * 0.55 + grad + dirLight));
          }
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

// ---------------- Image Cropping & Grayscale Prep ----------------

function prepareWorkingImage() {
  const src = state.rawImageCanvas;
  if (!src) return;
  const sw = src.width, sh = src.height;
  const sCtx = src.getContext('2d', { willReadFrequently: true });
  const rgba = sCtx.getImageData(0, 0, sw, sh).data;

  let x0 = 0, y0 = 0, x1 = sw - 1, y1 = sh - 1;
  if (state.autoCrop) {
    const thresh = Math.min(242, Math.round(state.whitePoint * 255) - 6);
    let bx0 = sw, by0 = sh, bx1 = 0, by1 = 0;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4;
        const lum = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
        if (lum < thresh) {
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

  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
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
  state.workW = outW;
  state.workH = outH;
  syncSizeInputsFromWidth();
}

// ---------------- Worker Orchestration (with Automatic Main-Thread Fallback) ----------------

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

function runMainThreadFallback(jobId, config) {
  setTimeout(() => {
    if (jobId !== activeJobId) return;
    try {
      const result = generateEngraving(state.workGray, state.workW, state.workH, config);
      if (jobId === activeJobId) handleGenerationResult(result);
    } catch (err) {
      progressOverlay.classList.remove('visible');
      showToast(`生成出错: ${err.message || err}`);
    }
  }, 16);
}

function triggerGenerate() {
  if (!state.workGray) return;
  activeJobId++;
  const jobId = activeJobId;
  progressOverlay.classList.add('visible');
  progressText.textContent = '正在计算矢量曲线…';
  progressFill.style.width = '6%';

  const config = {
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

  if (worker && workerAlive) {
    const copy = new Uint8Array(state.workGray);
    worker.postMessage(
      { type: 'generate', jobId, payload: { grayBuffer: copy.buffer, width: state.workW, height: state.workH, config } },
      [copy.buffer]
    );
  } else {
    runMainThreadFallback(jobId, config);
  }
}

if (worker) {
  worker.onerror = () => {
    // Gracefully fall back to main thread if Worker fails under file:// or strict CSP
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
        downloadSvgFile(svgText);
      } else if (pendingSvgAction === 'server') {
        saveSvgToServer(svgText);
      }
      pendingSvgAction = null;
    } else if (msg.type === 'error') {
      progressOverlay.classList.remove('visible');
      showToast(`生成出错: ${msg.message}`);
    }
  };
}

// ---------------- Crisp Vector Canvas Preview Renderer ----------------

function renderPreviewCanvas() {
  const res = state.lastResult;
  if (!res) return;

  const { canvasWidthMm, canvasHeightMm, marginMm, subjectWidthMm, subjectHeightMm, layers, nibMm } = res;
  const frameRect = canvasFrame.getBoundingClientRect();
  const availW = Math.max(320, frameRect.width - 36);
  const availH = Math.max(320, frameRect.height - 36);
  const aspect = canvasWidthMm / canvasHeightMm;

  let cssW, cssH;
  if (availW / availH > aspect) {
    cssH = availH;
    cssW = cssH * aspect;
  } else {
    cssW = availW;
    cssH = cssW / aspect;
  }

  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  // Render at high internal resolution (min 1200px long side) so 200%-300% zoom stays razor sharp!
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

  // Archival paper background
  ctx.fillStyle = '#f8f4ec';
  ctx.fillRect(0, 0, pxW, pxH);

  // Optional source underlay
  if (state.underlay && state.workCanvas) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.drawImage(
      state.workCanvas,
      marginMm * mmToPx,
      marginMm * mmToPx,
      subjectWidthMm * mmToPx,
      subjectHeightMm * mmToPx
    );
    ctx.restore();
  }

  // Optional subtle subject margin guide
  if (marginMm > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(156, 66, 33, 0.16)';
    ctx.lineWidth = Math.max(1, renderScale * 0.6);
    ctx.setLineDash([4 * renderScale, 4 * renderScale]);
    ctx.strokeRect(
      marginMm * mmToPx,
      marginMm * mmToPx,
      subjectWidthMm * mmToPx,
      subjectHeightMm * mmToPx
    );
    ctx.restore();
  }

  // Optional pen-up air travel overlay
  if (state.showTravel) {
    ctx.save();
    ctx.strokeStyle = 'rgba(197, 48, 48, 0.35)';
    ctx.lineWidth = Math.max(0.6, 0.14 * mmToPx);
    ctx.beginPath();
    let lx = marginMm, ly = marginMm;
    let first = true;
    for (const layer of layers) {
      if (!state.visibleLayers.has(layer.id)) continue;
      for (const poly of layer.pathsMm) {
        if (!first) {
          ctx.moveTo(lx * mmToPx, ly * mmToPx);
          ctx.lineTo(poly[0][0] * mmToPx, poly[0][1] * mmToPx);
        }
        first = false;
        const last = poly[poly.length - 1];
        lx = last[0]; ly = last[1];
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Draw exact ink strokes
  ctx.save();
  ctx.strokeStyle = '#151412';
  ctx.lineWidth = Math.max(0.55, nibMm * mmToPx);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const layer of layers) {
    if (!state.visibleLayers.has(layer.id)) continue;
    ctx.beginPath();
    for (let i = 0; i < layer.pathsMm.length; i++) {
      const poly = layer.pathsMm[i];
      if (poly.length < 2) continue;
      ctx.moveTo(poly[0][0] * mmToPx, poly[0][1] * mmToPx);
      for (let k = 1; k < poly.length; k++) {
        ctx.lineTo(poly[k][0] * mmToPx, poly[k][1] * mmToPx);
      }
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
  const ratioEl = document.getElementById('bleedRatio');
  ratioEl.textContent = `Pitch/Nib = ${ratio.toFixed(2)}×`;
  badge.classList.remove('ok', 'warn', 'danger');
  if (ratio < 1.35) {
    badge.classList.add('danger');
    status.textContent = '⚠ 过密：交叉暗部易渗墨起毛';
  } else if (ratio < 1.75) {
    badge.classList.add('warn');
    status.textContent = '精细高密：建议配 250g+ 光滑白卡';
  } else {
    badge.classList.add('ok');
    status.textContent = '防渗墨状态：理想雕版密度';
  }
}

function updateTelemetry(res) {
  const swIn = (res.subjectWidthMm / INCH_TO_MM).toFixed(2);
  const shIn = (res.subjectHeightMm / INCH_TO_MM).toFixed(2);
  document.getElementById('statSubject').textContent =
    `${res.subjectWidthMm.toFixed(0)}×${res.subjectHeightMm.toFixed(0)}mm (${swIn}"×${shIn}")`;
  document.getElementById('statCanvas').textContent =
    `${res.canvasWidthMm.toFixed(1)}×${res.canvasHeightMm.toFixed(1)} mm`;
  document.getElementById('statPaths').textContent = res.stats.totalPaths.toLocaleString();
  document.getElementById('statDistance').textContent =
    `${res.stats.penDownMeters}m / ${res.stats.penUpMeters}m`;

  const s = res.stats.estSeconds;
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  document.getElementById('statTime').textContent =
    mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function getExportFilename() {
  const safeName = state.sourceName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32) || 'engraving';
  const wIn = (state.subjectWidthMm / INCH_TO_MM).toFixed(1);
  return `${safeName}_${state.preset}_${wIn}in.svg`;
}

function updateVpypeSnippet(res) {
  const fn = getExportFilename();
  const minF = Math.max(0.25, state.minStrokeMm).toFixed(2);
  const cmd = `vpype read "${fn}" filter --min-length ${minF}mm linemerge --tolerance 0.25mm linesort write "plot_${fn}"`;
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
    const span = document.createElement('span');
    span.textContent = `${l.label.split(' ')[0]} ${l.id.replace(/^layer-\d+-/, '')} (${l.pathsMm.length})`;
    lbl.append(cb, span);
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
      // Load calibrated workflow defaults while preserving user's chosen physical size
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

  updateBleedIndicator();
}

// ---------------- Export Handlers ----------------

let pendingSvgAction = null;

function requestSvgExport(action) {
  if (!state.lastResult) return;
  if (worker && workerAlive) {
    pendingSvgAction = action;
    worker.postMessage({
      type: 'export_svg',
      jobId: activeJobId,
      payload: {
        result: state.lastResult,
        visibleIds: [...state.visibleLayers]
      }
    });
  } else {
    const svgText = buildInkscapeSvg(state.lastResult, state.visibleLayers);
    if (action === 'download') downloadSvgFile(svgText);
    else if (action === 'server') saveSvgToServer(svgText);
  }
}

function downloadSvgFile(svgText) {
  const filename = getExportFilename();
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`已导出 Inkscape 分层 SVG：${filename}`);
}

async function saveSvgToServer(svgText) {
  const filename = getExportFilename();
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
  } catch (_) {
    // Pure static file / standalone mode — browser download still works seamlessly
  }
}

// ---------------- File Loading & Event Wiring ----------------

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
  state.sourceName = kind === 'sphere' ? 'sample_plaster_sphere' : 'sample_carved_medallion';
  document.getElementById('fileName').textContent = kind === 'sphere' ? '内置：石膏光影球体' : '内置：巴洛克玫瑰浮雕';
  document.getElementById('fileMeta').textContent = '720 × 900 px（程序生成参考图）';
  prepareWorkingImage();
  scheduleGenerate(20);
}

// Wire controls
document.getElementById('fileInput').addEventListener('change', (e) => {
  if (e.target.files && e.target.files[0]) loadImageFile(e.target.files[0]);
});

['dragenter', 'dragover'].forEach(ev => {
  canvasFrame.addEventListener(ev, (e) => { e.preventDefault(); canvasFrame.classList.add('drag-over'); });
});
['dragleave', 'drop'].forEach(ev => {
  canvasFrame.addEventListener(ev, (e) => { e.preventDefault(); canvasFrame.classList.remove('drag-over'); });
});
canvasFrame.addEventListener('drop', (e) => {
  const f = e.dataTransfer?.files?.[0];
  if (f) loadImageFile(f);
});

document.getElementById('btnSampleSphere').addEventListener('click', () => loadBuiltInSample('sphere'));
document.getElementById('btnSampleRelief').addEventListener('click', () => loadBuiltInSample('relief'));

document.getElementById('chkAutoCrop').addEventListener('change', (e) => {
  state.autoCrop = e.target.checked;
  prepareWorkingImage();
  scheduleGenerate(30);
});

// Unit switch
function setUnit(u) {
  state.unit = u;
  document.getElementById('unitIn').classList.toggle('active', u === 'in');
  document.getElementById('unitMm').classList.toggle('active', u === 'mm');
  syncSizeInputsFromWidth();
}
document.getElementById('unitIn').addEventListener('click', () => setUnit('in'));
document.getElementById('unitMm').addEventListener('click', () => setUnit('mm'));

// Width / Height aspect-locked numeric inputs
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
  const hMm = state.unit === 'in' ? val * INCH_TO_MM : val;
  const aspect = state.workW && state.workH ? state.workW / state.workH : 0.8;
  state.subjectWidthMm = Math.max(15, Math.min(600, hMm * aspect));
  syncSizeInputsFromWidth();
  scheduleGenerate(60);
});

// Physical Size Presets (fit subject cleanly inside box while preserving aspect ratio)
document.querySelectorAll('.size-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    const boxW = btn.dataset.wIn ? parseFloat(btn.dataset.wIn) * INCH_TO_MM : parseFloat(btn.dataset.wMm);
    const boxH = btn.dataset.hIn ? parseFloat(btn.dataset.hIn) * INCH_TO_MM : parseFloat(btn.dataset.hMm);
    const aspect = state.workW && state.workH ? state.workW / state.workH : 0.8;
    const fitW = Math.min(boxW, boxH * aspect);
    state.subjectWidthMm = fitW;
    syncSizeInputsFromWidth();
    scheduleGenerate(30);
  });
});

// Range sliders
function wireSlider(id, valId, key, fmt, onChangeExtra) {
  const el = document.getElementById(id);
  const out = document.getElementById(valId);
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
  document.querySelectorAll('.nib-chip').forEach(c => {
    c.classList.toggle('active', Math.abs(parseFloat(c.dataset.nib) - state.nibMm) < 0.005);
  });
  updateBleedIndicator();
});
wireSlider('rangePitch', 'valPitch', 'pitchMm', v => `${v.toFixed(2)} mm`, updateBleedIndicator);
wireSlider('rangeWhitePoint', 'valWhitePoint', 'whitePoint', v => v.toFixed(2), () => {
  if (state.autoCrop) prepareWorkingImage();
});
wireSlider('rangeUsm', 'valUsm', 'usmAmount', v => v.toFixed(2));
wireSlider('rangeCrossAngle', 'valCrossAngle', 'crossAngleDeg', v => `${Math.round(v)}°`);
wireSlider('rangeWaveAmp', 'valWaveAmp', 'waveAmpMm', v => `${v.toFixed(2)} mm`);
wireSlider('rangeMinStroke', 'valMinStroke', 'minStrokeMm', v => `${v.toFixed(2)} mm`);

document.querySelectorAll('.nib-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    state.nibMm = parseFloat(chip.dataset.nib);
    syncControlsFromState();
    scheduleGenerate(40);
  });
});

document.getElementById('chkSortPaths').addEventListener('change', (e) => {
  state.sortPaths = e.target.checked;
  scheduleGenerate(30);
});

document.getElementById('chkUnderlay').addEventListener('change', (e) => {
  state.underlay = e.target.checked;
  renderPreviewCanvas();
});

document.getElementById('chkTravel').addEventListener('change', (e) => {
  state.showTravel = e.target.checked;
  renderPreviewCanvas();
});

// Zoom & Pan
document.querySelectorAll('.zoom-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.zoomMode = btn.dataset.zoom;
    if (state.zoomMode === 'fit') { state.panX = 0; state.panY = 0; }
    document.querySelectorAll('.zoom-btn').forEach(b => b.classList.toggle('active', b === btn));
    renderPreviewCanvas();
  });
});

document.getElementById('btnResetPan').addEventListener('click', () => {
  state.panX = 0; state.panY = 0;
  applyCanvasTransform();
});

let dragging = false, dragSX = 0, dragSY = 0, basePX = 0, basePY = 0;
canvasFrame.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true;
  dragSX = e.clientX; dragSY = e.clientY;
  basePX = state.panX; basePY = state.panY;
  canvasFrame.classList.add('panning');
  canvasFrame.setPointerCapture(e.pointerId);
});
canvasFrame.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  state.panX = basePX + (e.clientX - dragSX);
  state.panY = basePY + (e.clientY - dragSY);
  applyCanvasTransform();
});
canvasFrame.addEventListener('pointerup', () => {
  dragging = false;
  canvasFrame.classList.remove('panning');
});

// Export buttons
document.getElementById('btnDownloadSvg').addEventListener('click', () => requestSvgExport('download'));
document.getElementById('btnDownloadTop').addEventListener('click', () => requestSvgExport('download'));
document.getElementById('btnSaveServer').addEventListener('click', () => requestSvgExport('server'));
document.getElementById('btnCopyVpype').addEventListener('click', async () => {
  const txt = document.getElementById('vpypeSnippet').textContent;
  try {
    await navigator.clipboard.writeText(txt);
    showToast('已复制 vpype 预处理命令');
  } catch (_) {
    showToast('请手动选中下方命令复制');
  }
});

window.addEventListener('resize', () => {
  if (state.lastResult) renderPreviewCanvas();
});

// Init
renderWorkflowCards();
syncControlsFromState();
probeServerHealth();
loadBuiltInSample('relief');
