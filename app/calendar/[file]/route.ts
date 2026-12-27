import { createClient } from "@supabase/supabase-js";
import { todayIn } from "@/lib/dates";
import { LINK_FILE, makeCalendar, type Block } from "@/lib/outgoing";
import { supabaseKey, supabaseUrl } from "@/lib/supabase";

// Booking sites fetch this with no sign-in: the long key in the address is the way in,
// and all it opens is one home's taken dates.
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex" };
  const key = (await params).file.match(LINK_FILE)?.[1];
  if (!key) return new Response("Not found", { status: 404, headers });
  const supabase = createClient(supabaseUrl!, supabaseKey!, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("calendar_feed", { link_key: key });
  if (error) {
    // Never an empty calendar here: the site would open up dates that are taken.
    console.error("calendar_feed failed", error.code, error.message);
    return new Response("Try again soon", { status: 503, headers });
  }
  if (!data) return new Response("Not found", { status: 404, headers });
  return new Response(makeCalendar(data as Block[], todayIn("Australia/Sydney")), {
    headers: { ...headers, "content-type": "text/calendar; charset=utf-8", "content-disposition": 'inline; filename="host-tracker.ics"' },
  });
}
