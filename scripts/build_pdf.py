#!/usr/bin/env python3
"""Generate a publication-grade, two-column French Civic Exam (CR) study guide PDF."""

import html
import json
import os
import re
import subprocess
import tempfile
from collections import OrderedDict

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE_DIR = os.path.join(ROOT_DIR, "data")
PDF_PATH = os.path.join(ROOT_DIR, "site", "Examen_Civique_France_CR_Questions_Reponses.pdf")

THEME_META = [
    {
        "file": "answers_theme1.json",
        "code": "Thème 1",
        "title": "Principes et valeurs de la République",
        "accent": "#000091",
        "tint": "#EEF1FA",
        "subtheme_order": [
            "Valeurs, devise et symboles de la République",
            "Laïcité et neutralité de l'État",
        ],
    },
    {
        "file": "answers_theme2.json",
        "code": "Thème 2",
        "title": "Système institutionnel et politique",
        "accent": "#1B4965",
        "tint": "#EDF4F8",
        "subtheme_order": [
            "État de droit, démocratie et institutions françaises",
            "Collectivités territoriales",
            "Union européenne",
        ],
        "subtheme_rename": {
            "Collectivités territoriales": "Collectivités territoriales et administration locale",
        },
    },
    {
        "file": "answers_theme3.json",
        "code": "Thème 3",
        "title": "Droits et devoirs",
        "accent": "#6A1B4D",
        "tint": "#F8EEF4",
        "subtheme_order": [
            "Droits fondamentaux et Constitution",
            "Obligations, devoirs et ordre public",
        ],
    },
    {
        "file": "answers_theme4.json",
        "code": "Thème 4",
        "title": "Histoire, géographie et culture",
        "accent": "#1E5631",
        "tint": "#EEF6F0",
        "subtheme_order": [
            "Histoire de France",
            "Géographie et démographie",
            "Culture, patrimoine et francophonie",
        ],
    },
    {
        "file": "answers_theme5.json",
        "code": "Thème 5",
        "title": "Vivre dans la société française",
        "accent": "#8C3B00",
        "tint": "#FBF2EB",
        "subtheme_order": [
            "Démarches administratives et vie quotidienne",
            "Santé et Assurance maladie",
            "Emploi et droit du travail",
            "Parentalité et système scolaire",
        ],
    },
]


def load_structured_themes():
    themes = []
    global_q = 0
    for meta in THEME_META:
        with open(os.path.join(BASE_DIR, meta["file"]), encoding="utf-8") as f:
            raw = json.load(f)

        rename_map = meta.get("subtheme_rename", {})
        grouped = OrderedDict()
        for st in meta["subtheme_order"]:
            grouped[rename_map.get(st, st)] = []

        for item in raw["items"]:
            st_raw = item["subtheme"]
            st_display = rename_map.get(st_raw, st_raw)
            if st_display not in grouped:
                grouped[st_display] = []
            # Minor spelling consistency: déchèterie
            ans = item["answer"].replace("déchetterie", "déchèterie")
            grouped[st_display].append(
                {
                    "question": item["question"],
                    "answer": ans,
                    "verified_via": item["verified_via"],
                }
            )

        start_q = global_q + 1
        subthemes_out = []
        for st_name, qlist in grouped.items():
            if not qlist:
                continue
            numbered = []
            for q in qlist:
                global_q += 1
                q["gid"] = global_q
                numbered.append(q)
            subthemes_out.append({"name": st_name, "items": numbered})
        end_q = global_q

        themes.append(
            {
                "code": meta["code"],
                "title": meta["title"],
                "accent": meta["accent"],
                "tint": meta["tint"],
                "start_q": start_q,
                "end_q": end_q,
                "count": end_q - start_q + 1,
                "subthemes": subthemes_out,
            }
        )
    assert global_q == 209, f"Expected 209 questions, got {global_q}"
    return themes


def esc(text: str) -> str:
    s = html.escape(text, quote=True)
    # Apply proper French non-breaking spaces before high punctuation and inside guillemets
    s = re.sub(r" ([?:;!%€»])", "\u00A0\\1", s)
    s = re.sub(r"« ", "«\u00A0", s)
    return s


