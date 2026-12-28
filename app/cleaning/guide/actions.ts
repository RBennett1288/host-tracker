"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { MAX_ROOMS, ROOM_PHOTOS } from "@/lib/rooms";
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

export async function saveNotes(home: string, notes: string, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home)) return FAILED;
  return done("saveNotes", await supabase.from("clean_guides").upsert({ workspace_id: w.id, property_id: home, notes: text(notes, 3000) }).select("property_id"));
}

export async function addRoomPhoto(form: FormData): Promise<{ path: string } | { error: string }> {
  const { supabase, workspace: w } = await myWorkspaces();
  const file = form.get("photo");
  if (!w || !(file instanceof File) || file.type !== "image/jpeg") return { error: "That photo couldn't be read. Try another one." };
  const path = `${w.id}/rooms/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTOS).upload(path, file, { contentType: "image/jpeg" });
  if (error) {
    console.error("addRoomPhoto failed", error.message);
    return { error: "The photo didn't upload. Please try again." };
  }
  return { path };
}

export type RoomForm = { id?: string; title: string; body: string; photos: string[]; ask_photo: boolean };
export async function saveRoom(home: string, f: RoomForm, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (on !== w?.id) return MOVED;
  if (!isId(home) || (f.id !== undefined && !isId(f.id)) || !Array.isArray(f.photos)) return FAILED;
  const photos = [...new Set(f.photos)].filter((p) => typeof p === "string" && p.startsWith(`${w.id}/rooms/`)).slice(0, ROOM_PHOTOS);
  const row = { title: text(f.title, 60), body: text(f.body, 1000), photos, ask_photo: f.ask_photo === true };
  if (!row.title) return { error: "Give the room a name." };
  if (f.id) {
    const old = await supabase.from("clean_rooms").select("photos").eq("workspace_id", w.id).eq("id", f.id).maybeSingle();
    const r = done("saveRoom", await supabase.from("clean_rooms").update(row).eq("workspace_id", w.id).eq("property_id", home).eq("id", f.id).select("id"));
    const gone = ((old.data?.photos ?? []) as string[]).filter((p) => !photos.includes(p));
    if (!r.error && gone.length) await supabase.storage.from(PHOTOS).remove(gone);
    return r;
  }
  const { data, error } = await supabase.from("clean_rooms").select("position").eq("workspace_id", w.id).eq("property_id", home);
  if (error) return done("saveRoom", { error });
  if (data.length >= MAX_ROOMS) return { error: `That's ${MAX_ROOMS} rooms, which is as many as it can hold.` };
  const position = Math.max(0, ...data.map((r) => r.position as number)) + 100;
  return done("saveRoom", await supabase.from("clean_rooms").insert({ ...row, workspace_id: w.id, property_id: home, position }).select("id"));
}

export async function deleteRoom(id: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || !isId(id)) return FAILED;
  const gone = await supabase.from("clean_rooms").delete().eq("workspace_id", w.id).eq("id", id).select("photos");
  const r = done("deleteRoom", gone), photos = (gone.data?.[0]?.photos ?? []) as string[];
  if (!r.error && photos.length) await supabase.storage.from(PHOTOS).remove(photos);
  return r;
}

/** Swaps a room with its neighbour. */
export async function moveRoom(home: string, id: string, by: -1 | 1): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || !isId(home) || !isId(id)) return FAILED;
  const { data, error } = await supabase.from("clean_rooms").select("id, position").eq("workspace_id", w.id).eq("property_id", home).order("position").order("created_at");
  const at = data?.findIndex((x) => x.id === id) ?? -1, a = data?.[at], b = data?.[at + (by === 1 ? 1 : -1)];
  if (error || !a || !b) return done("moveRoom", { error });
  const put = (row: string, position: number) => supabase.from("clean_rooms").update({ position }).eq("workspace_id", w.id).eq("id", row).select("id");
  const first = await put(a.id, b.position);
  if (first.error) return done("moveRoom", first);
  return done("moveRoom", await put(b.id, a.position));
}
