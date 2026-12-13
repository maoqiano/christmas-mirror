import { FaceLandmarker, FilesetResolver, HandLandmarker } from '../vision/vision_bundle.mjs';
import { breathFromFace } from './gestures.js';

export async function createLandmarker(assets, inWorker, kind) {
  const files = await FilesetResolver.forVisionTasks(assets.wasm, inWorker);
  const common = {
    baseOptions: { modelAssetPath: assets.model, delegate: 'CPU' },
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
