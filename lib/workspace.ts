import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "./supabase";
import type { CleanerRow, PropertyRow, WorkspaceRow } from "./setup";

/** Which host's homes are on screen, for someone who looks after more than one. */
const WS_COOKIE = "ht_ws";
export const rememberWorkspace = async (ws: string) => (await cookies()).set(WS_COOKIE, ws, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 34560000 });

type Found = WorkspaceRow & { owner_id: string; managers: { name: string; user_id: string | null }[] };

/** Every workspace this person owns or manages, and the one they're working in. */
export async function myWorkspaces() {
  const { supabase, userId, email } = await requireUser();
  const { data, error } = await supabase.from("workspaces").select("*, managers(name, user_id)").order("created_at");
  if (error) throw new Error("Could not load workspaces: " + error.message);
  const all = data as Found[];
  const chosen = (await cookies()).get(WS_COOKIE)?.value;
  const rank = (w: Found) => (w.id === chosen ? 4 : 0) + (w.setup_done_at ? 2 : 0) + (w.owner_id === userId ? 1 : 0);
  const workspace: Found | undefined = [...all].sort((a, b) => rank(b) - rank(a))[0];
  return { supabase, userId, email, all, workspace };
}

/** Loads the workspace on screen, making an empty one on a new host's first visit.
 *  Remembered while one page is drawn, so the menu and the page share it. */
export const loadWorkspace = cache(async () => {
  const mine = await myWorkspaces();
  const { supabase, userId, email, all } = mine;

  let workspace = mine.workspace;
  if (!workspace) {
    const [invited, cleans] = await Promise.all([supabase.rpc("manager_invites"), supabase.rpc("is_cleaner")]);
    if (invited.data?.length) redirect("/join");
    if (cleans.data) redirect("/jobs");
    // Use the row the insert hands back: repeating the same read in one page
    // draw returns Next's remembered (empty) answer.
    const made = await supabase.from("workspaces").insert({ owner_id: userId }).select("*").maybeSingle();
    if (made.error?.code === "23505") redirect("/"); // another tab just made it
    if (made.error || !made.data) throw new Error("Could not make a workspace: " + (made.error?.message ?? "none"));
    workspace = { ...made.data, managers: [] } as Found;
  }

  const isOwner = workspace.owner_id === userId;
  const me = (isOwner ? workspace.host_name : workspace.managers.find((m) => m.user_id === userId)?.name ?? "").trim();

  const [props, cleaners] = await Promise.all([
    supabase.from("properties").select("*, property_private(*), property_bins(*)").eq("workspace_id", workspace.id).order("position"),
    supabase.from("cleaners").select("id, name, email, user_id, cleaner_properties(property_id)").eq("workspace_id", workspace.id).order("position"),
  ]);
  if (props.error) throw new Error("Could not load properties: " + props.error.message);
  if (cleaners.error) throw new Error("Could not load cleaners: " + cleaners.error.message);

  return { supabase, email, userId, all, workspace, isOwner, me, properties: props.data as PropertyRow[], cleaners: cleaners.data as CleanerRow[] };
});
