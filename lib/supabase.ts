import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const KEEP_COOKIE = "ht_keep";
/** Which signed-up device this browser is, for notifications. */
export const PUSH_COOKIE = "ht_push";

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

// The sign-in cookie is only ever read on the server, so page scripts can't touch it.
export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production" && !!supabaseUrl?.startsWith("https://"),
  path: "/",
};

/** When "Keep me signed in" is off, drop the expiry so the cookie ends with the browser. */
export function forgetful(options: CookieOptions, keep: string | undefined): CookieOptions {
  if (keep !== "0" || options.maxAge === 0) return options;
  const { maxAge: _maxAge, expires: _expires, ...rest } = options;
  return rest;
}

export async function db() {
  const jar = await cookies();
  return createServerClient(supabaseUrl!, supabaseKey!, {
    cookieOptions,
    cookies: {
      getAll: () => jar.getAll(),
      setAll(list) {
        try {
          const keep = jar.get(KEEP_COOKIE)?.value;
          for (const { name, value, options } of list) jar.set(name, value, forgetful(options, keep));
        } catch {
          // Pages can't set cookies while drawing; proxy.ts has already refreshed them.
        }
      },
    },
  });
}

/** For pages opened with a private link and no sign-in. It can only do what a signed-out visitor can. */
export const guestDb = (headers: Record<string, string> = {}) => createClient(supabaseUrl!, supabaseKey!, { auth: { persistSession: false }, global: { headers } });

/** The signed-in person, or off to the sign-in page. */
export async function requireUser() {
  const supabase = await db();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/sign-in");
  return { supabase, userId: data.claims.sub, email: (data.claims.email as string) ?? "" };
}
