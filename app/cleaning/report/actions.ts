"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { MAX_QUESTIONS, PARTS, type Part, type Question } from "@/lib/report";
import { myWorkspaces } from "@/lib/workspace";

const FAILED: Result = { error: "That didn't save. Check your connection and try again." };
const MOVED: Result = { error: "You've since switched to another host's homes. Refresh this page first." };
const isId = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);

function done(what: string, { error, data }: { error: { code?: string; message: string } | null; data?: unknown[] | null }): Result {
  if (error || !data?.length) {
    console.error(what, "failed", error?.code, error?.message ?? "no row");
    return FAILED;
  }
  revalidatePath("/", "layout");
  return {};
}

export async function setPart(home: string, part: Part, on: boolean, ws: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (ws !== w?.id) return MOVED;
  if (!isId(home) || !PARTS.some((p) => p.key === part)) return FAILED;
  return done("setPart", await supabase.from("report_forms").upsert({ workspace_id: w.id, property_id: home, [part]: on === true }).select("property_id"));
}

export async function askPhoto(room: string, on: boolean, ws: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (ws !== w?.id) return MOVED;
  if (!isId(room)) return FAILED;
  return done("askPhoto", await supabase.from("clean_rooms").update({ ask_photo: on === true }).eq("workspace_id", w.id).eq("id", room).select("id"));
}

export async function saveQuestion(home: string, q: Omit<Question, "id"> & { id?: string }, ws: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (ws !== w?.id) return MOVED;
  if (!isId(home) || (q.id !== undefined && !isId(q.id)) || !["yesno", "text"].includes(q.kind)) return FAILED;
  const row = { label: typeof q.label === "string" ? q.label.trim().slice(0, 120) : "", kind: q.kind, required: q.required === true };
  if (!row.label) return { error: "Type your question first." };
  const table = supabase.from("report_questions");
  if (q.id) return done("saveQuestion", await table.update(row).eq("workspace_id", w.id).eq("property_id", home).eq("id", q.id).select("id"));
  const { data, error } = await table.select("position").eq("workspace_id", w.id).eq("property_id", home);
  if (error) return done("saveQuestion", { error });
  if (data.length >= MAX_QUESTIONS) return { error: `That's ${MAX_QUESTIONS} questions, which is as many as it can hold.` };
  return done("saveQuestion", await supabase.from("report_questions").insert({ ...row, workspace_id: w.id, property_id: home, position: Math.max(0, ...data.map((x) => x.position as number)) + 100 }).select("id"));
}

export async function deleteQuestion(id: string, ws: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (ws !== w?.id) return MOVED;
  if (!isId(id)) return FAILED;
  return done("deleteQuestion", await supabase.from("report_questions").delete().eq("workspace_id", w.id).eq("id", id).select("id"));
}
