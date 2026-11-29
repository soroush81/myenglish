import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser, UUID_RE } from "@/lib/server/request";

export const runtime = "nodejs";

/** Remove an expression (and its review schedule, via FK cascade) from the library. */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/vocabulary/[id]">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(400, "bad_request", "Invalid id.");
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { error, count } = await auth.supabase.from("vocabulary").delete({ count: "exact" }).eq("id", id).eq("user_id", auth.userId);
  if (error) return jsonError(500, "db_error", "Couldn't delete the expression.");
  if (!count) return jsonError(404, "not_found", "Expression not found.");
  return NextResponse.json({ deleted: true });
}
