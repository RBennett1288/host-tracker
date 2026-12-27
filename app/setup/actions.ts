"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { tellCleaners } from "@/lib/tell";
import { myWorkspaces } from "@/lib/workspace";
import { firstProblem, toPayload, type SetupDraft } from "@/lib/setup";

const BUCKET = "property-photos";

async function myWorkspace() {
  const { supabase, workspace } = await myWorkspaces();
  return { supabase, id: workspace?.id };
}

export async function uploadPhoto(form: FormData): Promise<{ path: string } | { error: string }> {
  const { supabase, id } = await myWorkspace();
  const file = form.get("photo");
  if (!id || !(file instanceof File) || file.type !== "image/jpeg") return { error: "That photo couldn't be read. Try another one." };
  const path = `${id}/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: "image/jpeg" });
  if (error) {
    console.error("uploadPhoto failed", error.message);
    return { error: "The photo didn't upload. Please try again." };
  }
  return { path };
}

export async function saveSetup(draft: SetupDraft, on: string, known: string[]): Promise<{ error: string; step?: number }> {
  const { supabase, id } = await myWorkspace();
  if (!id) return { error: "We couldn't find your workspace. Refresh and try again." };

  if (on !== id) return { error: "You've since switched to another host's homes. Refresh this page first." };

  let payload;
  try {
    const problem = firstProblem(draft);
    if (problem) return { error: problem.message, step: problem.step };
    payload = toPayload(draft);
  } catch {
    return { error: "Something in the form couldn't be read. Refresh and try again." };
  }

  const { error } = await supabase.rpc("save_setup", { payload: { ...payload, known }, ws_id: id });
  if (error?.code === "HT001") return { error: "Someone else on your team just added a home or a cleaner. Refresh to see it, then make your change again." };
  if (error) {
    console.error("saveSetup failed", error.code, error.message);
    return { error: "We couldn't save that. Nothing was changed. Please try again." };
  }

  // Tidy up photos that were replaced or belonged to a removed property.
  const keep = new Set(payload.properties.map((p) => p.photo_path));
  const { data: files } = await supabase.storage.from(BUCKET).list(id, { limit: 1000 });
  const old = (files ?? []).map((f) => `${id}/${f.name}`).filter((p) => !keep.has(p));
  if (old.length) await supabase.storage.from(BUCKET).remove(old);

  await tellCleaners(supabase, id);
  redirect("/");
}
