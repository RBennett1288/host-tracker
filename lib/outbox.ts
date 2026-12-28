import "server-only";
import type { loadBoard } from "./board";
import { mainUrl } from "./tell";
import { BLANK_INFO, outbox, type Info, type Log, type Place, type Template } from "./messages";

/** Templates, each home's details for guests, and what's due. */
export async function loadMessages({ supabase, workspace, homes, today }: Awaited<ReturnType<typeof loadBoard>>) {
  const [t, i, l, g, base] = await Promise.all([
    supabase.from("message_templates").select("id, title, body, event, days, created_at").eq("workspace_id", workspace.id).order("position").order("created_at").limit(200),
    supabase.from("guest_info").select("*").eq("workspace_id", workspace.id),
    supabase.from("message_log").select("booking_id, template_id, for_date, skipped, sent_at").eq("workspace_id", workspace.id).order("sent_at", { ascending: false }).limit(1000),
    supabase.from("guest_guides").select("property_id, key").eq("workspace_id", workspace.id).eq("live", true),
    mainUrl(),
  ]);
  for (const x of [t, i, l, g]) if (x.error) throw new Error("Could not load messages: " + x.error.message);
  const info = new Map((i.data as (Info & { property_id: string })[]).map((x) => [x.property_id, x]));
  const links = new Map(g.data!.map((x) => [x.property_id as string, `${base}/guide/${x.key}`]));
  const places: Place[] = homes.map((h) => ({ id: h.id, name: h.name, times: h.times, info: { ...BLANK_INFO, ...info.get(h.id) }, guide: links.get(h.id) ?? "" }));
  const templates = t.data as Template[], log = l.data as Log[];
  return { templates, places, log, ...outbox(homes.flatMap((h) => h.stays), templates, log, today) };
}
