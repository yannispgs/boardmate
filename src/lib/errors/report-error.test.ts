import { afterEach, describe, expect, it, vi } from "vitest";

import { CLIENT_ERROR_ENDPOINT } from "./client-error";
import { reportError } from "./report-error";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reportError", () => {
  it("posts the report, kept alive, with the page's path only", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("location", { pathname: "/games", search: "?code=secret" });

    reportError(new Error("boom"), "phase-clocks");

    expect(fetch).toHaveBeenCalledWith(CLIENT_ERROR_ENDPOINT, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: expect.any(String),
    });

    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(JSON.parse(init.body as string)).toMatchObject({
      context: "phase-clocks",
      path: "/games",
      message: "boom",
    });
    expect(init.body).not.toContain("secret");
  });

  it("sends an empty path where there is no page", () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("location", undefined);

    reportError("boom", "ctx");

    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(JSON.parse(init.body as string).path).toBe("");
  });

  it("drops a report the network refuses, without a word", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetch);

    expect(() => reportError("boom", "ctx")).not.toThrow();
    await expect(fetch.mock.results[0]?.value).rejects.toThrow();
  });

  it("drops a report when there is no way to send it", () => {
    vi.stubGlobal("fetch", undefined);

    expect(() => reportError("boom", "ctx")).not.toThrow();
  });
});