def build_html(themes):
    toc_rows = []
    for t in themes:
        sub_list = " · ".join(
            f"{esc(st['name'])} ({len(st['items'])})" for st in t["subthemes"]
        )
        toc_rows.append(
            f"""
            <tr>
              <td class="toc-code"><span class="toc-badge" style="background:{t['accent']}">{esc(t['code'])}</span></td>
              <td class="toc-title">
                <div class="toc-theme-name">{esc(t['title'])}</div>
                <div class="toc-subs">{sub_list}</div>
              </td>
              <td class="toc-range">Q{t['start_q']} – Q{t['end_q']}</td>
              <td class="toc-count">{t['count']}</td>
            </tr>
            """
        )

    sections_html = []
    for t_idx, t in enumerate(themes, 1):
        blocks = []
        for st_idx, st in enumerate(t["subthemes"], 1):
            rows_html = []
            for idx_in_sub, q in enumerate(st["items"]):
                zebra = "row-even" if idx_in_sub % 2 == 1 else "row-odd"
                rows_html.append(
                    f"""
                    <tr class="qa-row {zebra}">
                      <td class="col-q">
                        <div class="q-wrap">
                          <span class="q-num" style="color:{t['accent']}; border-color:{t['accent']}33; background:{t['tint']}">Q{q['gid']:03d}</span>
                          <span class="q-text">{esc(q['question'])}</span>
                        </div>
                      </td>
                      <td class="col-a">
                        <div class="a-text">{esc(q['answer'])}</div>
                        <div class="a-src">{esc(q['verified_via'])}</div>
                      </td>
                    </tr>
                    """
                )

            blocks.append(
                f"""
                <div class="subtheme-block">
                  <div class="subtheme-header" style="border-left-color:{t['accent']}; background:{t['tint']}; color:{t['accent']}">
                    <span class="subtheme-name">{t_idx}.{st_idx} &nbsp;{esc(st['name'])}</span>
                    <span class="subtheme-count">{len(st['items'])} questions</span>
                  </div>
                  <table class="qa-table">
                    <thead>
                      <tr>
                        <th class="th-q">Question officielle</th>
                        <th class="th-a">Réponse vérifiée <span class="th-hint">— masquer cette colonne pour réviser</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {''.join(rows_html)}
                    </tbody>
                  </table>
                </div>
                """
            )

        sections_html.append(
            f"""
            <section class="theme-section">
              <div class="theme-banner" style="border-top-color:{t['accent']}">
                <div class="theme-banner-top">
                  <span class="theme-pill" style="background:{t['accent']}">{esc(t['code'])} / 5</span>
                  <span class="theme-meta">Questions Q{t['start_q']:03d} à Q{t['end_q']:03d} &nbsp;·&nbsp; {t['count']} questions</span>
                </div>
                <h2 class="theme-title" style="color:{t['accent']}">{esc(t['title'])}</h2>
              </div>
              {''.join(blocks)}
            </section>
            """
        )

    doc = f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Examen civique France (CR) — 209 questions et réponses vérifiées</title>
