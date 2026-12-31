import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  Grid3x3,
  RotateCcw,
  RefreshCw,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Paintbrush,
} from 'lucide-react';
import type {
  BrushMode,
  ExpressionState,
  GenerationSettings,
  GnmAnchors,
  GroomingConfig,
  HairZoneId,
  LightingPreset,
  LoadedGlbInfo,
  LoadedHairGlbInfo,
  PhotoSlots,
  ViewMode,
  ViewportStats,
} from '../types/studio';
import {
  DEFAULT_FACE_PROPORTIONS,
  type FaceAnalysisResult,
  type FaceFeatureAnchors,
  type FaceProportions,
} from '../utils/faceFitMath';
import { type Box3Transform, transformGnmAnchors } from '../utils/gnmAnchors';
import {
  applyChromaKeyMaskToRgba,
  chromaMaskLinearVertexColor,
} from '../utils/chromaMask';
import { formatPolyCount } from '../utils/studioLogic';
import { loadImageElement } from '../utils/sampleColor';
import { exportObjectToGlb } from '../three/exportGlb';
import { createFallbackFaceAnalysis, detectFaceLandmarks } from '../three/faceLandmarker';
import {
  HEAD_CENTER,
  buildCrewneckShouldersGeometry,
  buildEarGeometry,
  buildNeckBustGeometry,
  buildSculptedHeadGeometry,
  createIrisTexture,
  getFittedEyePositions,
} from '../three/headGeometry';
import {
  applyBrushDeformToHairGroup,
  buildHairZoneObject,
  disposeHairGroup,
  disposeSharedHairTextures,
} from '../three/hairGenerator';
import {
  buildProjectedHeadPbrMaps,
  createBaseSkinTexture,
  createChromaKeyMaskTexture,
  createContactShadowTexture,
  createFabricBumpTexture,
  createSkinNormalTexture,
} from '../three/textures';
import { buildStudioEnvironmentScene, disposeEnvironmentScene } from '../three/studioEnv';

export interface Viewport3DHandle {
  exportGlb: (scope: 'head' | 'hair' | 'combined', filename: string) => Promise<number>;
  exportChromaBustGlb: (filename: string) => Promise<number>;
  captureThumbnail: () => string;
  resetCamera: () => void;
  rebuildHair: () => void;
}

interface Viewport3DProps {
  photos: PhotoSlots;
  generationVersion: number;
  generationSettings: GenerationSettings;
  grooming: GroomingConfig;
  expressions: ExpressionState;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  lightingPreset: LightingPreset;
  onLightingPresetChange: (preset: LightingPreset) => void;
  autoRotate: boolean;
  onAutoRotateChange: (next: boolean) => void;
  showGrid: boolean;
  onShowGridChange: (next: boolean) => void;
  brushMode: BrushMode;
  brushRadius: number;
  customGlb: LoadedGlbInfo | null;
  customHairGlb?: LoadedHairGlbInfo | null;
  onExpressionsChange: (next: ExpressionState) => void;
  onStatsChange?: (stats: ViewportStats) => void;
  onSampledHairColor?: (hex: string) => void;
  onFaceAnalysis?: (result: FaceAnalysisResult) => void;
  onError?: (msg: string) => void;
}

const HAIR_ZONES: HairZoneId[] = ['headHair', 'eyebrows', 'beard', 'mustache', 'stubble'];

const VIEW_MODES: Array<{ id: ViewMode; label: string }> = [
  { id: 'textured', label: 'Textured PBR' },
  { id: 'clay', label: 'Clay Sculpt' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'chroma', label: 'Chroma Mask' },
  { id: 'hairOnly', label: 'Hair Only' },
];

const LIGHTING_PRESETS: Array<{ id: LightingPreset; label: string }> = [
  { id: 'studio', label: 'Softbox' },
  { id: 'rim', label: 'Rim Light' },
  { id: 'daylight', label: 'Daylight' },
  { id: 'turntable', label: 'Dark Studio' },
];

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const GLB_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'specularMap',
  'lightMap',
] as const;

function disposeObjectTreeResources(
  root: THREE.Object3D,
  sharedMaterials: Set<THREE.Material>,
) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  const collectMaterial = (mat: THREE.Material | THREE.Material[] | undefined) => {
    if (!mat) return;
    const list = Array.isArray(mat) ? mat : [mat];
    for (const m of list) {
      if (sharedMaterials.has(m)) continue;
      materials.add(m);
      const record = m as unknown as Record<string, unknown>;
      for (const key of GLB_TEXTURE_KEYS) {
        const tex = record[key];
        if (tex instanceof THREE.Texture) {
          textures.add(tex);
        }
      }
    }
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    collectMaterial(mesh.material);
    collectMaterial(mesh.userData?.originalMaterial as THREE.Material | THREE.Material[] | undefined);
    if (mesh.userData?.originalMaterial) {
      delete mesh.userData.originalMaterial;
    }
  });

  textures.forEach((tex) => tex.dispose());
  materials.forEach((mat) => mat.dispose());
  geometries.forEach((geo) => geo.dispose());
}

function disposeCustomGlbGroup(
  group: THREE.Group,
  sharedMaterials: Set<THREE.Material>,
) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObjectTreeResources(child, sharedMaterials);
  }
}

/**
 * Ensures loaded GNM .glb meshes preserve vertex colors (COLOR_0) with white base tint
 * and preserve embedded baseColorTexture maps in Textured PBR mode.
 */
function normalizeGlbOriginalMaterial(mesh: THREE.Mesh) {
  const hasVertexColors = Boolean(mesh.geometry?.getAttribute('color'));
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

  for (const mat of mats) {
    if (!mat) continue;
    const std = mat as THREE.MeshStandardMaterial;
    if (std.map) {
      std.map.colorSpace = THREE.SRGBColorSpace;
      std.map.needsUpdate = true;
    }
    if (hasVertexColors) {
      mat.vertexColors = true;
      if ('color' in mat && std.color instanceof THREE.Color) {
        std.color.setHex(0xffffff);
      }
      if ('roughness' in std && !std.roughnessMap) {
        std.roughness = 0.55;
      }
      if ('metalness' in std) {
        std.metalness = 0.02;
      }
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        mat.sheen = 0.22;
        mat.sheenRoughness = 0.68;
        mat.sheenColor.set('#f4d2c2');
      }
      mat.needsUpdate = true;
    }
  }
}

/**
 * Builds a temporary chroma-key (#00FF00) clone of the active head mesh where
 * skin/neck regions are masked to green while hair, brows, beard, and eyes remain intact.
 */
