// Run the tutor locally: node scripts/dev_server.mjs  (port 8787)
// With ANTHROPIC_API_KEY set (or `ant auth login`), it calls Claude Haiku 5.5.
// With MOCK=1 it answers with a canned reply, so the page can be tried for free.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { createTutor } from "../lib/tutor.mjs";
import { limiterFromEnv } from "../lib/limits.mjs";

const book = JSON.parse(readFileSync(new URL("../index/public-econ.json", import.meta.url), "utf8"));
const mock = { messages: { create: async (req) => ({
  content: [{ type: "text", text: "(Mock reply.) Before I explain: what do you think happens to the polluter's output if the tax is set above marginal damage? Section 5.3 sets this up [1]." }],
  stop_reason: "end_turn", usage: { input_tokens: 4800, output_tokens: 60 },
}) } };
const tutor = createTutor({
  books: { "public-econ": book },
  client: process.env.MOCK ? mock : new Anthropic({ maxRetries: 1, timeout: 30_000 }),
  limiter: limiterFromEnv(process.env),
  env: { TUTOR_ALLOWED_ORIGINS: "*", ...process.env },
});

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(`http://localhost${req.url}`, {
    method: req.method, headers: { ...req.headers, "x-real-ip": "127.0.0.1" },
    body: ["GET", "HEAD", "OPTIONS"].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  const r = await tutor.handle(request);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8787, () => console.log(`tutor on http://localhost:8787 (${process.env.MOCK ? "mock" : "Claude Haiku 5.5"})`));
