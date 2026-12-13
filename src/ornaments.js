const tree = new Image();
tree.src = new URL('../fir.png', import.meta.url).href;
export const names = {
  star: '星星',
  tree: '圣诞树',
  bow: '蝴蝶结',
  bell: '铃铛',
  gift: '礼物',
  snow: '雪花',
  bauble: '彩球',
  lights: '灯串',
  photo: '合照',
};
export const ready = tree.decode().catch(() => {});

const flare = document.createElement('canvas');
flare.width = flare.height = 128;
const brush = flare.getContext('2d');
const glow = brush.createRadialGradient(64, 64, 1, 64, 64, 64);
for (const [n, color] of [
  [0, '#fffde6'],
  [0.07, '#fffdb3'],
  [0.15, '#ffd46ce5'],
  [0.3, '#ffad3295'],
  [0.62, '#ff95262a'],
  [1, '#f9962800'],
])
  glow.addColorStop(n, color);
brush.fillStyle = glow;
brush.fillRect(0, 0, 128, 128);

export function shine(ctx, x, y, r) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(flare, x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

function path(ctx, d, color) {
  ctx.fillStyle = color;
  ctx.fill(new Path2D(d));
}
function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function metallic(ctx, red = false) {
  const g = ctx.createLinearGradient(-44, -30, 40, 25);
  const stops = red
    ? ['#591424', '#ee5363', '#8e0922', '#c41935', '#48041a']
    : ['#965512', '#fff5c1', '#dfa34d', '#ffdf8a', '#954d1d'];
  stops.forEach((c, i) => g.addColorStop(i / 4, c));
  return g;
}

export function star(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  const colors = ['#fff6c7', '#d48223', '#ffdf80', '#bb6413', '#fff6ac'];
  for (let i = 0; i < 5; i++) {
    ctx.rotate((2 * Math.PI) / 5);
    path(ctx, 'M0 0 0 -.52 .114 -.16Z', colors[i]);
    path(ctx, 'M0 0 0 -.52 -.114 -.16Z', colors[(i + 2) % 5]);
  }
  ctx.restore();
}

export function wire(ctx, points, spacing, time, progress = 1) {
  if (points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.lineWidth = Math.max(1, spacing * 0.043);
  ctx.strokeStyle = '#372512c9';
  ctx.stroke();
  const lamps = [];
  let toNext = spacing * 0.35;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!len) continue;
    while (toNext < len) {
      lamps.push([a.x + ((b.x - a.x) * toNext) / len, a.y + ((b.y - a.y) * toNext) / len]);
      toNext += spacing;
    }
    toNext -= len;
  }
  lamps.forEach(([x, y], i) => {
    const lit = i / lamps.length < progress;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.27 * Math.sin(i * 13.1));
    ctx.fillStyle = '#47301d';
    ctx.fillRect(-spacing * 0.048, -1, spacing * 0.096, spacing * 0.14);
    ctx.translate(0, spacing * 0.166);
    if (lit) shine(ctx, 0, 0, spacing * (0.66 + 0.12 * Math.sin(time * 2.2 + i * 1.45)));
    ctx.beginPath();
    ctx.ellipse(0, 0, spacing * 0.058, spacing * 0.1, 0, 0, Math.PI * 2);
    ctx.fillStyle = lit ? '#fffde4' : '#dabb8659';
    ctx.fill();
    ctx.restore();
  });
  ctx.restore();
}

export function sticker(ctx, name, size, time = 0, lit = true) {
  ctx.save();
  ctx.scale(size / 100, size / 100);
  const gold = metallic(ctx),
    velvet = metallic(ctx, true);
  if (name === 'tree') {
    if (tree.naturalWidth) ctx.drawImage(tree, -34, -46, 68, 102);
    if (lit) {
      for (let i = 0; i < 23; i++) {
        const v = i / 23;
        const x = Math.sin(i * 2.397) * (4 + 22 * v),
          y = -33 + v * 70;
        shine(ctx, x, y, 3.1 + Math.sin(i * 7 + time * 2) * 1.55);
      }
      shine(ctx, 0, -43, 17);
      star(ctx, 0, -43, 13);
    }
  } else if (name === 'star') {
    shine(ctx, 0, 0, 68);
    star(ctx, 0, 0, 90);
  } else if (name === 'snow') {
    ctx.strokeStyle = '#e7faff';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.stroke(new Path2D('M0 0V-45 M-13-39 0-25 13-39 M-9-24 0-15 9-24'));
    }
    circle(ctx, 0, 0, 6, '#fff');
  } else if (name === 'bell') {
    ctx.rotate(0.26);
    circle(ctx, 0, -35, 10, gold);
    circle(ctx, 0, -35, 5, '#915126');
    circle(ctx, 0, 32, 10, gold);
    path(ctx, 'M-37 29C-14 13-39-28 0-31C39-28 14 13 37 29Q0 37-37 29', gold);
    path(ctx, 'M-30 18Q0 25 30 18L32 24Q0 30-32 24Z', velvet);
  } else if (name === 'bauble') {
    const g = ctx.createRadialGradient(-14, -13, 0, 0, 6, 37);
    ['#fffcdc', '#ff9780', '#ca2835', '#a1041c', '#490019'].forEach((c, i) =>
      g.addColorStop([0, 0.12, 0.3, 0.8, 1][i], c),
    );
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -39, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = gold;
    ctx.fillRect(-10, -36, 20, 10);
    circle(ctx, 0, 6, 37, g);
    for (let i = -2; i <= 2; i++) star(ctx, i * 14, 12 - 0.013 * (i * 14) ** 2, 11);
  } else if (name === 'gift') {
    ctx.fillStyle = velvet;
    ctx.fillRect(-34, -15, 68, 55);
    ctx.fillStyle = gold;
    ctx.fillRect(-7, -16, 14, 56);
    ctx.fillRect(-38, -19, 76, 12);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 6;
    ctx.stroke(new Path2D('M0-19C-45-25-19-60 0-19C45-25 19-60 0-19'));
  } else if (name === 'bow') {
    ctx.rotate(-0.16);
    for (let i = 0; i < 2; i++) {
      ctx.scale(-1, 1);
      path(ctx, 'M0 0Q7 35 30 44L28 28 41 27Q19 19 10-5Z', velvet);
      path(ctx, 'M0-2Q53-54 43-6Q40 20 0-2Z', velvet);
      path(ctx, 'M4-3Q52-14 36 6Z', '#600c22');
    }
    circle(ctx, 0, -3, 11, velvet);
  } else if (name === 'lights') {
    wire(
      ctx,
      [
        { x: -49, y: -17 },
        { x: 0, y: 7 },
        { x: 49, y: -17 },
      ],
      25,
      time,
    );
  }
  ctx.restore();
}
