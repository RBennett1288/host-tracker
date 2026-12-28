import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { guestDb } from "@/lib/supabase";
import { GUIDE_KEY, type Guide } from "@/lib/guide";
import GuideView from "../GuideView";

// Guests open this with no sign-in: the long key in the address is the way in, and all it
// opens is one home's guide. A guide that's switched off looks like it doesn't exist.
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ key: string }> };

const load = cache(async (key: string): Promise<Guide> => {
  if (!GUIDE_KEY.test(key)) notFound();
  const { data, error } = await guestDb().rpc("guide_page", { guide_key: key });
  if (error) throw new Error("guide_page: " + error.message);
  if (!data) notFound();
  return data as Guide;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await load((await params).key);
  return { title: `${name}, guest guide`, description: "Everything you need for your stay.", appleWebApp: { title: name }, manifest: null };
}
export default async function Page({ params }: Props) {
  const { key } = await params;
  return <GuideView g={await load(key)} pic={(s) => `/guide/${key}/photo${s ? `?s=${s}` : ""}`} />;
}
