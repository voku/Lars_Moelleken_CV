/**
 * Tells Bing and the other search engines behind IndexNow which pages changed. Google does not take part.
 *
 *     node tools/indexnow.ts changed dist/sitemap.xml   # prints the pages that are new or newer than those online
 *     node tools/indexnow.ts send '["https://…"]'       # reports them, once the new version is online
 */
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const SITE = "https://voku.github.io/Lars_Moelleken_CV/";
/** Proves that the report comes from this site, because the same key is in `public/`. It is meant to be public. */
export const KEY = "e96b3a73f3604811b8882c10d7b52a9c";

function lastChanges(sitemap: string): Map<string, string> {
  return new Map(sitemap.split("<url>").slice(1).map((entry) => [/<loc>(.*?)<\/loc>/.exec(entry)?.[1] ?? "", /<lastmod>(.*?)<\/lastmod>/.exec(entry)?.[1] ?? ""]));
}

export function changedPages(online: string, built: string): string[] {
  const known = lastChanges(online);
  return [...lastChanges(built)].filter(([url, day]) => known.get(url) !== day).map(([url]) => url);
}

/** Without the sitemap that is online, nobody knows what changed. Then nothing is reported. */
async function printChanged(file: string): Promise<void> {
  const response = await fetch(`${SITE}sitemap.xml`);
  if (!response.ok) throw new Error(`The sitemap online answered with ${response.status}.`);
  console.log(JSON.stringify(changedPages(await response.text(), readFileSync(file, "utf-8"))));
}

interface Target {
  readonly site: string;
  readonly endpoint: string;
  readonly pause: number;
}

export async function send(urls: readonly string[], { site, endpoint, pause }: Target = { site: SITE, endpoint: "https://api.indexnow.org/indexnow", pause: 15_000 }): Promise<number> {
  const keyLocation = `${site}${KEY}.txt`;
  // IndexNow fetches the key. After the first deployment it can take a moment until it is online.
  for (let attempt = 1; !(await fetch(keyLocation)).ok; attempt += 1) {
    if (attempt === 8) throw new Error(`${keyLocation} is not online.`);
    await wait(pause);
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(site).host, key: KEY, keyLocation, urlList: urls }),
  });
  if (!response.ok) throw new Error(`IndexNow answered with ${response.status}: ${await response.text()}`);
  return response.status;
}

if (import.meta.main) {
  const [command, argument = ""] = process.argv.slice(2);
  if (command === "changed") await printChanged(argument);
  else if (command === "send") console.log(`IndexNow answered with ${await send(JSON.parse(argument) as string[])}.`);
  else throw new Error("Use changed or send.");
}
