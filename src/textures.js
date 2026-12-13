function seeded(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

const cachedIce = new Map();
export function frostTexture(width, height) {
  const key = Math.round((width / height) * 40);
  if (cachedIce.has(key)) return cachedIce.get(key);
  const canvas = document.createElement('canvas');
  const scale = 1260 / Math.max(width, height);
  const w = (canvas.width = Math.round(width * scale));
  const h = (canvas.height = Math.round(height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const random = seeded(8851);
  const unit = Math.min(w, h);

  function branch(x, y, angle, length, weight, depth) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const bend = (random() - 0.5) * length * 0.25;
    const tipX = x + dx * length - dy * bend;
    const tipY = y + dy * length + dx * bend;
    ctx.lineWidth = weight;
    ctx.strokeStyle = 'white';
    ctx.globalAlpha = ((0.09 + random() * 0.28) * (depth + 2)) / 5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dx * length * 0.52, y + dy * length * 0.52, tipX, tipY);
    ctx.stroke();
    if (depth === 0 || length < 2.8) return;
    for (let i = 1; i <= 8; i++) {
      const t = (i + random() * 0.6) / 9;
      const branchSize = length * (0.2 + random() * 0.36) * (1 - 0.65 * t);
      const split = 0.66 + random() * 0.42;
      for (const direction of [-1, 1]) {
        branch(
          x + (tipX - x) * t,
          y + (tipY - y) * t,
          angle + direction * split,
          branchSize,
          Math.max(0.35, weight * 0.55),
          depth - 1,
        );
      }
    }
  }

  ctx.lineCap = 'round';
  // Larger crystals grow near the frame. Finer branches and grains reach inward.
  for (let i = 0; i < 158; i++) {
    const edge = i % 4;
    const spread = random();
    const offset = unit * (random() * 0.075 - 0.026);
    const x = edge === 0 ? offset : edge === 1 ? w - offset : spread * w;
    const y = edge === 2 ? offset : edge === 3 ? h - offset : spread * h;
    const inward = [0, Math.PI, Math.PI / 2, -Math.PI / 2][edge];
    const tilt = (random() - 0.5) * 1.9;
    const length = unit * (0.035 + 0.32 * random() ** 1.85);
    branch(x, y, inward + tilt, length, 0.5 + random() * 1.32, i % 5 === 0 ? 3 : 2);
  }

  ctx.fillStyle = 'white';
  for (let i = 0; i < 5600; i++) {
    const x = random() * w;
    const y = random() * h;
    const edge = Math.min(x, w - x, y, h - y) / unit;
    if (random() < edge * 2.8) continue;
    ctx.globalAlpha = (0.12 + random() * 0.42) * (1 - edge * 1.2);
    const grain = 0.36 + random() ** 3 * 1.38;
    ctx.fillRect(x, y, grain, grain * 0.75);
  }
  if (cachedIce.size >= 3) cachedIce.delete(cachedIce.keys().next().value);
  cachedIce.set(key, canvas);
  return canvas;
}

export function dropletTexture(width, height) {
  const canvas = document.createElement('canvas');
  const scale = 900 / Math.max(width, height);
  const w = (canvas.width = Math.round(width * scale));
  const h = (canvas.height = Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  const random = seeded(931);
  for (let i = 0; i < 1450; i++) {
    const x = random() * w;
    const y = random() * h;
    const size = 0.42 + random() ** 6 * 3.8;
    const rim = ctx.createRadialGradient(x - size * 0.26, y - size * 0.46, 0, x, y, size);
    rim.addColorStop(0, '#edf3f0a0');
    rim.addColorStop(0.6, '#c0cdce25');
    rim.addColorStop(0.85, '#192f4270');
    rim.addColorStop(1, '#172c4100');
    ctx.fillStyle = rim;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
  }
  return canvas;
}

export function placeholder() {
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 1000, 680);
  gradient.addColorStop(0, '#37627c');
  gradient.addColorStop(0.46, '#152a3f');
  gradient.addColorStop(1, '#503832');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1000, 680);
  const light = ctx.createRadialGradient(630, 317, 8, 630, 317, 210);
  light.addColorStop(0, '#ffe4b6');
  light.addColorStop(0.38, '#dc8e5b85');
  light.addColorStop(1, '#db9f5b00');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 1000, 680);
  return canvas;
}
