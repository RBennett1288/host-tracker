import { createClient } from "@supabase/supabase-js";
import { runSync } from "@/lib/sync";
import { supabaseKey, supabaseUrl } from "@/lib/supabase";

export const maxDuration = 60;

// Called by Supabase's hourly timer. The token is checked by the database, and
// without a good one there is nothing this route can read or change.
export async function POST(request: Request) {
  const token = request.headers.get("x-sync-token") ?? "";
  if (!/^[0-9a-f-]{72}$/.test(token)) return Response.json({ error: "no" }, { status: 401 });
  const supabase = createClient(supabaseUrl!, supabaseKey!, { auth: { persistSession: false } });
  try {
    return Response.json(await runSync(supabase, token));
  } catch (e) {
    console.error("sync failed", (e as Error).message);
    return Response.json({ error: "no" }, { status: 401 });
  }
}
