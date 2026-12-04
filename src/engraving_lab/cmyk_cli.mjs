/**
 * CLI runner & subtractive multiplicative CMYK vector preview rasterizer.
 * Reuses the exact shared `web/engraving_core.js` engine.
 */

import fs from 'node:fs';
import path from 'node:path';
import { generateCmykEngraving, buildCmykInkscapeSvg } from '../../web/engraving_core.js';

/**
 * Rasterizes CMYK vector layers using physically inspired subtractive (multiplicative)
 * overprint blending on warm archival paper (#FAF6EE), matching translucent fountain/fineliner ink.
 */
function rasterizeCmykPreview(cmykResult, outW, outH, channelFilter = null) {
  const { layers, canvasWidthMm, canvasHeightMm, nibMm } = cmykResult;
  const scaleX = outW / canvasWidthMm;
  const scaleY = outH / canvasHeightMm;
  const halfR = Math.max(0.45, (nibMm * scaleX) * 0.52);
  const radCeil = Math.ceil(halfR + 1.0);

  // Start with warm cotton paper normalized [0..1]
  const n = outW * outH;
  const bufR = new Float32Array(n).fill(250 / 255);
  const bufG = new Float32Array(n).fill(246 / 255);
  const bufB = new Float32Array(n).fill(238 / 255);

  const cov = new Float32Array(n);

  function stampLayer(layer) {
    cov.fill(0);
    for (const poly of layer.pathsMm) {
      for (let i = 1; i < poly.length; i++) {
        const x0 = poly[i - 1][0] * scaleX;
        const y0 = poly[i - 1][1] * scaleY;
        const x1 = poly[i][0] * scaleX;
        const y1 = poly[i][1] * scaleY;
        const dx = x1 - x0, dy = y1 - y0;
        const len2 = dx * dx + dy * dy;
        const minX = Math.max(0, Math.floor(Math.min(x0, x1) - radCeil));
        const maxX = Math.min(outW - 1, Math.ceil(Math.max(x0, x1) + radCeil));
        const minY = Math.max(0, Math.floor(Math.min(y0, y1) - radCeil));
        const maxY = Math.min(outH - 1, Math.ceil(Math.max(y0, y1) + radCeil));

        for (let y = minY; y <= maxY; y++) {
          const py = y + 0.5;
          const row = y * outW;
          for (let x = minX; x <= maxX; x++) {
            const px = x + 0.5;
            let t = len2 > 1e-8 ? ((px - x0) * dx + (py - y0) * dy) / len2 : 0;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            const dist = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
            if (dist < halfR + 0.7) {
              const a = Math.max(0, Math.min(1, halfR + 0.5 - dist));
              const idx = row + x;
              // Single-pen ink coverage accumulation
              cov[idx] = 1 - (1 - cov[idx]) * (1 - a * 0.90);
            }
          }
        }
      }
    }

    // Multiplicative subtractive overprint for this pen ink
    const ir = layer.rgb[0] / 255;
    const ig = layer.rgb[1] / 255;
    const ib = layer.rgb[2] / 255;
    // Translucency factor (Y/C/M are slightly translucent dye/pigment inks; K is dense)
    const opacity = layer.key === 'K' ? 0.92 : layer.key === 'Y' ? 0.84 : 0.86;

    for (let i = 0; i < n; i++) {
      const a = cov[i] * opacity;
      if (a <= 0) continue;
      // Blend between paper/under-ink (1.0) and subtractive filter (ink RGB)
      bufR[i] *= (1 - a + a * ir);
      bufG[i] *= (1 - a + a * ig);
      bufB[i] *= (1 - a + a * ib);
    }
  }

  for (const layer of layers) {
    if (channelFilter && layer.key !== channelFilter) continue;
    stampLayer(layer);
  }

  const out = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3]     = Math.max(0, Math.min(255, Math.round(bufR[i] * 255)));
    out[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(bufG[i] * 255)));
    out[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(bufB[i] * 255)));
  }
  return out;
}

// CLI: node cmyk_cli.mjs <rawRgbPath> <w> <h> <outDir> <jobName> <outW> <outH> <configJson>
const [, , rawRgbPath, wStr, hStr, outDir, jobName, outWStr, outHStr, cfgJson] = process.argv;
const w = parseInt(wStr, 10);
const h = parseInt(hStr, 10);
const outW = parseInt(outWStr, 10);
const outH = parseInt(outHStr, 10);
const rawRgb = fs.readFileSync(rawRgbPath);
const cfg = JSON.parse(cfgJson);

const res = generateCmykEngraving(rawRgb, w, h, { ...cfg, channelsPerPixel: 3 });

// Write combined Inkscape 4-color SVG (clean Layer 1=Y, 2=C, 3=M, 4=K, zero manual alignment needed)
const combinedSvg = buildCmykInkscapeSvg(res, { includeRegistration: false });
fs.writeFileSync(path.join(outDir, `${jobName}_combined.svg`), combinedSvg, 'utf8');

// Optionally write 4 individual per-channel SVGs & individual plate previews
if (cfg.exportPerChannel) {
  for (const l of res.layers) {
    const chSvg = buildCmykInkscapeSvg(res, { channelKey: l.key, includeRegistration: true });
    fs.writeFileSync(path.join(outDir, `${jobName}_${l.key}.svg`), chSvg, 'utf8');
    const plateRgb = rasterizeCmykPreview(res, outW, outH, l.key);
    fs.writeFileSync(path.join(outDir, `${jobName}_plate_${l.key}.rgb`), plateRgb);
  }
}

// Write combined overprint RGB preview
const previewRgb = rasterizeCmykPreview(res, outW, outH, null);
fs.writeFileSync(path.join(outDir, `${jobName}_preview.rgb`), previewRgb);

const channelSummary = {};
for (const l of res.layers) {
  channelSummary[l.key] = {
    angleDeg: l.angleDeg,
    paths: l.stats.totalPaths,
    penDownMeters: l.stats.penDownMeters
  };
}

console.log(JSON.stringify({
  jobName,
  cmykMode: res.cmykMode,
  canvasMm: `${res.canvasWidthMm}x${res.canvasHeightMm}`,
  subjectMm: `${res.subjectWidthMm}x${res.subjectHeightMm}`,
  totalPaths: res.stats.totalPaths,
  penDownMeters: res.stats.penDownMeters,
  penUpMeters: res.stats.penUpMeters,
  channels: channelSummary
}));
