const vision = new URL('../vision/', import.meta.url);
const wasm = new URL('wasm/', vision).href.replace(/\/$/, '');

export class LandmarkTracker {
  constructor(kind, onResult, onFailure) {
    this.kind = kind;
    this.assets = { wasm, model: new URL(kind + '_landmarker.task', vision).href };
    this.onResult = onResult;
    this.onFailure = onFailure;
    this.lastTime = -Infinity;
    this.frame = document.createElement('canvas');
    this.frameContext = this.frame.getContext('2d');
  }

  async start() {
    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
      try {
        await this.startWorker();
        return;
      } catch {
        this.worker?.terminate();
        this.worker = null;
        if (this.closed) return;
      }
    }

    const { createLandmarker, readLandmarker } = await import('./landmarker.js');
    if (this.closed) return;
    const landmarker = await createLandmarker(this.assets, false, this.kind);
    if (this.closed) {
      landmarker.close();
      return;
    }
    this.landmarker = landmarker;
    this.readLandmarker = readLandmarker;
    this.ready = true;
  }

  startWorker() {
    return new Promise((resolve, reject) => {
      const worker = this.worker = new Worker(new URL('./landmark-worker.js', import.meta.url), { type: 'module' });
      // Allow a cold download of both models and WASM on mobile networks.
      const timer = setTimeout(() => fail('Worker initialization timed out'), 120000);
      const fail = (message) => {
        clearTimeout(timer);
        this.cancelStart = null;
        if (this.ready) this.onFailure();
        else reject(new Error(message));
      };
      this.cancelStart = () => fail('Worker closed');

      worker.onmessage = ({ data }) => {
        if (this.closed) return;
        if (data.type === 'ready') {
          clearTimeout(timer);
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
      worker.onerror = (event) => {
        event.preventDefault();
        fail(event.message);
      };
      worker.postMessage({ type: 'initialize', assets: this.assets, kind: this.kind });
    });
  }

  sample(video, time) {
    if (!this.ready || this.closed || this.busy || this.lastVideoTime === video.currentTime) return;
    const interval = this.kind === 'face' ? 112 : this.worker ? 42 : 70;
    if (time - this.lastTime < interval) return;

    this.lastTime = time;
    this.lastVideoTime = video.currentTime;
    this.busy = true;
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
        createImageBitmap(this.frame).then((bitmap) => {
          if (this.closed) bitmap.close();
          else this.worker.postMessage({ type: 'frame', bitmap, time }, [bitmap]);
        }).catch(() => {
          if (!this.closed) this.onFailure();
        });
      } else {
        const result = this.readLandmarker(this.landmarker, this.frame, time, this.kind);
        this.busy = false;
        this.onResult(result);
      }
    } catch {
      this.onFailure();
    }
  }

  close() {
    this.closed = true;
    this.cancelStart?.();
    this.worker?.terminate();
    this.landmarker?.close();
    this.worker = null;
    this.landmarker = null;
  }
}
