import { isIP } from "node:net";

/** Where a request comes from, as far as the headers in front of us say. */
export interface ClientOrigin {
  ip: string | null;
  country: string | null;
  city: string | null;
  userAgent: string | null;
}

/** Vercel sends the city percent-encoded (« Saint-%C3%89tienne »). */
function decodeCity(raw: string | null): string | null {
  if (!raw) {
    return null;
  }

  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * The visitor's IP, country, city and browser. On Vercel the IP is the first
 * address of `x-forwarded-for` (the ones after it are proxies), and the
 * country and city come from Vercel's own geolocation headers; locally none of
 * these exist and everything but the browser is `null`. An IP that does not
 * parse is dropped rather than handed to the database's `inet`.
 */
export function clientOrigin(h: Headers): ClientOrigin {
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    null;

  return {
    ip: ip && isIP(ip) ? ip : null,
    country: h.get("x-vercel-ip-country") || null,
    city: decodeCity(h.get("x-vercel-ip-city")),
    userAgent: h.get("user-agent") || null,
  };
}
