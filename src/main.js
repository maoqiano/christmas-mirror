import { demoHeart, mirroredPoint, WipeMask } from './mask.js';
import { CanvasRenderer, GlassRenderer } from './renderer.js';
import { placeholder } from './textures.js';
import { LandmarkTracker } from './tracker.js?v=4.1';
import { pose, PoseGate, palmCenter, PalmSweep, handGap } from './gestures.js?v=3';
import { Hearts } from './hearts.js';
import { Scene } from './scene.js';
import { Photos } from './photos.js';
import { Music } from './music.js';
import { icon } from './icons.js';

const byId = (id) => document.getElementById(id);
const stage = byId('glass');
const video = byId('camera');
const cameraButton = byId('camera-button');
const cameraLabel = byId('camera-label');
const cameraStatus = byId('camera-status');
const handPanel = byId('hand-panel');
const handToggle = byId('hand-toggle');
const handStatus = byId('hand-status');
const sourceLabel = byId('source');
const stageTip = byId('stage-tip');
const samples = [...document.querySelectorAll('[data-mode]')];
const mask = new WipeMask();
const hearts = new Hearts(byId('hearts'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const music = new Music();
let canvas = byId('mirror');
let renderer;
let preview = placeholder();
let material = 'mist';
let cameraState = 'preview';
let stream = null;
let cameraRequest = 0;
let handTracker = null;
let faceTracker = null;
let handMessage = '';
let faceMessage = '';
let frameId = 0;
let activePointer = null;
let pointerPoint = null;
let lowPoint = null;
let moving = false;
const handsBySide = new Map();
const palmSweep = new PalmSweep();
let lastHeart = -Infinity;
let lastPinch = -Infinity;
const lastTrigger = new Map();
let pinchSide;
let breath = null;
let firstBreathTime = null;
let lastBreathTime = 0;
let previousDraw = 0;
let nextShot = 0,
  saving = false;
let toastTimer;
const scene = new Scene(byId('decor'), refresh, notice);
const photos = new Photos(displayPhotos, () => scene.hidePhotos());

function notice(text) {
  const toast = byId('toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 2300);
}
function displayPhotos() {
  stageTip.hidden = true;
  scene.photos(photos);
  if (photos.style === 'fog') notice('用食指或拖动擦开合照');
}
function setRenderer(fallback) {
  if (fallback) {
    const replacement = canvas.cloneNode(false);
    canvas.replaceWith(replacement);
    canvas = replacement;
    renderer = new CanvasRenderer(canvas);
  } else {
    renderer = new GlassRenderer(canvas);
    canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        setRenderer(true);
        resize();
      },
      { once: true },
    );
  }
}

function resize() {
  const { clientWidth, clientHeight } = stage;
  if (!clientWidth || !clientHeight) return;
  const scale = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1400000 / (clientWidth * clientHeight)));
  const width = Math.round(clientWidth * scale);
  const height = Math.round(clientHeight * scale);
  if (renderer.width === width && renderer.height === height) return;
  previousDraw = 0;
  renderer.resize(width, height);
  mask.resize(width, height);
  hearts.resize(width, height);
  scene.resize(width, height);
  endHandStroke();
  pointerPoint = null;
  requestFrame();
}

function requestFrame() {
  if (!frameId && !document.hidden) frameId = requestAnimationFrame(draw);
}

