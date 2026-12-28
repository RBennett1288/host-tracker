import type { NextRequest } from "next/server";
import { GUIDE_KEY } from "@/lib/guide";
import { guestDb } from "@/lib/supabase";

// A photo from a guest guide. Storage only hands it over when the request carries that guide's key.
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params, section = request.nextUrl.searchParams.get("s");
  const gone = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!GUIDE_KEY.test(key) || (section && !/^[0-9a-f-]{36}$/i.test(section))) return gone();
  const supabase = guestDb({ "x-guide-key": key });
  const { data: path } = await supabase.rpc("guide_photo", { guide_key: key, section });
  if (!path) return gone();
  const { data, error } = await supabase.storage.from("property-photos").createSignedUrl(path as string, 600);
  if (error) {
    console.error("guide photo failed", error.message);
    return gone();
  }
  return new Response(null, { status: 307, headers: { location: data.signedUrl, "cache-control": "private, max-age=300" } });
}
