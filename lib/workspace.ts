import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "./supabase";
import type { CleanerRow, PropertyRow, WorkspaceRow } from "./setup";

/** Loads the signed-in host's own workspace, making an empty one on their first visit. */
export async function loadWorkspace() {
  const { supabase, userId, email } = await requireUser();

  let found = await supabase.from("workspaces").select("*").eq("owner_id", userId).maybeSingle();
  if (!found.error && !found.data) {
    if ((await supabase.rpc("is_cleaner")).data) redirect("/jobs");
    // Use the row the insert hands back: repeating the same read in one page
    // draw returns Next's remembered (empty) answer.
    found = await supabase.from("workspaces").insert({ owner_id: userId }).select("*").maybeSingle();
    if (found.error?.code === "23505") redirect("/"); // another tab just made it
  }
  if (found.error || !found.data) throw new Error("Could not load workspace: " + (found.error?.message ?? "none"));
  const workspace = found.data as WorkspaceRow;

  const [props, cleaners] = await Promise.all([
    supabase.from("properties").select("*, property_private(*), property_bins(*)").eq("workspace_id", workspace.id).order("position"),
    supabase.from("cleaners").select("id, name, email, user_id, cleaner_properties(property_id)").eq("workspace_id", workspace.id).order("position"),
  ]);
  if (props.error) throw new Error("Could not load properties: " + props.error.message);
  if (cleaners.error) throw new Error("Could not load cleaners: " + cleaners.error.message);

  return { supabase, email, workspace, properties: props.data as PropertyRow[], cleaners: cleaners.data as CleanerRow[] };
}