function draw(time) {
  frameId = 0;
  if (nextShot && document.querySelector('dialog[open]')) cancelShot();
  const live = cameraState === 'live' && video.readyState >= 2 && video.videoWidth > 0;
  const source = live ? video : preview;
  const reduced = reducedMotion.matches;
  const held = time - lastHeart < 245;
  const fading = breath ? Math.max(0, 1 - Math.max(0, time - breath.time) / 480) : 0;
  const plume = fading ? { ...breath, strength: breath.strength * fading } : null;
  const interactive =
    activePointer !== null ||
    held ||
    hearts.active ||
    scene.drag ||
    mask.dirty ||
    [...handsBySide.values()].some((s) => s.point) ||
    time < hearts.until;
  const gap = interactive ? 14 : live || scene.animated || material !== 'frost' ? 30 : 65;
  if (!previousDraw || time - previousDraw >= gap || (nextShot && time >= nextShot)) {
    previousDraw = time;
    mask.advance(time);
    renderer.draw(source, live, material, mask, reduced ? 0 : time / 1000, plume);
    hearts.draw(time, held, reduced, source, live, plume);
    scene.draw(time, reduced, mask.canvas, plume);
    // Read the current WebGL framebuffer in this same animation frame.
    if (nextShot) {
      const left = Math.ceil((nextShot - time) / 1000);
      if (left <= 0) takePhoto();
      else if (byId('countdown').textContent !== String(left)) {
        byId('countdown').textContent = left;
        music.bell(79, 0.035, 0, 0.19);
      }
    }
  }
  if (live) {
    for (const [side, state] of handsBySide) {
      if (time - state.last > handGap) {
        if (state.low && !reduced) renderer.water.gather(state.low);
        handsBySide.delete(side);
      }
    }
    if (scene.drag?.air && time - lastPinch > handGap) scene.release();
    if (!document.querySelector('dialog[open]') && !saving) {
      handTracker?.sample(video, time);
      faceTracker?.sample(video, time);
    }
    status(
      fading > 0.62
        ? '雾气正在沿吹气方向漫开。'
        : held
          ? '爱心正在升起。'
          : scene.drag?.air
            ? '松开手指，放下装饰。'
            : [handMessage, faceMessage].filter(Boolean).join(' '),
    );
  }
  if (
    live ||
    !reduced ||
    (mask.active && (!mask.held || mask.dirty)) ||
    hearts.active ||
    held ||
    nextShot ||
    time < hearts.until
  )
    requestFrame();
  else previousDraw = 0;
}
function refresh() {
  previousDraw = 0;
  requestFrame();
}
function selectMaterial(mode) {
  material = mode;
  mask.setMode(mode);
  stage.dataset.material = mode;
  for (const sample of samples) sample.setAttribute('aria-pressed', sample.dataset.mode === mode);
  refresh();
}

