import type * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export function exportObjectToGlb(object: THREE.Object3D, filename: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      object,
      (result) => {
        if (!(result instanceof ArrayBuffer)) {
          reject(new Error('Expected binary GLB output from exporter.'));
          return;
        }
        const blob = new Blob([result], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename.endsWith('.glb') ? filename : `${filename}.glb`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve(result.byteLength);
      },
      (error) => {
        reject(error instanceof Error ? error : new Error('GLB export failed.'));
      },
      { binary: true, onlyVisible: true },
    );
  });
}
