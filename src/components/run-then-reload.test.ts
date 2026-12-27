import { afterEach, describe, expect, it, vi } from "vitest";

import { runThenReload } from "./run-then-reload";

function harness(load: () => Promise<void> = async () => {}) {
  const calls: string[] = [];
  const setError = vi.fn((message: string | null) => {
    calls.push(`error:${message}`);
  });

  return {
    calls,
    setError,
    load: vi.fn(async () => {
      calls.push("load");
      await load();
    }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("runThenReload", () => {
  it("clears the error, runs the action, then reloads", async () => {
    const h = harness();
    const action = vi.fn(async () => {
      h.calls.push("action");
    });

    await runThenReload(action, "raté", h);

    expect(h.calls).toEqual(["error:null", "action", "load"]);
  });

  it("shows the fixed failure text after the reload", async () => {
    const h = harness();

    await runThenReload(
      async () => {
        throw new Error("rpc");
      },
      "Action impossible.",
      h,
    );

    expect(h.calls).toEqual(["error:null", "load", "error:Action impossible."]);
  });

  it("chooses the text from the error, and keeps it over the reload's own", async () => {
    const h = harness(async () => {
      h.setError("Lecture impossible.");
    });

    await runThenReload(
      async () => {
        throw new Error("BMSRV");
      },
      error => `refus ${(error as Error).message}`,
      h,
    );

    expect(h.calls.at(-1)).toBe("error:refus BMSRV");
  });

  it("sends the cause to the logs, whatever the screen says", async () => {
    const send = vi.fn(async (_url: string, _init: RequestInit) => {
      return new Response();
    });
    vi.stubGlobal("fetch", send);

    await runThenReload(
      async () => {
        throw new Error("rpc");
      },
      "Action impossible.",
      harness(),
    );

    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[1].body).toContain("list-action");
  });
});
