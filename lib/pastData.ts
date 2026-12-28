import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Known } from "./pastStays";

/** Every booking saved for these homes, to compare a file with. */
export async function loadKnown(supabase: SupabaseClient, ws: string): Promise<(Known & { imported_at: string | null })[]> {
  const all: (Known & { imported_at: string | null })[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("bookings")
      .select("id, property_id, source, ref, guest_name, checkin, checkout, guests, payout, paid_on, cancelled_at, hidden, imported_at")
      .eq("workspace_id", ws).order("id").range(from, from + 999);
    if (error) throw new Error("Could not load bookings: " + error.message);
    all.push(...data);
    if (data.length < 1000) return all;
  }
}
