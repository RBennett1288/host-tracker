import { createClient } from "@supabase/supabase-js";
import { parseConfirmation } from "@/lib/airbnbMail";
import { supabaseKey, supabaseUrl } from "@/lib/supabase";

// Called by the script in a host's own Google account (app/gmail). The database checks
// the key, which can only fill blanks on that host's Airbnb stays. The emails aren't kept.
export async function POST(request: Request) {
  const key = request.headers.get("x-mail-key") ?? "";
  if (!/^[0-9a-f-]{72}$/.test(key)) return Response.json({ error: "no" }, { status: 401 });
  const body = await request.text();
  if (body.length > 2_000_000) return Response.json({ error: "too big" }, { status: 413 });
  let emails: unknown;
  try {
    emails = JSON.parse(body)?.emails;
  } catch {}
  if (!Array.isArray(emails) || emails.length > 100) return Response.json({ error: "bad request" }, { status: 400 });

  const items = emails.flatMap((e) =>
    (typeof e?.subject === "string" && typeof e?.text === "string" && parseConfirmation(e.subject, e.text)) || []);
  const supabase = createClient(supabaseUrl!, supabaseKey!, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("mail_fill", { key, items });
  if (error) {
    console.error("mail_fill failed", error.code, error.message);
    return Response.json({ error: "no" }, { status: error.code === "28000" ? 401 : 500 });
  }
  if (items.length < emails.length) console.error("unread confirmation emails:", emails.length - items.length);
  return Response.json({ read: items.length, filled: data });
}
