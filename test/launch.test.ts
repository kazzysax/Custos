import { describe, expect, it } from "vitest";
import { planOrder } from "../src/launch.ts";

const NOW = new Date("2026-12-22T10:00:00Z");

describe("planOrder", () => {
  it("accepts owner/name and a GitHub URL", () => {
    expect(planOrder({ repo: "kazzysax/CEREBRA", commits: 5 }, NOW).repo).toBe("https://github.com/kazzysax/CEREBRA");
    expect(planOrder({ repo: "https://github.com/kazzysax/CEREBRA.git", commits: 5 }, NOW).repo).toBe("https://github.com/kazzysax/CEREBRA");
  });

  it("builds a commit-count order", () => {
    const order = planOrder({ repo: "a/b", commits: 7 }, NOW);
    expect(order.args).toEqual(expect.arrayContaining(["shift", "--repo", order.repo, "--last", "7"]));
    expect(order.name).toMatch(/^b-\d+$/);
  });

  it("builds an hours order", () => {
    expect(planOrder({ repo: "a/b", hours: 6 }, NOW).args).toEqual(expect.arrayContaining(["--hours", "6"]));
  });

  it.each([
    [{ repo: "../../x", commits: 1 }],
    [{ repo: "a/..", commits: 1 }],
    [{ repo: "https://evil.com/a/b", commits: 1 }],
    [{ repo: "a/b; rm -rf /", commits: 1 }],
    [{ repo: 5, commits: 1 }],
    [{ repo: "a/b" }],
    [{ repo: "a/b", commits: 0 }],
    [{ repo: "a/b", commits: 31 }],
    [{ repo: "a/b", commits: 1.5 }],
    [{ repo: "a/b", hours: 0 }],
    [{ repo: "a/b", hours: 25 }],
    [{ repo: "a/b", hours: "6" }],
    [null],
  ])("rejects %j", (input) => {
    expect(() => planOrder(input, NOW)).toThrow();
  });
});
