"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cleanTicks, isCondition, type Condition } from "@/lib/review";
import { pushSoon } from "@/lib/push";
import { requireUser } from "@/lib/supabase";
import type { Result } from "../actions";

// Everything a cleaner can tap. The database functions check the job really is theirs.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call(fn: string, args: Record<string, unknown>, gone: string): Promise<Result> {
  if (!Object.entries(args).every(([k, v]) => !["clean", "item", "invite"].includes(k) || v === null || UUID.test(String(v)))) return { error: gone };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.code === "HT001") return { error: "Your host has just changed what this report needs. Refresh this page to see it." };
    console.error(fn, "failed", error.code, error.message);
    return { error: "That didn't save. Check your connection and try again." };
  }
  if (fn === "close_job" || fn === "confirm_job" || fn === "set_availability") pushSoon(); // lets the host know
  revalidatePath("/", "layout");
  return data ? {} : { error: gone };
}

export async function acceptInvite(invite: string): Promise<Result> {
  return call("accept_invite", { invite }, "This invite has changed. Ask your host to check it.");
}
export async function setAvailability(clean: string, free: boolean | null): Promise<Result> {
  return call("set_availability", { clean, is_free: free }, "This job isn't open any more.");
}
/** Yes, they'll be there, or no, and it goes back to the host. */
export async function confirmJob(clean: string, coming: boolean): Promise<Result> {
  return call("confirm_job", { clean, coming: coming === true }, "This job has changed. Refresh the page to see the latest.");
}

/** Adds one photo to a clean that isn't closed out yet. Storage security checks it's their job. */
export async function addCleanPhoto(form: FormData): Promise<{ path: string } | { error: string }> {
  const { supabase } = await requireUser();
  const file = form.get("photo"), folder = String(form.get("folder"));
  if (!(file instanceof File) || file.type !== "image/jpeg" || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(folder)) return { error: "One of the photos couldn't be read. Remove it and try again." };
  const path = `${folder}/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from("clean-photos").upload(path, file, { contentType: "image/jpeg" });
  if (error) {
    console.error("addCleanPhoto failed", error.message);
    return { error: "A photo didn't upload. Check your connection and tap Submit again." };
  }
  return { path };
}

export type CloseOutForm = { restock: string[]; damage: boolean; damageText: string; notes: string; photos: { path: string; room: string | null }[]; condition: Condition; ticks: string[]; guestNote: string; answers: Record<string, string> };
export async function closeJob(clean: string, f: CloseOutForm): Promise<Result> {
  const lines = (x: unknown, max: number) => (Array.isArray(x) ? x.filter((t): t is string => typeof t === "string").slice(0, max) : []);
  const words = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, 1000) : "");
  if (f.damage && !words(f.damageText)) return { error: "Say what's damaged and where." };
  const photos = (Array.isArray(f.photos) ? f.photos : []).filter((p) => typeof p?.path === "string").slice(0, 40);
  return call("close_job", {
    clean, restock: lines(f.restock, 100), damage: f.damage === true, damage_text: words(f.damageText), notes: words(f.notes), photos: photos.map((p) => p.path), rooms: photos.map((p) => (UUID.test(String(p.room)) ? p.room : null)),
    guest_condition: isCondition(f.condition) ? f.condition : "", guest_ticks: cleanTicks(f.ticks), guest_note: words(f.guestNote).slice(0, 300),
    answers: Object.fromEntries(Object.entries(f.answers ?? {}).filter(([id]) => UUID.test(id)).slice(0, 50).map(([id, a]) => [id, words(a).slice(0, 500)])),
  }, "This job can't be closed out any more. Ask your host.");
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
