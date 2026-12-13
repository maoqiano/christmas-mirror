import { ready, names, sticker, wire, star, shine } from './ornaments.js';
import { PhotoFog, dimensions, drawPhoto } from './photos.js';

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const byId = (id) => document.getElementById(id);
const flake = () => ({ x: Math.random(), y: Math.random(), z: Math.random(), phase: Math.random() * 6.28 });
const span = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class Scene {
  items = [];
  snow = Array.from({ length: 145 }, flake);
  fog = new PhotoFog();
  festive = false;
  editing = false;
  constructor(canvas, refresh, tip) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.refresh = refresh;
    this.tip = tip;
    this.bindTools();
    ready.then(refresh);
  }
  resize(w, h) {
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    this.unit = Math.min(w, h);
    this.drag = null;
    for (const item of this.items) {
      if (item.style === 'wall' && !item.placed) {
        const count = this.items.filter((i) => i.style === 'wall').length;
        item.size = Math.min(0.34, (0.81 * w) / this.unit / count);
        item.y = 0.17 + (dimensions(item, this.unit).h / h) * 0.5 + 0.06 * Math.sin(Math.PI * item.x);
      }
      if (item.holiday && !item.placed) item.x = w > h ? 0.16 : 0.22;
    }
  }
  get animated() {
    return this.festive || this.items.length > 0;
  }
  get hasPhotos() {
    return this.items.some((i) => i.photo);
  }
  bindTools() {
    const panel = byId('stickers');
    for (const [name, label] of Object.entries(names)) {
      if (name === 'photo') continue;
      const button = document.createElement('button');
      button.dataset.kind = name;
      const thumb = document.createElement('canvas');
      thumb.width = thumb.height = 100;
      const ctx = thumb.getContext('2d');
      ctx.translate(50, 50);
      const draw = () => sticker(ctx, name, 88);
      if (name === 'tree') ready.then(draw);
      else draw();
      button.append(thumb, label);
      button.onclick = () => {
        this.lineTool = name === 'lights';
        if (this.lineTool) {
          this.select(null);
          this.tip('在镜面上拖动，拉出一串灯');
        } else {
          const offset = (this.items.length % 6) * 0.042;
          this.add({
            name,
            x: 0.34 + offset,
            y: 0.46 + offset * 0.5,
            size: name === 'tree' ? 0.42 : 0.16,
            angle: 0,
          });
        }
      };
      panel.append(button);
    }
    byId('diy').onclick = () => this.edit(!this.editing);
    byId('finish').onclick = () => this.edit(false);
    byId('delete').onclick = () => this.remove(this.selected);
    for (const name of ['larger', 'smaller', 'rotate'])
      byId(name).onclick = () => {
        const item = this.selected;
        if (!item) return;
        item.placed = true;
        if (name === 'rotate') item.angle += Math.PI / 12;
        else
          item.size = clamp(
            item.size * (name === 'larger' ? 1.14 : 1 / 1.14),
            0.06,
            item.points ? 2 : 0.92,
          );
        this.refresh();
      };
  }
  edit(on) {
    this.editing = on;
    this.lineTool = false;
    this.drag = null;
    byId('studio').hidden = !on;
    byId('diy').setAttribute('aria-expanded', on);
    this.select(on ? this.items.at(-1) : null);
    this.refresh();
  }
  select(item) {
    this.selected = item;
    if (item) {
      this.lineTool = false;
      byId('stage-tip').hidden = true;
    }
    byId('selection').textContent = item ? names[item.name] : this.lineTool ? '画灯串' : '选择装饰';
    for (const k of ['smaller', 'larger', 'rotate', 'delete']) byId(k).disabled = !item;
    for (const button of byId('stickers').children)
      button.setAttribute('aria-pressed', button.dataset.kind === (this.lineTool ? 'lights' : item?.name));
    this.refresh();
  }
  add(item) {
    if (this.items.length >= 40) {
      this.tip('镜面已满，请先移除一件装饰');
      return false;
    }
    this.items.push(item);
    this.select(item);
    return true;
  }
  remove(item) {
    if (!item) return;
    this.items = this.items.filter((o) => o !== item);
    if (this.drag?.item === item) this.drag = null;
    if (item.holiday) this.holidayTree = null;
    this.select(null);
  }
  hidePhotos() {
    this.items = this.items.filter((i) => !i.photo);
    this.fog = new PhotoFog();
    this.drag = null;
    this.select(null);
  }
  photos(album) {
    const { style, ordered } = album;
    const list = style === 'wall' ? ordered : ordered.slice(0, 1);
    if (this.items.filter((i) => !i.photo).length + list.length > 40) {
      this.tip('请先移除几件装饰');
      return;
    }
    this.hidePhotos();
    list.forEach((photo, i) => {
      const wall = style === 'wall';
      const n = list.length;
      const x = wall ? (i + 0.5) / n : style === 'fog' ? 0.5 : 0.59;
      const size = wall ? Math.min(0.34, (0.83 * this.w) / this.unit / n) : style === 'fog' ? 0.64 : 0.48;
      const item = {
        name: 'photo',
        photo,
        style,
        x,
        size,
        y: 0.48,
        angle: style === 'fog' ? 0 : i % 2 ? -0.09 : 0.08,
        born: performance.now() + i * 115,
      };
      if (wall)
        item.y = 0.17 + (dimensions(item, this.unit).h / this.h) * 0.5 + 0.06 * Math.sin(Math.PI * x);
      this.add(item);
    });
  }
  holiday(on, origin) {
    this.festive = on;
    this.origin = origin;
    this.litAt = performance.now();
    if (this.holidayTree) this.remove(this.holidayTree);
    if (on) {
      const item = {
        name: 'tree',
        holiday: true,
        x: this.w > this.h ? 0.16 : 0.22,
        y: 0.72,
        angle: 0,
        size: 0.54,
      };
      this.holidayTree = item;
      this.items.unshift(item);
    }
    this.refresh();
  }
  local(item, point) {
    const x = (point.x - item.x) * this.w,
      y = (point.y - item.y) * this.h;
    const c = Math.cos(item.angle),
      s = Math.sin(item.angle);
    return { x: c * x + s * y, y: c * y - s * x };
  }
  hit(point, air) {
    return this.items.findLast((item) => {
      const at = this.local(item, point);
      const gap = this.unit * (air ? 0.049 : 0.014);
      if (item.points)
        return item.points.some(
          (p) =>
            Math.hypot(at.x - p.x * this.w * item.size, at.y - p.y * this.h * item.size) <
            gap + this.unit * 0.023,
        );
      const { w, h } = item.photo
        ? dimensions(item, this.unit)
        : { w: item.size * this.unit * (item.name === 'tree' ? 0.66 : 1), h: item.size * this.unit };
      return Math.abs(at.x) < w / 2 + gap && Math.abs(at.y) < h / 2 + gap;
    });
  }
  begin(point, air = false) {
    if (this.drag) return false;
    const hit = this.lineTool ? null : this.hit(point, air);
    if (!air && !this.editing && (!hit || hit.style === 'fog' || hit.holiday)) return false;
    if (!hit && !air && !this.lineTool) {
      this.select(null);
      return true;
    }
    const item = hit ?? {
      name: 'lights',
      x: point.x,
      y: point.y,
      angle: 0,
      size: 1,
      points: [{ x: 0, y: 0 }],
    };
    if (!hit && !this.add(item)) return false;
    this.drag = { item, air, offset: { x: point.x - item.x, y: point.y - item.y }, line: !hit };
    this.select(item);
    return true;
  }
  move(point) {
    if (!this.drag) return;
    const { item, line, offset, air } = this.drag;
    if (line) {
      const p = { x: point.x - item.x, y: point.y - item.y };
      const last = item.points.at(-1);
      if (span(p, last) < 0.006 || item.points.length >= 700) return;
      item.points.push(p);
    } else {
      item.placed = true;
      const weight = air ? 0.53 : 1;
      item.x = clamp(item.x + (point.x - offset.x - item.x) * weight, 0.02, 0.98);
      item.y = clamp(item.y + (point.y - offset.y - item.y) * weight, 0.02, 0.98);
    }
    this.refresh();
  }
  release() {
    if (!this.drag) return;
    const { item, line } = this.drag;
    this.drag = null;
    if (line) {
      if (item.points.every((p) => Math.hypot(p.x, p.y) < 0.046)) {
        this.remove(item);
        return;
      }
      for (const coord of ['x', 'y']) {
        const all = item.points.map((p) => p[coord]);
        const center = (Math.min(...all) + Math.max(...all)) / 2;
        for (const p of item.points) p[coord] -= center;
        item[coord] += center;
      }
    }
    this.refresh();
  }
  snowfall(t, dt, age, plume) {
    const { ctx, w, h, unit } = this;
    ctx.save();
    for (const p of this.snow) {
      if (plume && Math.hypot((p.x - plume.origin.x) * w, (p.y - plume.origin.y) * h) < unit * 0.42) {
        p.x += plume.direction.x * plume.strength * dt * 0.91;
        p.y += (plume.direction.y - 0.17) * plume.strength * dt * 0.91;
      }
      p.y = (p.y + dt * (0.036 + 0.125 * p.z) + 1) % 1;
      p.x = (p.x + dt * 0.035 * Math.sin(t + p.phase) + 1) % 1;
      ctx.globalAlpha = clamp(age - 1.5) * (0.24 + 0.58 * p.z);
      ctx.fillStyle = '#fffefa';
      ctx.beginPath();
      ctx.arc(w * p.x, h * p.y, unit * (0.001 + 0.005 * p.z ** 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  christmas(t, dt, age, plume) {
    const { w, h, unit, ctx, origin } = this;
    const top = Array.from({ length: 85 }, (_, i) => ({
      x: (i * w) / 84,
      y: unit * (0.027 + 0.073 * Math.abs(Math.sin((Math.PI * 2 * i) / 84))),
    }));
    wire(ctx, top, unit * 0.061, t, clamp((age - 0.34) / 1.1));
    for (const side of [0, 1]) {
      const chain = Array.from({ length: 36 }, (_, i) => ({
        x: side * w + (side ? -1 : 1) * unit * (0.021 + 0.009 * Math.sin(i * 0.36)),
        y: (i * h) / 36,
      }));
      wire(ctx, chain, unit * 0.067, t, clamp((age - 0.66) / 1.24));
    }
    const tree = this.holidayTree;
    if (tree && age < 2.3) {
      for (let i = 0; i < 24; i++) {
        const flight = clamp((age - i * 0.022) / 1.6);
        if (!flight || flight >= 1) continue;
        const x = origin.x * w + (tree.x - origin.x) * w * flight + Math.sin(i * 4) * unit * 0.025 * flight;
        const y =
          origin.y * h +
          (tree.y * h - tree.size * unit * 0.43 - origin.y * h) * flight -
          Math.sin(Math.PI * flight) * unit * 0.28;
        const size = i === 0 ? 0.084 : 0.013;
        shine(ctx, x, y, unit * size * 1.6);
        star(ctx, x, y, unit * size);
      }
    }
    this.snowfall(t, dt, age, plume);
  }
  draw(now, reduced, mask, plume) {
    const { ctx, w, h, unit } = this;
    const t = reduced ? 0 : now / 1000;
    const dt = clamp(t - (this.last ?? t), 0, 0.09);
    this.last = t;
    if (!this.animated && this.wasEmpty) return;
    this.wasEmpty = !this.animated;
    ctx.clearRect(0, 0, w, h);
    const age = reduced ? 4 : (now - this.litAt) / 1000;
    if (this.festive) this.christmas(t, dt, age, plume);
    const wall = this.items.filter((i) => i.style === 'wall');
    if (wall.length)
      wire(
        ctx,
        [
          { x: 0, y: h * 0.12 },
          ...wall.map((i) => ({
            x: i.x * w,
            y: i.y * h - dimensions(i, unit).h / 2 - unit * i.size * 0.055,
          })),
          { x: w, y: h * 0.12 },
        ],
        unit * 0.058,
        t,
      );
    for (const item of this.items) {
      ctx.save();
      const arrival = item.born && !reduced ? clamp((now - item.born) / 650) : 1;
      const y = item.y * h - (item.photo && item.style !== 'fog' ? h * (1 - arrival) ** 3 * 0.7 : 0);
      ctx.translate(item.x * w, y);
      ctx.rotate(item.angle);
      ctx.globalAlpha = item.holiday ? clamp((age - 0.78) * 1.38) : arrival;
      if (item.points) {
        wire(
          ctx,
          item.points.map((p) => ({ x: p.x * w * item.size, y: p.y * h * item.size })),
          unit * 0.053 * item.size,
          t,
        );
      } else if (item.photo) {
        drawPhoto(ctx, item, unit);
        if (item.style === 'fog') this.fog.apply(ctx, item, unit, mask);
      } else sticker(ctx, item.name, unit * item.size, t, !item.holiday || age > 1.58);
      ctx.restore();
    }
  }
}
