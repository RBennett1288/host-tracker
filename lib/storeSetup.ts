import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { firstProblem, toPayload, type SetupDraft } from "./setup";
import { tellCleaners } from "./tell";

export const PHOTOS = "property-photos";

/** Checks and saves homes, cleaners and house rules in one go: all of it or none of it.
 *  `known` is what was already saved when `draft` was read, so a teammate's new home or cleaner can't be wiped. */
export async function storeSetup(supabase: SupabaseClient, ws: string, draft: SetupDraft, known: string[]): Promise<{ error: string; step?: number } | null> {
  let payload;
  try {
    const problem = firstProblem(draft);
    if (problem) return { error: problem.message, step: problem.step };
    payload = toPayload(draft);
  } catch {
    return { error: "Something in the form couldn't be read. Refresh and try again." };
  }

  const { error } = await supabase.rpc("save_setup", { payload: { ...payload, known }, ws_id: ws });
  if (error?.code === "HT001") return { error: "Someone else on your team just added a home or a cleaner. Refresh to see it, then make your change again." };
  if (error) {
    console.error("storeSetup failed", error.code, error.message);
    return { error: "We couldn't save that. Nothing was changed. Please try again." };
  }

  // Guest guide photos are in their own folder, which this leaves alone.
  // Tidy up photos that were replaced or belonged to a removed property.
  const keep = new Set(payload.properties.map((p) => p.photo_path));
  const { data: files } = await supabase.storage.from(PHOTOS).list(ws, { limit: 1000 });
  const old = (files ?? []).filter((f) => f.id).map((f) => `${ws}/${f.name}`).filter((p) => !keep.has(p));
  if (old.length) await supabase.storage.from(PHOTOS).remove(old);

  await tellCleaners(supabase, ws);
  return null;
}
