export function cover(sourceWidth, sourceHeight, width, height) {
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawnWidth = sourceWidth * scale;
  const drawnHeight = sourceHeight * scale;
  return {
    x: (width - drawnWidth) / 2,
    y: (height - drawnHeight) / 2,
    width: drawnWidth,
    height: drawnHeight,
  };
}

export function mirroredPoint(point, source, target) {
  const fit = cover(source.videoWidth, source.videoHeight, target.clientWidth, target.clientHeight);
  return {
    x: (fit.x + (1 - point.x) * fit.width) / target.clientWidth,
    y: (fit.y + point.y * fit.height) / target.clientHeight,
  };
}

export const lifetimes = { mist: 35000, frost: 45000, rain: 25000 };
const clamp = (n) => Math.min(1, Math.max(0, n));
const smooth = (n) => n * n * (3 - 2 * n);

// Each point in the glass remembers when it was last touched. Writing a
// second word cannot reset the timer on the first one.
export class WipeMask {
  canvas = document.createElement('canvas');
  revision = 0;
  clock = 0;
  held = false;
  active = false;
  mode = 'mist';

  constructor() {
    this.context = this.canvas.getContext('2d');
  }

  resize(width, height) {
    const scale = 600 / Math.max(width, height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const { width: ow, height: oh } = this.canvas;
    if (this.pixels && w === ow && h === oh) return;
    for (const key of ['time', 'power', 'visible', 'depth']) {
      const old = this[key];
      const buffer = (this[key] = new Float32Array(w * h));
      if (!old || !this.active) continue;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          buffer[y * w + x] = old[Math.floor((y * oh) / h) * ow + Math.floor((x * ow) / w)];
        }
    }
    this.front = null;
    this.canvas.width = w;
    this.canvas.height = h;
    this.pixels = this.context.createImageData(w, h);
    this.revision++;
    this.dirty = this.active;
  }

  clear() {
    this.sweep = null;
    for (const key of ['time', 'power', 'visible', 'depth']) this[key].fill(0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.pixels.data.fill(0);
    this.dirty = this.active = false;
    this.revision++;
  }

  setMode(mode) {
    // Preserve partial recovery across material changes.
    const factor = (lifetimes[mode] - 9000) / (lifetimes[this.mode] - 9000);
    for (let i = 0; i < this.time.length; i++) {
      const elapsed = this.clock - this.time[i] - 9000;
      if (elapsed > 0) this.time[i] = this.clock - 9000 - elapsed * factor;
    }
    this.mode = mode;
  }

  // Use one soft radial field for the mirror, the fog on photos, the
  // Canvas fallback and the saved shot. Do not age or reset the artwork.
  sweepGlass(direction, now, reduced = false) {
    // Use the displayed mask as the starting point, including when reversing.
    this.power.set(this.visible);
    this.sweep = { out: direction === 'out', start: now, reduced };
    this.active = this.dirty = true;
    this.lastStep = now;
  }

  advanceSweep(now) {
    const { out, start, reduced } = this.sweep;
    const from = this.power;
    const { width: w, height: h } = this.canvas;
    if (!this.front && !reduced) {
      this.front = new Float32Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const u = ((x + 0.5) / w) * 2 - 1,
            v = ((y + 0.5) / h) * 2 - 1;
          const radius = Math.sqrt((u * u + v * v) * 0.5);
          const ripple =
            Math.sin(13 * u + 5 * v) * 0.014 +
            Math.cos(18 * v - 4 * u) * 0.009 +
            Math.sin(28 * u + 17 * v) * 0.005;
          this.front[y * w + x] = clamp(radius * (1 + ripple));
        }
    }
    const t = clamp((now - start) / (reduced ? 160 : 900));
    const edge = (t * 0.66 + smooth(t) * 0.34) * 1.28;
    for (let i = 0; i < from.length; i++) {
      const distance = reduced ? 0 : out ? this.front[i] : 1 - this.front[i];
      const weight = reduced ? smooth(t) : smooth(clamp((edge - distance) / 0.28));
      const value = out ? from[i] + (1 - from[i]) * weight : from[i] * (1 - weight);
      this.visible[i] = value;
      this.pixels.data[i * 4 + 3] = Math.round(255 * value);
    }
    this.context.putImageData(this.pixels, 0, 0);
    this.lastPaint = now;
    this.revision++;
    if (t < 1) return;
    if (!out) {
      this.clear();
      return;
    }
    this.sweep = null;
    this.power.fill(1);
    this.depth.fill(1);
    this.time.fill(this.clock);
    this.dirty = false;
  }

