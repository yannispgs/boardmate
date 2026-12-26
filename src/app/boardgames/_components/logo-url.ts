import { isLogoImage, type LogoCheck } from "@/lib/ui/logo-image";

/** Resolves true if the browser can render the URL as an image (CORS-proof). */
function loadsAsImage(url: string): Promise<boolean> {
  return new Promise(resolve => {
    const img = new Image();
    const done = (ok: boolean) => {
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
}

/**
 * Validates a logo URL. The app is private (auth-gated), so the goal is "is this
 * a real PNG/JPEG image" for UX, not security. When the remote server allows
 * CORS we read the magic bytes and confirm PNG/JPEG exactly; otherwise we fall
 * back to a render test (the browser loads cross-origin images for display even
 * when it can't read their bytes).
 */
export async function validateLogoUrl(url: string): Promise<LogoCheck> {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "URL invalide." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: "L'URL doit commencer par http:// ou https://.",
    };
  }

  try {
    const res = await fetch(url);

    if (!res.ok) {
      return { ok: false, reason: "Image inaccessible." };
    }

    const bytes = new Uint8Array(await res.arrayBuffer());

    if (isLogoImage(bytes)) {
      return { ok: true };
    }

    return { ok: false, reason: "Le fichier n'est pas un PNG ou un JPEG." };
  } catch {
    // CORS or network error: confirm at least that it renders as an image.
    return (await loadsAsImage(url))
      ? { ok: true }
      : { ok: false, reason: "Image inaccessible ou format non supporté." };
  }
}
