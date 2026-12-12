import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import type { HomeScene } from "@/lib/home-scene";
import { MOODS, type Look, type Shot } from "@/lib/themes";
import { buildHouse } from "./build";
import { clearGeoCache } from "./models";

export type RealRenderJob = {
  /** Camera and lamp positions are in the 3D viewer's space: x = plan x, y = up, z = plan y (metres). */
  camera: Shot["cam"];
  mood: { id: string; sun: { color: string; intensity: number; elevation: number; azimuth: number }; lamps: number; bg: string };
  lamps: { p: [number, number, number] }[];
  walk: boolean;
};

/**
 * The 3D home exactly as the shot shows it (same walls, furniture and materials as the viewer), as a GLB file,
 * plus what the renderer needs to light and frame it.
 */
export async function exportShot(scene: HomeScene, look: Look, shot: Shot): Promise<{ glb: Blob; job: RealRenderJob }> {
  const mood = MOODS[shot.mood] ?? MOODS[look.mood];
  const built = buildHouse(scene, { ...look, mood: shot.mood }, { curtainsDrawn: mood.curtains === "drawn" });
  const walk = shot.cam.walk;
  built.fullWalls.visible = walk;
  built.lowWalls.visible = !walk;
  built.ceilings.visible = walk;
  for (const o of built.upper) o.visible = walk;
  // Lights are set up by the renderer, not taken from the viewer.
  const lamps = built.lamps.map((l) => ({ p: [l.position.x, l.position.y, l.position.z] as [number, number, number] }));
  built.root.traverse((o) => {
    if ((o as THREE.Light).isLight) o.visible = false;
  });
  built.root.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const out = await exporter.parseAsync(built.root, { binary: true, onlyVisible: true, maxTextureSize: 2048 });
  built.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat?.dispose();
    }
  });
  clearGeoCache();
  return {
    glb: new Blob([out as ArrayBuffer], { type: "model/gltf-binary" }),
    job: { camera: shot.cam, mood: { id: shot.mood, sun: { ...mood.sun }, lamps: mood.lamps, bg: mood.bg }, lamps, walk },
  };
}
