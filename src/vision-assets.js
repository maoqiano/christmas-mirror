// Keep compiled code and inference data on this origin. Only versioned,
// hash-checked public model files are cached. No camera frames enter storage.
const assets = {
  hand: ['hand_landmarker.task', 7819105, 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'],
  face: ['face_landmarker.task', 3758596, '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'],
  simd: ['simd-0.10.3.wasm', 8689767, '3431f70071f3980bf13e638551e9bb333335223e35542ee768db06501f7a26f2'],
  scalar: ['scalar-0.10.3.wasm', 8554370, '4d54739714db6b3d0fbdd0608c2824c4ccceaaf279aa4ba160f2eab2663b30f2'],
};
const downloads = new Map();
const progress = new Map();
const listeners = new Set();
const cacheName = 'christmas-mirror-vision-v4';

// MediaPipe's SIMD check, without first having to import the entire engine.
function hasSimd() {
  return WebAssembly.validate(new Uint8Array([
    0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11,
  ]));
}

function report(key, loaded, retry = false) {
  progress.set(key, { loaded, retry });
  for (const update of listeners) update();
}

async function verify(key, data) {
  const [, size, digest] = assets[key];
  if (data.byteLength !== size) throw new Error('Incomplete ' + key);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== digest) {
    throw new Error('Invalid ' + key);
  }
  return data;
}

async function download(key, url, retry) {
  const controller = new AbortController();
  let timer;
  // A steady slow connection can keep going. A dead request cannot block
  // initialization for minutes or trigger a second full engine download.
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), 15000);
  };
  reset();
  report(key, 0, retry);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: retry ? 'reload' : 'force-cache',
    });
    if (!response.ok) throw new Error('HTTP ' + response.status + ' loading ' + key);
    if (!response.body) return await verify(key, new Uint8Array(await response.arrayBuffer()));
    const reader = response.body.getReader();
    const data = new Uint8Array(assets[key][1]);
    let loaded = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      reset();
      data.set(value, loaded);
      loaded += value.byteLength;
      report(key, loaded);
    }
    return await verify(key, data.subarray(0, loaded));
  } finally {
    clearTimeout(timer);
  }
}

async function load(key) {
  const [file, size, digest] = assets[key];
  const url = new URL('../vision/' + file, import.meta.url);
  const cacheKey = url.href + '?sha256=' + digest;
  let cache;
  try {
    cache = await caches.open(cacheName);
    const stored = await cache.match(cacheKey);
    if (stored) {
      const data = await verify(key, new Uint8Array(await stored.arrayBuffer()));
      report(key, size);
      return data;
    }
  } catch {
    // Private browsing or an invalid cache entry: use the original resource.
  }
  const data = await download(key, url, false).catch(() => download(key, url, true));
  report(key, size);
  if (cache) cache.put(cacheKey, new Response(data)).catch(() => {});
  return data;
}

function get(key) {
  if (!downloads.has(key)) {
    downloads.set(key, load(key).catch((error) => {
      downloads.delete(key);
      throw error;
    }));
  }
  return downloads.get(key);
}

export async function visionAssets(kind, onProgress) {
  const simd = hasSimd();
  const runtime = simd ? 'simd' : 'scalar';
  let previous = '';
  const update = () => {
    const a = progress.get(runtime);
    const b = progress.get(kind);
    const total = assets[runtime][1] + assets[kind][1];
    const percent = Math.floor(((a?.loaded ?? 0) + (b?.loaded ?? 0)) * 100 / total);
    const status = a?.retry || b?.retry ? 'retry' : 'loading';
    if (previous !== status + percent) onProgress?.(status, percent);
    previous = status + percent;
  };
  if (onProgress) listeners.add(update);
  try {
    update();
    const [wasm, model] = await Promise.all([get(runtime), get(kind)]);
    return { wasm, model, simd };
  } finally {
    listeners.delete(update);
  }
}

if (typeof window !== 'undefined' && window.isSecureContext && !navigator.connection?.saveData) {
  // These downloads are shared with start(). Never request camera access here.
  visionAssets('hand').catch(() => {});
}