  advance(now) {
    const elapsed = Math.max(0, now - (this.lastStep ?? now - 16));
    this.lastStep = now;
    if (this.sweep) return this.advanceSweep(now);
    if (!this.held && this.active) this.clock += elapsed;
    if (!this.active || (!this.dirty && (this.held || now - this.lastPaint < 85))) return;
    const duration = lifetimes[this.mode] - 9000;
    const mix = 1 - Math.exp(-Math.min(45, elapsed) / 62);
    const { power, visible, time, pixels } = this;
    let animating = false,
      active = false;
    for (let i = 0; i < power.length; i++) {
      if (!power[i] && !visible[i]) continue;
      // At the edge of an ice stroke, crystals grow back first.
      const speed = this.mode === 'frost' ? 1 + 0.75 * (1 - this.depth[i]) : 1;
      const progress = clamp(((this.clock - time[i] - 9000) / duration) * speed);
      const target = power[i] * (1 - smooth(progress));
      if (progress >= 1) power[i] = 0;
      const diff = target - visible[i];
      if (Math.abs(diff) > 0.006) {
        visible[i] += diff * mix;
        animating = true;
      } else visible[i] = target;
      pixels.data[i * 4 + 3] = Math.round(visible[i] * 255);
      if (power[i] || visible[i]) active = true;
    }
    this.active = active;
    this.dirty = animating;
    this.lastPaint = now;
    this.context.putImageData(pixels, 0, 0);
    this.revision++;
  }

  dab(x, y, r, erase = 0) {
    const { width, height } = this.canvas;
    const maxX = Math.min(width - 1, Math.ceil(x + r));
    const maxY = Math.min(height - 1, Math.ceil(y + r));
    for (let j = Math.max(0, Math.floor(y - r)); j <= maxY; j++) {
      for (let k = Math.max(0, Math.floor(x - r)); k <= maxX; k++) {
        const d2 = ((k - x) ** 2 + (j - y) ** 2) / (r * r);
        if (d2 >= 1) continue;
        const i = j * width + k;
        if (erase) {
          const next = this.power[i] * (1 - erase * (1 - d2));
          this.power[i] = next < 0.002 ? 0 : next;
        } else {
          const opacity = smooth(clamp((1 - d2) * 1.65));
          if (opacity < this.visible[i] * 0.32) continue;
          const wet = this.clock - this.time[i] < 9000 ? this.power[i] : this.visible[i];
          this.depth[i] = Math.max(wet > 0 ? this.depth[i] : 0, 1 - d2);
          this.power[i] = Math.max(wet, opacity);
          this.time[i] = this.clock;
        }
      }
    }
    if (!this.active) this.lastStep = undefined;
    this.active = this.dirty = true;
  }

  stroke(from, to, size = 1) {
    if (this.sweep) {
      // An explicit new stroke takes over at the displayed level.
      this.sweep = null;
      this.power.set(this.visible);
      this.time.fill(this.clock);
      this.depth.fill(1);
    }
    const { width, height } = this.canvas;
    const radius = Math.max(1.15, Math.min(width, height) * 0.025 * size);
    const dx = (to.x - from.x) * width,
      dy = (to.y - from.y) * height;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (radius * 0.35)));
    for (let i = 1; i <= steps; i++) {
      this.dab(from.x * width + (dx * i) / steps, from.y * height + (dy * i) / steps, radius);
    }
  }

  breathe(origin, direction, strength) {
    if (!this.active || this.sweep) return;
    const { width, height } = this.canvas;
    const unit = Math.min(width, height);
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const length = unit * (0.04 + t * 0.56);
      this.dab(
        origin.x * width + direction.x * length,
        origin.y * height + direction.y * length,
        unit * (0.055 + t * 0.13),
        strength * (0.5 - 0.17 * t),
      );
    }
  }
}
export function demoHeart(mask) {
  const { width, height } = mask.canvas;
  const radius = Math.min(width, height) * 0.0154;
  let previous;
  for (let i = 0; i <= 90; i++) {
    const angle = (i * 2 * Math.PI) / 90;
    const horizontal = 16 * Math.sin(angle) ** 3;
    const vertical =
      13 * Math.cos(angle) - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle) - Math.cos(4 * angle);
    const point = {
      x: 0.5 + (horizontal * radius) / width,
      y: 0.49 - (vertical * radius) / height,
    };
    mask.stroke(previous ?? point, point, 0.7 + 0.115 * Math.sin(angle + 0.7) + 0.07 * Math.cos(2 * angle));
    previous = point;
  }
  return { x: 0.5, y: 0.49 + (17 * radius) / height };
}
