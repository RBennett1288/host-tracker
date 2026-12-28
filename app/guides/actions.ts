"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { fullNumber, PARTS, type Part } from "@/lib/guide";
import { PHOTOS } from "@/lib/storeSetup";
import { myWorkspaces } from "@/lib/workspace";

const FAILED: Result = { error: "That didn't save. Check your connection and try again." };
const MOVED: Result = { error: "You've since switched to another host's homes. Refresh this page first." };
const isId = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");

function done(what: string, { error, data }: { error: { code?: string; message: string } | null; data?: unknown[] | null }): Result {
  if (error || !data?.length) {
    console.error(what, "failed", error?.code, error?.message ?? "no row");
    return FAILED;
  }
  revalidatePath("/", "layout");
  return {};
}

export async function setLive(home: string, live: boolean, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home)) return FAILED;
  return done("setLive", await supabase.from("guest_guides").update({ live: live === true }).eq("workspace_id", w.id).eq("property_id", home).select("property_id"));
}

/** Turns one of the filled-in parts on or off. Only that one is touched, so quick taps don't undo each other. */
export async function setPart(home: string, part: Part, show: boolean, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home) || !PARTS.some((p) => p.key === part)) return FAILED;
  const now = await supabase.from("guest_guides").select("off").eq("workspace_id", w.id).eq("property_id", home).maybeSingle();
  if (!now.data) return done("setPart", { error: now.error });
  const off = (now.data.off as string[]).filter((x) => x !== part);
  return done("setPart", await supabase.from("guest_guides").update({ off: show ? off : [...off, part] }).eq("workspace_id", w.id).eq("property_id", home).select("property_id"));
}

export async function saveContact(home: string, f: { welcome: string; phone: string; asks: string }, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home)) return FAILED;
  const phone = text(f.phone, 30);
  if (phone && !fullNumber(phone, w.country)) return { error: "That phone number doesn't look right. If it's from another country, start it with + and the country code." };
  const kept = await supabase.from("workspaces").update({ guest_phone: phone }).eq("id", w.id).select("id");
  if (kept.error || !kept.data.length) return done("saveContact", kept);
  return done("saveContact", await supabase.from("guest_guides").update({ welcome: text(f.welcome, 600), asks: text(f.asks, 1000) }).eq("workspace_id", w.id).eq("property_id", home).select("property_id"));
}

export async function newLink(home: string, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home)) return FAILED;
  const { data, error } = await supabase.rpc("new_guide_key", { prop: home });
  return done("newLink", { error, data: data ? [1] : [] });
}

export async function addGuidePhoto(form: FormData): Promise<{ path: string } | { error: string }> {
  const { supabase, workspace: w } = await myWorkspaces();
  const file = form.get("photo");
  if (!w || !(file instanceof File) || file.type !== "image/jpeg") return { error: "That photo couldn't be read. Try another one." };
  const path = `${w.id}/guide/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTOS).upload(path, file, { contentType: "image/jpeg" });
  if (error) {
    console.error("addGuidePhoto failed", error.message);
    return { error: "The photo didn't upload. Please try again." };
  }
  return { path };
}

type Db = Awaited<ReturnType<typeof myWorkspaces>>["supabase"];
/** Deletes a photo once no section uses it. Copied sections share theirs. */
async function tidy(supabase: Db, path: string | null) {
  if (!path) return;
  const { data, error } = await supabase.from("guide_sections").select("id").eq("photo_path", path).limit(1);
  if (!error && !data.length) await supabase.storage.from(PHOTOS).remove([path]);
}

export type SectionForm = { id?: string; title: string; body: string; photo: string | null };
export async function saveSection(home: string, f: SectionForm, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home) || (f.id !== undefined && !isId(f.id))) return FAILED;
  const title = text(f.title, 60), body = text(f.body, 3000), photo_path = typeof f.photo === "string" && f.photo.startsWith(`${w.id}/guide/`) ? f.photo : null;
  if (!title) return { error: "Give it a heading, like Dishwasher." };
  if (!body && !photo_path) return { error: "Write the instructions, or add a photo." };
  if (f.id) {
    const old = await supabase.from("guide_sections").select("photo_path").eq("workspace_id", w.id).eq("id", f.id).maybeSingle();
    const r = done("saveSection", await supabase.from("guide_sections").update({ title, body, photo_path }).eq("workspace_id", w.id).eq("property_id", home).eq("id", f.id).select("id"));
    if (!r.error && old.data?.photo_path !== photo_path) await tidy(supabase, old.data?.photo_path ?? null);
    return r;
  }
  // New ones go just before "Before you leave", which sits last.
  const { data: rows, error } = await supabase.from("guide_sections").select("position").eq("workspace_id", w.id).eq("property_id", home).order("position");
  if (error) return done("saveSection", { error });
  if (rows.length >= 40) return { error: "That's 40 sections, which is as many as a guide can hold. Delete one first." };
  const position = Math.max(0, ...rows.map((r) => r.position as number).filter((p) => p < 900000)) + 100;
  return done("saveSection", await supabase.from("guide_sections").insert({ workspace_id: w.id, property_id: home, position, title, body, photo_path }).select("id"));
}

export async function deleteSection(id: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || !isId(id)) return FAILED;
  const gone = await supabase.from("guide_sections").delete().eq("workspace_id", w.id).eq("id", id).select("id, photo_path");
  const r = done("deleteSection", gone);
  if (!r.error) await tidy(supabase, gone.data![0].photo_path);
  return r;
}

/** Swaps a section with its neighbour. */
export async function moveSection(home: string, id: string, by: -1 | 1): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || !isId(home) || !isId(id)) return FAILED;
  const { data, error } = await supabase.from("guide_sections").select("id, position").eq("workspace_id", w.id).eq("property_id", home).order("position").order("created_at");
  const at = data?.findIndex((x) => x.id === id) ?? -1, a = data?.[at], b = data?.[at + (by === 1 ? 1 : -1)];
  if (error || !a || !b) return done("moveSection", { error });
  const put = (row: string, position: number) => supabase.from("guide_sections").update({ position }).eq("workspace_id", w.id).eq("id", row).select("id");
  const first = await put(a.id, b.position === a.position ? b.position + by : b.position);
  if (first.error) return done("moveSection", first);
  return done("moveSection", await put(b.id, a.position));
}

/** Copies this home's own sections to another home, skipping headings it already has. */
export async function copySections(from: string, to: string, on: string): Promise<Result & { copied?: number }> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(from) || !isId(to) || from === to) return FAILED;
  const { data, error } = await supabase.from("guide_sections").select("property_id, title, body, photo_path, position").eq("workspace_id", w.id).in("property_id", [from, to]).order("position");
  if (error) return done("copySections", { error });
  const has = new Set(data.filter((s) => s.property_id === to).map((s) => s.title.toLowerCase()));
  const rows = data.filter((s) => s.property_id === from && !has.has(s.title.toLowerCase())).slice(0, Math.max(0, 40 - has.size)).map((s) => ({ ...s, property_id: to, workspace_id: w.id }));
  if (!rows.length) return { copied: 0 };
  const r = done("copySections", await supabase.from("guide_sections").insert(rows).select("id"));
  return r.error ? r : { copied: rows.length };
}
