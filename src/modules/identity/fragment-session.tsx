"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useEffect, useRef } from "react";

// Compatibility with Supabase's default email templates. Preferred templates
// exchange token_hash on the server; fragments are never sent in request URLs.
export function FragmentSession() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const access = fragment.get("access_token");
    const refresh = fragment.get("refresh_token");
    if (!access && !refresh) return;
    started.current = true;
    const query = new URLSearchParams(window.location.search);
    const requested = query.get("next");
    const type = fragment.get("type");
    const next =
      requested?.startsWith("/") &&
      !requested.startsWith("//") &&
      !requested.includes("\\")
        ? requested
        : type === "invite" || type === "recovery"
          ? "/login/password"
          : "/";
    // Remove credentials from the address bar before any further navigation.
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      try {
        if (!access || !refresh) throw new Error("Incomplete session");
        const client = createBrowserClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          { auth: { detectSessionInUrl: false } },
        );
        const { error } = await client.auth.setSession({
          access_token: access,
          refresh_token: refresh,
        });
        if (error) throw error;
        const { data, error: verificationError } = await client.auth.getUser();
        if (verificationError || !data.user) throw new Error("Invalid session");
        window.location.replace(next);
      } catch {
        window.location.replace(
          "/login?message=El+enlace+no+es+válido+o+expiró",
        );
      }
    })();
  }, []);
  return null;
}
