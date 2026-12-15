import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BookIndex, tokenize } from "../lib/search.mjs";
import { buildMessages, searchQuery } from "../lib/prompt.mjs";
import { memoryLimiter } from "../lib/limits.mjs";
import { createTutor } from "../lib/tutor.mjs";
import { costUSD } from "../lib/cost.mjs";

const book = JSON.parse(readFileSync(new URL("../index/public-econ.json", import.meta.url), "utf8"));
const ix = new BookIndex(book);

// Retrieval check: does the top passage come from the chapter a teacher would point to?
const CASES = [
  ["What is a Pigouvian tax and how do you set it?", "ch05_externalities"],
  ["Explain the Coase theorem and why transaction costs matter", "ch05_externalities"],
  ["What is the social cost of carbon and what discount rate should we use?", "ch06_climate"],
  ["Why do public goods suffer from free riding?", "ch07_public_goods"],
  ["What is adverse selection in insurance markets?", "ch08_info_behavioral"],
  ["Does the EITC encourage people to work?", "ch19_income_tax"],
  ["Who really bears the burden of a payroll tax?", "ch18_tax_incidence"],
  ["What does the Mirrlees model say about optimal income taxation?", "ch17_optimal_taxation"],
  ["How is Social Security financed and will the trust fund run out?", "ch14_pensions"],
  ["Why is US health care spending so high?", "ch15_healthcare"],
  ["What is the flypaper effect in intergovernmental grants?", "ch23_fiscal_federalism"],
  ["What is a VAT and how does it differ from a retail sales tax?", "ch21_consumption_taxes"],
  ["How does the budget reconciliation process work?", "ch22_federal_budget"],
  ["Cash or in-kind transfers: which is better for recipients?", "ch11_cash_inkind_transfers"],
  ["What is administrative burden and take-up?", "ch12_administrative_capacity"],
  ["How does unemployment insurance trade off insurance and moral hazard?", "ch13_social_insurance"],
];

test("retrieval finds the right chapter for typical questions", () => {
  let top1 = 0, top3 = 0;
  const misses = [];
  for (const [q, ch] of CASES) {
    const hits = ix.search(q, { k: 5 });
    if (hits[0]?.ch === ch) top1++;
    if (hits.slice(0, 3).some((h) => h.ch === ch)) top3++;
    else misses.push(`${q} -> ${hits.slice(0, 3).map((h) => h.ch).join(", ")}`);
  }
  console.log(`top-1 ${top1}/${CASES.length}, top-3 ${top3}/${CASES.length}`, misses);
  assert.ok(top3 >= CASES.length - 2, `top-3 too low: ${top3}/${CASES.length}\n${misses.join("\n")}`);
});

test("chapter filter keeps results inside the chapter", () => {
  const hits = ix.search("tax", { chapter: "ch05_externalities", k: 5 });
  assert.ok(hits.length > 0);
  assert.ok(hits.every((h) => h.ch === "ch05_externalities"));
});

test("excerpts stay within the word budget", () => {
  const hits = ix.search("optimal tax labor supply elasticity", { k: 5, maxWords: 2000 });
  const words = hits.reduce((s, h) => s + h.text.split(/\s+/).length, 0);
  assert.ok(words <= 2000, String(words));
});

