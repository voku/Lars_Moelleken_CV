/**
 * The CV-Check for the command line. Run: npm run check -- cv.pdf [more files] [--json | --text]
 *
 * Exit code 0: nothing found. 1: hidden text or orders to a machine found, or not everything could be checked. 2: error.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { CHECK_TEXTS } from "../src/check/texts";
import { speaksToMachine } from "../src/guard/instructions";
import { judge } from "../src/guard/verdict";
import { openBrowserHost } from "./browserHost";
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

const quoted = (text: string) => text.replace(/\s+/g, " ");
const host = await openBrowserHost();
const reports: object[] = [];
try {
  process.exitCode = 0;
  for (const file of files) {
    const fail = (message: string) => {
      console.error(`${file}: ${message}`);
      reports.push({ file, problem: message });
      process.exitCode = 2;
    };
    let data: Uint8Array;
    try {
      // npm runs this in the project folder, but the path belongs to the folder it was called from.
      data = await readFile(path.resolve(process.env.INIT_CWD ?? ".", file));
    } catch (error) {
      fail((error as Error).message);
      continue;
    }
    const result = await inspectFile(host, data);
    if ("problem" in result) {
      fail(texts.problems[result.problem]);
      continue;
    }
    const { verdict, openOrders } = judge(result);
    if (verdict !== "clean" && process.exitCode === 0) process.exitCode = 1;
    reports.push({ file, verdict, ...result });
    if (values.text) console.log(result.visibleText);
    if (values.text || values.json) continue;
    console.log(`${file}: ${texts.verdicts[verdict].title}`);
    for (const line of openOrders) console.log(`  ! ${texts.orders}, readable: ${quoted(line)}`);
    for (const { reason, text } of result.hidden) console.log(`  ${speaksToMachine(text) ? "!" : "-"} ${texts.reasons[reason]}: ${quoted(text)}`);
    for (const { place, text } of result.side) if (speaksToMachine(text)) console.log(`  ! ${place}: ${quoted(text)}`);
    for (const limit of result.limits) console.log(`  ? ${texts.limits[limit]}`);
  }
  if (values.json) console.log(JSON.stringify(reports, null, 2));
} finally {
  await host.close();
}
