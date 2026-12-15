# lwilsesamson.com

Static personal site, served by GitHub Pages at https://lwilsesamson.com (CNAME).

- Edit page bodies in `_pages/*.html`, then run `python3 _build.py` to regenerate `index.html` and `<slug>/index.html`.
- The CV is `_cv/cv.html`; render it with headless Chromium to `cv/Wilse-Samson-CV.pdf`.
- Papers live in `papers/`. Old URLs (`/papers`, `/apps`, `/courses`, `/contact`) redirect.
- The three chart previews on the Tools page are `tools/img/*.svg`, drawn from `_previews/data.json`, a dated snapshot of each tool's own data. To refresh: `python3 _previews/refresh_data.py --fiscal <clone> --sa <clone> --bop <clone>` (any subset), then `python3 _previews/make_previews.py`, then `python3 _build.py`. The second script also rewrites the figure blocks in `_pages/tools.html` (between the `<!-- preview:NAME -->` markers), so the alt text, the numbers and the "As of" date in each caption always match the chart. Edit caption wording in the script, not the page.
- The Merger Lab (`/tools/merger-lab/`) is `_pages/tools/merger-lab.html` plus its engine `tools/merger-lab.js`, a port of `run_logit_sim()` from the Antitrust Methods book. After changing the engine run `node _tests/merger_lab_check.js`.
- The policy lab (`/tools/policy-lab/`) is `_pages/tools/policy-lab.html`, one self-contained page. The table inside its script is a copy of `code/analysis/ch16/data/policy_shock_irfs.csv` from the Institutionalist Macro book; if Table 16.3 is rerun, paste the new file in.
- The Statecraft Lab (`/tools/statecraft-lab/`) is `_pages/tools/statecraft-lab.html`, its engine `tools/statecraft-lab.js`, and the case data `tools/statecraft-cases.js`, which is generated from `data/processed/coercion_adaptation_cases.csv` in the Economic Coercion book. If the book's case file changes, regenerate the data file. After changing either run `node _tests/statecraft_lab_check.js`.
- The reading tutor (`/tools/tutor/`) is `_pages/tools/tutor.html` plus a small server in `tutor-api/` (a Vercel Function calling Claude Haiku 5.5 over a search index of the book). Setup, costs and the spending ceiling are in `tutor-api/README.md`. After changing it run `cd tutor-api && npm test`; after the book changes, rebuild its index with `tutor-api/scripts/build_index.py`. The page stays switched off until `const API` in `_pages/tools/tutor.html` is set.