test("every passage links into the live book", () => {
  for (const p of book.passages) assert.match(p.url, /^https:\/\/laurence-wilse-samson\.gitbook\.io\/textbooks\/public-economcis\/[a-z0-9_\-/]+(#[\w.\-]+)?$/);
  const p = book.passages.find((x) => x.section.endsWith("Two Firms, One Emissions Target"));
  assert.ok(p.url.endsWith("/part-ii-market-failures-public-goods-and-innovation/part_ii_market_failures/ch05_externalities#reading-emissions"), p.url);
});

test("tokenize stems and drops stopwords", () => {
  assert.deepEqual(tokenize("The taxes on externalities"), ["tax", "externality"]);
});

test("messages alternate, start with the student, and trim history", () => {
  const history = [
    { role: "assistant", content: "hello" },
    ...Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x".repeat(5000) })),
  ];
  const msgs = buildMessages(history, "why?", [{ chapter: "C", section: "S", text: "T" }]);
  assert.equal(msgs[0].role, "user");
  for (let i = 1; i < msgs.length; i++) assert.notEqual(msgs[i].role, msgs[i - 1].role);
  assert.equal(msgs.at(-1).role, "user");
  assert.ok(msgs.length <= 7);
  assert.ok(msgs.slice(0, -1).every((m) => m.content.length <= 1500));
  assert.match(msgs.at(-1).content, /\[1\] C › S/);
});

test("short follow-ups search with the previous question", () => {
  assert.match(searchQuery([{ role: "user", content: "What is a Pigouvian tax?" }], "why?"), /Pigouvian/);
});

test("memory limiter enforces per-minute, per-day and dollar caps", async () => {
  let t = Date.parse("2027-02-01T10:00:00Z");
  const lim = memoryLimiter({ perVisitorDay: 5, perVisitorMinute: 2, dailyUSD: 0.01, monthlyUSD: 1 }, () => t);
  assert.equal(await lim.admit("a"), "ok");
  assert.equal(await lim.admit("a"), "ok");
  assert.equal(await lim.admit("a"), "visitor_minute");
  t += 61_000;
  assert.equal(await lim.admit("a"), "ok");
  assert.equal(await lim.admit("b"), "ok");
  await lim.record(0.02);
  assert.equal(await lim.admit("c"), "budget_day");
});

test("cost per question at Haiku 5.5 prices", () => {
  const usd = costUSD({ input_tokens: 5000, output_tokens: 300 });
  assert.ok(Math.abs(usd - 0.00065) < 1e-9, String(usd));
});

// End-to-end through the handler with a fake model.
function fakeClient(calls) {
  return { messages: { create: async (req) => { calls.push(req); return {
    content: [{ type: "thinking", thinking: "" }, { type: "text", text: "What happens to marginal damage? [1]" }],
    stop_reason: "end_turn", usage: { input_tokens: 4800, output_tokens: 120 },
  }; } } };
}
const post = (body, origin = "https://lwilsesamson.com") => new Request("https://tutor.example/api/chat", {
  method: "POST", headers: { "Content-Type": "application/json", origin, "x-real-ip": "1.2.3.4" }, body: JSON.stringify(body),
});

test("handler answers with sources and sends a well-formed request", async () => {
  const calls = [];
  const limiter = memoryLimiter({ perVisitorDay: 40, perVisitorMinute: 6, dailyUSD: 2, monthlyUSD: 20 });
  const tutor = createTutor({ books: { "public-econ": book }, client: fakeClient(calls), limiter, env: {} });
  const r = await tutor.handle(post({ book: "public-econ", chapter: "ch05_externalities", message: "How do I set a Pigouvian tax?" }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), "https://lwilsesamson.com");
  const out = await r.json();
  assert.equal(out.reply, "What happens to marginal damage? [1]");
  assert.ok(out.sources.length >= 1 && out.sources.every((s) => s.url.includes("ch05_externalities")));
  const req = calls[0];
  assert.equal(req.model, "claude-haiku-5-5");
  assert.equal(req.max_tokens, 1200);
  assert.deepEqual(req.output_config, { effort: "low" });
  assert.equal(req.temperature, undefined);
  assert.match(req.system, /Ask before you tell/);
  assert.ok(out.usage.usd > 0 && out.usage.usd < 0.001);
});

test("handler refuses other sites, empty questions and over-limit visitors", async () => {
  const calls = [];
  const limiter = memoryLimiter({ perVisitorDay: 1, perVisitorMinute: 6, dailyUSD: 2, monthlyUSD: 20 });
  const tutor = createTutor({ books: { "public-econ": book }, client: fakeClient(calls), limiter, env: {} });
  assert.equal((await tutor.handle(post({ book: "public-econ", message: "hi" }, "https://evil.example"))).status, 403);
  assert.equal((await tutor.handle(post({ book: "public-econ", message: " " }))).status, 400);
  assert.equal((await tutor.handle(post({ book: "nope", message: "hi" }))).status, 400);
  assert.equal((await tutor.handle(post({ book: "public-econ", message: "What is a public good?" }))).status, 200);
  const r = await tutor.handle(post({ book: "public-econ", message: "And a club good?" }));
  assert.equal(r.status, 429);
  assert.equal((await r.json()).limit, "visitor_day");
  assert.equal(calls.length, 1);
});

test("kill switch stops answers without touching the model", async () => {
  const calls = [];
  const tutor = createTutor({ books: { "public-econ": book }, client: fakeClient(calls),
    limiter: memoryLimiter({ perVisitorDay: 9, perVisitorMinute: 9, dailyUSD: 9, monthlyUSD: 9 }), env: { TUTOR_ENABLED: "false" } });
  assert.equal((await tutor.handle(post({ book: "public-econ", message: "hi" }))).status, 503);
  assert.equal(calls.length, 0);
});

test("supabase limiter calls the two RPCs with the service key", async () => {
  const { supabaseLimiter } = await import("../lib/limits.mjs");
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push([url, init]); return { ok: true, json: async () => (url.endsWith("tutor_admit") ? "ok" : null) }; };
  const lim = supabaseLimiter({ perVisitorDay: 40, perVisitorMinute: 6, dailyUSD: 2, monthlyUSD: 20 }, { url: "https://x.supabase.co/", key: "k", fetchImpl });
  assert.equal(await lim.admit("v"), "ok");
  await lim.record(0.0007);
  assert.equal(seen[0][0], "https://x.supabase.co/rest/v1/rpc/tutor_admit");
  assert.deepEqual(JSON.parse(seen[0][1].body), { p_visitor: "v", p_per_day: 40, p_per_minute: 6, p_daily_usd: 2, p_monthly_usd: 20 });
  assert.equal(seen[0][1].headers.Authorization, "Bearer k");
  assert.equal(seen[1][0], "https://x.supabase.co/rest/v1/rpc/tutor_record");
});
