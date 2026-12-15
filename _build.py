#!/usr/bin/env python3
"""Assemble the static pages from _head.tmpl + _pages/*.html + _foot.tmpl.

Run `python3 _build.py` after editing anything in _pages/. Output goes to
index.html and <slug>/index.html so URLs have no extension.
"""
from pathlib import Path

ROOT = Path(__file__).parent
HEAD = (ROOT / "_head.tmpl").read_text()
FOOT = (ROOT / "_foot.tmpl").read_text()

PAGES = {
    # slug: (title, description, nav key)
    "": ("Laurence Wilse-Samson", "Economist. Associate Director at Oxford Economics; teaches at NYU Wagner and Columbia SIPA. Research on labor markets and technological change, industrial policy, and economic history.", None),
    "research": ("Research — Laurence Wilse-Samson", "Published papers, papers under review, work in progress, and applied and policy work.", "R"),
    "teaching": ("Teaching — Laurence Wilse-Samson", "Courses at NYU Wagner, Columbia SIPA, and the University of Johannesburg.", "T"),
    "textbooks": ("Textbook experiments — Laurence Wilse-Samson", "Twenty-two open economics textbooks written with AI, free and experimental. Start with five questions from the books best equipped for teaching, find instructor materials, or browse all twenty-two by field.", "B"),
    "textbooks/paths": ("Reading paths — Laurence Wilse-Samson", "Eight paths through the twenty-two textbooks for courses and readers, and the five threads that connect the collection: measurement, balance sheets, rules, power and distribution, place and history.", "B"),
    "tools": ("Tools — Laurence Wilse-Samson", "Research tools built from public data: the Fiscal Policy Calculator, SA Policy Space and Bridging African Borders for policy design and monitoring; Balance of Power and the Monetary Policy Tracker on money and the financial system; and the Merger Lab, the Statecraft Lab and EconWar for teaching; plus interactive charts for The American Economy and the 54 African country cards as a downloadable dataset.", "O"),
    "tools/merger-lab": ("Merger Lab — Laurence Wilse-Samson", "An in-browser merger calculator for teaching: the Herfindahl-Hirschman screen of the 2023 Merger Guidelines, upward pricing pressure, and a Bertrand-logit merger simulation, with the worked example from Antitrust Research Methods.", "O"),
    "tools/index-fund": ("Who sells to the index fund? — Laurence Wilse-Samson", "A ten-minute class exercise from Chapter 20 of Financial Economics: when index funds must buy shares the company does not issue, how far the price rises depends on how readily other investors sell.", "O"),
    "tools/policy-lab": ("What does a 100 bp tightening mean? — Laurence Wilse-Samson", "A ten-minute class exercise from Chapter 16 of Institutionalist Macro: one funds-rate path, held 100 basis points above baseline for eight quarters, run through FRB/US, a recursive VAR and the three-equation New Keynesian model, with worked answers.", "O"),
    "tools/statecraft-lab": ("Statecraft Lab — Laurence Wilse-Samson", "An in-browser teaching tool on economic sanctions: what a denial costs its target today, how fast the pressure wears off as the target adapts, and fifteen coded cases from Jefferson's embargo to the chip controls. Companion to Economic Coercion.", "O"),
    "tools/tutor": ("Reading tutor — Laurence Wilse-Samson", "An experimental Socratic study partner for the textbooks: it answers questions with questions, cites the section of the book it draws on, and will not do graded work. Piloting on Public Economics.", "O"),
    "cv": ("CV — Laurence Wilse-Samson", "Curriculum vitae.", "C"),
    # GitHub Pages serves /404.html for any missing path.
    "404": ("Page not found — Laurence Wilse-Samson", "Page not found.", None),
}

for slug, (title, desc, key) in PAGES.items():
    body = (ROOT / "_pages" / f"{slug or 'index'}.html").read_text()
    head = HEAD.replace("{TITLE}", title).replace("{DESC}", desc).replace("{PATH}", f"{slug}/" if slug else "")
    for k in "RTBOC":
        head = head.replace("{" + k + "}", ' aria-current="page"' if k == key else "")
    if slug == "404":
        out = ROOT / "404.html"
        head = head.replace('<link rel="canonical" href="https://lwilsesamson.com/404/">', '<meta name="robots" content="noindex">')
        head = head.replace('<meta property="og:url" content="https://lwilsesamson.com/404/">\n', "")
    else:
        out = ROOT / (f"{slug}/index.html" if slug else "index.html")
    out.parent.mkdir(exist_ok=True)
    out.write_text(head + body + FOOT)
    print("wrote", out.relative_to(ROOT))

# Redirects so links to the old site's paths keep working.
REDIRECTS = {"papers": "research", "apps": "tools", "courses": "teaching", "contact": "", "africa": "african-economic-future/"}
for old, new in REDIRECTS.items():
    d = ROOT / old
    d.mkdir(exist_ok=True)
    (d / "index.html").write_text(
        f'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/{new}">'
        f'<link rel="canonical" href="https://lwilsesamson.com/{new}"><title>Redirecting</title>'
        f'<a href="/{new}">/{new or ""}</a>\n')
    print("redirect", old, "->", "/" + new)

# sitemap.xml and robots.txt
import datetime
today = datetime.date.today().isoformat()
urls = ["https://lwilsesamson.com/"] + [f"https://lwilsesamson.com/{slug}/" for slug in PAGES if slug and slug != "404"]
sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
sm += [f"  <url><loc>{u}</loc><lastmod>{today}</lastmod></url>" for u in urls]
sm.append("</urlset>")
(ROOT / "sitemap.xml").write_text("\n".join(sm) + "\n")
(ROOT / "robots.txt").write_text("User-agent: *\nAllow: /\nSitemap: https://lwilsesamson.com/sitemap.xml\n")
print("wrote sitemap.xml, robots.txt")
