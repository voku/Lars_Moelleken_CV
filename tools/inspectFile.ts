import type { BrowserHost } from "./browserHost";
import type { FileResult } from "./inspectBase64";

/** Checks one file the way the website does. A file that cannot be read gives the reason instead. */
export function inspectFile(host: BrowserHost, data: Uint8Array, name?: string): Promise<FileResult> {
  return host.call<FileResult>("tools/inspectBase64.ts", "inspectBase64", Buffer.from(data).toString("base64"), name);
}
