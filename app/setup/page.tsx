import { randomUUID } from "node:crypto";
import { todayIn } from "@/lib/dates";
import { blankDraft, rowsToDraft } from "@/lib/setup";
import { moneyFormat } from "@/lib/region";
import { loadWorkspace } from "@/lib/workspace";
import Setup from "./Setup";

export default async function Page() {
  const { workspace, properties, cleaners } = await loadWorkspace();
  const done = !!workspace.setup_done_at;
  const draft = done ? rowsToDraft(workspace, properties, cleaners) : blankDraft(randomUUID(), randomUUID());
  return <Setup initial={draft} done={done} workspaceId={workspace.id} symbol={moneyFormat(workspace).symbol} today={todayIn(workspace.time_zone)} />;
}
