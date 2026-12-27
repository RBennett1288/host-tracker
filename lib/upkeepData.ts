import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Job, Task } from "./upkeep";

const num = (n: unknown) => (n == null ? null : Number(n));
/** The whole schedule, and extra jobs. "openOnly" leaves out finished ones, for the Today page. */
export async function loadUpkeep(supabase: SupabaseClient, ws: string, openOnly = false) {
  let jobs = supabase.from("extra_jobs").select("*").eq("workspace_id", ws);
  if (openOnly) jobs = jobs.or("done_on.is.null,claim.in.(todo,asked)");
  const [t, j] = await Promise.all([
    supabase.from("upkeep_tasks").select("id, property_id, title, every_months, due_on, who, phone, notes, remind, upkeep_log(id, done_on, was_due, created_at)").eq("workspace_id", ws).limit(500),
    jobs.order("logged_on", { ascending: false }).order("created_at", { ascending: false }).limit(300),
  ]);
  for (const x of [t, j]) if (x.error) throw new Error("Could not load maintenance: " + x.error.message);
  return { tasks: t.data as Task[], jobs: (j.data as Job[]).map((x) => ({ ...x, cost: num(x.cost), claim_amount: num(x.claim_amount), claim_got: num(x.claim_got) })) };
}
