# Reading tutor

A Socratic study partner for the textbooks, piloting on Public Economics. The page is
`/tools/tutor/` on lwilsesamson.com (`_pages/tools/tutor.html`); this folder is the small
server behind it, a Vercel Function that keeps the API key off the page.

For each question the server:

1. searches the book's passages with BM25 (`lib/search.mjs`; no embeddings, so retrieval is free),
2. sends the five best passages (at most 2,000 words), the last six turns and the question to
   Claude Haiku 5.5 with the tutoring instructions in `lib/prompt.mjs`,
3. returns the reply with numbered links to the sections it cites.

The tutor asks before it tells, gives one step at a time, cites the book, labels anything
that goes beyond the book, and will set up but not answer pasted exercises or exam questions.
No question text is stored by the site.

## Cost and the spending ceiling

Haiku 5.5 lists at $0.10 per million input tokens and $0.50 per million output tokens.
A typical question sends about 3,000–5,000 tokens (instructions, excerpts, recent turns)
and gets back about 200–400, so it costs about **$0.0005–0.0007**:

| Use | Questions | Cost |
|---|---|---|
| One question | 1 | about $0.0006 |
| A thousand questions | 1,000 | about $0.60 |
| One student, a semester (30 a week × 14 weeks) | 420 | about $0.25 |
| A class of 60, a semester | 25,000 | about $15 |
| The worst single request (long history, full 1,200-token reply) | 1 | about $0.0013 |

Spending cannot run past what has been prepaid, because of three layers:

1. **Prepaid Anthropic balance, auto-reload off.** This is the hard ceiling: when the balance
   runs out, the API refuses and the tutor says it can't answer. Put the tutor in its own
   Console workspace with a monthly spend limit, so its key can't spend money meant for
   anything else.
2. **Budgets in the server** (`lib/limits.mjs`, `sql/tutor_limits.sql`): a daily budget
   across all visitors (default $2, about 3,000 questions), a monthly budget (default $20),
   and per-visitor caps of 40 questions a day and 6 a minute. Visitors are counted by a salted
   hash of their IP address; rows are deleted after seven days.
3. **Small requests**: excerpts capped at 2,000 words, six turns of history trimmed to
   1,500 characters each, questions capped at 1,200 characters, replies at 1,200 tokens,
   effort `low`. `TUTOR_ENABLED=false` switches it off without a redeploy of the page.

## Setting it up (needs Laurence: accounts and money)

1. **Anthropic Console** (console.anthropic.com): create a workspace `textbook-tutor`, set its
   monthly spend limit (say $20), buy prepaid credits, check that auto-reload is off, and
   create an API key in that workspace.
2. **Supabase**: run `sql/tutor_limits.sql` in the SQL editor of an existing project (the free
   plan allows two; the tables are separate from everything else), then copy the project URL
   and the service-role key from Project Settings → API.
3. **Vercel**: Add New Project → import `laurencehw/laurencehw.github.io` → Root Directory
   `tutor-api`, Framework Preset "Other". Under Settings → Git → Ignored Build Step, use
   `git diff --quiet HEAD^ HEAD -- .` so site edits don't redeploy the tutor. Environment variables:

   | Name | Value |
   |---|---|
   | `ANTHROPIC_API_KEY` | the key from step 1 |
   | `SUPABASE_URL` | from step 2 |
   | `SUPABASE_SERVICE_ROLE_KEY` | from step 2 |
   | `TUTOR_SALT` | any long random string |
   | `TUTOR_DAILY_USD`, `TUTOR_MONTHLY_USD`, `TUTOR_PER_VISITOR_DAY`, `TUTOR_PER_VISITOR_MINUTE` | optional, to change the defaults above |
   | `TUTOR_ENABLED` | `false` to switch the tutor off |

4. Put the deployed URL (`https://<project>.vercel.app/api/chat`) into `const API` in
   `_pages/tools/tutor.html`, run `python3 _build.py`, and merge. Until then the page says
   the tutor isn't switched on.

What it has cost, by day: `select * from tutor_spend order by day desc;` in Supabase.

## Working on it

```bash
cd tutor-api
npm install
npm test                                  # retrieval, prompt, limits, handler (no API calls)
MOCK=1 node scripts/dev_server.mjs        # free: canned replies, on http://localhost:8787
node scripts/dev_server.mjs               # real Haiku replies; needs `ant auth login` or ANTHROPIC_API_KEY
```

To try the page against the local server, set `const API = "http://localhost:8787/"` in a copy
of `tools/tutor/index.html` and serve the site with `python3 -m http.server`.

**Rebuild the index after the book changes** (chapter edits, renumbering):

```bash
python3 scripts/build_index.py --book public-econ --repo /path/to/public-econ
```

It follows `SUMMARY.md`, splits chapters at their `##`/`###` headings into passages of at most
450 words, and links each to its live GitBook section. Further Reading and Key Concepts lists are
left out. To add another book, add a line to `BOOKS` in `scripts/build_index.py` and its id to
`BOOK_IDS` in `api/chat.mjs`.

Everything in this folder is public on GitHub Pages like the rest of the site. It holds no
secrets: the keys live only in Vercel's environment variables.
