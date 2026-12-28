"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, KEEP_COOKIE, PUSH_COOKIE } from "@/lib/supabase";

/** Which invite link they came in by. */
export type Door = "host" | "cleaner" | "manager";
type Result = { error: string } | { ok: true };

export async function sendCode(email: string): Promise<Result> {
  const address = String(email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return { error: "That email address doesn't look right." };

  const supabase = await db();
  const { error } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } });
  if (!error) return { ok: true };

  console.error("sendCode failed", error.code, error.message);
  if (error.code === "over_email_send_rate_limit" || error.status === 429)
    return { error: "Too many codes sent. Wait a minute, then try again." };
  if (error.code === "email_address_not_authorized")
    return { error: "Supabase can't email this address yet. Set up the email sender (SMTP) in Supabase first." };
  return { error: "We couldn't send the code. Please try again in a minute." };
}

export async function checkCode(email: string, code: string, keep: boolean, to: Door = "host"): Promise<Result> {
  const jar = await cookies();
  jar.set(KEEP_COOKIE, keep ? "1" : "0", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 34560000 });

  const supabase = await db();
  const { error } = await supabase.auth.verifyOtp({
    email: String(email).trim().toLowerCase(),
    token: String(code),
    type: "email",
  });
  if (error) {
    console.error("checkCode failed", error.code, error.message);
    if (error.status === 429) return { error: "Too many tries. Wait a minute, then try again." };
    return { error: "That code is wrong or has expired. Check it, or ask for a new one." };
  }
  redirect(to === "cleaner" ? "/jobs" : to === "manager" ? "/join" : "/");
}

export async function signOut() {
  const supabase = await db(), jar = await cookies();
  // This phone stops getting their notifications too.
  const device = jar.get(PUSH_COOKIE)?.value;
  if (device) {
    await supabase.from("push_devices").delete().eq("id", device);
    jar.delete(PUSH_COOKIE);
  }
  await supabase.auth.signOut({ scope: "local" });
  redirect("/sign-in");
}
