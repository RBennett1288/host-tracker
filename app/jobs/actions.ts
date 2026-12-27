"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase";
import type { Result } from "../actions";

// Everything a cleaner can tap. The database functions check the job really is theirs.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call(fn: string, args: Record<string, unknown>, gone: string): Promise<Result> {
  if (!Object.entries(args).every(([k, v]) => !["clean", "item", "invite"].includes(k) || v === null || UUID.test(String(v)))) return { error: gone };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    console.error(fn, "failed", error.code, error.message);
    return { error: "That didn't save. Check your connection and try again." };
  }
  revalidatePath("/", "layout");
  return data ? {} : { error: gone };
}

export async function acceptInvite(invite: string): Promise<Result> {
  return call("accept_invite", { invite }, "This invite has changed. Ask your host to check it.");
}
export async function setAvailability(clean: string, free: boolean | null): Promise<Result> {
  return call("set_availability", { clean, is_free: free }, "This job isn't open any more.");
}
export async function finishJob(clean: string): Promise<Result> {
  return call("finish_job", { clean }, "This job isn't booked to you any more.");
}
/** Used by the host's checklists too. No item means untick the whole list. */
export async function tick(clean: string, item: string | null, list: "quick" | "deep", done: boolean): Promise<Result> {
  return call("tick", { clean, item, list, done }, "That tick didn't save. Refresh the page and try again.");
}

/** For someone who cleans and also hosts. */
export async function startHosting() {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase.from("workspaces").insert({ owner_id: userId });
  if (error && error.code !== "23505") throw new Error("Could not make a workspace: " + error.message);
  redirect("/setup");
}
