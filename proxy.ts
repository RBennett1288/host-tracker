import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, forgetful, KEEP_COOKIE, supabaseKey, supabaseUrl } from "@/lib/supabase";

// The hourly import (api/sync), Gmail helper (api/mail), calendar links going out and guest guides have no sign-in:
// they carry their own keys. The privacy policy is open to everyone.
// Runs before every page: keeps the sign-in fresh and sends signed-out visitors to sign in.
export async function proxy(request: NextRequest) {
  if (!supabaseUrl || !supabaseKey) {
    return new NextResponse(
      "Host Tracker isn't connected to Supabase yet.\n\nIn Vercel, open Settings > Environment Variables and add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then redeploy.",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        const keep = request.cookies.get(KEEP_COOKIE)?.value;
        for (const { name, value, options } of list) response.cookies.set(name, value, forgetful(options, keep));
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();

  const onSignIn = request.nextUrl.pathname === "/sign-in";
  if (!data?.claims !== onSignIn) {
    const to = NextResponse.redirect(new URL(onSignIn ? (request.nextUrl.searchParams.has("cleaner") ? "/jobs" : request.nextUrl.searchParams.has("manager") ? "/join" : "/") : "/sign-in", request.url));
    for (const c of response.cookies.getAll()) to.cookies.set(c);
    return to;
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/sync$|api/mail$|calendar/[^/]+\\.ics$|guide/|privacy$|_next/static|_next/image|manifest.webmanifest|sw\\.js$|.*\\.(?:png|ico)$).*)"],
};
