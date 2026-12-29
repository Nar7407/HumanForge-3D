import {
  DEFAULT_FACE_PROPORTIONS,
  buildOverlayFromMediaPipe,
  createDefaultAnchors,
  extractFaceAnalysisFromMediaPipe,
  type FaceAnalysisResult,
} from '../utils/faceFitMath';
import { generateGlrLandmarkMesh } from '../utils/studioLogic';

const MP_WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MP_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type MediaPipeLandmarker = {
  detect: (image: HTMLImageElement | HTMLCanvasElement) => {
    faceLandmarks?: Array<Array<{ x: number; y: number; z: number }>>;
  };
  close?: () => void;
};

let landmarkerPromise: Promise<MediaPipeLandmarker | null> | null = null;
let origConsoleError: typeof console.error | null = null;
let activeTfliteCalls = 0;

function isBenignTfliteInfo(args: unknown[]): boolean {
  const first = typeof args[0] === 'string' ? args[0] : '';
  return (
    first.startsWith('INFO: Created TensorFlow Lite') ||
    first.startsWith('INFO: ')
  );
}

function runWithTfliteLogFilter<T>(fn: () => T): T {
  if (activeTfliteCalls === 0 && typeof console !== 'undefined') {
    origConsoleError = console.error;
    const saved = origConsoleError;
    console.error = (...args: unknown[]) => {
      if (isBenignTfliteInfo(args)) {
        return;
      }
      saved.apply(console, args);
    };
  }
  activeTfliteCalls++;
  try {
    return fn();
  } finally {
    activeTfliteCalls--;
    if (activeTfliteCalls === 0 && origConsoleError) {
      console.error = origConsoleError;
      origConsoleError = null;
    }
  }
}

async function runAsyncWithTfliteLogFilter<T>(fn: () => Promise<T>): Promise<T> {
  if (activeTfliteCalls === 0 && typeof console !== 'undefined') {
    origConsoleError = console.error;
    const saved = origConsoleError;
    console.error = (...args: unknown[]) => {
      if (isBenignTfliteInfo(args)) {
        return;
      }
      saved.apply(console, args);
    };
  }
  activeTfliteCalls++;
  try {
    return await fn();
  } finally {
    activeTfliteCalls--;
    if (activeTfliteCalls === 0 && origConsoleError) {
      console.error = origConsoleError;
      origConsoleError = null;
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('MediaPipe init timeout')), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function getFaceLandmarker(): Promise<MediaPipeLandmarker | null> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      try {
        const vision = await withTimeout(import('@mediapipe/tasks-vision'), 8000);
        const resolver = await withTimeout(
          vision.FilesetResolver.forVisionTasks(MP_WASM_CDN),
          9000,
        );
        const detector = await runAsyncWithTfliteLogFilter(() =>
          withTimeout(
            vision.FaceLandmarker.createFromOptions(resolver, {
              baseOptions: {
                modelAssetPath: MP_MODEL_URL,
                delegate: 'CPU',
              },
              runningMode: 'IMAGE',
              numFaces: 1,
              outputFaceBlendshapes: false,
              outputFacialTransformationMatrixes: false,
            }),
            12000,
          ),
        );
        return detector as unknown as MediaPipeLandmarker;
      } catch {
        return null;
      }
    })();
  }
  return landmarkerPromise;
}

export function createFallbackFaceAnalysis(): FaceAnalysisResult {
  const glr = generateGlrLandmarkMesh(0.5, 0.495, 1.05);
  return {
    source: 'fallback',
    landmarks: null,
    proportions: { ...DEFAULT_FACE_PROPORTIONS },
    anchors: createDefaultAnchors(),
    overlayPoints: glr.points,
    overlayEdges: glr.edges,
  };
}

/**
 * Runs real MediaPipe FaceLandmarker (468/478 3D landmarks) on an image element.
 * Falls back gracefully if WASM or the model CDN cannot be reached.
 */
export async function detectFaceLandmarks(img: HTMLImageElement): Promise<FaceAnalysisResult> {
  try {
    const detector = await getFaceLandmarker();
    if (!detector) {
      return createFallbackFaceAnalysis();
    }
    const result = runWithTfliteLogFilter(() => detector.detect(img));
    const lms = result.faceLandmarks?.[0];
    if (!lms || lms.length < 468) {
      return createFallbackFaceAnalysis();
    }

    const { proportions, anchors } = extractFaceAnalysisFromMediaPipe(
      lms,
      img.naturalWidth || img.width || 1,
      img.naturalHeight || img.height || 1,
    );
    const overlay = buildOverlayFromMediaPipe(lms);
    return {
      source: 'mediapipe',
      landmarks: lms,
      proportions,
      anchors,
      overlayPoints: overlay.points,
      overlayEdges: overlay.edges,
    };
  } catch {
    return createFallbackFaceAnalysis();
  }
}
