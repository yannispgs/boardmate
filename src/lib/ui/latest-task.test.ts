import { describe, expect, it } from "vitest";

import { createLatestTask } from "./latest-task";

describe("createLatestTask", () => {
  it("keeps a task current until another one starts", () => {
    const tasks = createLatestTask();
    const first = tasks.start();

    expect(first()).toBe(true);

    const second = tasks.start();

    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it("outdates every task started so far on cancel", () => {
    const tasks = createLatestTask();
    const upload = tasks.start();
    tasks.cancel();

    expect(upload()).toBe(false);
    expect(tasks.start()()).toBe(true);
  });

  it("keeps trackers apart", () => {
    const one = createLatestTask();
    const other = createLatestTask();
    const task = one.start();
    other.cancel();

    expect(task()).toBe(true);
  });
});
