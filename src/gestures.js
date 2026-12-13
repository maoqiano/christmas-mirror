import { isFingerHeart } from './finger-heart.js';

function vector(from, to, aspect) {
  return [(to.x - from.x) * aspect, to.y - from.y, ((to.z ?? 0) - (from.z ?? 0)) * aspect];
}

function distance(from, to, aspect) {
  return Math.hypot(...vector(from, to, aspect));
}

function fingerExtended(points, base, aspect) {
  const length = (a, b) => distance(points[a], points[b], aspect);
  const joints = length(base, base + 1) + length(base + 1, base + 2) + length(base + 2, base + 3);
  return length(base, base + 3) >= 0.85 * joints && length(0, base + 3) > 1.07 * length(0, base + 1);
}

export function isPointing(points, aspect) {
  return (
    distance(points[0], points[9], aspect) >= 0.025 &&
    fingerExtended(points, 5, aspect) &&
    [9, 13, 17].every((base) => !fingerExtended(points, base, aspect))
  );
}

function facing(points, aspect) {
  const across = vector(points[234], points[454], aspect);
  const down = vector(points[10], points[152], aspect);
  const [ax, ay, az] = across;
  const [bx, by, bz] = down;
  const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const length = Math.hypot(...normal);
  if (!length) return { x: 0, y: 0 };
  const sign = normal[2] > 0 ? -1 : 1;
  // X is mirrored after reading the direction of the face plane.
  const direction = { x: (-normal[0] * sign) / length, y: (normal[1] * sign) / length };
  const extent = Math.hypot(direction.x, direction.y);
  const scale = Math.max(0, Math.min(1, (extent - 0.065) * 1.9)) / (extent || 1);
  return { x: direction.x * scale, y: direction.y * scale };
}

export function breathFromFace(result, aspect) {
  const points = result.faceLandmarks[0];
  const shapes = result.faceBlendshapes[0]?.categories;
  if (!points || !shapes) return null;

  const score = (name) => shapes.find((shape) => shape.categoryName === name)?.score ?? 0;
  const round = Math.max(score('mouthPucker'), score('mouthFunnel'));
  const jaw = score('jawOpen');
  const smile = Math.max(score('mouthSmileLeft'), score('mouthSmileRight'));
  const width = distance(points[61], points[291], aspect);
  const aperture = distance(points[13], points[14], aspect) / Math.max(0.001, width);
  const puff = score('cheekPuff');
  const pursed = round >= 0.35 && (aperture > 0.045 || puff > 0.17 || score('mouthPucker') > 0.6);
  if (width < 0.017 || !pursed || jaw > 0.49 || aperture > 0.63 || smile > 0.47) return null;

  return {
    origin: { x: (points[13].x + points[14].x) / 2, y: (points[13].y + points[14].y) / 2 },
    direction: facing(points, aspect),
    strength: Math.min(1, 0.55 + round * 0.4 + puff * 0.12),
  };
}

// Mutually exclusive poses. A pinch is measured at the tips, a finger
// heart requires the two middle segments to cross.
export function pose(points, aspect) {
  const p = (i) => points[i];
  const palm = distance(p(0), p(9), aspect);
  if (palm < 0.035) return '';
  if (isFingerHeart(points, aspect)) return 'heart';
  const [index, middle, ring, little] = [5, 9, 13, 17].map((i) => fingerExtended(points, i, aspect));
  const gap = (i, j) => Math.hypot((p(i).x - p(j).x) * aspect, p(i).y - p(j).y) / palm;
  if (index && middle && ring && little && gap(4, 8) > 0.48) return 'open';
  if (index && middle && !ring && !little && gap(8, 12) > 0.29) return 'peace';
  if (!index && !middle && !ring && !little) {
    if (p(4).y < p(3).y && p(4).y < p(6).y - 0.24 * palm && gap(4, 8) > 0.47 && gap(2, 4) > 0.43)
      return 'thumb';
    if (gap(8, 5) < 0.56 && gap(12, 9) < 0.56) return 'fist';
  }
  if (gap(4, 8) < 0.285) return 'pinch';
  return isPointing(points, aspect) ? 'point' : '';
}

const holds = { fist: 230, open: 100, thumb: 620, peace: 380, pinch: 95, heart: 150, point: 35 };
// Inference can take several animation frames on a busy phone. An actual
// missing hand is handled separately from a slow but continuous observation.
export const handGap = 600;
export class PoseGate {
  name = '';
  armed = -Infinity;
  last = -Infinity;
  observe(name, now) {
    if (now - this.last > handGap) {
      this.name = '';
      this.armed = -Infinity;
    }
    this.last = now;
    if (name !== this.name) {
      this.name = name;
      this.since = now;
      this.fired = false;
    }
    if (!name || now - this.since < holds[name]) return '';
    if (name === 'fist') {
      this.armed = now;
      return '';
    }
    if (name === 'heart' || name === 'pinch' || name === 'point') {
      this.armed = -Infinity;
      return name;
    }
    if (this.fired) return '';
    this.fired = true;
    if (name === 'open' && now - this.armed > 1150) return '';
    this.armed = -Infinity;
    return name;
  }
}

// Average only the wrist and knuckles. Opening the fingers in place must
// not look like the two hands have travelled apart.
export function palmCenter(points) {
  const knuckles = [0, 5, 9, 13, 17];
  const mean = (axis) => knuckles.reduce((sum, i) => sum + points[i][axis], 0) / knuckles.length;
  return { x: mean('x'), y: mean('y'), width: Math.abs(points[5].x - points[17].x) };
}

// Work in camera coordinates so the same gesture still works when a portrait
// glass crops the sides of a landscape camera. Separation is mirror invariant.
export class PalmSweep {
  samples = [];
  reset() {
    this.samples = [];
    this.direction = null;
  }

  observe(palms, now, aspect) {
    const last = this.samples.at(-1);
    if (last && now - last.time > 375) this.reset();
    if (palms.length !== 2) return null;
    const [left, right] = palms[0].x < palms[1].x ? palms : [palms[1], palms[0]];
    if (right.x - left.x < 0.06 || Math.abs(left.y - right.y) > 0.4) {
      this.reset();
      return null;
    }
    const current = { left, right, time: now };
    this.samples.push(current);
    while (now - this.samples[0].time > 800) this.samples.shift();
    if (this.samples.length < 3) return null;

    for (const start of this.samples.slice(0, -2)) {
      if (now - start.time < 70) continue;
      const dl = start.left.x - left.x;
      const dr = right.x - start.right.x;
      if (dl * dr <= 0) continue;
      const direction = dl > 0 ? 'out' : 'in';
      // Latch until a true reversal or a release. A long swipe can span
      // multiple recognition windows, even when the palms have stopped.
      if (direction === this.direction) continue;
      // Both palms have to travel. Reject pans, a lone moving hand,
      // depth changes toward the camera and predominantly vertical waves.
      const reference = (left.width + right.width + start.left.width + start.right.width) / 4;
      const travel = Math.max(0.072, Math.min(0.16, reference * 0.82));
      if (Math.min(Math.abs(dl), Math.abs(dr)) < travel * 0.62 || Math.abs(dl + dr) < travel * 2) continue;
      if (
        Math.abs(left.y - start.left.y) + Math.abs(right.y - start.right.y) >
        Math.abs(dl + dr) * aspect * 1.3
      )
        continue;
      const before = start.left.width + start.right.width;
      const after = left.width + right.width;
      if (Math.min(before, after) < 0.66 * Math.max(before, after)) continue;
      this.samples = [current];
      this.direction = direction;
      return direction;
    }
    return null;
  }
}
