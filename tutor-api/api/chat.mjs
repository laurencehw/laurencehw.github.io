// Vercel Function: POST /api/chat answers one question; GET lists books and chapters.
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { createTutor } from "../lib/tutor.mjs";
import { limiterFromEnv } from "../lib/limits.mjs";

const BOOK_IDS = ["public-econ"];
const books = Object.fromEntries(BOOK_IDS.map((id) => [
  id, JSON.parse(readFileSync(new URL(`../index/${id}.json`, import.meta.url), "utf8")),
]));

const tutor = createTutor({
  books,
  // Reads ANTHROPIC_API_KEY from the environment. One retry, 30-second timeout.
  client: new Anthropic({ maxRetries: 1, timeout: 30_000 }),
  limiter: limiterFromEnv(process.env),
  env: process.env,
});

export default { fetch: (request) => tutor.handle(request) };
