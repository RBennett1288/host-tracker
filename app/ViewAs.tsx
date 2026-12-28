import { loadWorkspace } from "@/lib/workspace";
import Switcher from "./Switcher";

/** At the top of every page a host sees: look at the app as someone on the team. */
export default async function ViewAs({ on }: { on?: string }) {
  const { workspace: w, isOwner, cleaners } = await loadWorkspace();
  if (!w.setup_done_at) return null;
  return <Switcher on={on} managers={isOwner ? w.managers.filter((m) => m.user_id).map((m) => m.name) : []}
    people={cleaners.map((c) => ({ id: c.id, name: c.name, joined: !!c.user_id }))} />;
}
