import { createHash, timingSafeEqual } from "node:crypto";

export function googleOAuthCookieName(state: string, secure: boolean) {
  return `${secure ? "__Host-" : ""}lumigap-google-${createHash("sha256").update(state).digest("hex").slice(0, 24)}`;
}

export function hasGoogleOAuthBrowserBinding(cookieHeader: string | undefined, state: string, secure: boolean) {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(state)) return false;
  const name = googleOAuthCookieName(state, secure);
  const value = cookieHeader?.split(";").map(item => item.trim()).find(item => item.startsWith(`${name}=`))?.slice(name.length + 1);
  if (!value || !/^[A-Za-z0-9_-]{32,128}$/.test(value) || value.length !== state.length) return false;
  return timingSafeEqual(Buffer.from(value), Buffer.from(state));
}
