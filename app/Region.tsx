"use client";

import { createContext, useContext, useMemo } from "react";
import { moneyFormat, type Region } from "@/lib/region";

const Ctx = createContext<Region>({ country: "AU", currency: "AUD", zone: "Australia/Sydney" });
export const useRegion = () => useContext(Ctx);
export function useMoney() {
  const { country, currency } = useRegion();
  return useMemo(() => moneyFormat({ country, currency }), [country, currency]);
}
export default function RegionProvider({ value, children }: { value: Region; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