function buildChromaKeyMaskedExportGroup(
  sourceRoot: THREE.Object3D,
): { group: THREE.Group; cleanup: () => void } {
  const clone = sourceRoot.clone(true);
  const tempDisposables: Array<{ dispose: () => void }> = [];

  clone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const geoClone = mesh.geometry.clone();
    tempDisposables.push(geoClone);
    mesh.geometry = geoClone;

    const origMat = mesh.userData?.originalMaterial as THREE.Material | THREE.Material[] | undefined;
    const activeMat = (Array.isArray(origMat) ? origMat[0] : origMat) ??
      (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material);
    const std = activeMat as THREE.MeshStandardMaterial | undefined;

    const colorAttr = geoClone.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (colorAttr) {
      for (let i = 0; i < colorAttr.count; i++) {
        const [mr, mg, mb] = chromaMaskLinearVertexColor(
          colorAttr.getX(i),
          colorAttr.getY(i),
          colorAttr.getZ(i),
        );
        colorAttr.setXYZ(i, mr, mg, mb);
      }
      colorAttr.needsUpdate = true;
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0,
      });
      tempDisposables.push(mat);
      mesh.material = mat;
      return;
    }

    if (std?.map?.image) {
      const img = std.map.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap;
      const w = Math.min(512, Number((img as { width?: number }).width) || 256);
      const h = Math.min(512, Number((img as { height?: number }).height) || 256);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        try {
          ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const masked = applyChromaKeyMaskToRgba(imageData.data);
          ctx.putImageData(new ImageData(new Uint8ClampedArray(masked), w, h), 0, 0);
          const maskedTex = new THREE.CanvasTexture(canvas);
          maskedTex.colorSpace = THREE.SRGBColorSpace;
          maskedTex.flipY = std.map.flipY;
          maskedTex.needsUpdate = true;
          tempDisposables.push(maskedTex);
          const mat = new THREE.MeshStandardMaterial({
            map: maskedTex,
            roughness: 0.78,
            metalness: 0,
          });
          tempDisposables.push(mat);
          mesh.material = mat;
          return;
        } catch {
          // Cross-origin image tainted canvas — fall back to solid chroma-key green
        }
      }
    }

    // Fallback for solid skin/neck meshes (keep dark hair/eyes/collar intact)
    const isCollar = mesh.name.toLowerCase().includes('collar') || mesh.name.toLowerCase().includes('shoulder');
    const isEye = mesh.name.toLowerCase().includes('eye');
    if (isCollar || isEye) return;

    const chromaMat = new THREE.MeshStandardMaterial({
      color: 0x00ff00,
      roughness: 0.78,
      metalness: 0,
    });
    tempDisposables.push(chromaMat);
    mesh.material = chromaMat;
  });

  const exportRoot = new THREE.Group();
  exportRoot.name = 'HumanForge_ChromaKey_Bust';
  exportRoot.add(clone);

  return {
    group: exportRoot,
    cleanup: () => {
      for (const d of tempDisposables) d.dispose();
    },
  };
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    photos,
    generationVersion,
    generationSettings,
    grooming,
    expressions,
    viewMode,
    onViewModeChange,
    lightingPreset,
    onLightingPresetChange,
    autoRotate,
    onAutoRotateChange,
    showGrid,
    onShowGridChange,
    brushMode,
    brushRadius,
    customGlb,
    customHairGlb,
    onExpressionsChange,
    onStatsChange,
    onSampledHairColor,
    onFaceAnalysis,
    onError,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [expressionsOpen, setExpressionsOpen] = useState(false);
  const [hudStats, setHudStats] = useState<ViewportStats>({
    fps: 0,
    triangles: 0,
    vertices: 0,
    drawCalls: 0,
  });

  // Mutable refs so the WebGL lifecycle stays mounted once without tearing down
  const propsRef = useRef({
    hasFrontPhoto: Boolean(photos.front),
    grooming,
    expressions,
    viewMode,
    lightingPreset,
    autoRotate,
    showGrid,
    brushMode,
    brushRadius,
    onStatsChange,
    onSampledHairColor,
    onFaceAnalysis,
    onError,
  });
  propsRef.current = {
    hasFrontPhoto: Boolean(photos.front),
    grooming,
    expressions,
    viewMode,
    lightingPreset,
    autoRotate,
    showGrid,
    brushMode,
    brushRadius,
    onStatsChange,
    onSampledHairColor,
    onFaceAnalysis,
    onError,
  };

  const sceneApiRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    pmremGenerator: THREE.PMREMGenerator;
    envTarget: THREE.WebGLRenderTarget | null;
    characterRoot: THREE.Group;
    headGroup: THREE.Group;
    customGlbGroup: THREE.Group;
    proceduralBustGroup: THREE.Group;
    headMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    neckMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    leftEar: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    rightEar: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    collarMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    eyeMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
    eyeMaterial: THREE.MeshPhysicalMaterial;
    hairGroup: THREE.Group;
    gridHelper: THREE.GridHelper;
    plinthGroup: THREE.Group;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    skinMaterial: THREE.MeshPhysicalMaterial;
    neckMaterial: THREE.MeshPhysicalMaterial;
    collarMaterial: THREE.MeshStandardMaterial;
    clayMaterial: THREE.MeshStandardMaterial;
    wireframeMaterial: THREE.MeshBasicMaterial;
    chromaMaterial: THREE.MeshStandardMaterial;
    projectedTexture: THREE.Texture | null;
    projectedNormalMap: THREE.Texture | null;
    projectedRoughnessMap: THREE.Texture | null;
    currentIrisTexture: THREE.Texture;
    defaultSkinTexture: THREE.Texture;
    defaultSkinNormalMap: THREE.Texture;
    chromaTexture: THREE.Texture;
    currentProportions: FaceProportions;
    currentAnchors: FaceFeatureAnchors | null;
    currentGnmAnchors: GnmAnchors | null;
    activeGlbTransform: Box3Transform | null;
    importedHairGroup: THREE.Group;
    hasImportedHair: boolean;
    brushRing: THREE.Mesh;
    requestRender: () => void;
    applyViewMode: () => void;
    applyLighting: () => void;
    applyExpressions: () => void;
    rebuildHair: () => void;
    resetCamera: () => void;
    computeStats: () => ViewportStats;
  } | null>(null);

  useImperativeHandle(ref, () => ({
    async exportGlb(scope, filename) {
      const api = sceneApiRef.current;
      if (!api) throw new Error('3D viewport is not initialized yet.');
      const target =
        scope === 'head'
          ? api.headGroup
          : scope === 'hair'
            ? api.hairGroup
            : api.characterRoot;
      return exportObjectToGlb(target, filename);
    },
    async exportChromaBustGlb(filename) {
      const api = sceneApiRef.current;
      if (!api) throw new Error('3D viewport is not initialized yet.');
      const source = api.customGlbGroup.visible ? api.customGlbGroup : api.proceduralBustGroup;
      const { group, cleanup } = buildChromaKeyMaskedExportGroup(source);
      try {
        return await exportObjectToGlb(group, filename);
      } finally {
        cleanup();
      }
    },
    captureThumbnail() {
      const api = sceneApiRef.current;
      if (!api) return '';
      api.renderer.render(api.scene, api.camera);
      try {
        // Downscale thumbnail so localStorage stays lean
        const src = api.renderer.domElement;
        const out = document.createElement('canvas');
        out.width = 240;
        out.height = 180;
        const ctx = out.getContext('2d');
        if (!ctx) return '';
        const srcAspect = src.width / Math.max(1, src.height);
        const dstAspect = out.width / out.height;
        let sx = 0;
        let sy = 0;
        let sw = src.width;
        let sh = src.height;
        if (srcAspect > dstAspect) {
          sw = src.height * dstAspect;
          sx = (src.width - sw) / 2;
        } else {
          sh = src.width / dstAspect;
          sy = (src.height - sh) / 2;
        }
        ctx.drawImage(src, sx, sy, sw, sh, 0, 0, out.width, out.height);
        return out.toDataURL('image/jpeg', 0.72);
      } catch {
        return '';
      }
    },
    resetCamera() {
      sceneApiRef.current?.resetCamera();
    },
    rebuildHair() {
      sceneApiRef.current?.rebuildHair();
    },
  }));

  // Mount Three.js scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(300, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0f15');
    scene.fog = new THREE.Fog('#0c0f15', 8.5, 22);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const initialEnvScene = buildStudioEnvironmentScene(propsRef.current.lightingPreset);
    let envTarget: THREE.WebGLRenderTarget | null = pmremGenerator.fromScene(initialEnvScene, 0.035);
    disposeEnvironmentScene(initialEnvScene);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.65;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 45);
    camera.position.set(0.32, 1.50, 5.45);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.22, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.95;
    controls.maxDistance = 9.5;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.autoRotate = propsRef.current.autoRotate;
    controls.autoRotateSpeed = 1.6;
    controls.update();

    // Balanced 3-Point studio lighting rig (calibrated against RoomEnvironment IBL)
    const hemiLight = new THREE.HemisphereLight('#c4d7f5', '#2a211d', 0.38);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff0dc', 1.25);
    keyLight.position.set(3.2, 4.1, 3.8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -2.2;
    keyLight.shadow.camera.right = 2.2;
    keyLight.shadow.camera.top = 3.0;
    keyLight.shadow.camera.bottom = -1.0;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#9cc5f2', 0.45);
    fillLight.position.set(-3.4, 2.0, 2.4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#67e8f9', 0.95);
    rimLight.position.set(-1.6, 3.2, -3.6);
    scene.add(rimLight);

    // Subtle studio floor grid & machined plinth turntable
    const gridHelper = new THREE.GridHelper(10, 20, '#2a3345', '#171c26');
    gridHelper.position.y = 0;
    gridHelper.visible = propsRef.current.showGrid;
    scene.add(gridHelper);

    const plinthGroup = new THREE.Group();
    const plinthBaseGeo = new THREE.CylinderGeometry(1.18, 1.24, 0.055, 48);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#141821',
      roughness: 0.42,
      metalness: 0.55,
    });
    const plinthBase = new THREE.Mesh(plinthBaseGeo, plinthMat);
    plinthBase.position.y = 0.0275;
    plinthBase.receiveShadow = true;
    plinthGroup.add(plinthBase);

    const plinthRingGeo = new THREE.TorusGeometry(1.18, 0.009, 10, 64);
    const plinthRingMat = new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      roughness: 0.28,
      metalness: 0.72,
      emissive: '#0891b2',
      emissiveIntensity: 0.45,
    });
    const plinthRing = new THREE.Mesh(plinthRingGeo, plinthRingMat);
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = 0.055;
    plinthGroup.add(plinthRing);

    const shadowTex = createContactShadowTexture();
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 40),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.7,
      }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.004;
    plinthGroup.add(shadowDisc);
    scene.add(plinthGroup);

    // Character root hierarchy (for combined .glb export)
    const characterRoot = new THREE.Group();
    characterRoot.name = 'HumanForge_Character';
    scene.add(characterRoot);

    const headGroup = new THREE.Group();
    headGroup.name = 'GNM_Head_Assembly';
    characterRoot.add(headGroup);

    const proceduralBustGroup = new THREE.Group();
    proceduralBustGroup.name = 'GNM_Parametric_Bust';
    headGroup.add(proceduralBustGroup);

    const customGlbGroup = new THREE.Group();
    customGlbGroup.name = 'Imported_Head_GLB';
    customGlbGroup.visible = false;
    headGroup.add(customGlbGroup);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const defaultSkinNormalMap = createSkinNormalTexture(maxAniso);
    const fabricBumpTex = createFabricBumpTexture(maxAniso);
    const defaultSkinTexture = createBaseSkinTexture('#c89a7e', maxAniso);
    const chromaTexture = createChromaKeyMaskTexture(maxAniso);
    const initialIrisTex = createIrisTexture('#5f4328');

    const skinMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: defaultSkinTexture,
      normalMap: defaultSkinNormalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.68,
      metalness: 0.0,
      sheen: 0.42,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color('#f09278'),
      specularIntensity: 0.62,
      envMapIntensity: 0.78,
      alphaTest: 0,
      transparent: false,
      side: THREE.FrontSide,
    });

    const neckMaterial = new THREE.MeshPhysicalMaterial({
      color: '#c29377',
      normalMap: defaultSkinNormalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.74,
      metalness: 0.0,
      sheen: 0.34,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color('#ea8f76'),
      envMapIntensity: 0.62,
    });

    const collarMaterial = new THREE.MeshStandardMaterial({
      color: '#1b1f27',
      bumpMap: fabricBumpTex,
      bumpScale: 0.02,
      roughness: 0.92,
      metalness: 0.0,
    });

    const clayMaterial = new THREE.MeshStandardMaterial({
      color: '#b4bcc8',
      roughness: 0.66,
      metalness: 0.04,
      vertexColors: false,
    });

    const wireframeMaterial = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      wireframe: true,
    });

    const chromaMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: chromaTexture,
      roughness: 0.72,
      metalness: 0.0,
    });

    // High-resolution anatomically sculpted head mesh (96x72)
    const headGeo = buildSculptedHeadGeometry(96, 72, DEFAULT_FACE_PROPORTIONS);
    const headMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      headGeo,
      skinMaterial,
    );
    headMesh.name = 'GNM_Head_Mesh';
    headMesh.position.copy(HEAD_CENTER);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    proceduralBustGroup.add(headMesh);

    // Sculpted ears
    const earGeo = buildEarGeometry();
    const leftEar: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      earGeo,
      neckMaterial,
    );
    leftEar.name = 'Ear_Left';
    leftEar.position.set(HEAD_CENTER.x + 0.66, HEAD_CENTER.y - 0.04, HEAD_CENTER.z - 0.06);
    leftEar.scale.setScalar(0.88);
    leftEar.rotation.set(0.08, 0.52, -0.07);
    leftEar.castShadow = true;
    leftEar.receiveShadow = true;
    proceduralBustGroup.add(leftEar);

    const rightEar: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      earGeo,
      neckMaterial,
    );
    rightEar.name = 'Ear_Right';
    rightEar.position.set(HEAD_CENTER.x - 0.66, HEAD_CENTER.y - 0.04, HEAD_CENTER.z - 0.06);
    rightEar.scale.set(-0.88, 0.88, 0.88);
    rightEar.rotation.set(0.08, -0.52, 0.07);
    rightEar.castShadow = true;
    rightEar.receiveShadow = true;
    proceduralBustGroup.add(rightEar);

    // Glossy recessed eyeballs with PMREM studio softbox catchlights aligned to sockets
    const fittedEyes = getFittedEyePositions(DEFAULT_FACE_PROPORTIONS);
    const eyeGeo = new THREE.SphereGeometry(fittedEyes.radius, 28, 22);
    const eyeMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: initialIrisTex,
      roughness: 0.06,
      metalness: 0.0,
      ior: 1.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.35,
    });
    const eyeLeft: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      eyeGeo,
      eyeMaterial,
    );
    eyeLeft.name = 'Eye_Left';
    eyeLeft.position.copy(HEAD_CENTER).add(fittedEyes.left);
    eyeLeft.rotation.y = -Math.PI / 2;
    proceduralBustGroup.add(eyeLeft);

    const eyeRight: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      eyeGeo,
      eyeMaterial,
    );
    eyeRight.name = 'Eye_Right';
    eyeRight.position.copy(HEAD_CENTER).add(fittedEyes.right);
    eyeRight.rotation.y = -Math.PI / 2;
    proceduralBustGroup.add(eyeRight);
    const eyeMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [eyeLeft, eyeRight];

    // Neck & shoulder bust resting flush on plinth top (y = 0.055)
    const neckGeo = buildNeckBustGeometry();
    const neckMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      neckGeo,
      neckMaterial,
    );
    neckMesh.name = 'GNM_Neck_Bust';
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    proceduralBustGroup.add(neckMesh);

    const collarGeo = buildCrewneckShouldersGeometry();
    const collarMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(
      collarGeo,
      collarMaterial,
    );
    collarMesh.name = 'Crewneck_Collar';
    collarMesh.position.y = -0.015;
    collarMesh.castShadow = true;
    collarMesh.receiveShadow = true;
    proceduralBustGroup.add(collarMesh);

    // Hair anchor group (in exact HEAD local space so roots match sampleHeadSurface!)
    const hairGroup = new THREE.Group();
    hairGroup.name = 'Mesh2Hair_Group';
    hairGroup.position.copy(HEAD_CENTER);
    characterRoot.add(hairGroup);

    // 3D Brush cursor indicator ring
    const brushRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 32),
      new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      }),
    );
    brushRing.visible = false;
    brushRing.renderOrder = 20;
    scene.add(brushRing);

    // Render scheduler — coalesced on-demand & software-WebGL safe via afterDraw()
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastRenderTimestamp = performance.now();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let lastHudPush = 0;

    const computeStats = (): ViewportStats => {
      let triangles = 0;
      let vertices = 0;
      scene.traverse((obj) => {
        if (!obj.visible) return;
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry && obj !== brushRing && obj.parent !== plinthGroup) {
          const g = mesh.geometry;
          if (g.index) triangles += g.index.count / 3;
          else if (g.attributes.position) triangles += g.attributes.position.count / 3;
          if (g.attributes.position) vertices += g.attributes.position.count;
        }
        const lines = obj as THREE.LineSegments;
        if (lines.isLineSegments && lines.geometry && obj !== gridHelper) {
          if (lines.geometry.attributes.position) {
            vertices += lines.geometry.attributes.position.count;
          }
        }
      });
      return {
        fps: hudStats.fps,
        triangles: Math.round(triangles),
        vertices: Math.round(vertices),
        drawCalls: renderer.info.render.calls,
      };
    };

    const pushStats = (fpsVal: number) => {
      const now = performance.now();
      if (now - lastHudPush < 350) return;
      lastHudPush = now;
      const stats = computeStats();
      stats.fps = Math.round(fpsVal);
      setHudStats(stats);
      propsRef.current.onStatsChange?.(stats);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.max(1, now - lastRenderTimestamp);
        lastRenderTimestamp = now;
        fpsAccum += 1000 / dt;
        fpsFrames++;
        const avgFps = fpsFrames > 0 ? Math.min(60, fpsAccum / fpsFrames) : 60;
        if (fpsFrames > 12) {
          fpsAccum = 0;
          fpsFrames = 0;
        }

        controls.autoRotate = propsRef.current.autoRotate;
        controls.update();
        renderer.render(scene, camera);
        pushStats(avgFps);

        const done = () => {
          renderBusy = false;
          if (disposed) return;
          if (renderDirty || propsRef.current.autoRotate) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const applyViewMode = () => {
      const mode = propsRef.current.viewMode;
      const isHairOnly = mode === 'hairOnly';
      headGroup.visible = !isHairOnly;
      hairGroup.visible = true;

      if (mode === 'textured') {
        headMesh.material = skinMaterial;
        neckMesh.material = neckMaterial;
        leftEar.material = neckMaterial;
        rightEar.material = neckMaterial;
        collarMesh.material = collarMaterial;
        eyeMeshes.forEach((e) => {
          e.material = eyeMaterial;
          e.visible = true;
        });
      } else if (mode === 'clay') {
        headMesh.material = clayMaterial;
        neckMesh.material = clayMaterial;
        leftEar.material = clayMaterial;
        rightEar.material = clayMaterial;
        collarMesh.material = clayMaterial;
        eyeMeshes.forEach((e) => {
          e.material = clayMaterial;
          e.visible = true;
        });
      } else if (mode === 'wireframe') {
        headMesh.material = wireframeMaterial;
        neckMesh.material = wireframeMaterial;
        leftEar.material = wireframeMaterial;
        rightEar.material = wireframeMaterial;
        collarMesh.material = wireframeMaterial;
        eyeMeshes.forEach((e) => (e.visible = false));
      } else if (mode === 'chroma') {
        headMesh.material = chromaMaterial;
        neckMesh.material = chromaMaterial;
        leftEar.material = chromaMaterial;
        rightEar.material = chromaMaterial;
        collarMesh.material = collarMaterial;
        eyeMeshes.forEach((e) => (e.visible = false));
      }

      // Apply view mode overrides seamlessly to imported/backend GNM GLB meshes
      customGlbGroup.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const original = mesh.userData?.originalMaterial as
          | THREE.Material
          | THREE.Material[]
          | undefined;
        if (mode === 'textured') {
          if (original) {
            mesh.material = original;
            normalizeGlbOriginalMaterial(mesh);
          }
          mesh.visible = true;
        } else if (mode === 'clay') {
          clayMaterial.vertexColors = false;
          mesh.material = clayMaterial;
          mesh.visible = true;
        } else if (mode === 'wireframe') {
          mesh.material = wireframeMaterial;
          mesh.visible = true;
        } else if (mode === 'chroma') {
          mesh.material = chromaMaterial;
          mesh.visible = true;
        }
      });

      // Apply wireframe flag on hair materials too when in wireframe view
      hairGroup.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial) {
          mesh.material.wireframe = mode === 'wireframe';
        }
      });

      requestRender();
    };

    const applyLighting = () => {
      const preset = propsRef.current.lightingPreset;
      // Rebuild PMREM studio softbox environment map for crisp eye & skin reflections
      const nextEnvScene = buildStudioEnvironmentScene(preset);
      const nextEnvTarget = pmremGenerator.fromScene(nextEnvScene, 0.035);
      disposeEnvironmentScene(nextEnvScene);
      if (envTarget) envTarget.dispose();
      envTarget = nextEnvTarget;
      scene.environment = nextEnvTarget.texture;
      if (sceneApiRef.current) sceneApiRef.current.envTarget = nextEnvTarget;

      if (preset === 'studio') {
        scene.background = new THREE.Color('#0c0f15');
        (scene.fog as THREE.Fog).color.set('#0c0f15');
        keyLight.color.set('#fff3e4');
        keyLight.intensity = 1.05;
        keyLight.position.set(2.4, 3.6, 4.4);
        fillLight.color.set('#c4dcf8');
        fillLight.intensity = 0.82;
        rimLight.color.set('#b8e4f0');
        rimLight.intensity = 0.68;
        hemiLight.color.set('#dce8f8');
        hemiLight.groundColor.set('#3d322c');
        hemiLight.intensity = 0.68;
        scene.environmentIntensity = 0.64;
        renderer.toneMappingExposure = 0.96;
      } else if (preset === 'rim') {
        scene.background = new THREE.Color('#07090d');
        (scene.fog as THREE.Fog).color.set('#07090d');
        keyLight.color.set('#ffe4c4');
        keyLight.intensity = 0.88;
        keyLight.position.set(3.8, 2.4, 2.2);
        fillLight.color.set('#56ccf2');
        fillLight.intensity = 0.56;
        rimLight.color.set('#34d399');
        rimLight.intensity = 1.85;
        hemiLight.color.set('#5b6b82');
        hemiLight.groundColor.set('#141c2c');
        hemiLight.intensity = 0.4;
        scene.environmentIntensity = 0.52;
        renderer.toneMappingExposure = 0.96;
      } else if (preset === 'daylight') {
        scene.background = new THREE.Color('#1c2430');
        (scene.fog as THREE.Fog).color.set('#1c2430');
        keyLight.color.set('#fffaf0');
        keyLight.intensity = 1.25;
        keyLight.position.set(2.2, 4.8, 4.6);
        fillLight.color.set('#d2e4fa');
        fillLight.intensity = 0.92;
        rimLight.color.set('#e0f2fe');
        rimLight.intensity = 0.65;
        hemiLight.color.set('#e6f0fc');
        hemiLight.groundColor.set('#6e6354');
        hemiLight.intensity = 0.72;
        scene.environmentIntensity = 0.68;
        renderer.toneMappingExposure = 0.94;
      } else {
        scene.background = new THREE.Color('#050608');
        (scene.fog as THREE.Fog).color.set('#050608');
        keyLight.color.set('#f8fafc');
        keyLight.intensity = 1.15;
        keyLight.position.set(0.8, 4.2, 3.6);
        fillLight.color.set('#8aa0be');
        fillLight.intensity = 0.54;
        rimLight.color.set('#22d3ee');
        rimLight.intensity = 1.25;
        hemiLight.color.set('#475569');
        hemiLight.groundColor.set('#111827');
        hemiLight.intensity = 0.36;
        scene.environmentIntensity = 0.48;
        renderer.toneMappingExposure = 0.95;
      }
      requestRender();
    };

    const applyExpressions = () => {
      const expr = propsRef.current.expressions;
      if (headMesh.morphTargetInfluences && headMesh.morphTargetInfluences.length >= 4) {
        headMesh.morphTargetInfluences[0] = expr.smile;
        headMesh.morphTargetInfluences[1] = expr.blink;
        headMesh.morphTargetInfluences[2] = expr.jawOpen;
        headMesh.morphTargetInfluences[3] = expr.browRaise;
      }
      requestRender();
    };

    const rebuildHair = () => {
      const imported = sceneApiRef.current?.importedHairGroup;
      const hasImported = Boolean(sceneApiRef.current?.hasImportedHair && imported);
      if (imported && imported.parent === hairGroup) {
        hairGroup.remove(imported);
      }
      disposeHairGroup(hairGroup);
      if (hasImported && imported) {
        hairGroup.add(imported);
        imported.visible = true;
        applyViewMode();
        return;
      }
      const cfg = propsRef.current.grooming;
      const props = sceneApiRef.current?.currentProportions ?? DEFAULT_FACE_PROPORTIONS;
      const anchors = sceneApiRef.current?.currentAnchors ?? null;
      const gnmAnchors = sceneApiRef.current?.currentGnmAnchors ?? null;
      for (const zone of HAIR_ZONES) {
        const obj = buildHairZoneObject(zone, cfg, cfg.style, props, anchors, gnmAnchors);
        if (obj) hairGroup.add(obj);
      }
      applyViewMode();
    };

    const resetCamera = () => {
      camera.position.set(0.32, 1.50, 5.45);
      controls.target.set(0, 1.22, 0);
      controls.update();
      requestRender();
    };

    controls.addEventListener('change', requestRender);

    // Interactive Hair Sculpting Brush raycasting
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let isSculpting = false;

    const getPointerNdc = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const hitTestSurface = (ev: PointerEvent): THREE.Intersection | null => {
      getPointerNdc(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      const primaryHead: THREE.Object3D = customGlbGroup.visible ? customGlbGroup : headMesh;
      const targets: THREE.Object3D[] = [primaryHead, ...hairGroup.children];
      const hits = raycaster.intersectObjects(targets, true);
      return hits.length > 0 ? hits[0] : null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (propsRef.current.brushMode === 'none' || ev.button !== 0) return;
      const hit = hitTestSurface(ev);
      if (hit) {
        isSculpting = true;
        controls.enabled = false;
        applyBrushDeformToHairGroup(
          hairGroup,
          hit.point,
          propsRef.current.brushMode,
          propsRef.current.brushRadius,
          0.045,
        );
        brushRing.position.copy(hit.point);
        brushRing.lookAt(camera.position);
        brushRing.scale.setScalar(propsRef.current.brushRadius);
        brushRing.visible = true;
        requestRender();
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (propsRef.current.brushMode === 'none') {
        if (brushRing.visible) {
          brushRing.visible = false;
          requestRender();
        }
        return;
      }
      const hit = hitTestSurface(ev);
      if (hit) {
        brushRing.position.copy(hit.point);
        brushRing.lookAt(camera.position);
        brushRing.scale.setScalar(propsRef.current.brushRadius);
        brushRing.visible = true;
        if (isSculpting) {
          applyBrushDeformToHairGroup(
            hairGroup,
            hit.point,
            propsRef.current.brushMode,
            propsRef.current.brushRadius,
            0.032,
          );
        }
        requestRender();
      } else if (brushRing.visible) {
        brushRing.visible = false;
        requestRender();
      }
    };

    const onPointerUp = () => {
      if (isSculpting) {
        isSculpting = false;
        controls.enabled = propsRef.current.brushMode === 'none';
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // ResizeObserver so panel toggles or mobile reflows resize canvas immediately
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, entry.contentRect.width);
        const h = Math.max(200, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    sceneApiRef.current = {
      scene,
      camera,
      renderer,
      controls,
      pmremGenerator,
      envTarget,
      characterRoot,
      headGroup,
      customGlbGroup,
      proceduralBustGroup,
      headMesh,
      neckMesh,
      leftEar,
      rightEar,
      collarMesh,
      eyeMeshes,
      eyeMaterial,
      hairGroup,
      gridHelper,
      plinthGroup,
      keyLight,
      fillLight,
      rimLight,
      hemiLight,
      skinMaterial,
      neckMaterial,
      collarMaterial,
      clayMaterial,
      wireframeMaterial,
      chromaMaterial,
      projectedTexture: null,
      projectedNormalMap: null,
      projectedRoughnessMap: null,
      currentIrisTexture: initialIrisTex,
      defaultSkinTexture,
      defaultSkinNormalMap,
      chromaTexture,
      currentProportions: { ...DEFAULT_FACE_PROPORTIONS },
      currentAnchors: null,
      currentGnmAnchors: null,
      activeGlbTransform: null,
      importedHairGroup: new THREE.Group(),
      hasImportedHair: false,
      brushRing,
      requestRender,
      applyViewMode,
      applyLighting,
      applyExpressions,
      rebuildHair,
      resetCamera,
      computeStats,
    };

    // Initial build & render
    rebuildHair();
    applyExpressions();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    const initStats = computeStats();
    setHudStats(initStats);
    propsRef.current.onStatsChange?.(initStats);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      const sharedMaterials = new Set<THREE.Material>([
        clayMaterial,
        wireframeMaterial,
        chromaMaterial,
      ]);
      disposeCustomGlbGroup(customGlbGroup, sharedMaterials);
      if (sceneApiRef.current?.importedHairGroup) {
        disposeCustomGlbGroup(sceneApiRef.current.importedHairGroup, sharedMaterials);
      }
      disposeHairGroup(hairGroup);
      disposeSharedHairTextures();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const m = (obj as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
        else if (m) m.dispose();
      });
      defaultSkinNormalMap.dispose();
      fabricBumpTex.dispose();
      defaultSkinTexture.dispose();
      chromaTexture.dispose();
      shadowTex.dispose();
      sceneApiRef.current?.currentIrisTexture?.dispose();
      sceneApiRef.current?.projectedTexture?.dispose();
      sceneApiRef.current?.projectedNormalMap?.dispose();
      sceneApiRef.current?.projectedRoughnessMap?.dispose();
      sceneApiRef.current?.envTarget?.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneApiRef.current = null;
    };
  }, []);

  // Run MediaPipe 468-landmark face fitting + PBR texture projection + eye/hair anchoring
  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    let cancelled = false;

    const run = async () => {
      if (!photos.front && !photos.left && !photos.right) {
        api.skinMaterial.map = api.defaultSkinTexture;
        api.skinMaterial.normalMap = api.defaultSkinNormalMap;
        api.skinMaterial.roughnessMap = null;
        api.skinMaterial.roughness = 0.68;
        api.skinMaterial.alphaTest = 0;
        api.skinMaterial.needsUpdate = true;
        api.neckMaterial.color.set('#cfa085');
        api.currentProportions = { ...DEFAULT_FACE_PROPORTIONS };
        api.currentAnchors = null;
        api.rebuildHair();
        api.requestRender();
        return;
      }

      // Stage 1: Real MediaPipe 468-landmark detection (with graceful offline fallback)
      let analysis: FaceAnalysisResult = createFallbackFaceAnalysis();
      if (photos.front) {
        try {
          const frontImg = await loadImageElement(photos.front);
          analysis = await detectFaceLandmarks(frontImg);
        } catch {
          analysis = createFallbackFaceAnalysis();
        }
      }
      if (cancelled) return;

      api.currentProportions = analysis.proportions;
      api.currentAnchors = analysis.anchors;
      propsRef.current.onFaceAnalysis?.(analysis);

      // Stage 2: Warp high-res head mesh & align recessed eyeballs to fitted sockets
      const nextHeadGeo = buildSculptedHeadGeometry(96, 72, analysis.proportions);
      const oldHeadGeo = api.headMesh.geometry;
      api.headMesh.geometry = nextHeadGeo;
      oldHeadGeo.dispose();

      const fittedEyes = getFittedEyePositions(analysis.proportions);
      api.eyeMeshes[0].position.copy(HEAD_CENTER).add(fittedEyes.left);
      api.eyeMeshes[1].position.copy(HEAD_CENTER).add(fittedEyes.right);
      api.applyExpressions();

      // Stage 3: Build planar-to-cylindrical UV albedo, high-pass normal map & T-zone roughness map
      const maxAniso = api.renderer.capabilities.getMaxAnisotropy();
      const pbr = await buildProjectedHeadPbrMaps(
        photos,
        generationSettings.projectionStrength,
        analysis.anchors,
        maxAniso,
      );
      if (cancelled) {
        pbr.albedo.dispose();
        pbr.normalMap.dispose();
        pbr.roughnessMap.dispose();
        return;
      }

      api.projectedTexture?.dispose();
      api.projectedNormalMap?.dispose();
      api.projectedRoughnessMap?.dispose();

      api.projectedTexture = pbr.albedo;
      api.projectedNormalMap = pbr.normalMap;
      api.projectedRoughnessMap = pbr.roughnessMap;

      api.skinMaterial.map = pbr.albedo;
      api.skinMaterial.normalMap = pbr.normalMap;
      api.skinMaterial.normalScale.set(0.32, 0.32);
      api.skinMaterial.roughnessMap = pbr.roughnessMap;
      api.skinMaterial.roughness = 1.0;
      api.skinMaterial.alphaTest = photos.front ? 0.5 : 0;
      api.skinMaterial.needsUpdate = true;
      api.neckMaterial.color.set(pbr.skinHex);

      // Update glossy iris texture tinted to subject's detected eye color
      const nextIris = createIrisTexture(pbr.irisHex);
      api.currentIrisTexture.dispose();
      api.currentIrisTexture = nextIris;
      api.eyeMaterial.map = nextIris;
      api.eyeMaterial.needsUpdate = true;

      if (generationSettings.autoMatchHairColor && photos.front) {
        propsRef.current.onSampledHairColor?.(pbr.hairHex);
      }

      // Stage 4: Re-anchor Mesh2Hair alpha cards directly to fitted MediaPipe brow/lip/jaw landmarks
      api.rebuildHair();
      api.applyViewMode();
      api.requestRender();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    photos.front,
    photos.left,
    photos.right,
    generationVersion,
    generationSettings.projectionStrength,
    generationSettings.autoMatchHairColor,
  ]);

  // Load custom pre-generated or Live Backend .GLB head mesh
  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    const sharedMaterials = new Set<THREE.Material>([
      api.clayMaterial,
      api.wireframeMaterial,
      api.chromaMaterial,
    ]);
    disposeCustomGlbGroup(api.customGlbGroup, sharedMaterials);

    if (!customGlb) {
      api.customGlbGroup.visible = false;
      api.proceduralBustGroup.visible = true;
      api.currentGnmAnchors = null;
      api.activeGlbTransform = null;
      api.rebuildHair();
      api.applyViewMode();
      api.requestRender();
      return;
    }

    let cancelled = false;
    const loader = new GLTFLoader();

    const onLoad = (gltf: { scene: THREE.Group }) => {
      const model = gltf.scene;
      if (cancelled) {
        disposeObjectTreeResources(model, sharedMaterials);
        return;
      }

      // Compute bounding box, normalize scale, and center identically to procedural head
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      const scale = Number.isFinite(maxDim) && maxDim > 1e-4 ? 1.95 / maxDim : 1;
      const yOffset = -0.12;

      model.scale.setScalar(scale);
      model.position.set(
        -center.x * scale,
        HEAD_CENTER.y - center.y * scale + yOffset,
        -center.z * scale,
      );

      model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          normalizeGlbOriginalMaterial(mesh);
          mesh.userData.originalMaterial = mesh.material;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });

      // Apply the exact same Box3 normalization transform into hairGroup local space
      const boxTransform: Box3Transform = {
        center: { x: center.x, y: center.y, z: center.z },
        scale,
        yOffset,
      };
      api.activeGlbTransform = boxTransform;
      api.currentGnmAnchors = customGlb.anchors
        ? transformGnmAnchors(customGlb.anchors, boxTransform)
        : null;

      api.customGlbGroup.add(model);
      api.customGlbGroup.visible = true;
      api.proceduralBustGroup.visible = false;
      api.rebuildHair();
      api.applyViewMode();
      const nextStats = api.computeStats();
      setHudStats(nextStats);
      propsRef.current.onStatsChange?.(nextStats);
      api.requestRender();
    };

    const onError = () => {
      if (cancelled) return;
      api.customGlbGroup.visible = false;
      api.proceduralBustGroup.visible = true;
      api.currentGnmAnchors = null;
      api.rebuildHair();
      api.applyViewMode();
      propsRef.current.onError?.(
        customGlb.source === 'backend'
          ? 'Could not parse the GNM .glb returned by the backend. Reverted to preview bust.'
          : 'Could not parse the uploaded .glb mesh. Reverted to GNM bust.',
      );
      api.requestRender();
    };

    if (customGlb.buffer) {
      // Slice buffer so React StrictMode re-runs never encounter a detached ArrayBuffer
      loader.parse(customGlb.buffer.slice(0), '', onLoad, onError);
    } else if (customGlb.url) {
      loader.load(customGlb.url, onLoad, undefined, onError);
    } else {
      onError();
    }

    return () => {
      cancelled = true;
    };
  }, [customGlb]);

  // Load imported Mesh2Hair .glb groom and auto-align to the active GNM head transform
  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    const sharedMaterials = new Set<THREE.Material>([
      api.clayMaterial,
      api.wireframeMaterial,
      api.chromaMaterial,
    ]);
    disposeCustomGlbGroup(api.importedHairGroup, sharedMaterials);

    if (!customHairGlb) {
      api.hasImportedHair = false;
      api.rebuildHair();
      const nextStats = api.computeStats();
      setHudStats(nextStats);
      propsRef.current.onStatsChange?.(nextStats);
      api.requestRender();
      return;
    }

    let cancelled = false;
    const loader = new GLTFLoader();

    const onHairLoad = (gltf: { scene: THREE.Group }) => {
      const model = gltf.scene;
      if (cancelled) {
        disposeObjectTreeResources(model, sharedMaterials);
        return;
      }

      model.updateMatrixWorld(true);
      const tx = api.activeGlbTransform;
      if (tx) {
        model.scale.setScalar(tx.scale);
        model.position.set(
          -tx.center.x * tx.scale,
          -tx.center.y * tx.scale + tx.yOffset,
          -tx.center.z * tx.scale,
        );
      } else {
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = Number.isFinite(maxDim) && maxDim > 1e-4 ? 1.55 / maxDim : 1;
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, 0.25 - center.y * scale, -center.z * scale);
      }

      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });

      api.importedHairGroup.add(model);
      api.hasImportedHair = true;
      api.rebuildHair();
      const nextStats = api.computeStats();
      setHudStats(nextStats);
      propsRef.current.onStatsChange?.(nextStats);
      api.requestRender();
    };

    const onHairError = () => {
      if (cancelled) return;
      api.hasImportedHair = false;
      api.rebuildHair();
      propsRef.current.onError?.(
        'Could not parse the imported Mesh2Hair .glb groom. Reverted to procedural hair.',
      );
      api.requestRender();
    };

    if (customHairGlb.buffer) {
      loader.parse(customHairGlb.buffer.slice(0), '', onHairLoad, onHairError);
    } else if (customHairGlb.url) {
      loader.load(customHairGlb.url, onHairLoad, undefined, onHairError);
    } else {
      onHairError();
    }

    return () => {
      cancelled = true;
    };
  }, [customHairGlb]);

  // Rebuild Mesh2Hair geometry on grooming config updates
  useEffect(() => {
    sceneApiRef.current?.rebuildHair();
  }, [
    grooming.zones.headHair,
    grooming.zones.eyebrows,
    grooming.zones.beard,
    grooming.zones.mustache,
    grooming.zones.stubble,
    grooming.style,
    grooming.density,
    grooming.length,
    grooming.volume,
    grooming.curl,
    grooming.color,
  ]);

  // Sync view mode, lighting, grid, auto-rotate, expressions, and brush mode
  useEffect(() => {
    sceneApiRef.current?.applyViewMode();
  }, [viewMode]);

  useEffect(() => {
    sceneApiRef.current?.applyLighting();
  }, [lightingPreset]);

  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    api.gridHelper.visible = showGrid;
    api.requestRender();
  }, [showGrid]);

  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    api.controls.autoRotate = autoRotate;
    if (autoRotate) api.requestRender();
  }, [autoRotate]);

  useEffect(() => {
    sceneApiRef.current?.applyExpressions();
  }, [expressions.smile, expressions.blink, expressions.jawOpen, expressions.browRaise]);

  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    api.controls.enabled = brushMode === 'none';
    if (brushMode === 'none') {
      api.brushRing.visible = false;
      api.requestRender();
    }
  }, [brushMode]);

  return (
    <div
      className="relative w-full h-full min-h-[420px] bg-[#0B0D12] overflow-hidden select-none"
      data-testid="viewport-container"
      data-view-mode={viewMode}
      data-lighting={lightingPreset}
      data-brush={brushMode}
    >
      {/* Dedicated isolated WebGL canvas mount container */}
      <div
        ref={mountRef}
        className={`w-full h-full ${brushMode !== 'none' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
        data-testid="webgl-mount"
      />

      {contextLost && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0B0D12] text-center p-6">
          <p className="text-sm font-medium text-slate-200">WebGL rendering context was interrupted.</p>
          <p className="mt-1 text-xs text-slate-400">Hardware graphics reset or memory pressure occurred.</p>
        </div>
      )}

      {/* Top Viewport Toolbar: View modes + Grid + Reset */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div
          className="pointer-events-auto flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0F1219]/92 border border-[#1F2430] overflow-x-auto max-w-full"
          role="tablist"
          aria-label="Viewport view mode"
        >
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={viewMode === m.id}
              onClick={() => onViewModeChange(m.id)}
              className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                viewMode === m.id
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {brushMode !== 'none' && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-[11px] font-medium text-cyan-200 whitespace-nowrap">
              <Paintbrush className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="capitalize">{brushMode} Brush</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => onShowGridChange(!showGrid)}
            aria-label="Toggle floor grid"
            aria-pressed={showGrid}
            title="Toggle Floor Grid"
            className={`p-2 rounded-lg border transition-colors cursor-pointer ${
              showGrid
                ? 'bg-[#171c26] border-cyan-500/40 text-cyan-300'
                : 'bg-[#0F1219]/92 border-[#1F2430] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onAutoRotateChange(!autoRotate)}
            aria-label="Toggle turntable auto-rotate"
            aria-pressed={autoRotate}
            title="Auto-Rotate Turntable"
            className={`p-2 rounded-lg border transition-colors cursor-pointer ${
              autoRotate
                ? 'bg-[#171c26] border-emerald-500/40 text-emerald-300'
                : 'bg-[#0F1219]/92 border-[#1F2430] text-slate-400 hover:text-slate-200'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => sceneApiRef.current?.resetCamera()}
            aria-label="Reset camera view"
            title="Reset Camera"
            className="p-2 rounded-lg bg-[#0F1219]/92 border border-[#1F2430] text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Bottom-left Viewport HUD stats (FPS & Polycount) */}
      <div
        className="absolute bottom-14 sm:bottom-3 left-3 z-10 pointer-events-none flex items-center gap-2.5 sm:gap-3 px-2.5 py-1 sm:py-1.5 rounded-lg bg-[#0F1219]/88 border border-[#1F2430] text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-300"
        data-testid="viewport-hud"
      >
        <span>
          <span className="text-slate-500 mr-1">FPS</span>
          <span className="text-emerald-400">{hudStats.fps || '--'}</span>
        </span>
        <span aria-hidden="true" className="text-[#2b3242]">|</span>
        <span>
          <span className="text-slate-500 mr-1">TRIS</span>
          <span>{formatPolyCount(hudStats.triangles)}</span>
        </span>
        <span aria-hidden="true" className="hidden xl:inline text-[#2b3242]">|</span>
        <span className="hidden xl:inline">
          <span className="text-slate-500 mr-1">VERTS</span>
          <span>{formatPolyCount(hudStats.vertices)}</span>
        </span>
      </div>

      {/* Bottom-right Lighting Preset Switcher + Collapsible OpenXR Expression Preview */}
      <div className="absolute bottom-3 left-3 sm:left-auto right-3 z-10 flex flex-col items-end gap-2">
        {expressionsOpen && (
          <div className="w-[min(270px,100%)] rounded-lg bg-[#0F1219]/95 border border-[#1F2430] p-3">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-slate-200">GNM Expression Blendshapes</span>
              <button
                type="button"
                onClick={() =>
                  onExpressionsChange({ smile: 0, blink: 0, jawOpen: 0, browRaise: 0 })
                }
                className="text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                Reset
              </button>
            </div>
            <div className="space-y-2.5">
              {(
                [
                  { key: 'smile', label: 'Smile' },
                  { key: 'blink', label: 'Blink' },
                  { key: 'jawOpen', label: 'Jaw Open' },
                  { key: 'browRaise', label: 'Brow Raise' },
                ] as const
              ).map(({ key, label }) => (
                <label key={key} className="block">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">{label}</span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {Math.round(expressions[key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={expressions[key]}
                    onChange={(e) =>
                      onExpressionsChange({ ...expressions, [key]: Number(e.target.value) })
                    }
                    className="studio-slider"
                    aria-label={label}
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between sm:justify-end gap-1.5 w-full sm:w-auto">
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0F1219]/92 border border-[#1F2430] overflow-x-auto max-w-[calc(100%-64px)] sm:max-w-none"
            role="group"
            aria-label="Lighting preset"
          >
            {LIGHTING_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onLightingPresetChange(p.id)}
                className={`px-2 py-1 text-[10px] sm:py-1.5 sm:text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  lightingPreset === p.id
                    ? 'bg-[#1f2636] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setExpressionsOpen((v) => !v)}
            aria-expanded={expressionsOpen}
            aria-label="Expressions"
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              expressionsOpen
                ? 'bg-cyan-500/18 border-cyan-500/40 text-cyan-200'
                : 'bg-[#0F1219]/92 border-[#1F2430] text-slate-300 hover:text-slate-100'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Expressions</span>
            {expressionsOpen ? (
              <ChevronDown className="w-3 h-3" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3 h-3" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
