// Request handling for the tutor, with its dependencies passed in so tests can
// swap the model client and the limiter for fakes.

import { BookIndex, } from "./search.mjs";
import { systemPrompt, buildMessages, searchQuery } from "./prompt.mjs";
import { MODEL, costUSD } from "./cost.mjs";
import { visitorId } from "./limits.mjs";

const MAX_QUESTION_CHARS = 1200;
const MAX_BODY_BYTES = 40_000;

const LIMIT_MESSAGES = {
  visitor_minute: "That's a lot of questions in a minute. Take a breath, reread the linked section, and try again shortly.",
  visitor_day: "You've reached today's question limit for the tutor. It resets at midnight UTC. The book is always there in the meantime.",
  budget_day: "The tutor has used its budget for today and resets at midnight UTC. The book is always there in the meantime.",
  budget_month: "The tutor has used this month's budget. It resets on the 1st. The book is always there in the meantime.",
};

export function createTutor({ books, client, limiter, env = {} }) {
  const indexes = new Map(Object.entries(books).map(([id, b]) => [id, new BookIndex(b)]));
  const allowed = (env.TUTOR_ALLOWED_ORIGINS || "https://lwilsesamson.com,https://www.lwilsesamson.com")
    .split(",").map((s) => s.trim()).filter(Boolean);

  const cors = (origin) => {
    const ok = origin && (allowed.includes(origin) || allowed.includes("*"));
    return {
      "Access-Control-Allow-Origin": ok ? origin : allowed[0] || "",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
  };
  const json = (status, body, origin) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });

  async function handle(request) {
    const origin = request.headers.get("origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });

    // GET: the books and chapters the page can offer.
    if (request.method === "GET") {
      const list = [...indexes.entries()].map(([id, ix]) => ({
        id, title: ix.book.title, url: ix.book.url,
        chapters: ix.book.chapters.map(({ id, title, url }) => ({ id, title, url })),
      }));
      return json(200, { books: list, enabled: env.TUTOR_ENABLED !== "false" }, origin);
    }
    if (request.method !== "POST") return json(405, { error: "Use POST." }, origin);

    // Browsers send Origin on cross-site POSTs; refuse other sites' pages.
    // (Scripts can fake it, which is why the limits below exist.)
    if (origin && !allowed.includes(origin) && !allowed.includes("*")) {
      return json(403, { error: "This tutor only answers from lwilsesamson.com." }, origin);
    }
    if (env.TUTOR_ENABLED === "false") {
      return json(503, { error: "The tutor is switched off for now. The book is always there." }, origin);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: "That message is too long." }, origin);
    let body;
    try { body = JSON.parse(raw); } catch { return json(400, { error: "Bad request." }, origin); }

    const ix = indexes.get(body.book);
    if (!ix) return json(400, { error: "Unknown book." }, origin);
    const question = typeof body.message === "string" ? body.message.trim() : "";
    if (!question) return json(400, { error: "Ask a question first." }, origin);
    if (question.length > MAX_QUESTION_CHARS) {
      return json(400, { error: `Please keep a question under ${MAX_QUESTION_CHARS} characters.` }, origin);
    }
    const chapter = ix.chapters.has(body.chapter) ? body.chapter : null;

    const ip = (request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    let verdict;
    try {
      verdict = await limiter.admit(visitorId(ip, env.TUTOR_SALT));
    } catch (e) {
      console.error("limiter error", e.message);
      return json(503, { error: "The tutor can't check its limits right now, so it isn't answering. Try again later." }, origin);
    }
    if (verdict !== "ok") return json(429, { error: LIMIT_MESSAGES[verdict] || "Limit reached.", limit: verdict }, origin);

    const history = Array.isArray(body.history) ? body.history : [];
    const passages = ix.search(searchQuery(history, question), { chapter, k: 5, maxWords: 2000 });
    const messages = buildMessages(history, question, passages);

    let res;
    try {
      res = await client.messages.create({
        model: env.TUTOR_MODEL || MODEL,
        max_tokens: 1200,
        output_config: { effort: "low" },
        system: systemPrompt(ix.book.title),
        messages,
      });
    } catch (e) {
      console.error("model error", e.status, e.message);
      const status = e.status === 429 || e.status === 529 ? 503 : 502;
      return json(status, { error: "The tutor couldn't answer just now. Try again in a minute." }, origin);
    }

    const usd = costUSD(res.usage);
    try { await limiter.record(usd); } catch (e) { console.error("record error", e.message); }

    let reply = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (res.stop_reason === "refusal") reply = "I can't help with that one. Try asking about the economics in the book.";
    else if (!reply) reply = "Sorry, I lost my thread there. Could you ask that again, perhaps more briefly?";

    return json(200, {
      reply,
      sources: passages.map((p, i) => ({ n: i + 1, chapter: p.chapter, section: p.section, url: p.url })),
      usage: { input_tokens: res.usage?.input_tokens || 0, output_tokens: res.usage?.output_tokens || 0, usd: Number(usd.toFixed(6)) },
    }, origin);
  }

  return { handle };
}
