"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { applyChange, rowsToDraft, type Change } from "@/lib/setup";
import { storeSetup } from "@/lib/storeSetup";
import { loadWorkspace } from "@/lib/workspace";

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
