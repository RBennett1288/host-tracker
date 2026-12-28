"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { PHOTOS, storeSetup } from "@/lib/storeSetup";
import { myWorkspaces } from "@/lib/workspace";
import type { SetupDraft } from "@/lib/setup";

async function myWorkspace() {
  const { supabase, workspace } = await myWorkspaces();
  return { supabase, id: workspace?.id };
}

export async function uploadPhoto(form: FormData): Promise<{ path: string } | { error: string }> {
  const { supabase, id } = await myWorkspace();
  const file = form.get("photo");
  if (!id || !(file instanceof File) || file.type !== "image/jpeg") return { error: "That photo couldn't be read. Try another one." };
  const path = `${id}/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTOS).upload(path, file, { contentType: "image/jpeg" });
  if (error) {
    console.error("uploadPhoto failed", error.message);
    return { error: "The photo didn't upload. Please try again." };
  }
  return { path };
}

export async function saveSetup(draft: SetupDraft, on: string): Promise<{ error: string; step?: number }> {
  const { supabase, id } = await myWorkspace();
  if (!id) return { error: "We couldn't find your workspace. Refresh and try again." };
  if (on !== id) return { error: "You've since switched to another host's homes. Refresh this page first." };
  const problem = await storeSetup(supabase, id, draft, []);
  if (problem) return problem;
  redirect("/");
}