function placeStroke(start, end, size, now) {
  const speed =
    ((Math.hypot((end.x - start.x) * stage.clientWidth, (end.y - start.y) * stage.clientHeight) /
      Math.min(stage.clientWidth, stage.clientHeight)) *
      1000) /
    Math.max(8, now - start.time);
  mask.stroke(start, end, size * (0.88 + Math.min(0.26, speed * 0.19)));
  stageTip.hidden = true;
  requestFrame();
}
function pointerLocation(event) {
  const rect = stage.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width,
    y: (event.clientY - rect.top) / rect.height,
    time: event.timeStamp,
  };
}
function endPointer(event) {
  if (event.pointerId !== activePointer) return;
  if (moving) scene.release();
  else if (lowPoint && !reducedMotion.matches) renderer.water.gather(lowPoint);
  lowPoint = null;
  moving = false;
  activePointer = null;
  pointerPoint = null;
}
stage.addEventListener('pointerdown', (event) => {
  if (activePointer !== null || event.button !== 0 || event.target.closest('button')) return;
  activePointer = event.pointerId;
  stage.setPointerCapture(event.pointerId);
  clearVisionGestures();
  pointerPoint = lowPoint = pointerLocation(event);
  moving = scene.begin(pointerPoint);
  stageTip.hidden = true;
  if (!moving)
    placeStroke(pointerPoint, pointerPoint, event.pointerType === 'touch' ? 1.16 : 1, event.timeStamp);
});
stage.addEventListener('pointermove', (event) => {
  if (activePointer !== event.pointerId) return;
  const list = event.getCoalescedEvents?.();
  for (const point of list?.length ? list : [event]) {
    const next = pointerLocation(point);
    if (moving) scene.move(next);
    else placeStroke(pointerPoint ?? next, next, event.pointerType === 'touch' ? 1.16 : 1, next.time);
    if (!lowPoint || next.y > lowPoint.y) lowPoint = next;
    pointerPoint = next;
  }
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  stage.addEventListener(type, endPointer);

function endHandStroke() {
  palmSweep.reset();
  handsBySide.clear();
  if (scene.drag?.air) scene.release();
  lastHeart = lastPinch = -Infinity;
}
function clearVisionGestures() {
  endHandStroke();
  breath = null;
  firstBreathTime = null;
  lastBreathTime = 0;
}
function status(text) {
  if (handStatus.textContent !== text) handStatus.textContent = text;
}
const onGlass = (point) => point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
function allowVision() {
  return (
    cameraState === 'live' &&
    !document.hidden &&
    activePointer === null &&
    !document.querySelector('dialog[open]') &&
    !saving
  );
}

function handleHands(hands) {
  if (!allowVision()) return;
  const now = performance.now(),
    seen = new Set();
  const map = (point) => mirroredPoint(point, video, stage);
  const aspect = video.videoWidth / video.videoHeight;
  const poses = hands.map(({ points }) => pose(points, aspect));
  const palms = hands.filter((_, i) => poses[i] === 'open').map(({ points }) => palmCenter(points));
  if (nextShot) palmSweep.reset();
  else {
    const direction = palmSweep.observe(palms, now, aspect);
    if (direction) {
      breath = null;
      stageTip.hidden = true;
      mask.sweepGlass(direction, now, reducedMotion.matches);
      refresh();
    }
  }
  if (palms.length === 2) {
    // Two palms take priority over the single-hand fist-to-open greeting.
    handsBySide.clear();
    if (scene.drag?.air) scene.release();
    return;
  }
  for (const [i, { points, side: label }] of hands.entries()) {
    const side = seen.has(label) ? label + '2' : label;
    seen.add(side);
    const state = handsBySide.get(side) ?? { gate: new PoseGate() };
    handsBySide.set(side, state);
    const name = poses[i];
    const action = state.gate.observe(name, now);
    const prior = now - state.last < 430 ? state.point : null;
    state.last = now;
    state.point = null;
    if (action !== 'point' && state.low) {
      if (!reducedMotion.matches) renderer.water.gather(state.low);
      state.low = null;
    }
    if (scene.drag?.air && pinchSide === side && name !== 'pinch' && name) scene.release();
    if (!action || nextShot) continue;
    const center = map(points[9]);
    const tip = map(points[8]);
    const pinch = map({ x: (points[4].x + points[8].x) / 2, y: (points[4].y + points[8].y) / 2 });
    if (
      action === 'point' &&
      onGlass(tip) &&
      !scene.drag &&
      now - lastPinch > 170 &&
      now - lastHeart > 210
    ) {
      const d = prior ? Math.hypot(tip.x - prior.x, tip.y - prior.y) : Infinity;
      const k = Math.min(0.95, 0.29 + d * 12);
      const next =
        d < 0.235
          ? { x: prior.x + (tip.x - prior.x) * k, y: prior.y + (tip.y - prior.y) * k, time: now }
          : { ...tip, time: now };
      state.point = next;
      if (!state.low || next.y > state.low.y) state.low = next;
      placeStroke(d < 0.235 ? prior : next, next, 0.94, now);
    } else if (action === 'heart' && onGlass(pinch)) {
      if (now - lastHeart > 450) hearts.burst();
      lastHeart = now;
      stageTip.hidden = true;
    } else if (action === 'pinch' && onGlass(pinch) && now - lastHeart > 280) {
      if (!scene.drag && scene.begin(pinch, true)) pinchSide = side;
      if (scene.drag?.air && pinchSide === side) {
        stageTip.hidden = true;
        lastPinch = now;
        scene.move(pinch);
      }
    } else if (
      onGlass(center) &&
      now - (lastTrigger.get(action) ?? -Infinity) > 900 &&
      ['open', 'peace', 'thumb'].includes(action)
    ) {
      lastTrigger.set(action, now);
      if (action === 'open') holiday(true, center);
      if (action === 'peace') {
        if (photos.next(scene.hasPhotos)) displayPhotos();
        else notice('先在「合照」里选择一张本机照片');
      }
      if (action === 'thumb') countdown();
    }
  }
  // Distinguish missing detections from slow frames. Never link two strokes
  // through an observed hand loss, even on a low frame rate device.
  for (const [side, state] of handsBySide) {
    if (seen.has(side)) continue;
    state.point = null;
    if (now - state.last > 175) {
      if (state.low && !reducedMotion.matches) renderer.water.gather(state.low);
      if (scene.drag?.air && pinchSide === side) scene.release();
      handsBySide.delete(side);
    }
  }
}
function handleBreath(reading) {
  const now = performance.now();
  if (!reading || !allowVision() || nextShot || mask.sweep) return;

  // A turned face can miss a sample between two valid readings.
  if (now - lastBreathTime > 410) firstBreathTime = null;
  lastBreathTime = now;
  firstBreathTime ??= now;
  const origin = mirroredPoint(reading.origin, video, stage);
  if (now - firstBreathTime < 90 || !onGlass(origin)) return;

  const previous = breath && now - breath.time < 285 ? breath.direction : reading.direction;
  const direction = {
    x: 0.48 * previous.x + 0.52 * reading.direction.x,
    y: 0.48 * previous.y + 0.52 * reading.direction.y,
  };
  breath = { origin, direction, strength: reading.strength, time: now };
  mask.breathe(origin, direction, reading.strength);
  stageTip.hidden = true;
  requestFrame();
}

function stopGestures() {
  const oldHand = handTracker;
  const oldFace = faceTracker;
  handTracker = faceTracker = null;
  oldHand?.close();
  oldFace?.close();
  handMessage = faceMessage = '';
  clearVisionGestures();
}

function startGestures() {
  stopGestures();
  handToggle.setAttribute('aria-pressed', 'true');
  function report(message, tip) {
    handMessage = message;
    if (!stageTip.hidden && stageTip.textContent !== tip) stageTip.textContent = tip;
  }
  report('正在准备手势识别，可以先拖动玻璃。', '正在准备手势识别…');
  let faceStarted = false;
  const hands = new LandmarkTracker('hand', (result) => {
    if (handTracker !== hands) return;
    // The first completed inference, not just worker startup, proves that
    // camera frames are reaching the detector. Prioritize it over face data.
    startFace();
    if (result.length) report('已检测到手部', '只伸食指，在玻璃上擦一下');
    else report('手势已就绪，请将整只手放入画面。', '举起手，伸出食指试试看');
    handleHands(result);
  }, handFailed, () => {
    if (handTracker !== hands) return;
    endHandStroke();
    report('正在切换手势识别模式…', '正在恢复手势识别…');
  }, (state, percent) => {
    if (handTracker !== hands) return;
    const label = state === 'retry' ? '正在重试下载' : '正在加载手势识别';
    const text = percent === 100 ? '正在启动手势识别' : label + ' ' + percent + '%';
    report(text + '，可以先拖动玻璃。', text);
  });
  handTracker = hands;

  function startFace() {
    if (faceStarted) return;
    faceStarted = true;
    const face = new LandmarkTracker('face', handleBreath, (error) => {
      if (faceTracker !== face) return;
      console.warn('Face tracking unavailable', error);
      faceTracker = null;
      face.close();
      breath = null;
      faceMessage = '吹气识别暂不可用。';
    });
    faceTracker = face;
    face.start().catch(face.onFailure);
  }

  function handFailed(error) {
    if (handTracker !== hands) return;
    console.warn('Hand tracking unavailable', error);
    stopGestures();
    handToggle.setAttribute('aria-pressed', 'false');
    report('手势识别中断，点击「手势与吹气」重试。', '手势未连接，请重试');
  }

  hands.start().catch(handFailed);
}

function stopTracks(media) {
  for (const track of media?.getTracks() ?? []) track.stop();
}

function updateCamera(state, message = '') {
  cameraState = state;
  cameraStatus.textContent = message;
  cameraLabel.textContent = { preview: '开启摄像头', pending: '取消开启', live: '关闭摄像头' }[state];
  cameraButton.dataset.live = String(state === 'live');
  sourceLabel.dataset.live = String(state === 'live');
  sourceLabel.textContent = state === 'live' ? '实时镜像' : '示例画面';
  handPanel.hidden = state !== 'live';
  stageTip.textContent = state === 'live' ? '伸出食指，在玻璃上擦一下' : '在玻璃上拖动试试';
  refresh();
}

function stopCamera(message = '') {
  cameraRequest++;
  cancelShot();
  hearts.clear();
  stopGestures();
  stopTracks(stream);
  stream = null;
  video.pause();
  video.srcObject = null;
  updateCamera('preview', message);
}

function cameraError(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '请在浏览器设置允许摄像头，也可以先擦拭示例画面。';
    case 'NotFoundError':
      return '没有找到摄像头。你仍然可以擦拭示例画面。';
    case 'NotReadableError':
      return '摄像头当前无法使用。关闭占用摄像头的应用后重试。';
    default:
      return '暂时无法开启摄像头。可以重试，或先体验示例画面。';
  }
}

async function startCamera() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    updateCamera('preview', '摄像头需要 HTTPS 或本机 localhost。当前可先擦拭示例画面。');
    return;
  }

  const request = ++cameraRequest;
  updateCamera('pending', '等待浏览器的摄像头授权。');
  try {
    const media = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 960 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
    });
    if (request !== cameraRequest) {
      stopTracks(media);
      return;
    }
    stream = media;
    for (const track of media.getVideoTracks()) {
      track.addEventListener(
        'ended',
        () => {
          if (stream === media) stopCamera('摄像头已断开。点击开启摄像头可重试。');
        },
        { once: true },
      );
    }
    video.srcObject = media;
    let timeout;
    try {
      await Promise.race([
        video.play(),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Camera playback timed out')), 8000);
        }),
      ]);
    } catch {
      if (request === cameraRequest) stopCamera('摄像头已连接，但画面未能播放。请重新开启摄像头。');
      return;
    } finally {
      clearTimeout(timeout);
    }
    if (request !== cameraRequest) return;
    mask.clear();
    stageTip.hidden = false;
    updateCamera('live');
    startGestures();
  } catch (error) {
    if (request === cameraRequest) stopCamera(cameraError(error));
  }
}

