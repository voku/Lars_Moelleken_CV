import { inspectFile } from "../src/guard/inspect";
import { UnreadableFileError, type Inspection } from "../src/guard/types";

export type FileResult = Inspection | { readonly problem: UnreadableFileError["problem"] };

/** Runs inside the browser of `browserHost.ts`, where files arrive as text. */
export async function inspectBase64(base64: string, name?: string): Promise<FileResult> {
  try {
    return await inspectFile(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer, { name });
  } catch (error) {
    if (error instanceof UnreadableFileError) return { problem: error.problem };
    throw error;
  }
}
