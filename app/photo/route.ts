import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase";

// /photo?p=<path> — hands back a short-lived link, but only if the signed-in
// person is allowed to see that photo (storage security decides).
export async function GET(request: NextRequest) {
  const { supabase } = await requireUser();
  const path = request.nextUrl.searchParams.get("p") ?? "";
  const bucket = { clean: "clean-photos", receipt: "receipts", invoice: "invoices" }[request.nextUrl.searchParams.get("b") ?? ""] ?? "property-photos";
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 600);
  if (!data) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { "cache-control": "private, max-age=300" } });
}
