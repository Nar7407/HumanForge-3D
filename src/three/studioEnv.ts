import * as THREE from 'three';
import type { LightingPreset } from '../types/studio';

function addSoftboxPanel(
  scene: THREE.Scene,
  color: string,
  intensity: number,
  width: number,
  height: number,
  pos: [number, number, number],
  lookAt: [number, number, number],
) {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
  scene.add(mesh);
}

/**
 * Builds a procedural photography studio environment scene for PMREMGenerator.
 * Elongated softbox panels produce realistic specular catchlights in glossy eyes,
 * wet lips, nose tip, and alpha-feathered hair cards.
 */
export function buildStudioEnvironmentScene(preset: LightingPreset): THREE.Scene {
  const env = new THREE.Scene();

  const shellColors: Record<LightingPreset, string> = {
    studio: '#161b24',
    rim: '#090c12',
    daylight: '#4f6278',
    turntable: '#0b0e14',
  };

  // Ambient studio dome enclosure
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.MeshBasicMaterial({ color: shellColors[preset], side: THREE.BackSide }),
  );
  env.add(dome);

  // Subtle floor bounce card so under-chin & jawline receive gentle bounce fill
  addSoftboxPanel(
    env,
    preset === 'daylight' ? '#a69888' : '#3a302b',
    preset === 'daylight' ? 1.2 : 0.8,
    18,
    18,
    [0, -6, 0],
    [0, 0, 0],
  );

  if (preset === 'studio') {
    // Warm main key softbox (upper viewer-right, casts iconic softbox eye catchlight)
    addSoftboxPanel(env, '#fff4e4', 3.4, 5.2, 3.6, [6.5, 4.8, 6.2], [0, 1.2, 0]);
    // Cool diffused fill strip (viewer-left)
    addSoftboxPanel(env, '#b5d2f8', 1.65, 4.5, 6.5, [-8.0, 2.2, 4.5], [0, 1.2, 0]);
    // Overhead hair light strip
    addSoftboxPanel(env, '#eef6ff', 1.8, 7.0, 2.0, [0, 9.5, -1.5], [0, 1.2, 0]);
    // Soft cyan-silver back rim kicker
    addSoftboxPanel(env, '#bfe8f5', 2.4, 3.5, 6.0, [-3.8, 3.4, -7.8], [0, 1.2, 0]);
  } else if (preset === 'rim') {
    // Crisp narrow key accent
    addSoftboxPanel(env, '#ffe1be', 2.2, 2.4, 4.8, [7.8, 2.4, 2.8], [0, 1.2, 0]);
    // High-contrast emerald-cyan rim strips on both flanks
    addSoftboxPanel(env, '#5eead4', 3.8, 2.2, 7.5, [-5.6, 3.0, -6.2], [0, 1.2, 0]);
    addSoftboxPanel(env, '#38bdf8', 3.2, 2.2, 6.5, [5.4, 3.5, -6.5], [0, 1.2, 0]);
  } else if (preset === 'daylight') {
    // Bright open sky dome diffuser above + warm sun window
    addSoftboxPanel(env, '#fffaf0', 3.8, 6.5, 6.5, [5.5, 7.5, 6.0], [0, 1.2, 0]);
    addSoftboxPanel(env, '#c9e0ff', 2.4, 10.0, 5.0, [-6.5, 5.2, 4.0], [0, 1.2, 0]);
    addSoftboxPanel(env, '#e2eefc', 1.9, 9.0, 4.0, [0, 8.5, -5.0], [0, 1.2, 0]);
  } else {
    // Dark Studio dramatic top-down softbox + razor hairline rim
    addSoftboxPanel(env, '#f8fafc', 3.2, 4.0, 2.6, [1.2, 7.2, 5.0], [0, 1.2, 0]);
    addSoftboxPanel(env, '#67e8f9', 2.6, 2.0, 6.5, [-4.5, 2.8, -7.2], [0, 1.2, 0]);
    addSoftboxPanel(env, '#94a3b8', 1.1, 3.2, 4.5, [7.0, 1.8, 2.0], [0, 1.2, 0]);
  }

  return env;
}

export function disposeEnvironmentScene(env: THREE.Scene): void {
  env.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    }
  });
}
