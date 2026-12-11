import "server-only";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";

/** The signed-in team member, if they can work with client meetings (owner, admin, designers). */
export async function meetingUser() {
  const session = await getSession();
  const user = session ? await db.query.users.findFirst({ where: eq(users.id, session.userId) }) : null;
  return user && user.active && can(user.role, "leads") ? user : null;
}
