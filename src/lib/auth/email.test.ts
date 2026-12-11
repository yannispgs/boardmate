import { describe, expect, it } from "vitest";

import { EMAIL_RE } from "@/lib/auth/email";

describe("EMAIL_RE", () => {
  it("accepts a plain address", () => {
    expect(EMAIL_RE.test("a@b.fr")).toBe(true);
  });

  it("refuses a missing domain dot or a space", () => {
    expect(EMAIL_RE.test("a@b")).toBe(false);
    expect(EMAIL_RE.test("a b@c.fr")).toBe(false);
  });
});
