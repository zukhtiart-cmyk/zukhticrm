import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type ReadModel = {
  /** Size in the file's own units, before turning. */
  size: { x: number; y: number; z: number };
  /** A picture of the front once turned by `yaw` degrees. */
  picture: (yaw: number) => Promise<Blob>;
  close: () => void;
};

/** Opens a GLB in the browser: measures it and takes its picture. */
export async function readModel(file: File): Promise<ReadModel> {
  const buf = await file.arrayBuffer();
  if (new TextDecoder().decode(buf.slice(0, 4)) !== "glTF") throw new Error("That isn't a GLB file. Ask the supplier for GLB, or export GLB from SketchUp, 3ds Max or Blender.");
  let root: THREE.Group;
  try {
    root = (await new GLTFLoader().parseAsync(buf, "")).scene;
  } catch (e) {
    throw new Error(/draco|meshopt|ktx2/i.test((e as Error).message) ? "This GLB is compressed. Export it again without compression (Draco or Meshopt)." : "That 3D file couldn't be opened. Try exporting it again.");
  }
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  if (box.isEmpty() || !(Math.min(size.x, size.y, size.z) >= 0) || Math.max(size.x, size.y, size.z) === 0) throw new Error("That 3D file is empty.");
  const centre = box.getCenter(new THREE.Vector3());
  const holder = new THREE.Group();
  root.position.sub(centre);
  holder.add(root);
  holder.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
  const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  gl.setSize(480, 480, false);
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#f3efe8");
  const pm = new THREE.PMREMGenerator(gl);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight("#fff", 1.5);
  sun.position.set(2, 3, 4);
  scene.add(holder, sun);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  cam.position.set(0.75, 0.75, 2.5);
  cam.lookAt(0, 0, 0);
  return {
    size: { x: size.x, y: size.y, z: size.z },
    picture: (yaw) => {
      holder.rotation.y = (yaw * Math.PI) / 180;
      gl.render(scene, cam);
      return new Promise((ok, no) => gl.domElement.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't make the picture."))), "image/jpeg", 0.88));
    },
    close: () => {
      pm.dispose();
      gl.dispose();
      gl.forceContextLoss();
    },
  };
}

/** A photo as JPEG, no larger than `max` pixels on its long side. */
export async function shrink(file: File, max: number): Promise<File> {
  let img: ImageBitmap;
  try {
    img = await createImageBitmap(file);
  } catch {
    throw new Error("That picture couldn't be opened. Use a JPG, PNG or WebP photo.");
  }
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  // The hosting takes uploads up to about 4 MB, so step the quality down for very detailed photos.
  for (const q of [0.92, 0.82, 0.7, 0.55]) {
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", q));
    if (b && b.size < 3_400_000) return new File([b], "photo.jpg", { type: "image/jpeg" });
  }
  throw new Error("That photo is too detailed to save. Try a smaller one.");
}
