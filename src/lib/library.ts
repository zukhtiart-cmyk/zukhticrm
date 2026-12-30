/** The firm's furniture and material library, used by real renders. Shared by the pages, the server and (by name) the render worker. */

/** Furniture a 3D model can stand in for → the names used by the 3D home (see home3d/models.ts). */
export const MODEL_FOR: Record<string, { label: string; kinds: string[] }> = {
  sofa: { label: "Sofa", kinds: ["sofa"] },
  armchair: { label: "Armchair", kinds: ["armchair"] },
  coffee_table: { label: "Coffee table", kinds: ["coffee_table"] },
  tv_unit: { label: "TV unit", kinds: ["tv_unit"] },
  sideboard: { label: "Sideboard", kinds: ["sideboard"] },
  dining_table: { label: "Dining table", kinds: ["dining_set"] },
  dining_chair: { label: "Dining chair", kinds: ["dining_chair"] },
  bed: { label: "Bed", kinds: ["bed"] },
  side_table: { label: "Side table", kinds: ["side_table"] },
  dresser: { label: "Dresser", kinds: ["dresser"] },
  wardrobe: { label: "Wardrobe", kinds: ["wardrobe"] },
  office_chair: { label: "Office chair", kinds: ["office_chair"] },
  light: { label: "Ceiling light", kinds: ["pendant", "fixture"] },
  floor_lamp: { label: "Floor lamp", kinds: ["floor_lamp"] },
  table_lamp: { label: "Table lamp", kinds: ["table_lamp"] },
  plant: { label: "Plant", kinds: ["plant", "planter"] },
  vase: { label: "Vase", kinds: ["vase"] },
};

export const MATERIAL_TYPES: Record<string, { label: string; w: number; h: number; gloss: Gloss }> = {
  laminate: { label: "Laminate / veneer", w: 122, h: 244, gloss: "matt" },
  marble: { label: "Marble / stone", w: 180, h: 270, gloss: "gloss" },
  tile: { label: "Tile", w: 60, h: 120, gloss: "satin" },
  wood: { label: "Wooden flooring", w: 120, h: 120, gloss: "satin" },
  fabric: { label: "Fabric", w: 30, h: 30, gloss: "matt" },
};
export type Gloss = "matt" | "satin" | "gloss";
export const GLOSS: Record<Gloss, string> = { matt: "Matt", satin: "Satin", gloss: "High gloss" };

/** Surfaces a material can go on (same names in render-worker/library.py). */
export const SURFACES: Record<string, { label: string; types: string[] }> = {
  floor: { label: "Floor", types: ["tile", "marble", "wood"] },
  wetFloor: { label: "Bathroom floor", types: ["tile", "marble"] },
  kitchen: { label: "Kitchen shutters", types: ["laminate"] },
  counter: { label: "Countertop", types: ["marble", "tile"] },
  wardrobe: { label: "Wardrobe shutters", types: ["laminate"] },
  wood: { label: "Furniture wood", types: ["laminate", "wood"] },
  door: { label: "Doors", types: ["laminate"] },
  feature: { label: "Feature wall", types: ["laminate", "marble", "tile", "fabric"] },
  sofa: { label: "Sofa fabric", types: ["fabric"] },
  curtain: { label: "Curtains", types: ["fabric"] },
};

/** Sizes in metres. Models: real size once turned to face front. Materials: how much the photo covers. */
export type LibraryMeta = { w: number; h: number; d?: number; yaw?: number; scale?: number; gloss?: Gloss; turn?: boolean };
/** Chosen library items of one design: surface or furniture → library item id. */
export type LibraryPicks = { materials: Record<string, string>; models: Record<string, string> };

export function normalisePicks(v: unknown): LibraryPicks {
  const src = (v ?? {}) as Partial<LibraryPicks>;
  const clean = (o: unknown, keys: object) => Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter(([k, id]) => Object.hasOwn(keys, k) && typeof id === "string" && id && id.length < 60)) as Record<string, string>;
  return { materials: clean(src.materials, SURFACES), models: clean(src.models, MODEL_FOR) };
}

const num = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, n)) : fallback;
};
export function normaliseMeta(kind: "model" | "material", v: unknown): LibraryMeta {
  const m = (v ?? {}) as Partial<LibraryMeta>;
  if (kind === "model") return { w: num(m.w, 0.02, 12, 1), h: num(m.h, 0.02, 6, 1), d: num(m.d, 0.02, 12, 1), yaw: [0, 90, 180, 270].includes(Number(m.yaw)) ? Number(m.yaw) : 0, scale: num(m.scale, 1e-5, 1e5, 1) };
  return { w: num(m.w, 0.02, 10, 1), h: num(m.h, 0.02, 10, 1), gloss: m.gloss && Object.hasOwn(GLOSS, m.gloss) ? m.gloss : "satin", turn: !!m.turn };
}
