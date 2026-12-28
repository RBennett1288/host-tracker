import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import GuideView from "@/app/guide/GuideView";
import type { Guide } from "@/lib/guide";
import { requireUser } from "@/lib/supabase";

export const metadata: Metadata = { title: "Guest guide preview · Host Tracker" };

/** The guide as guests would see it, before it's switched on. */
export default async function Page({ params }: { params: Promise<{ home: string }> }) {
  const { home } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(home)) notFound();
  const { supabase } = await requireUser();
  const [guide, main, photos] = await Promise.all([
    supabase.rpc("guide_preview", { prop: home }),
    supabase.from("properties").select("photo_path").eq("id", home).maybeSingle(),
    supabase.from("guide_sections").select("id, photo_path").eq("property_id", home),
  ]);
  if (guide.error) throw new Error("guide_preview: " + guide.error.message);
  if (!guide.data) notFound();
  const pic = (s?: string) => `/photo?p=${encodeURIComponent((s ? photos.data?.find((x) => x.id === s)?.photo_path : main.data?.photo_path) ?? "")}`;
  return <><p className="gd-p"><Link href={`/guides?home=${home}`}>Back to editing</Link> This is what guests see.</p><GuideView g={guide.data as Guide} pic={pic} /></>;
}
