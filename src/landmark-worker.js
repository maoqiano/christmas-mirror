import { createLandmarker, readLandmarker } from './landmarker.js';

let landmarker;
let kind;

self.onmessage = async ({ data }) => {
  if (data.type === 'initialize') {
    kind = data.kind;
    try {
      landmarker = await createLandmarker(data.assets, true, kind);
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message });
    }
    return;
  }

  try {
    self.postMessage({ type: 'result', value: readLandmarker(landmarker, data.bitmap, data.time, kind) });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  } finally {
    data.bitmap.close();
  }
};
