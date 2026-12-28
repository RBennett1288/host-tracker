import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { after } from "next/server";
import { runPush } from "./push";
import { mailReady, runMail } from "./mailer";

export async function siteUrl() {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
}

/** The main address, so a link copied from a preview copy of the app still works. */
export async function mainUrl() {
  const main = process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return main ? `https://${main}` : siteUrl();
}

const PAUSE = 8000;
/** Emails cleaners about changed jobs, once the host has had a moment to change their mind.
 *  If this gets cut short, the hourly timer sends what's left. */
export async function tellCleaners(supabase: SupabaseClient, ws: string) {
  if (!mailReady) return;
  const base = await siteUrl();
  after(async () => {
    await new Promise((r) => setTimeout(r, PAUSE));
    const { data: token, error } = await supabase.rpc("sync_begin", { ws });
    if (error) return console.error("tellCleaners failed", error.code, error.message);
    await runMail(supabase, token as string, base);
    await runPush();
  });
}
