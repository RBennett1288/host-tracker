import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { todayIn } from "@/lib/dates";
import { firstDraft } from "@/lib/setup";
import { loadWorkspace } from "@/lib/workspace";
import Setup from "./Setup";

/** Only for a host's first visit. After that, everything here is changed in Settings. */
export default async function Page() {
  const { workspace: w } = await loadWorkspace();
  if (w.setup_done_at) redirect("/settings");
  return <Setup initial={firstDraft(randomUUID())} workspaceId={w.id} today={todayIn(w.time_zone)}
    you={{ name: w.host_name, country: w.country, currency: w.currency, zone: w.time_zone, taxName: w.tax_name, taxRate: w.tax_rate == null ? "" : String(w.tax_rate) }} />;
}
