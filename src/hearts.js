import { cover } from './mask.js';

// Eight tints and 48 lighting angles from the original 圣诞树 3D mesh.
// See scripts/render-hearts.mjs. A single atlas avoids an extra WebGL
// context and per-heart video readbacks on mobile.
const atlas = new Image();
atlas.src = new URL('../tree-hearts.webp', import.meta.url).href;
const turns = 48;
const cell = 128;
const tau = Math.PI * 2;
const shape = new Path2D(
  'M0 .49 C-.115 .35 -.51 .105 -.51 -.19 C-.51 -.53 -.14 -.57 0 -.31 C.14 -.57 .51 -.53 .51 -.19 C.51 .105 .115 .35 0 .49Z',
);

// Keep the tree's small lateral rebounds, with an upward drift.
function separate(a, b, w, h, unit) {
  const dx = (b.x - a.x) * w,
    dy = (b.y - a.y) * h;
  const gap = unit * (a.r + b.r) * 0.44;
  if (dx * dx + dy * dy >= gap * gap) return;
  const length = Math.hypot(dx, dy);
  const push = (gap - length) * 0.38;
  const x = length > 0.01 ? dx / length : 1,
    y = length > 0.01 ? dy / length : 0;
  a.x -= (push * x) / w;
  b.x += (push * x) / w;
  a.y -= (push * y) / h;
  b.y += (push * y) / h;
  const kick = (Math.min(push * 3, gap * 0.85) * x) / w;
  a.kick -= kick;
  b.kick += kick;
}

function renderHeart(ctx, heart, phase, size) {
  if (!atlas.naturalWidth) {
    ctx.scale(size, size);
    ctx.fillStyle = heart.type < 6 ? '#e02436' : '#ffb449';
    ctx.fill(shape);
    return;
  }
  const frame = Math.round((phase * turns) / tau) % turns;
  const x = (heart.type + (frame % 2) * 8) * cell;
  const y = Math.floor(frame / 2) * cell;
  const side = size * 1.08;
  ctx.drawImage(atlas, x, y, cell, cell, -side / 2, -side / 2, side, side);
}

export class Hearts {
  particles = [];
  lastSpawn = -Infinity;
  until = 0;
  trails = document.createElement('canvas');
  paint = this.trails.getContext('2d');
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }
  resize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.trails.width = Math.round(w * 0.55);
    this.trails.height = Math.round(h * 0.55);
  }
  clear() {
    this.until = this.fadeUntil = 0;
    this.lastSpawn = -Infinity;
    this.particles = [];
    this.canvas.hidden = true;
    this.paint.clearRect(0, 0, this.trails.width, this.trails.height);
  }
  get active() {
    return this.particles.length > 0 || !this.canvas.hidden;
  }
  burst() {
    this.until = performance.now() + 1650;
  }

  draw(time, held, reduced, source, mirrored, plume) {
    const {
      ctx,
      canvas: { width: w, height: h },
      paint,
      trails,
    } = this;
    const unit = Math.min(w, h);
    const delta = Math.min(0.1, Math.max(0, (time - (this.last ?? time)) / 1000));
    this.last = time;
    const limit = reduced ? 12 : w < h ? 80 : 100;
    if ((held || time < this.until) && time - this.lastSpawn >= (reduced ? 300 : 130)) {
      const count = reduced ? 2 : this.particles.length ? 4 : 12;
      for (let i = 0; i < count && this.particles.length < limit; i++) {
        this.particles.push({
          x: (i + Math.random()) / count,
          y: reduced ? 0.25 + Math.random() * 0.55 : 1.04 + Math.random() * 0.13,
          r: 0.046 + Math.random() ** 1.5 * 0.134,
          speed: 0.23 + Math.random() * 0.18,
          born: time,
          type: Math.floor(Math.random() * 8),
          kick: 0,
          angle: (Math.random() - 0.5) * 0.7,
          phase: Math.random() * tau,
        });
      }
      this.lastSpawn = time;
    }
    if (!this.particles.length && !(time < this.fadeUntil)) {
      if (!this.canvas.hidden) this.clear();
      return;
    }
    this.canvas.hidden = false;
    ctx.clearRect(0, 0, w, h);
    paint.globalCompositeOperation = 'destination-out';
    paint.fillStyle = 'rgba(0,0,0,' + (1 - Math.exp(-delta * 2.8)) + ')';
    paint.fillRect(0, 0, trails.width, trails.height);
    paint.globalCompositeOperation = 'source-over';
    // Only one live video copy is needed for all of the clear trails.
    if (!reduced) {
      for (let i = 0; i < this.particles.length; i++) {
        const a = this.particles[i];
        if (time - a.born < 220) continue;
        for (let j = 0; j < i; j++) separate(a, this.particles[j], w, h, unit);
      }
    }
    // Independent short-lived trail, so a heart never erases handwriting.
    const items = [];
    for (const heart of this.particles) {
      const t = (time - heart.born) / 1000;
      if (
        plume &&
        Math.hypot(((heart.x - plume.origin.x) * w) / unit, ((heart.y - plume.origin.y) * h) / unit) < 0.48
      ) {
        heart.x += (plume.direction.x + (heart.x - plume.origin.x)) * plume.strength * delta * 1.6;
        heart.y += (plume.direction.y - 0.4) * plume.strength * delta;
      }
      const phase = heart.phase + (reduced ? 0 : t * 2.7);
      if (!reduced) {
        const drift = Math.cos(phase) * (0.021 + heart.r * 0.42);
        heart.x += delta * ((drift * unit) / w + heart.kick);
        heart.kick *= Math.exp(-5 * delta);
        heart.y -= delta * heart.speed;
      }
      const x = heart.x * w,
        y = heart.y * h;
      const r = unit * heart.r * Math.min(1, t * 4);
      const rotation = heart.angle + Math.sin(phase * 0.7) * 0.17;
      if (!reduced && (!heart.stamp || time - heart.stamp > 82)) {
        paint.save();
        paint.translate((x * trails.width) / w, (y * trails.height) / h);
        paint.rotate(rotation);
        paint.scale(r * 0.53, r * 0.53);
        paint.fillStyle = '#ffffff70';
        paint.fill(shape);
        paint.restore();
        heart.stamp = time;
        this.fadeUntil = time + 1300;
      }
      items.push({ heart, x, y, r, rotation, phase, t });
    }
    if (time < this.fadeUntil) {
      ctx.globalAlpha = 0.46;
      ctx.drawImage(trails, 0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-in';
      const fit = cover(source.videoWidth || source.width, source.videoHeight || source.height, w, h);
      ctx.save();
      if (mirrored) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(source, fit.x, fit.y, fit.width, fit.height);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const { heart, x, y, r, rotation, phase, t } of items) {
      if (r < 1) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 4, Math.max(0, (reduced ? 1.9 - t : heart.y + 0.04) * 7));
      ctx.translate(x, y);
      ctx.rotate(rotation);
      renderHeart(ctx, heart, phase, r);
      ctx.restore();
    }
    this.particles = this.particles.filter((p) =>
      reduced ? time - p.born < 1900 : p.y > -0.1 && p.x > -0.1 && p.x < 1.1 && time - p.born < 6500,
    );
  }
}
