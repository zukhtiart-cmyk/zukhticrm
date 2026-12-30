"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, libraryItems } from "@/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { saveFile } from "@/lib/storage";
import { MATERIAL_TYPES, MODEL_FOR, normaliseMeta } from "@/lib/library";

async function designer() {
  const user = await requireUser();
  if (!can(user.role, "design")) throw new Error("Only the design team can change the library.");
  return user;
}
const picture = (f: FormDataEntryValue | null): f is File => f instanceof File && f.type === "image/jpeg" && f.size > 0 && f.size < 8 * 1024 * 1024;

export async function addLibraryItem(form: FormData) {
  try {
    const user = await designer();
    const kind = String(form.get("kind")) === "model" ? "model" : "material";
    const category = String(form.get("category"));
    if (!Object.hasOwn(kind === "model" ? MODEL_FOR : MATERIAL_TYPES, category)) return { error: "Choose what it is." };
    const text = (k: string, n: number) => String(form.get(k) ?? "").trim().slice(0, n);
    const name = text("name", 80);
    if (!name) return { error: "Give it a name." };
    const thumb = form.get("thumb");
    if (!picture(thumb)) return { error: "The picture didn't come through. Try again." };
    let fileUrl: string;
    if (kind === "model") {
      fileUrl = String(form.get("fileUrl") ?? "");
      if (!/^\/files\/library\/models\/[\w.-]+$/.test(fileUrl) && !/^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/library\/models\/[\w.-]+$/.test(fileUrl)) return { error: "The 3D file didn't come through. Try again." };
    } else {
      const file = form.get("file");
      if (!picture(file)) return { error: "The photo didn't come through. Try again." };
      fileUrl = await saveFile(file, "library/materials");
    }
    let meta: unknown;
    try {
      meta = JSON.parse(String(form.get("meta") ?? "{}"));
    } catch {
      return { error: "Bad size." };
    }
    await db.insert(libraryItems).values({
      kind,
      category,
      name,
      code: text("code", 60) || null,
      supplier: text("supplier", 80) || null,
      fileUrl,
      thumbUrl: await saveFile(thumb, "library/thumbs"),
      meta: normaliseMeta(kind, meta),
      createdById: user.id,
    });
    revalidatePath("/library");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Hides an item from the pickers (designs that use it go back to the standard look), or brings it back. */
export async function setLibraryActive(id: string, active: boolean) {
  try {
    await designer();
    await db.update(libraryItems).set({ active }).where(eq(libraryItems.id, id));
    revalidatePath("/library");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
