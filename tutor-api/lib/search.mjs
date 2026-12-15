// BM25 search over a book's passages. No embeddings and no second model call,
// so retrieval costs nothing per question. The index is built once per cold start.

const STOP = new Set(("a an and are as at be been but by can could did do does for from had has have how i if in into is it its " +
  "may might more most must no not of on or our out over so such than that the their them then there these they this " +
  "those to too under up was we were what when where which while who whom why will with would you your about also " +
  "between both each other some any very just only same own should because during before after again further once here " +
  "all am being few nor off through until doing let me my myself he she him her his hers").split(" "));

function stem(w) {
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 6 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 5 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function tokenize(text) {
  const out = [];
  for (const raw of text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/)) {
    if (!raw || raw.length < 2 || STOP.has(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

export class BookIndex {
  constructor(book, { k1 = 1.2, b = 0.75 } = {}) {
    this.book = book;
    this.k1 = k1;
    this.b = b;
    this.docs = book.passages.map((p) => {
      // Headings count twice: a passage under "Tax Incidence" is about tax incidence.
      const toks = tokenize(`${p.chapter} ${p.section} ${p.section} ${p.text}`);
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      return { len: toks.length, tf };
    });
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
    this.df = new Map();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
    this.chapters = new Set(book.chapters.map((c) => c.id));
  }

  idf(t) {
    const n = this.docs.length, df = this.df.get(t) || 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  /**
   * Top passages for a query.
   * chapter: limit to one chapter id (falls back to the whole book if nothing matches).
   * k: most passages to return; maxWords: total word budget for the excerpts.
   */
  search(query, { chapter = null, k = 5, maxWords = 2000 } = {}) {
    const terms = [...new Set(tokenize(query))];
    if (!terms.length) return [];
    const scored = [];
    this.docs.forEach((d, i) => {
      const p = this.book.passages[i];
      if (chapter && p.ch !== chapter) return;
      let s = 0;
      for (const t of terms) {
        const f = d.tf.get(t);
        if (!f) continue;
        s += this.idf(t) * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * d.len / this.avgLen));
      }
      if (s > 0) scored.push([s, i]);
    });
    if (!scored.length && chapter) return this.search(query, { k, maxWords });
    scored.sort((a, b) => b[0] - a[0]);
    const out = [];
    let words = 0;
    for (const [score, i] of scored) {
      const p = this.book.passages[i];
      const w = p.text.split(/\s+/).length;
      if (out.length && words + w > maxWords) continue;
      out.push({ ...p, score });
      words += w;
      if (out.length >= k) break;
    }
    return out;
  }
}
