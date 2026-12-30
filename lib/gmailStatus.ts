export type MailRow = { created_at: string; seen_at: string | null };

/** Whether a host's Gmail is really sending. Having a key only means they began: "working" needs to have heard from it lately. */
export function gmailState(row: MailRow | null, now = Date.now()): "off" | "waiting" | "never" | "working" | "stopped" {
  if (!row) return "off";
  const hours = (t: string) => (now - new Date(t).getTime()) / 36e5;
  if (row.seen_at) return hours(row.seen_at) > 26 ? "stopped" : "working";
  return hours(row.created_at) > 2 ? "never" : "waiting";
}
