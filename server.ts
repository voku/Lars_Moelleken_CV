/**
 * Local relay for the injection lab. It passes the lab's chat requests to a hosted, OpenAI-compatible
 * model and adds the API key here, so the key never reaches the browser.
 *
 * It answers this machine only. In the lab, choose "My own OpenAI-compatible server" and enter
 * http://localhost:3000/api/v1.
 */
import dotenv from "dotenv";
import express from "express";
import { keyHeader } from "./src/lab/openAiModel";

dotenv.config({ path: ".env.local", quiet: true });

const { LAB_LLM_BASE_URL, LAB_LLM_API_KEY, LAB_LLM_MODEL } = process.env;
const PORT = Number(process.env.API_PORT ?? 3001);
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

if (!LAB_LLM_BASE_URL || !LAB_LLM_MODEL) {
  console.error("Set LAB_LLM_BASE_URL and LAB_LLM_MODEL in .env.local first. See .env.example.");
  process.exit(1);
}

const endpoint = `${LAB_LLM_BASE_URL.replace(/\/+$/, "")}/chat/completions`;
const authorization = keyHeader(LAB_LLM_BASE_URL, LAB_LLM_API_KEY);
const app = express();

// A foreign website must not be able to spend the key by pointing its own host name at this machine.
app.use((request, response, next) => {
  if (LOCAL_HOSTS.has(request.headers.host ?? "")) next();
  else response.status(403).json({ error: "This relay only answers requests from this machine." });
});
app.use(express.json({ limit: "4mb" }));

app.post("/api/v1/chat/completions", async (request, response) => {
  if (!Array.isArray(request.body?.messages)) {
    response.status(400).json({ error: "Expected a JSON chat request with messages." });
    return;
  }
  try {
    const answer = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...authorization,
      },
      body: JSON.stringify({ ...request.body, model: LAB_LLM_MODEL }),
    });
    response.status(answer.status).type("application/json").send(await answer.text());
  } catch (error) {
    response.status(502).json({ error: error instanceof Error ? error.message : "The model could not be reached." });
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Relaying http://localhost:${PORT}/api/v1 to ${endpoint} (${LAB_LLM_MODEL})`);
});
