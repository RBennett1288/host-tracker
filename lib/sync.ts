import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isCalendarHost, parseCalendar } from "./ical";
import { PLATFORMS, type Platform } from "./setup";

const MAX_BYTES = 2_000_000;

class Problem extends Error {}

async function download(platform: Platform, link: string): Promise<string> {
  const label = PLATFORMS.find((p) => p.key === platform)!.label;
  let url = link;
  for (let hop = 0; hop < 4; hop++) {
    if (!isCalendarHost(platform, url)) throw new Problem(`That isn't ${label === "Airbnb" ? "an" : "a"} ${label} calendar link.`);
    const res = await fetch(url, {
      redirect: "manual", // so every hop is checked against the allowed sites
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
      headers: { accept: "text/calendar, */*;q=0.5", "user-agent": "HostTracker/1.0 (calendar import)" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url).href;
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new Problem(`${label} says this link no longer exists. Copy a fresh one.`);
    if (!res.ok || !res.body) throw new Problem(`${label} didn't answer (code ${res.status}). We'll try again within the hour.`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Problem("That calendar is too big to read.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Problem(`${label} kept sending us elsewhere. Copy a fresh link.`);
}

/** Checks every calendar the token opens. Returns how many worked and how many didn't. */
export async function runSync(supabase: SupabaseClient, token: string) {
  const { data, error } = await supabase.rpc("sync_feeds", { token });
  if (error) throw new Error("sync_feeds: " + error.message);
  const feeds = data as { property_id: string; platform: Platform; url: string; zone: string }[];

  const result = { ok: 0, failed: 0 };
  const byProperty = Map.groupBy(feeds, (f) => f.property_id);
  await Promise.all([...byProperty.values()].map(async (list) => {
    const files = await Promise.all(list.map(async (f) => {
      try {
        const text = await download(f.platform, f.url);
        try {
          return { events: parseCalendar(text, f.platform, f.zone), problem: "" };
        } catch {
          throw new Problem("That link opened, but it isn't a calendar. Copy the calendar (iCal) link again.");
        }
      } catch (e) {
        // The link itself is private, so it stays out of the logs.
        console.error("calendar import failed", f.platform, e instanceof Problem ? e.message : (e as Error).name);
        return { events: [], problem: e instanceof Problem ? e.message : "We couldn't reach the calendar. We'll try again within the hour." };
      }
    }));
    // Saved one at a time, in the order the database asked for.
    for (const [i, f] of list.entries()) {
      const { events, problem } = files[i];
      const saved = await supabase.rpc("sync_apply", { token, prop: f.property_id, plat: f.platform, events, problem });
      if (saved.error) console.error("sync_apply failed", saved.error.code, saved.error.message);
      if (saved.error || problem) result.failed++;
      else result.ok++;
    }
  }));
  return result;
}
