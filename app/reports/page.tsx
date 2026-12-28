import type { Metadata } from "next";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { startOf } from "@/lib/reports";
import View from "./View";

export const metadata: Metadata = { title: "Reports · Host Tracker" };

export default async function Page() {
  const { region, homes, allHomes, today, workspace } = await loadBoard(undefined, true);
  return (
    <Shell on="reports" region={region} title="Reports" sub="How your bookings are going">
      <View key={workspace.id} today={today} hidden={allHomes.length > homes.length} homes={homes.map((h) => ({ id: h.id, name: h.name, since: startOf(h.since, h.stays), stays: h.stays }))} />
    </Shell>
  );
}
