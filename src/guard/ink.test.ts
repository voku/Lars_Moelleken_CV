import { describe, expect, it } from "vitest";
import { BoxIndex, planRounds } from "./ink";

const box = (left: number, top: number, size: number) => ({ left, top, right: left + size, bottom: top + size });

describe("Index of boxes", () => {
  it("finds what shares some area with a box, whatever its size", () => {
    const index = new BoxIndex<string>();
    index.add(box(0, 0, 10), "small");
    index.add(box(500, 500, 10), "elsewhere");
    index.add(box(-1e6, -1e6, 1e8), "giant");
    expect(new Set([...index.near(box(5, 5, 10))].map(({ value }) => value))).toEqual(new Set(["small", "giant"]));
    expect(new Set([...index.near(box(-10, -10, 1e8))].map(({ value }) => value))).toEqual(new Set(["small", "elsewhere", "giant"]));
    expect(index.isFull).toBe(false);
  });

  it.each([["small", 10], ["giant", 1e7]])("says so when there is no room for more %s boxes", (_, size) => {
    const index = new BoxIndex<number>();
    for (let number = 0; number < 4_000; number += 1) expect(index.add(box(0, 0, size), number)).toBe(true);
    expect(index.isFull).toBe(false);
    expect(index.add(box(0, 0, size), 4_000)).toBe(false);
    expect(index.isFull).toBe(true);
  });

  it("leaves no empty round behind for a piece that found no room", () => {
    const tooMuch = { id: 1, boxes: [...Array.from({ length: 4_001 }, () => box(0, 0, 10)), box(900, 900, 10)] };
    expect(planRounds([tooMuch, { id: 2, boxes: [box(900, 900, 10)] }], 8)).toEqual([[2]]);
  });

  it("never draws two texts in one place without each other in one round, not even on a full page", () => {
    const signs = Array.from({ length: 4_000 }, (_, id) => ({ id, boxes: [box((id % 64) * 1.5, Math.floor(id / 64) * 1.5, 1)] }));
    const words = [4_000, 4_001].map((id) => ({ id, boxes: [box(0, 0, 90)] }));
    expect(planRounds(words, 8)).toEqual([[4_000], [4_001]]);
    for (const round of planRounds([...signs, ...words], 8)) expect(round.filter((id) => id >= 4_000).length).toBeLessThan(2);
  });
});
