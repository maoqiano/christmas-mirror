// Height field of the wet surface. Use cached domes for the lenses and
// a persistent, slowly thinning film for the water left behind.
function dome(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(64, 64);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const dy = (y - 31.5) / 29,
        dx = (x - 31.5) / 29;
      const theta = Math.atan2(dy, dx);
      const boundary = 1 + 0.05 * Math.sin(3 * theta + seed) + 0.025 * Math.cos(5 * theta - seed);
      const d = Math.hypot(dx, dy) / boundary;
      const h = Math.pow(Math.max(0, 1 - d * d), 0.63) * Math.min(1, (1 - d) * 15);
      image.data.set([255, 255, 255, 255 * h], (y * 64 + x) * 4);
    }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const random = Math.random;
const sprites = [0, 1, 2, 3, 4, 5].map(dome);
const createDrop = (x, y, r, v = 0) => ({
  x,
  y,
  r,
  v,
  seed: random() * 100,
  drift: 0,
  hold: 0,
  age: 0,
  sprite: sprites[Math.floor(random() * sprites.length)],
});

export class WaterFilm {
  canvas = document.createElement('canvas');
  context = this.canvas.getContext('2d');
  trails = document.createElement('canvas');
  film = this.trails.getContext('2d');
  drops = [];

  resize(width, height) {
    const scale = Math.min(1, 850 / Math.max(width, height));
    this.w = this.canvas.width = this.trails.width = Math.max(1, Math.round(width * scale));
    this.h = this.canvas.height = this.trails.height = Math.max(1, Math.round(height * scale));
    this.u = Math.min(this.w, this.h);
    this.mode = null;
    this.drops = [];
  }

  start(mode) {
    this.mode = mode;
    this.rain = mode === 'rain';
    this.film.clearRect(0, 0, this.w, this.h);
    this.drops = [];
    this.supply = 0;
    this.density = (this.w * this.h) / (this.u * this.u);
    this.cap = Math.ceil((this.rain ? 330 : 94) * this.density);
    this.release = this.u * (this.rain ? 0.01 : 0.0058);
    for (let i = 0; i < this.cap * 0.72; i++) {
      const mobile = i < this.density * (this.rain ? 15 : 4);
      const r = mobile
        ? this.release * (1.2 + random() * 0.85)
        : this.release * (0.17 + random() ** 2 * 0.88);
      const d = createDrop(random() * this.w, random() * this.h, r, mobile ? this.h * 0.12 : 0);
      d.age = 1;
      this.drops.push(d);
    }
  }

  gather(point) {
    if (!this.mode || this.mode === 'frost') return;
    const d = createDrop(point.x * this.w, point.y * this.h, this.release * 1.1);
    d.hold = 0.38;
    this.drops.push(d);
  }

  draw(mode, time) {
    if (mode === 'frost' || (mode === this.mode && Math.abs(time - this.time) < 0.03)) return false;
    if (mode !== this.mode) this.start(mode);
    const dt = Math.max(0, Math.min(0.065, time - (this.time ?? time)));
    this.time = time;
    const { w, h, rain, release, context: ctx, film, drops } = this;
    const storm = 0.74 + 0.24 * Math.sin(time * 1.8) + 0.2 * Math.cos(time * 0.75);
    this.supply += dt * this.density * (rain ? 42 * storm : 5);
    while (this.supply >= 1) {
      this.supply--;
      if (drops.length >= this.cap) break;
      const falling = random() < (rain ? 0.29 : 0.28);
      const y = falling && (!rain || random() < 0.45) ? -release : random() * h;
      drops.push(
        createDrop(random() * w, y, release * (falling ? 1.1 + random() : 0.23 + random() * 0.66)),
      );
    }

    film.globalCompositeOperation = 'destination-out';
    film.fillStyle = 'rgba(0,0,0,' + (1 - Math.exp(-dt * (rain ? 1.45 : 0.81))) + ')';
    film.fillRect(0, 0, w, h);
    film.globalCompositeOperation = 'source-over';
    film.lineCap = 'round';
    // Bin drops for contact tests. Hysteresis lets a bead stick and grow
    // before gravity overcomes surface tension and frees it again.
    const bins = new Map();
    const cell = release * 6;
    const stride = Math.ceil(w / cell) + 5;
    for (const d of drops) {
      d.age += dt;
      d.hold -= dt;
      d.r += dt * release * (rain ? 0.073 : 0.043);
      if (d.hold <= 0 && (d.r > release || d.v > 0)) {
        const x = d.x,
          y = d.y;
        const speed = (rain ? 0.3 : 0.115) * h * Math.min(2.7, (d.r / release) ** 1.25 - 0.68);
        d.v += (Math.max(0, speed) - d.v) * Math.min(1, dt * 5);
        d.drift += (random() - 0.5) * 0.09 - d.drift * dt * 4;
        d.y += d.v * dt;
        d.x += (d.y - y) * (d.drift + 0.057 * Math.sin((d.y / h) * 21 + d.seed));
        if (d.v > 0.005 * h) {
          for (const k of [1, 0.4]) {
            film.lineWidth = Math.max(0.65, d.r * k * (rain ? 0.85 : 0.56));
            film.strokeStyle = k === 1 ? '#ffffff36' : '#ffffff45';
            film.beginPath();
            film.moveTo(x, y);
            film.lineTo(d.x, d.y);
            film.stroke();
          }
          d.r -= ((d.y - y) / h) * release * (rain ? 0.86 : 0.46);
          if (random() < dt * 2.4 && drops.length < this.cap)
            drops.push(
              createDrop(x + (random() - 0.5) * d.r, y - d.r * 1.6, d.r * (0.09 + 0.15 * random())),
            );
          if (d.r < release * 0.8 || random() < dt * 0.34) {
            d.hold = random() * 0.65;
            d.v = 0;
          }
        }
      }
      if (d.y > h + d.r * 2 || d.x < -d.r * 2 || d.x > w + d.r * 2) {
        d.dead = true;
        continue;
      }
      const key = Math.floor(d.y / cell) * stride + Math.floor(d.x / cell);
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const neighbors = bins.get(key + j * stride + k);
          if (!neighbors) continue;
          for (const b of neighbors) {
            if (b.dead || (d.x - b.x) ** 2 + (d.y - b.y) ** 2 > (d.r + b.r) ** 2 * 0.88) continue;
            const sum = d.r ** 3 + b.r ** 3,
              mix = b.r ** 3 / sum;
            d.x += (b.x - d.x) * mix;
            d.y += (b.y - d.y) * mix;
            d.r = Math.min(release * 2.75, Math.cbrt(sum));
            d.v = Math.max(d.v, b.v);
            d.age = Math.max(d.age, b.age);
            b.dead = true;
          }
        }
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(d);
    }
    this.drops = drops.filter((d) => !d.dead);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.trails, 0, 0);
    for (const d of this.drops) {
      const r = d.r * (0.25 + 0.75 * Math.min(1, d.age * (rain ? 11 : 1.8)));
      const height = r * (0.9 + 0.13 * Math.cos(d.seed) + Math.min(0.78, (d.v / h) * 1.25));
      ctx.globalAlpha = Math.min(1, 0.4 + (d.r / release) * 0.55);
      ctx.drawImage(d.sprite, d.x - r, d.y - height, r * 2, height * 2);
    }
    ctx.globalAlpha = 1;
    return true;
  }
}
