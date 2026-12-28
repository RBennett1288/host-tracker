import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { todayIn } from "@/lib/dates";
import { blankDraft } from "@/lib/setup";
import { moneyFormat } from "@/lib/region";
import { loadWorkspace } from "@/lib/workspace";
import Setup from "./Setup";

/** Only for a host's first visit. After that, everything here is changed in Settings. */
export default async function Page() {
  const { workspace } = await loadWorkspace();
  if (workspace.setup_done_at) redirect("/settings");
  return <Setup initial={blankDraft(randomUUID(), randomUUID())} workspaceId={workspace.id} symbol={moneyFormat(workspace).symbol} today={todayIn(workspace.time_zone)} />;
}
