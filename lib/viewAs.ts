import "server-only";
import { redirect } from "next/navigation";
import { loadWorkspace } from "./workspace";

const ID = /^[0-9a-f-]{36}$/i;

/** One of this host's own cleaners, for "View as". Anyone else's goes back to Today. */
export async function viewedCleaner(id: string) {
  const { supabase, cleaners } = await loadWorkspace();
  const cleaner = cleaners.find((c) => c.id === id);
  if (!cleaner) redirect("/");
  return { supabase, cleaner, base: `/view/${cleaner.id}` };
}

/** Asks for what that cleaner sees. The database checks this host runs their homes. */
export async function viewAs<T>(id: string, fn: "view_home" | "view_job" | "view_pay", clean?: string) {
  const seen = await viewedCleaner(id);
  if (clean !== undefined && !ID.test(clean)) redirect(seen.base);
  const { data, error } = await seen.supabase.rpc(fn, { cleaner: id, ...(clean !== undefined && { clean }) });
  if (error) throw new Error(`${fn}: ${error.message}`);
  if (!data) redirect(clean === undefined ? "/" : seen.base);
  return { ...seen, data: data as T };
}
