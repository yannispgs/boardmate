import { describe, expect, it } from "vitest";

import {
  isLogoImage,
  LOGO_MIME,
  type LogoCheck,
  pastedLogoName,
  resolveLogo,
} from "./logo-image";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

const accept = async (): Promise<LogoCheck> => ({ ok: true });
const refuse = async (): Promise<LogoCheck> => ({
  ok: false,
  reason: "Image inaccessible.",
});

describe("LOGO_MIME", () => {
  it("accepts PNG and JPEG only", () => {
    expect(LOGO_MIME.has("image/png")).toBe(true);
    expect(LOGO_MIME.has("image/jpeg")).toBe(true);
    expect(LOGO_MIME.has("image/gif")).toBe(false);
  });
});

describe("isLogoImage", () => {
  it("recognises a PNG and a JPEG by their first bytes", () => {
    expect(isLogoImage(PNG)).toBe(true);
    expect(isLogoImage(JPEG)).toBe(true);
  });

  it("refuses anything else, a truncated header included", () => {
    expect(isLogoImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe(false);
    expect(isLogoImage(PNG.slice(0, 3))).toBe(false);
    expect(isLogoImage(JPEG.slice(0, 2))).toBe(false);
    expect(isLogoImage(new Uint8Array([0x89, 0x51, 0x4e, 0x47]))).toBe(false);
    expect(isLogoImage(new Uint8Array([0x89, 0x50, 0x4f, 0x47]))).toBe(false);
    expect(isLogoImage(new Uint8Array([0x89, 0x50, 0x4e, 0x48]))).toBe(false);
    expect(isLogoImage(new Uint8Array([0xff, 0xd9, 0xff]))).toBe(false);
    expect(isLogoImage(new Uint8Array([0xff, 0xd8, 0xfe]))).toBe(false);
  });
});

describe("pastedLogoName", () => {
  it("names a pasted image after its type", () => {
    expect(pastedLogoName("image/png")).toBe("collage.png");
    expect(pastedLogoName("image/jpeg")).toBe("collage.jpg");
  });
});

describe("resolveLogo", () => {
  it("keeps the logo already shown when no link is being typed", async () => {
    expect(await resolveLogo("https://a/logo.png", false, "x", refuse)).toEqual(
      { ok: true, url: "https://a/logo.png" },
    );
  });

  it("saves no logo when the link field was emptied", async () => {
    expect(await resolveLogo("https://a/logo.png", true, "  ", refuse)).toEqual(
      { ok: true, url: null },
    );
  });

  it("checks the typed link again, and keeps it trimmed when it holds", async () => {
    expect(await resolveLogo(null, true, " https://b/l.png ", accept)).toEqual({
      ok: true,
      url: "https://b/l.png",
    });
    expect(await resolveLogo(null, true, "https://b/l.png", refuse)).toEqual({
      ok: false,
      reason: "Image inaccessible.",
    });
  });
});
