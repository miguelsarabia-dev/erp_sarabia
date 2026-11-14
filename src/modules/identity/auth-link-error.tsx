"use client";

import { useEffect } from "react";

export function AuthLinkError() {
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.get("error_code") !== "otp_expired") return;
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );
    window.location.replace(
      "/login?message=El+enlace+de+correo+ya+se+us%C3%B3+o+expir%C3%B3.+Solicita+una+nueva+invitaci%C3%B3n.",
    );
  }, []);
  return null;
}
