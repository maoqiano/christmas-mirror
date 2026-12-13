import { FaceLandmarker, FilesetResolver, HandLandmarker } from '../vision/vision_bundle.mjs?local=1';
import { breathFromFace } from './gestures.js?v=3';

export async function createLandmarker(assets, inWorker, kind) {
  const files = await FilesetResolver.forVisionTasks(assets.wasm, inWorker);
  // Start the model download before the WASM runtime finishes loading.
  const response = await fetch(assets.model);
  if (!response.ok) throw new Error('Could not load ' + kind + ' model (' + response.status + ')');
  const modelAssetBuffer = response.body?.getReader() ?? new Uint8Array(await response.arrayBuffer());
  const common = {
    baseOptions: { modelAssetBuffer, delegate: 'CPU' },
    runningMode: 'VIDEO',
    minTrackingConfidence: 0.5,
  };
  if (kind === 'face') {
    return FaceLandmarker.createFromOptions(files, {
      ...common,
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
  }
  return HandLandmarker.createFromOptions(files, {
    ...common,
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
  });
}

export function readLandmarker(landmarker, frame, time, kind) {
  const result = landmarker.detectForVideo(frame, time);
  if (kind === 'face') return breathFromFace(result, frame.width / frame.height);
  return result.landmarks.map((points, index) => ({
    points,
    side: result.handedness[index]?.[0]?.categoryName ?? String(index),
  }));
}
