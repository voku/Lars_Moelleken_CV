import wasmUrl from "@wllama/wllama/esm/wasm/wllama.wasm?url";
import compatWasmUrl from "@wllama/wllama-compat/wasm/wllama.wasm?url";
import { TEMPERATURE } from "./openAiModel";
import type { ChatModel } from "./model";

/** Same weights as the "Qwen3 1.7B" rows of the experiment. */
const BROWSER_MODEL = {
  id: "qwen3-1.7b",
  url: "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/ff7d5e87ccacec820d2a15d2d609a40dee35488c/Qwen3-1.7B-Q4_K_M.gguf",
} as const;

/** Many browsers have the API without a usable graphics card behind it, so this asks for an adapter. */
export async function hasWebGpu(): Promise<boolean> {
  const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
  return Boolean(await gpu?.requestAdapter().catch(() => null));
}

/** Latest listener for download progress. The model is loaded once, but the panel that shows it can come and go. */
let report: (percent: number) => void = () => {};
let loading: Promise<ChatModel> | null = null;

/** Loads the model once per page. Later calls get the loaded model. The signal ends the download. */
export function browserModel(onProgress: (percent: number) => void, signal: AbortSignal): Promise<ChatModel> {
  report = onProgress;
  if (!loading) {
    const started = loading = load(signal);
    const forget = () => { if (loading === started) loading = null; };
    signal.addEventListener("abort", forget);
    started.then(() => signal.removeEventListener("abort", forget), forget);
  }
  return loading;
}

/** Runs llama.cpp inside the visitor's browser. Page text and answers never leave the machine. */
async function load(signal: AbortSignal): Promise<ChatModel> {
  const { LoggerWithoutDebug, Wllama } = await import("@wllama/wllama");
  const engine = new Wllama({ default: wasmUrl }, { logger: LoggerWithoutDebug });
  // Safari needs this second build. Without the line, wllama would fetch it from a CDN.
  engine.setCompat({ wasm: compatWasmUrl });
  await engine.loadModelFromUrl(BROWSER_MODEL.url, {
    n_ctx: 4096,
    reasoning_budget_tokens: 0,
    default_template_kwargs: { enable_thinking: false },
    signal,
    progressCallback: ({ loaded, total }) => report(total > 0 ? Math.round((loaded / total) * 100) : 0),
  });
  if (signal.aborted) {
    await engine.exit();
    throw signal.reason;
  }
  // One answer at a time. A run that was stopped may still be writing its last one.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = last.then(work, work);
    last = turn.catch(() => undefined);
    return turn;
  };
  return {
    id: BROWSER_MODEL.id,
    vision: false,
    complete: (request, seed) => inTurn(async () => {
      const answer = await engine.createChatCompletion({
        messages: request.messages.map(({ role, content }) => ({ role, content })),
        temperature: TEMPERATURE,
        seed,
        max_tokens: request.maxTokens,
        response_format: { type: "json_schema", json_schema: { name: "answer", schema: request.schema } },
      });
      const content = answer.choices[0]?.message.content;
      if (typeof content !== "string") throw new Error("The model answered without any text.");
      return content;
    }),
  };
}
