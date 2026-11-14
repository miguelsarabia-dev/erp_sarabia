import { NextResponse, type NextRequest } from "next/server";
import { localAuthEnabled } from "@/modules/identity/local";
import { authClient } from "@/modules/identity/supabase";
import type { EmailOtpType } from "@supabase/supabase-js";
export async function GET(request: NextRequest) {
  if (localAuthEnabled())
    return NextResponse.redirect(new URL("/login", request.url));
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const token = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const requested = searchParams.get("next") ?? "/";
  const next =
    requested.startsWith("/") &&
    !requested.startsWith("//") &&
    !requested.includes("\\")
      ? requested
      : "/";
  // Default Supabase emails return tokens in a fragment, invisible to this
  // handler. The login client exchanges them into SSR cookies.
  if (!code && !token)
    return NextResponse.redirect(
      new URL(
        `/login?next=${encodeURIComponent(next)}`,
        process.env.NEXT_PUBLIC_APP_URL ?? request.url,
      ),
    );
  const client = await authClient();
  let success = false;
  if (code) {
    const { error } = await client.auth.exchangeCodeForSession(code);
    success = !error;
  } else if (
    token &&
    type &&
    ["invite", "recovery", "magiclink", "email"].includes(type)
  ) {
    const { error } = await client.auth.verifyOtp({
      token_hash: token,
      type: type as EmailOtpType,
    });
    success = !error;
  }
  return NextResponse.redirect(
    new URL(
      success ? next : "/login?message=El+enlace+no+es+válido+o+expiró",
      process.env.NEXT_PUBLIC_APP_URL ?? request.url,
    ),
  );
}