function holiday(on, origin = { x: 0.5, y: 0.63 }) {
  stageTip.hidden = true;
  scene.holiday(on, origin);
  byId('christmas').setAttribute('aria-pressed', on);
  byId('christmas').querySelector('span').textContent = on ? '收起圣诞' : '点亮圣诞';
  if (on) music.play(reducedMotion.matches ? 0 : 2.35);
  else music.stop();
  refresh();
}

function countdown() {
  if (nextShot || saving || document.querySelector('dialog[open]')) return;
  scene.edit(false);
  stageTip.hidden = true;
  byId('toast').hidden = true;
  byId('countdown').textContent = '';
  byId('countdown').hidden = false;
  nextShot = performance.now() + 3000;
  refresh();
}
function cancelShot() {
  byId('countdown').hidden = true;
  nextShot = 0;
}
let saveUrl;
function takePhoto() {
  cancelShot();
  saving = true;
  const output = byId('print');
  output.width = canvas.width;
  output.height = canvas.height;
  const ctx = output.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  if (!hearts.canvas.hidden) ctx.drawImage(hearts.canvas, 0, 0);
  ctx.drawImage(scene.canvas, 0, 0);
  music.shutter();
  if (!reducedMotion.matches) stage.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 250 });
  output.toBlob((blob) => {
    saving = false;
    if (document.querySelector('dialog[open]')) return;
    if (!blob) {
      notice('未能生成照片，请重试');
      return;
    }
    saveUrl = URL.createObjectURL(blob);
    byId('save').href = saveUrl;
    byId('result').showModal();
  }, 'image/png');
}
byId('result').addEventListener('close', () => {
  if (saveUrl) URL.revokeObjectURL(saveUrl);
  byId('save').removeAttribute('href');
  lastTrigger.set('thumb', performance.now());
  clearVisionGestures();
});
byId('capture').onclick = () => {
  music.unlock();
  countdown();
};
byId('retake').onclick = () => {
  byId('result').close();
  countdown();
};
byId('countdown').onclick = cancelShot;

