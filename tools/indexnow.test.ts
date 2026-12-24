import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { PAGES, renderSitemap } from "../src/seo/pages";
import { changedPages, KEY, send } from "./indexnow";

let server: Server | undefined;
afterEach(() => server?.close());

/** Stands in for the site and for IndexNow. The key file is missing for the first requests, as right after a deployment. */
async function standIn({ missing = 0, answer = 200 } = {}) {
  const requests: string[] = [];
  let left = missing;
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (part) => { body += part; }).on("end", () => {
      requests.push(`${request.method} ${request.url} ${body}`.trim());
      if (request.method === "GET" && left > 0) {
        left -= 1;
        response.statusCode = 404;
      } else if (request.method === "POST") response.statusCode = answer;
      response.end();
    });
  });
  await new Promise<void>((ready) => server!.listen(0, "127.0.0.1", ready));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { requests, origin, target: { site: `${origin}/cv/`, endpoint: `${origin}/indexnow`, pause: 1 } };
}

describe("IndexNow", () => {
  it("publishes the key that it sends", () => {
    expect(readFileSync(new URL(`../public/${KEY}.txt`, import.meta.url), "utf-8")).toBe(KEY);
  });

  it("reports only pages that are new or have a new date", () => {
    const sitemap = renderSitemap();
    const { url, updated } = PAGES.check.en;
    expect(changedPages(sitemap, sitemap)).toEqual([]);
    const [before, after] = sitemap.split(`<loc>${url}</loc>`) as [string, string];
    expect(changedPages(`${before}<loc>${url}</loc>${after.replace(updated, "2020-01-01")}`, sitemap)).toEqual([url]);
    expect(changedPages("<urlset></urlset>", sitemap)).toHaveLength(4);
  });

  it("waits until the key is online and then sends the pages", async () => {
    const { requests, origin, target } = await standIn({ missing: 2, answer: 202 });
    expect(await send([`${origin}/cv/en/`], target)).toBe(202);
    expect(requests.slice(0, 3)).toEqual(Array(3).fill(`GET /cv/${KEY}.txt`));
    expect(JSON.parse(requests[3]!.replace("POST /indexnow ", ""))).toEqual({
      host: new URL(origin).host, key: KEY, keyLocation: `${origin}/cv/${KEY}.txt`, urlList: [`${origin}/cv/en/`],
    });
  });

  it("says so when the key never appears or the report is refused", async () => {
    await expect(send([], (await standIn({ missing: 99 })).target)).rejects.toThrow(/is not online/);
    server?.close();
    await expect(send([], (await standIn({ answer: 403 })).target)).rejects.toThrow(/403/);
  });
});
