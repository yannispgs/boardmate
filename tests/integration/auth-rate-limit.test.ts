import { describe, expect, it } from "vitest";

import {
  anonClient,
  authedClient,
  createTestUser,
  deleteTestUser,
} from "./client";
import { localSql } from "./db";

// The counter behind `enforce_rate_limit`: it records requests per key and
// blocks past the threshold, with an escalating (exponential) backoff. Only the
// gate may call it, so it is exercised here as its owner, with durations short
// enough to sit through.

type RateRow = { allowed: boolean; retry_after_s: number };

const uniqueKey = () =>
  `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function hit(
  key: string,
  opts?: { p_max?: number; p_base_block_s?: number },
): RateRow {
  const args = Object.entries(opts ?? {}).map(
    ([name, value]) => `, ${name} => ${value}`,
  );

  return JSON.parse(
    localSql(`select row_to_json(r) from
      public.check_auth_rate_limit(p_key => '${key}'${args.join("")}) r`),
  ) as RateRow;
}

describe("auth rate limit", () => {
  it("allows up to 5 requests then blocks for ~5 minutes", () => {
    const key = uniqueKey();
    for (let i = 1; i <= 5; i++) {
      const r = hit(key);
      expect(r.allowed).toBe(true);
    }
    const sixth = hit(key);
    expect(sixth.allowed).toBe(false);
    // Default base block is 300s; allow a little clock slack.
    expect(sixth.retry_after_s).toBeGreaterThan(290);
    expect(sixth.retry_after_s).toBeLessThanOrEqual(300);
  });

  it("keeps refusing while blocked, without re-escalating immediately", () => {
    const key = uniqueKey();
    for (let i = 1; i <= 5; i++) {
      hit(key);
    }
    const first = hit(key); // triggers the block
    const second = hit(key); // still blocked
    expect(first.allowed).toBe(false);
    expect(second.allowed).toBe(false);
    // The remaining time only counts down (no second escalation yet).
    expect(second.retry_after_s).toBeLessThanOrEqual(first.retry_after_s);
  });

  it("escalates the block exponentially on repeat offences", async () => {
    // Tiny window/block so the block expires fast enough to re-offend in-test.
    const key = uniqueKey();
    const opts = { p_max: 1, p_base_block_s: 1 };

    expect(hit(key, opts).allowed).toBe(true); // 1st in window
    const block1 = hit(key, opts); // 2nd → blocked, ~1s
    expect(block1.allowed).toBe(false);
    expect(block1.retry_after_s).toBeLessThanOrEqual(1);

    await new Promise(r => setTimeout(r, 1200)); // let the 1s block expire

    expect(hit(key, opts).allowed).toBe(true); // fresh window
    const block2 = hit(key, opts); // 2nd offence → ~2s (1 * 2^1)
    expect(block2.allowed).toBe(false);
    expect(block2.retry_after_s).toBeGreaterThan(block1.retry_after_s);
    expect(block2.retry_after_s).toBeLessThanOrEqual(2);
  });

  it("is out of reach of a visitor and of an account", async () => {
    const user = await createTestUser();

    try {
      for (const client of [anonClient(), authedClient(user.accessToken)]) {
        const { data, error } = await client.rpc("check_auth_rate_limit", {
          p_key: uniqueKey(),
        });

        expect(error?.code).toBe("42501");
        expect(data).toBeNull();
      }
    } finally {
      await deleteTestUser(user.id);
    }
  });
});