let exitTimer;
function revealExit() {
  const exit = byId('exit');
  if (exit.hidden) return;
  exit.classList.remove('quiet');
  clearTimeout(exitTimer);
  exitTimer = setTimeout(() => exit.classList.add('quiet'), 2200);
}
function immerse(kind) {
  byId('view').close();
  byId('toast').hidden = true;
  scene.edit(false);
  document.body.classList.toggle('immersed', !!kind);
  document.body.classList.toggle('portrait', kind === 'portrait');
  byId('exit').hidden = !kind;
  revealExit();
  resize();
}
byId('immersive').onclick = () => byId('view').showModal();
byId('vertical').onclick = () => immerse('portrait');
byId('full').onclick = () => immerse('full');
byId('exit').onclick = () => immerse(null);
stage.addEventListener('pointermove', revealExit);
stage.addEventListener('pointerdown', revealExit);
window.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return;
  if (event.code === 'Space' && !byId('exit').hidden && !event.repeat) {
    event.preventDefault();
    music.unlock();
    countdown();
    return;
  }
  if (event.key !== 'Escape') return;
  if (nextShot) cancelShot();
  else if (!byId('exit').hidden) immerse(null);
  else if (scene.editing) scene.edit(false);
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', clearVisionGestures);
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
      dialog.close();
  });
}
byId('guide-open').onclick = () => byId('guide').showModal();
byId('sound').onclick = () => {
  music.enabled = !music.enabled;
  if (music.enabled) {
    music.unlock();
    if (scene.festive) music.play();
    else music.bell(88, 0.06);
  } else music.stop();
  byId('sound').setAttribute('aria-pressed', music.enabled);
  byId('sound').title = music.enabled ? '关闭音效' : '打开音效';
  icon(byId('sound').querySelector('i'), music.enabled ? 'volume' : 'mute');
};
byId('hold').onclick = () => {
  mask.held = !mask.held;
  mask.lastStep = performance.now();
  refresh();
  byId('hold').setAttribute('aria-pressed', mask.held);
  notice(mask.held ? '笔迹已保留，吹气仍可让雾回来' : '笔迹将逐渐恢复');
};
byId('heart').onclick = () => {
  stageTip.hidden = true;
  hearts.burst();
  refresh();
};
byId('christmas').onclick = () => {
  music.unlock();
  holiday(!scene.festive);
};
for (const sample of samples) sample.onclick = () => selectMaterial(sample.dataset.mode);
byId('example').onclick = () => {
  mask.clear();
  const low = demoHeart(mask);
  if (!reducedMotion.matches) renderer.water.gather(low);
  stageTip.hidden = true;
  refresh();
};
byId('reset').onclick = () => {
  mask.clear();
  hearts.clear();
  pointerPoint = lowPoint = null;
  clearVisionGestures();
  stageTip.hidden = scene.animated;
  refresh();
};
cameraButton.onclick = () => {
  if (cameraState !== 'preview') stopCamera();
  else {
    music.unlock();
    void startCamera();
  }
};
handToggle.addEventListener('click', () => {
  if (handTracker || faceTracker) {
    stopGestures();
    handToggle.setAttribute('aria-pressed', 'false');
    handMessage = '手势和吹气已暂停，仍可直接拖动玻璃。';
    stageTip.textContent = '在玻璃上拖动试试';
  } else startGestures();
});

document.addEventListener('visibilitychange', () => {
  clearVisionGestures();
  if (document.hidden) {
    cancelShot();
    music.stop();
  } else {
    if (scene.festive) music.play();
    refresh();
  }
});
video.addEventListener('playing', refresh);
reducedMotion.addEventListener('change', refresh);
window.addEventListener('pagehide', () => {
  music.stop();
  stopCamera();
});
new ResizeObserver(resize).observe(stage);
try {
  setRenderer(false);
} catch {
  setRenderer(true);
}
resize();
const room = new Image();
room.addEventListener(
  'load',
  () => {
    preview = room;
    refresh();
  },
  { once: true },
);
room.src = new URL('../winter-room.webp', import.meta.url).href;
