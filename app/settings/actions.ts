"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/app/actions";
import { applyChange, rowsToDraft, type Change } from "@/lib/setup";
import { storeSetup } from "@/lib/storeSetup";
import { loadWorkspace, myWorkspaces, rememberWorkspace } from "@/lib/workspace";

/** Changes one part of the setup. Everything else is re-read first, so it stays as it is. */
export async function changeSetup(change: Change, on: string): Promise<Result> {
  const { supabase, workspace, properties, cleaners } = await loadWorkspace();
  if (on !== workspace.id) return { error: "You've since switched to another host's homes. Refresh this page first." };
  if (!workspace.setup_done_at) return { error: "Finish setting up first." };
  let next;
  try {
    next = applyChange(rowsToDraft(workspace, properties, cleaners), change);
  } catch {}
  if (!next) return { error: "That's changed since you opened this page. Refresh and try again." };
  // A cleaner with everything blanked would otherwise be quietly dropped as an empty line.
  if (change.part === "cleaner" && !change.cleaner.name.trim()) return { error: "Type their name first." };
  const problem = await storeSetup(supabase, workspace.id, next, [...properties, ...cleaners].map((x) => x.id));
  if (problem) return { error: problem.error };
  revalidatePath("/", "layout");
  return {};
}

/** Deletes everything this host has saved, photos included, and takes them back to first set-up. Owner only. */
export async function resetApp(on: string): Promise<Result> {
  const { supabase, userId, workspace: w } = await myWorkspaces();
  if (!w || on !== w.id) return { error: "You've since switched to another host's homes. Refresh this page first." };
  if (w.owner_id !== userId) return { error: "Only the owner can reset the app." };
  const failed = (step: string, message: string): Result => {
    console.error("resetApp failed", step, message);
    return { error: "The reset didn't finish. Please try again." };
  };
  // Photos first: once the workspace is gone, nobody is allowed to delete them.
  for (let round = 0; ; round++) {
    const { data, error } = await supabase.rpc("reset_photos", { ws: w.id });
    if (error) return failed("list photos", error.message);
    const files = data as { bucket: string; path: string }[];
    if (!files.length) break;
    if (round === 40) return failed("photos", "still some left");
    for (const bucket of new Set(files.map((f) => f.bucket))) {
      const gone = await supabase.storage.from(bucket).remove(files.filter((f) => f.bucket === bucket).map((f) => f.path));
      if (gone.error) return failed("photos", gone.error.message);
    }
  }
  const { data: fresh, error } = await supabase.rpc("reset_workspace", { ws: w.id });
  if (error) return failed("workspace", error.message);
  // Stay on their own new workspace, even if they also help run someone else's.
  await rememberWorkspace(fresh as string);
  revalidatePath("/", "layout");
  redirect("/setup");
}
