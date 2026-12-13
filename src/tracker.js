import { visionAssets } from './vision-assets.js?v=4';

const engine = new URL('../vision/engine-v4.mjs?rev=2', import.meta.url);
const startupTimeout = 20000;
const frameTimeout = 3500;

export class LandmarkTracker {
  constructor(kind, onResult, onFailure, onFallback = () => {}, onProgress) {
    this.kind = kind;
    this.loadAssets = () => visionAssets(kind, onProgress);
    this.onResult = onResult;
    this.onFailure = onFailure;
    this.onFallback = onFallback;
    this.lastTime = -Infinity;
    this.frame = document.createElement('canvas');
    this.frameContext = this.frame.getContext('2d', { willReadFrequently: true });
  }

  async start() {
    this.assets = await this.loadAssets();
    if (this.closed) return;
    if (typeof Worker === 'function' && typeof OffscreenCanvas === 'function') {
      try {
        await this.startWorker();
        return;
      } catch (error) {
        if (this.closed) return;
        this.stopWorker();
        this.onFallback(error);
      }
    }
    if (!this.closed) await this.startMain();
  }

  async startMain() {
    this.timer = setTimeout(() => this.onFailure(new Error('Detector initialization timed out')), startupTimeout);
    try {
      const { createLandmarker, readLandmarker } = await import(engine.href);
      if (this.closed) return;
      const landmarker = await createLandmarker(this.assets, this.kind);
      if (this.closed) {
        landmarker.close();
        return;
      }
      this.landmarker = landmarker;
      this.readLandmarker = readLandmarker;
      this.ready = true;
    } finally {
      clearTimeout(this.timer);
    }
  }

  startWorker() {
    return new Promise((resolve, reject) => {
      const worker = new Worker(engine, { type: 'module' });
      this.worker = worker;
      const fail = (message) => {
        if (this.worker !== worker || this.closed) return;
        if (!this.ready) reject(new Error(message));
        else this.recover(new Error(message));
      };
      this.cancelStart = () => reject(new Error('Worker closed'));
      this.timer = setTimeout(() => fail('Worker initialization timed out'), startupTimeout);
      worker.onmessage = ({ data }) => {
        if (this.worker !== worker || this.closed) return;
        clearTimeout(this.timer);
        if (data.type === 'ready') {
          this.cancelStart = null;
          this.ready = true;
          resolve();
        } else if (data.type === 'result') {
          this.busy = false;
          this.onResult(data.value);
        } else {
          fail(data.message);
        }
      };
      worker.onmessageerror = () => fail('Invalid worker response');
      worker.onerror = (event) => {
        event.preventDefault();
        fail(event.message);
      };
      worker.postMessage({ type: 'initialize', assets: this.assets, kind: this.kind });
    });
  }

  stopWorker() {
    clearTimeout(this.timer);
    this.cancelStart?.();
    this.cancelStart = null;
    this.worker?.terminate();
    this.worker = null;
    this.ready = this.busy = false;
  }

  recover(error) {
    if (this.closed) return;
    if (!this.worker) {
      this.onFailure(error);
      return;
    }
    // A worker can stop replying after initialization. Don't leave busy latched
    // or let a late frame from the old worker overwrite the replacement.
    this.stopWorker();
    this.onFallback(error);
    this.startMain().catch((cause) => {
      if (!this.closed) this.onFailure(cause);
    });
  }

  sample(video, time) {
    if (!this.ready || this.closed || this.busy) return;
    const interval = this.kind === 'face' ? 112 : this.worker ? 42 : 70;
    const elapsed = time - this.lastTime;
    if (elapsed < interval) return;
    // Live MediaStreams may report an unchanged currentTime across frames.
    if (this.lastVideoTime === video.currentTime && elapsed < 150) return;
    this.lastTime = time;
    this.lastVideoTime = video.currentTime;
    const maxEdge = this.kind === 'face' ? 448 : 520;
    const ratio = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.round(video.videoWidth * ratio);
    const height = Math.round(video.videoHeight * ratio);
    if (this.frame.width !== width || this.frame.height !== height) {
      this.frame.width = width;
      this.frame.height = height;
    }

    try {
      this.frameContext.drawImage(video, 0, 0, width, height);
      if (this.worker) {
        // Transfer pixels directly instead of waiting for a GPU-backed bitmap.
        const frame = this.frameContext.getImageData(0, 0, width, height);
        this.busy = true;
        this.timer = setTimeout(() => this.recover(new Error('Frame timed out')), frameTimeout);
        this.worker.postMessage({ type: 'frame', frame, time }, [frame.data.buffer]);
        return;
      }
      const result = this.readLandmarker(this.landmarker, this.frame, time, this.kind);
      this.onResult(result);
    } catch (error) {
      this.recover(error);
    }
  }

  close() {
    this.closed = true;
    this.stopWorker();
    this.landmarker?.close();
    this.landmarker = null;
  }
}
