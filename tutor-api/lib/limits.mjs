// Usage limits. Three layers keep spending under what has been prepaid:
//   1. Anthropic: a prepaid credit balance with auto-reload off (the hard ceiling),
//      ideally in its own workspace with a monthly spend limit.
//   2. Here: a daily and a monthly dollar budget across all students, and a
//      per-visitor cap per day and per minute.
//   3. Small requests: short excerpts, six turns of history, a capped reply.
// Counters live in Postgres (Supabase) so they hold across serverless instances.
// Without Supabase settings the limiter keeps counts in memory, which is fine
// locally but leaky in production, where each instance counts on its own.

import { createHash } from "node:crypto";

export function limitsFromEnv(env) {
  const num = (k, d) => (env[k] !== undefined && env[k] !== "" ? Number(env[k]) : d);
  return {
    perVisitorDay: num("TUTOR_PER_VISITOR_DAY", 40),
    perVisitorMinute: num("TUTOR_PER_VISITOR_MINUTE", 6),
    dailyUSD: num("TUTOR_DAILY_USD", 2),
    monthlyUSD: num("TUTOR_MONTHLY_USD", 20),
  };
}

export function visitorId(ip, salt) {
  return createHash("sha256").update(`${salt || ""}|${ip || "unknown"}`).digest("hex").slice(0, 32);
}

export function memoryLimiter(limits, now = () => Date.now()) {
  const day = () => new Date(now()).toISOString().slice(0, 10);
  const month = () => day().slice(0, 7);
  const visitors = new Map();
  const spend = new Map();
  return {
    kind: "memory",
    async admit(visitor) {
      const d = day(), m = month();
      if ((spend.get(d) || 0) >= limits.dailyUSD) return "budget_day";
      let monthTotal = 0;
      for (const [k, v] of spend) if (k.startsWith(m)) monthTotal += v;
      if (monthTotal >= limits.monthlyUSD) return "budget_month";
      const v = visitors.get(visitor) || { day: d, n: 0, minute: 0, mn: 0 };
      if (v.day !== d) Object.assign(v, { day: d, n: 0 });
      const minute = Math.floor(now() / 60000);
      if (v.minute !== minute) Object.assign(v, { minute, mn: 0 });
      if (v.n >= limits.perVisitorDay) return "visitor_day";
      if (v.mn >= limits.perVisitorMinute) return "visitor_minute";
      v.n += 1; v.mn += 1;
      visitors.set(visitor, v);
      return "ok";
    },
    async record(usd) {
      const d = day();
      spend.set(d, (spend.get(d) || 0) + usd);
    },
  };
}

export function supabaseLimiter(limits, { url, key, fetchImpl = fetch }) {
  const rpc = async (fn, body) => {
    const r = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${fn} failed: ${r.status} ${await r.text()}`);
    return r.json();
  };
  return {
    kind: "supabase",
    async admit(visitor) {
      return rpc("tutor_admit", {
        p_visitor: visitor,
        p_per_day: limits.perVisitorDay,
        p_per_minute: limits.perVisitorMinute,
        p_daily_usd: limits.dailyUSD,
        p_monthly_usd: limits.monthlyUSD,
      });
    },
    async record(usd) {
      await rpc("tutor_record", { p_usd: usd });
    },
  };
}

export function limiterFromEnv(env) {
  const limits = limitsFromEnv(env);
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return supabaseLimiter(limits, { url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });
  }
  return memoryLimiter(limits);
}
