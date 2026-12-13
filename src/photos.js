const byId = (id) => document.getElementById(id);
const info = {
  fog: '在蒙雾的照片上擦一擦，让回忆慢慢清晰。',
  instant: '像一张拍立得，贴在玻璃上。打开装饰可以调整位置。',
  wall: '用木夹把照片挂在灯串上，最多同时展示六张。',
};

// Decode sequentially and keep just a bounded copy. Original files, EXIF
// and temporary blob URLs do not become part of the scene.
async function decode(file) {
  if (!/^image\/(jpeg|webp|png|avif|heic|heif)$/.test(file.type)) throw Error();
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const photo = document.createElement('canvas');
    photo.width = Math.max(1, Math.round(image.width * scale));
    photo.height = Math.max(1, Math.round(image.height * scale));
    photo.getContext('2d').drawImage(image, 0, 0, photo.width, photo.height);
    return photo;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export class Photos {
  list = [];
  index = 0;
  style = 'fog';
  constructor(display, hide) {
    const list = byId('photolist'),
      input = byId('files'),
      show = byId('show-photo');
    const refresh = () => {
      list.replaceChildren();
      show.disabled = !this.list.length;
      byId('choose').disabled = this.list.length >= 6;
      this.list.forEach((photo, i) => {
        const box = document.createElement('div');
        photo.classList.toggle('chosen', i === this.index && this.style !== 'wall');
        photo.tabIndex = 0;
        photo.setAttribute('aria-label', '选择第 ' + (i + 1) + ' 张');
        photo.onclick = () => {
          this.index = i;
          refresh();
        };
        photo.onkeydown = (e) => {
          if (e.key === 'Enter') photo.click();
        };
        const remove = document.createElement('button');
        remove.textContent = '×';
        remove.setAttribute('aria-label', '移除第 ' + (i + 1) + ' 张');
        remove.onclick = () => {
          this.list.splice(i, 1);
          this.index = 0;
          hide();
          refresh();
        };
        box.append(photo, remove);
        list.append(box);
      });
    };
    byId('choose').onclick = () => input.click();
    input.onchange = async () => {
      const files = [...input.files];
      input.value = '';
      const room = 6 - this.list.length;
      byId('choose').disabled = show.disabled = true;
      byId('file-error').textContent = files.length > room ? '已达到 6 张上限，多出的照片未加入。' : '';
      for (const file of files.slice(0, room)) {
        try {
          this.list.push(await decode(file));
        } catch {
          byId('file-error').textContent = '部分照片无法读取，请试试 JPG、PNG 或 WebP。';
        }
      }
      refresh();
    };
    document.querySelectorAll('[data-style]').forEach((btn) => {
      btn.onclick = () => {
        this.style = btn.dataset.style;
        byId('photo-info').textContent = info[this.style];
        document
          .querySelectorAll('[data-style]')
          .forEach((el) => el.setAttribute('aria-pressed', el === btn));
        refresh();
      };
    });
    byId('photos').onclick = () => {
      refresh();
      byId('album').showModal();
    };
    show.onclick = () => {
      byId('album').close();
      display();
    };
    byId('hide-photo').onclick = () => {
      byId('album').close();
      hide();
    };
  }
  next(visible) {
    if (!this.list.length) return false;
    if (visible) this.index = (this.index + 1) % this.list.length;
    return true;
  }
  get ordered() {
    return [...this.list.slice(this.index), ...this.list.slice(0, this.index)];
  }
}

export function dimensions(item, unit) {
  const ratio = item.photo.width / item.photo.height;
  const w = unit * item.size * Math.min(1, ratio);
  return { w, h: w / ratio };
}

export function drawPhoto(ctx, item, unit) {
  const { w, h } = dimensions(item, unit);
  const pad = unit * item.size * (item.style === 'fog' ? 0.014 : 0.037);
  ctx.save();
  ctx.fillStyle = '#fbf4e4';
  ctx.shadowColor = '#11212a65';
  ctx.shadowBlur = unit * 0.023;
  ctx.shadowOffsetY = unit * 0.011;
  ctx.fillRect(-w / 2 - pad, -h / 2 - pad, w + 2 * pad, h + pad * (item.style === 'fog' ? 2 : 4));
  ctx.restore();
  ctx.drawImage(item.photo, -w / 2, -h / 2, w, h);
  if (item.style === 'wall') {
    ctx.fillStyle = '#804e30';
    ctx.fillRect(-pad * 0.45, -h / 2 - pad * 2.6, pad * 1.35, pad * 3.6);
    ctx.fillStyle = '#e1ac73';
    ctx.fillRect(-pad * 0.57, -h / 2 - pad * 2.8, pad * 1.05, pad * 3.4);
  }
}

// Frost the glass over the photograph only. Sampling the same live mask as
// the mirror makes strokes continue across the frame without a seam.
export class PhotoFog {
  canvas = document.createElement('canvas');
  ctx = this.canvas.getContext('2d');
  small = document.createElement('canvas');
  apply(base, item, unit, mask) {
    const { canvas, ctx, small } = this;
    const { w, h } = dimensions(item, unit);
    const width = Math.max(1, Math.ceil(w)),
      height = Math.max(1, Math.ceil(h));
    if (canvas.width !== width || canvas.height !== height || this.photo !== item.photo) {
      this.photo = item.photo;
      canvas.width = width;
      canvas.height = height;
      small.width = Math.max(4, width / 16);
      small.height = Math.max(4, height / 16);
      small.getContext('2d').drawImage(item.photo, 0, 0, small.width, small.height);
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(small, 0, 0, width, height);
    ctx.fillStyle = '#c1d5db99';
    ctx.fillRect(0, 0, width, height);
    const inverse = base.getTransform().inverse();
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.transform(inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, 0, 0, base.canvas.width, base.canvas.height);
    ctx.restore();
    base.drawImage(canvas, -w / 2, -h / 2, w, h);
  }
}
