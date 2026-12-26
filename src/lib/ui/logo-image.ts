/**
 * What the boardgame form accepts as a logo, and which logo it saves.
 *
 * The app is private (auth-gated), so the checks are about "is this a real
 * PNG/JPEG image" for UX, not security. Fetching and rendering a link stay in
 * the form; deciding what its bytes are, and which logo a submit ends up
 * with, live here.
 *
 * Pure: no vendor types, unit-tested.
 */

/** Image MIME types accepted everywhere a logo can come in (file/paste). */
export const LOGO_MIME = new Set(["image/png", "image/jpeg"]);

/** The outcome of checking a logo link: fine, or why not. */
export type LogoCheck = { ok: true } | { ok: false; reason: string };

const isPng = (b: Uint8Array): boolean =>
  b.length >= 4 &&
  b[0] === 0x89 &&
  b[1] === 0x50 &&
  b[2] === 0x4e &&
  b[3] === 0x47;

const isJpeg = (b: Uint8Array): boolean =>
  b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Whether the bytes open like a PNG or a JPEG file (their magic number). */
export function isLogoImage(bytes: Uint8Array): boolean {
  return isPng(bytes) || isJpeg(bytes);
}

/** The file name given to an image read from the clipboard, by its type. */
export function pastedLogoName(type: string): string {
  const ext = type === "image/png" ? "png" : "jpg";

  return `collage.${ext}`;
}

/**
 * The logo to save: the one already shown, unless a link is being typed — then
 * that link, checked again with `validate` (none when the field was emptied).
 */
export async function resolveLogo(
  current: string | null,
  typingUrl: boolean,
  typed: string,
  validate: (url: string) => Promise<LogoCheck>,
): Promise<{ ok: true; url: string | null } | { ok: false; reason: string }> {
  if (!typingUrl) {
    return { ok: true, url: current };
  }

  const url = typed.trim();

  if (url === "") {
    return { ok: true, url: null };
  }

  const result = await validate(url);

  return result.ok ? { ok: true, url } : { ok: false, reason: result.reason };
}
