import { describe, expect, it, vi } from "vitest";

import { createWriteGate } from "./write-gate";

/** Lets every promise already settled run its course. */
const settle = () => new Promise(resolve => setImmediate(resolve));

describe("write gate", () => {
  it("reads straight away when nothing is being written", async () => {
    const gate = createWriteGate();

    await expect(gate.read(async () => "lu")).resolves.toBe("lu");
  });

  it("hands back what a write returns, and what it throws", async () => {
    const gate = createWriteGate();

    await expect(gate.write(async () => 3)).resolves.toBe(3);

    await expect(
      gate.write(() => Promise.reject(new Error("raté"))),
    ).rejects.toThrow("raté");

    // A failed write holds nobody back.
    await expect(gate.read(async () => "lu")).resolves.toBe("lu");
  });

  it("holds a read until every write in flight has landed", async () => {
    const gate = createWriteGate();
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const fetch = vi.fn(async () => "lu");

    const writes = [
      gate.write(() => first.promise),
      gate.write(() => second.promise),
    ];
    const read = gate.read(fetch);

    first.resolve();
    await settle();

    expect(fetch).not.toHaveBeenCalled();

    second.resolve();
    await Promise.all(writes);

    await expect(read).resolves.toBe("lu");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads again when a write started during the read", async () => {
    const gate = createWriteGate();
    const stale = Promise.withResolvers<string>();
    const fetch = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce("après");

    const read = gate.read(fetch);

    await settle();
    await gate.write(async () => undefined);
    stale.resolve("avant");

    await expect(read).resolves.toBe("après");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("lets a failed read through", async () => {
    const gate = createWriteGate();

    await expect(
      gate.read(() => Promise.reject(new Error("coupé"))),
    ).rejects.toThrow("coupé");
  });
});
