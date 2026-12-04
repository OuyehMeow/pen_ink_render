import {
  generateEngraving,
  buildInkscapeSvg,
  generateCmykEngraving,
  buildCmykInkscapeSvg
} from './engraving_core.js';

self.onmessage = (e) => {
  const { type, payload, jobId } = e.data;
  try {
    if (type === 'generate') {
      const { grayBuffer, width, height, config } = payload;
      const rawGray = new Uint8Array(grayBuffer);
      const result = generateEngraving(rawGray, width, height, config, (progress, stage) => {
        self.postMessage({ type: 'progress', jobId, progress, stage });
      });
      self.postMessage({ type: 'done', jobId, result });
    } else if (type === 'generate_cmyk') {
      const { rgbaBuffer, width, height, config } = payload;
      const rawRgba = new Uint8Array(rgbaBuffer);
      const result = generateCmykEngraving(rawRgba, width, height, config, (progress, stage) => {
        self.postMessage({ type: 'progress', jobId, progress, stage });
      });
      // Strip raw plate buffers before postMessage to keep transfer light
      const { plates, ...lightResult } = result;
      self.postMessage({ type: 'done', jobId, result: lightResult });
    } else if (type === 'export_svg') {
      const { result, visibleIds, channelKey, includeRegistration } = payload;
      const svg = result.isCmyk
        ? buildCmykInkscapeSvg(result, {
            visibleLayerIds: visibleIds ? new Set(visibleIds) : null,
            channelKey: channelKey || null,
            includeRegistration: includeRegistration !== false
          })
        : buildInkscapeSvg(result, visibleIds ? new Set(visibleIds) : null);
      self.postMessage({ type: 'svg_ready', jobId, svg, channelKey: channelKey || null });
    }
  } catch (err) {
    self.postMessage({ type: 'error', jobId, message: err.message || String(err) });
  }
};