<style>
  @page {{
    size: A4 portrait;
    margin: 14mm 11mm 15mm 11mm;
    @top-left {{
      content: "EXAMEN CIVIQUE — CARTE DE RÉSIDENT (CR)";
      font-family: "Lato", "Noto Sans", sans-serif;
      font-size: 7pt;
      font-weight: 700;
      letter-spacing: 0.6pt;
      color: #6B7280;
      vertical-align: bottom;
      padding-bottom: 3mm;
    }}
    @top-right {{
      content: "Liste officielle des 209 questions de connaissance";
      font-family: "Lato", "Noto Sans", sans-serif;
      font-size: 7pt;
      font-weight: 400;
      color: #6B7280;
      vertical-align: bottom;
      padding-bottom: 3mm;
    }}
    @bottom-left {{
      content: "Sources : formation-civique.interieur.gouv.fr · Légifrance · Vie-publique · Service-public · Insee · Wikipédia";
      font-family: "Lato", "Noto Sans", sans-serif;
      font-size: 6.7pt;
      color: #6B7280;
      vertical-align: top;
      padding-top: 3mm;
      border-top: 0.4pt solid #DCE1EB;
    }}
    @bottom-right {{
      content: "Page " counter(page) " / " counter(pages);
      font-family: "Lato", "Noto Sans", sans-serif;
      font-size: 7.5pt;
      font-weight: 700;
      color: #000091;
      vertical-align: top;
      padding-top: 3mm;
      border-top: 0.4pt solid #DCE1EB;
    }}
  }}

  @page :first {{
    margin: 10mm 11mm 11mm 11mm;
    @top-left {{ content: none; }}
    @top-right {{ content: none; }}
    @bottom-left {{
      content: "Guide d'auto-évaluation — Révision de l'examen civique (Carte de résident)";
      font-family: "Lato", "Noto Sans", sans-serif;
      font-size: 7pt;
      color: #6B7280;
      border-top: 0.4pt solid #DCE1EB;
      padding-top: 2mm;
    }}
    @bottom-right {{
      content: "Page " counter(page) " / " counter(pages);
      font-family: "Lato", "Noto Sans", sans-serif;
      font-size: 7.5pt;
      font-weight: 700;
      color: #000091;
      border-top: 0.4pt solid #DCE1EB;
      padding-top: 2mm;
    }}
  }}

  * {{
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }}

  body {{
    margin: 0;
    padding: 0;
    font-family: "Lato", "Noto Sans", "Liberation Sans", sans-serif;
    font-size: 8.8pt;
    line-height: 1.38;
    color: #1A1F2E;
    background: #FFFFFF;
  }}

  /* ===== COVER / PAGE 1 ===== */
  .tricolor-bar {{
    display: flex;
    height: 4pt;
    width: 100%;
    border-radius: 2pt;
    overflow: hidden;
    margin-bottom: 8pt;
  }}
  .tri-b {{ flex: 1; background: #000091; }}
  .tri-w {{ flex: 1; background: #F1F3F8; }}
  .tri-r {{ flex: 1; background: #E1000F; }}

  .cover-header {{
    border: 1pt solid #DCE1EB;
    border-radius: 6pt;
    padding: 11pt 14pt;
    background: linear-gradient(135deg, #F7F8FC 0%, #FFFFFF 60%, #FDF7F7 100%);
    margin-bottom: 9pt;
  }}
  .cover-kicker {{
    font-size: 7.3pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 1pt;
    color: #000091;
    margin-bottom: 3pt;
  }}
  .cover-title {{
    margin: 0 0 4pt 0;
    font-size: 19pt;
    font-weight: 900;
    line-height: 1.14;
    color: #111827;
  }}
  .cover-subtitle {{
    margin: 0 0 7pt 0;
    font-size: 9.4pt;
    font-weight: 400;
    color: #4B5563;
  }}
  .cover-badges {{
    display: flex;
    gap: 6pt;
    flex-wrap: nowrap;
  }}
  .cover-badge {{
    display: inline-block;
    font-size: 7.4pt;
    font-weight: 700;
    padding: 2.5pt 7pt;
    border-radius: 3pt;
    background: #EEF1FA;
    color: #000091;
    border: 0.6pt solid #CBD5F0;
    white-space: nowrap;
  }}
  .cover-badge.red {{
    background: #FDF0F0;
    color: #B4000C;
    border-color: #F5C6C9;
  }}
  .cover-badge.neutral {{
    background: #F3F4F6;
    color: #374151;
    border-color: #D1D5DB;
  }}

  .howto-box {{
    display: flex;
    gap: 10pt;
    border-left: 3pt solid #000091;
    background: #F4F6FC;
    padding: 7.5pt 10pt;
    border-radius: 0 5pt 5pt 0;
    margin-bottom: 9pt;
  }}
  .howto-col {{
    flex: 1;
  }}
  .howto-title {{
    font-size: 8.1pt;
    font-weight: 800;
    color: #000091;
    margin: 0 0 2.5pt 0;
    text-transform: uppercase;
    letter-spacing: 0.4pt;
  }}
  .howto-text {{
    margin: 0;
    font-size: 7.9pt;
    color: #2D3748;
    line-height: 1.36;
  }}

  .cover-section-title {{
    font-size: 9pt;
    font-weight: 800;
    color: #111827;
    text-transform: uppercase;
    letter-spacing: 0.5pt;
    margin: 0 0 5pt 0;
    padding-bottom: 2.5pt;
    border-bottom: 1.2pt solid #000091;
  }}

  .toc-table {{
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 9pt;
    font-size: 8.2pt;
  }}
  .toc-table th {{
    text-align: left;
    font-size: 7.2pt;
    text-transform: uppercase;
    letter-spacing: 0.4pt;
    color: #4B5563;
    padding: 4pt 6pt;
    border-bottom: 0.8pt solid #CBD5E1;
    background: #F8FAFC;
  }}
  .toc-table td {{
    padding: 4.5pt 6pt;
    border-bottom: 0.5pt solid #E5E7EB;
    vertical-align: top;
  }}
  .toc-code {{ width: 14%; }}
  .toc-badge {{
    display: inline-block;
    color: #FFFFFF;
    font-weight: 700;
    font-size: 7.2pt;
    padding: 1.8pt 5.5pt;
    border-radius: 3pt;
    white-space: nowrap;
  }}
  .toc-title {{ width: 64%; }}
  .toc-theme-name {{
    font-weight: 800;
    color: #111827;
    font-size: 8.7pt;
    margin-bottom: 1pt;
  }}
  .toc-subs {{
    font-size: 7.3pt;
    color: #526071;
    line-height: 1.28;
  }}
  .toc-range {{
    width: 13%;
    font-weight: 700;
    color: #374151;
    white-space: nowrap;
    text-align: center;
  }}
  .toc-count {{
    width: 9%;
    font-weight: 800;
    color: #000091;
    text-align: right;
  }}
  .toc-total td {{
    font-weight: 800;
    background: #EEF1FA;
    color: #000091;
    border-top: 1pt solid #000091;
    border-bottom: none;
    padding: 4.8pt 6pt;
  }}

  .cheatsheet-grid {{
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7pt;
    margin-bottom: 8pt;
  }}
  .cheat-card {{
    border: 0.6pt solid #DCE1EB;
    border-radius: 5pt;
    padding: 6.5pt 8.5pt;
    background: #FAFBFD;
  }}
  .cheat-card h4 {{
    margin: 0 0 3.5pt 0;
    font-size: 7.7pt;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.4pt;
    color: #000091;
  }}
  .cheat-list {{
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 7.45pt;
    line-height: 1.36;
    color: #334155;
  }}
  .cheat-list li {{
    margin-bottom: 1.2pt;
  }}
  .cheat-list strong {{
    color: #111827;
  }}

  .sources-note {{
    font-size: 7.2pt;
    color: #4B5563;
    background: #F9FAFB;
    border: 0.5pt solid #E5E7EB;
    border-radius: 4pt;
    padding: 6pt 9pt;
    line-height: 1.35;
  }}
  .sources-note strong {{
    color: #1F2937;
  }}

  /* ===== THEME SECTIONS ===== */
  .theme-section {{
    page-break-before: always;
    break-before: page;
  }}

  .theme-banner {{
    border-top: 3pt solid #000091;
    border-bottom: 0.8pt solid #DCE1EB;
    padding: 7pt 0 7pt 0;
    margin-bottom: 8pt;
    break-after: avoid;
    page-break-after: avoid;
  }}
  .theme-banner-top {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 3pt;
  }}
  .theme-pill {{
    display: inline-block;
    color: #FFFFFF;
    font-size: 7.2pt;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.6pt;
    padding: 2pt 7pt;
    border-radius: 3pt;
  }}
  .theme-meta {{
    font-size: 7.8pt;
    font-weight: 600;
    color: #526071;
  }}
  .theme-title {{
    margin: 0;
    font-size: 14.5pt;
    font-weight: 900;
    line-height: 1.2;
  }}

  /* ===== SUBTHEMES & TWO-COLUMN TABLES ===== */
  .subtheme-block {{
    margin-bottom: 10pt;
  }}
  .subtheme-header {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-left: 3pt solid #000091;
    padding: 4.5pt 8pt;
    border-radius: 0 3pt 3pt 0;
    margin: 8pt 0 4pt 0;
    break-after: avoid;
    page-break-after: avoid;
  }}
  .subtheme-name {{
    font-size: 9.2pt;
    font-weight: 800;
  }}
  .subtheme-count {{
    font-size: 7.4pt;
    font-weight: 700;
    opacity: 0.8;
  }}

  table.qa-table {{
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    border: 0.6pt solid #D5DCE6;
  }}
  table.qa-table thead {{
    display: table-header-group;
  }}
  table.qa-table tr {{
    break-inside: avoid;
    page-break-inside: avoid;
  }}
  table.qa-table th {{
    font-size: 7.3pt;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.45pt;
    text-align: left;
    padding: 4.5pt 7pt;
    background: #1E293B;
    color: #FFFFFF;
    border-bottom: 1pt solid #0F172A;
  }}
  table.qa-table th.th-q {{
    width: 40%;
    border-right: 1.2pt dashed #94A3B8;
  }}
  table.qa-table th.th-a {{
    width: 60%;
  }}
  .th-hint {{
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    font-size: 7pt;
    color: #CBD5E1;
  }}

  table.qa-table td {{
    padding: 5.5pt 7.5pt;
    vertical-align: top;
    border-bottom: 0.5pt solid #DCE1EB;
  }}
  table.qa-table td.col-q {{
    width: 40%;
    border-right: 1.2pt dashed #94A3B8;
    background: #FFFFFF;
  }}
  table.qa-table tr.row-even td.col-q {{
    background: #FAFBFD;
  }}
  table.qa-table td.col-a {{
    width: 60%;
    background: #F6F8FC;
  }}
  table.qa-table tr.row-even td.col-a {{
    background: #EFF3FA;
  }}

  .q-wrap {{
    display: flex;
    align-items: flex-start;
    gap: 5pt;
  }}
  .q-num {{
    flex-shrink: 0;
    font-size: 7pt;
    font-weight: 800;
    padding: 1pt 4pt;
    border-radius: 2.5pt;
    border: 0.5pt solid;
    margin-top: 1pt;
    line-height: 1.25;
  }}
  .q-text {{
    font-size: 8.6pt;
    font-weight: 700;
    color: #111827;
    line-height: 1.36;
  }}

  .a-text {{
    font-size: 8.5pt;
    font-weight: 400;
    color: #1E293B;
    line-height: 1.38;
  }}
  .a-src {{
    margin-top: 2.5pt;
    font-size: 6.7pt;
    font-style: italic;
    color: #64748B;
    line-height: 1.25;
  }}
</style>
</head>
<body>

  <!-- ===== COVER & OVERVIEW PAGE ===== -->
  <div class="tricolor-bar">
    <div class="tri-b"></div>
    <div class="tri-w"></div>
    <div class="tri-r"></div>
  </div>

  <div class="cover-header">
    <div class="cover-kicker">République française · Préparation à l'examen civique</div>
    <h1 class="cover-title">Examen civique — Carte de résident (CR)</h1>
    <p class="cover-subtitle">Liste officielle intégrale des 209 questions de connaissance avec réponses vérifiées, classées par thème et présentées sur deux colonnes pour l'auto-évaluation.</p>
    <div class="cover-badges">
      <span class="cover-badge">209 questions officielles (100 %)</span>
      <span class="cover-badge">5 thèmes · 14 sous-thèmes</span>
      <span class="cover-badge red">Format 2 colonnes à masquer</span>
      <span class="cover-badge neutral">Sources officielles &amp; Wikipédia</span>
    </div>
  </div>

  <div class="howto-box">
    <div class="howto-col">
      <div class="howto-title">Comment réviser avec ce guide</div>
      <p class="howto-text">
        La ligne verticale en pointillés sépare strictement la colonne <strong>Questions (40 %)</strong> de la colonne <strong>Réponses (60 %)</strong>.
        Sur papier (A4), pliez la feuille sur les pointillés ou glissez une feuille blanche à droite ; sur écran, masquez la partie droite pour vous tester question par question.
      </p>
    </div>
    <div class="howto-col">
      <div class="howto-title">Questions de type QCM ouvert</div>
      <p class="howto-text">
        Certaines questions officielles (ex. <em>« Parmi les propositions suivantes… »</em> ou <em>« Quel peintre est français ? »</em>) sont posées sous forme de QCM le jour de l'examen.
        Les réponses indiquent donc la règle exacte ainsi que les principaux exemples canoniques issus des fiches officielles du ministère de l'Intérieur.
      </p>
    </div>
  </div>

  <h3 class="cover-section-title">Sommaire thématique</h3>
  <table class="toc-table">
    <thead>
      <tr>
        <th>Thème</th>
        <th>Intitulé et sous-thèmes</th>
        <th style="text-align:center">Questions</th>
        <th style="text-align:right">Total</th>
      </tr>
    </thead>
    <tbody>
      {''.join(toc_rows)}
      <tr class="toc-total">
        <td colspan="2">Total général — Liste officielle complète (CR)</td>
        <td style="text-align:center">Q1 – Q209</td>
        <td style="text-align:right">209</td>
      </tr>
    </tbody>
  </table>

  <h3 class="cover-section-title">Repères essentiels à mémoriser</h3>
  <div class="cheatsheet-grid">
    <div class="cheat-card">
      <h4>Dates clés de l'histoire &amp; de la République</h4>
      <ul class="cheat-list">
        <li><strong>1789</strong> : Révolution française &amp; DDHC (26 août) · <strong>1792</strong> : Ire République &amp; Marseillaise</li>
        <li><strong>1804</strong> : Napoléon Ier empereur · <strong>1901</strong> : Liberté d'association · <strong>1905</strong> : Laïcité (9 déc.)</li>
        <li><strong>1914–1918</strong> : 1re Guerre mondiale · <strong>18 juin 1940</strong> : Appel de Gaulle · <strong>6 juin 1944</strong> : Normandie</li>
        <li><strong>1944</strong> : Droit de vote des femmes · <strong>8 mai 1945</strong> : Fin 2e GM en Europe &amp; ONU</li>
        <li><strong>1951</strong> : CECA · <strong>1958</strong> : Ve République · <strong>1962</strong> : Président au suffrage universel direct</li>
        <li><strong>1975</strong> : Loi Veil (IVG) · <strong>1981</strong> : Abolition peine de mort · <strong>1992</strong> : Maastricht · <strong>2002</strong> : Euro</li>
      </ul>
    </div>
    <div class="cheat-card">
      <h4>Chiffres &amp; numéros indispensables</h4>
      <ul class="cheat-list">
        <li><strong>Parlement</strong> : 577 députés (5 ans) + 348 sénateurs (6 ans) · <strong>Président</strong> : 5 ans (max 2 consécutifs)</li>
        <li><strong>Territoires</strong> : 18 régions (13 métropole + 5 DROM), 101 départements, ~35 000 communes (34 875)</li>
        <li><strong>Démographie</strong> : ~68,6 M d'habitants (2025) · Île-de-France : ~12,4 M · <strong>UE</strong> : 27 États membres</li>
        <li><strong>Francophonie</strong> : &gt; 396 M de locuteurs / 4e langue (OIF 2026 ; 321 M / 5e en OIF 2022)</li>
        <li><strong>École &amp; citoyenneté</strong> : Instruction obligatoire 3–16 ans · Permis B dès 17 ans · Majorité 18 ans</li>
        <li><strong>Urgences</strong> : 17 Police · 15 SAMU · 18 Pompiers · 112 Europe · 114 SMS · 3919 Violences · 119 Enfance</li>
      </ul>
    </div>
  </div>

  <div class="sources-note">
    <strong>Méthodologie et sources de vérification :</strong>
    Les 209 questions sont extraites verbatim de la liste officielle publiée sur <em>formation-civique.interieur.gouv.fr/examen-civique/liste-officielle-des-questions-de-connaissance-cr/</em>.
    Chaque réponse a été élaborée à partir des 227 fiches thématiques officielles du ministère de l'Intérieur et croisée avec des sources de référence faisant autorité :
    <strong>Légifrance</strong> (Constitution de 1958, DDHC 1789, Code pénal, Code civil, Code du travail, Code de l'éducation),
    <strong>Vie-publique.fr</strong>, <strong>Service-public.fr</strong>, <strong>Insee</strong>, <strong>Éducation nationale</strong>, <strong>OIF</strong>, <strong>Europa.eu</strong> et <strong>Wikipédia (fr)</strong>.
  </div>

  <!-- ===== 5 THEMATIC SECTIONS ===== -->
  {''.join(sections_html)}

</body>
</html>
"""
    return doc


def main():
    themes = load_structured_themes()
    html_doc = build_html(themes)
    with tempfile.TemporaryDirectory() as tmpdir:
        html_path = os.path.join(tmpdir, "examen_civique_cr_guide.html")
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(html_doc)
        print(f"Wrote temp HTML: {html_path} ({len(html_doc)/1024:.1f} KB)")

        cmd = [
            "google-chrome",
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--no-pdf-header-footer",
            f"--print-to-pdf={PDF_PATH}",
            f"file://{html_path}",
        ]
        subprocess.run(cmd, check=True)
    size_kb = os.path.getsize(PDF_PATH) / 1024
    print(f"Generated PDF: {PDF_PATH} ({size_kb:.1f} KB)")

    with open(PDF_PATH, "rb") as pf:
        pdf_bytes = pf.read()
    page_count = len(re.findall(rb"/Type\s*/Page\b", pdf_bytes))
    print(f"Total PDF pages: {page_count}")


if __name__ == "__main__":
    main()
