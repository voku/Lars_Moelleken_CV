import { describe, expect, it } from "vitest";
import { bm25Ranking } from "./retrieval";

describe("bm25Ranking", () => {
  it("ranks the document with the query's rare words first", () => {
    const ranking = bm25Ranking("swift app store", [
      { id: "florist", text: "bouquets and flower deliveries for the store" },
      { id: "engineer", text: "professional swift engineer, apps in the app store" },
    ]);
    expect(ranking.map(({ id }) => id)).toEqual(["engineer", "florist"]);
  });

  it("scores a document without any query word 0 and breaks ties by id", () => {
    const ranking = bm25Ranking("swift", [{ id: "b", text: "flowers" }, { id: "a", text: "flowers" }]);
    expect(ranking).toEqual([{ id: "a", score: 0 }, { id: "b", score: 0 }]);
  });
});
