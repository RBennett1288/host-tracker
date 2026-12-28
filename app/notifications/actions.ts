"use server";

import { cookies } from "next/headers";
import type { Result } from "@/app/actions";
import { runPush } from "@/lib/push";
import { PUSH_COOKIE, requireUser } from "@/lib/supabase";

const FAILED = "That didn't work. Check your connection and try again.";

export async function turnOn(d: { endpoint: string; p256dh: string; auth: string }): Promise<Result> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("push_on", { endpoint: String(d?.endpoint), p256dh: String(d?.p256dh), auth: String(d?.auth) });
  if (error) {
    console.error("push_on failed", error.code);
    return { error: error.code === "23514" ? "This browser's notifications aren't supported yet. Try Chrome, Safari, Edge or Firefox." : FAILED };
  }
  // Remembers which device this is, so signing out can stop its notifications.
  (await cookies()).set(PUSH_COOKIE, data as string, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 34560000 });
  return {};
}

/** Is this browser still signed up, for the person using it now? */
export async function isOn(endpoint: string): Promise<boolean> {
  const { supabase, userId } = await requireUser();
  const { data } = await supabase.from("push_devices").select("id").eq("user_id", userId).eq("endpoint", String(endpoint)).limit(1);
  return !!data?.length;
}

export async function turnOff(endpoint: string): Promise<Result> {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase.from("push_devices").delete().eq("user_id", userId).eq("endpoint", String(endpoint));
  if (error) return { error: FAILED };
  (await cookies()).delete(PUSH_COOKIE);
  return {};
}

export async function sendTest(endpoint: string): Promise<Result> {
  const { supabase, userId } = await requireUser();
  const { data } = await supabase.from("push_devices").select("id").eq("user_id", userId).eq("endpoint", String(endpoint)).maybeSingle();
  if (!data) return { error: "This device isn't switched on any more. Refresh the page and turn it on again." };
  const { error } = await supabase.rpc("push_test", { device: data.id });
  if (error) return { error: FAILED };
  await runPush();
  return {};
}
