import { generateEngraving, buildInkscapeSvg } from './engraving_core.js';

self.onmessage = (e) => {
  const { type, payload, jobId } = e.data;
  if (type === 'generate') {
    try {
      const { grayBuffer, width, height, config } = payload;
      const rawGray = new Uint8Array(grayBuffer);
      const result = generateEngraving(rawGray, width, height, config, (progress, stage) => {
        self.postMessage({ type: 'progress', jobId, progress, stage });
      });
      self.postMessage({ type: 'done', jobId, result });
    } catch (err) {
      self.postMessage({ type: 'error', jobId, message: err.message || String(err) });
    }
  } else if (type === 'export_svg') {
    try {
      const { result, visibleIds } = payload;
      const svg = buildInkscapeSvg(result, visibleIds ? new Set(visibleIds) : null);
      self.postMessage({ type: 'svg_ready', jobId, svg });
    } catch (err) {
      self.postMessage({ type: 'error', jobId, message: err.message || String(err) });
    }
  }
};
