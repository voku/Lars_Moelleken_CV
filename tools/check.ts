/**
 * The CV-Check for the command line. Run: npm run --silent check -- cv.pdf [more files] [--json | --text]
 *
 * Exit code 0: everything could be checked and nothing suspicious was found. 1: hidden text or orders to a machine found, or
 * something could not be checked. 2: error.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { CHECK_TEXTS } from "../src/check/texts";
import { speaksToMachine } from "../src/guard/instructions";
import { MAX_BYTES, UnreadableFileError } from "../src/guard/types";
import { judge } from "../src/guard/verdict";
import { openBrowserHost, type BrowserHost } from "./browserHost";
import { inspectFile } from "./inspectFile";

const texts = CHECK_TEXTS.en;

function usage(problem: string): never {
  console.error(`${problem}\n\nUsage: npm run check -- <file> [more files] [--json | --text]\n\n  --json  print the whole report as JSON\n  --text  print only the text a person can read`);
  process.exit(2);
}

function options() {
  try {
    return parseArgs({ allowPositionals: true, options: { json: { type: "boolean" }, text: { type: "boolean" } } });
  } catch (error) {
    return usage((error as Error).message);
  }
}

const { values, positionals: files } = options();
if (files.length === 0) usage("No file given.");
if (values.json && values.text) usage("Choose --json or --text, not both.");

/** Escape codes in a file could otherwise clear the screen or fake lines in the terminal. */
const printable = (text: string) => text.replace(/[\0-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]/g, " ");
const quoted = (text: string) => printable(text.replace(/\s+/g, " "));

async function open(): Promise<BrowserHost> {
  try {
    return await openBrowserHost();
  } catch (error) {
    console.error(`The browser that reads the files did not start: ${printable((error as Error).message)}`);
    process.exit(2);
  }
}

/** Checks the size first, because giant files would not fit into memory. */
async function read(file: string): Promise<Uint8Array> {
  // npm runs this in the project folder, but the path belongs to the folder it was called from.
  const place = path.resolve(process.env.INIT_CWD ?? ".", file);
  if ((await stat(place)).size > MAX_BYTES) throw new UnreadableFileError("too_large");
  return readFile(place);
}

let host = await open();
const reports: object[] = [];
process.exitCode = 0;
for (const name of files) {
  const file = quoted(name);
  try {
    const result = await inspectFile(host, await read(name), path.basename(name));
    if ("problem" in result) throw new UnreadableFileError(result.problem);
    const { verdict, openOrders } = judge(result);
    if (verdict !== "clean" && process.exitCode === 0) process.exitCode = 1;
    reports.push({ file: name, verdict, openOrders, ...result });
    if (values.text) {
      console.log(printable(result.visibleText));
      if (openOrders.length > 0) console.error(`${file}: the readable text contains orders to a machine:\n${openOrders.map((line) => `  ! ${quoted(line)}`).join("\n")}`);
    }
    if (values.text || values.json) continue;
    console.log(`${file}: ${texts.verdicts[verdict].title}`);
    for (const line of openOrders) console.log(`  ! ${texts.orders}, readable: ${quoted(line)}`);
    for (const { reason, text } of result.hidden) console.log(`  ${speaksToMachine(text) ? "!" : "-"} ${texts.reasons[reason]}: ${quoted(text)}`);
    for (const { place, text } of result.side) if (speaksToMachine(text)) console.log(`  ! ${quoted(place)}: ${quoted(text)}`);
    const others = result.side.filter(({ text }) => !speaksToMachine(text)).length;
    if (others > 0) console.log(`  i ${texts.sideTitle(others)} that some programs read too, see --json`);
    for (const limit of result.limits) console.log(`  ? ${texts.limits[limit]}`);
  } catch (error) {
    const isKnown = error instanceof UnreadableFileError || typeof (error as NodeJS.ErrnoException).code === "string";
    const problem = error instanceof UnreadableFileError ? texts.problems[error.problem] : isKnown ? (error as Error).message : texts.crashed;
    console.error(`${file}: ${quoted(problem)}`);
    reports.push({ file: name, problem });
    process.exitCode = 2;
    if (isKnown) continue;
    // The page may be gone. The other files get a new one.
    console.error(printable((error as Error).message));
    await host.close().catch(() => undefined);
    host = await open();
  }
}
if (values.json) console.log(JSON.stringify(reports, null, 2).replace(/[\x7f-\x9f\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`));
await host.close();
