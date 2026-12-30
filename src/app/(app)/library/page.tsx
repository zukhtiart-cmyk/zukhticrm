import { desc } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, libraryItems } from "@/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { LibraryView } from "./library-view";

export const metadata = { title: "3D library" };

export default async function LibraryPage() {
  const user = await requireUser();
  if (!can(user.role, "design")) redirect("/");
  const rows = await db.query.libraryItems.findMany({ orderBy: desc(libraryItems.createdAt) });
  return (
    <>
      <PageHeader title="3D library" subtitle="Your own furniture and your suppliers' laminates, tiles, marble and fabrics. Pick them on a design's Photo-real page and the real renders use them." />
      <LibraryView
        items={rows.map((r) => ({ id: r.id, kind: r.kind, category: r.category, name: r.name, code: r.code, supplier: r.supplier, thumbUrl: r.thumbUrl, meta: r.meta, active: r.active }))}
        direct={!!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)}
      />
    </>
  );
}
