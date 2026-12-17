#!/usr/bin/env python3
"""Validate all 209 official CR questions/answers/MCQs and build site/questions-data.js."""

import argparse
import json
import sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
OUT_PATH = ROOT / "site" / "questions-data.js"

THEME_META = [
    {
        "id": 1,
        "short": "Principes & valeurs",
        "title": "Principes et valeurs de la République",
        "color": "#000091",
        "order": [
            "Valeurs, devise et symboles de la République",
            "Laïcité et neutralité de l'État",
        ],
    },
    {
        "id": 2,
        "short": "Institutions & UE",
        "title": "Système institutionnel et politique",
        "color": "#1B4965",
        "order": [
            "État de droit, démocratie et institutions françaises",
            "Collectivités territoriales",
            "Union européenne",
        ],
        "rename": {
            "Collectivités territoriales": "Collectivités territoriales et administration locale",
        },
    },
    {
        "id": 3,
        "short": "Droits & devoirs",
        "title": "Droits et devoirs",
        "color": "#6A1B4D",
        "order": [
            "Droits fondamentaux et Constitution",
            "Obligations, devoirs et ordre public",
        ],
    },
    {
        "id": 4,
        "short": "Histoire, géo & culture",
        "title": "Histoire, géographie et culture",
        "color": "#1E5631",
        "order": [
            "Histoire de France",
            "Géographie et démographie",
            "Culture, patrimoine et francophonie",
        ],
    },
    {
        "id": 5,
        "short": "Vivre en France",
        "title": "Vivre dans la société française",
        "color": "#8C3B00",
        "order": [
            "Démarches administratives et vie quotidienne",
            "Santé et Assurance maladie",
            "Emploi et droit du travail",
            "Parentalité et système scolaire",
        ],
    },
]


def build_bundle() -> str:
    official = json.loads((DATA_DIR / "questions.json").read_text(encoding="utf-8"))
    cards = []
    gid = 0

    for idx, meta in enumerate(THEME_META):
        tid = meta["id"]
        ans_data = json.loads((DATA_DIR / f"answers_theme{tid}.json").read_text(encoding="utf-8"))
        mcq_data = json.loads((DATA_DIR / f"mcq_theme{tid}.json").read_text(encoding="utf-8"))
        off_qs = official[idx]["questions"]

        if len(ans_data["items"]) != len(off_qs) or len(mcq_data) != len(off_qs):
            raise ValueError(f"Theme {tid} count mismatch")

        mcq_by_num = {m["num"]: m for m in mcq_data}
        rename = meta.get("rename", {})
        grouped = OrderedDict((rename.get(st, st), []) for st in meta["order"])

        for item, oq in zip(ans_data["items"], off_qs):
            if item["question"] != oq:
                raise ValueError(f"Theme {tid} #{item['num']} question mismatch vs official list")
            m = mcq_by_num[item["num"]]
            correct = m["correct"].strip()
            distractors = [d.strip() for d in m["distractors"]]
            if not correct or len(distractors) != 3 or any(not d for d in distractors):
                raise ValueError(f"Theme {tid} #{item['num']} invalid MCQ options")
            if len({correct.lower(), *(d.lower() for d in distractors)}) != 4:
                raise ValueError(f"Theme {tid} #{item['num']} duplicate MCQ options")

            st_disp = rename.get(item["subtheme"], item["subtheme"])
            grouped.setdefault(st_disp, []).append(
                {
                    "themeId": tid,
                    "theme": meta["title"],
                    "subtheme": st_disp,
                    "question": item["question"],
                    "correct": correct,
                    "distractors": distractors,
                    "explanation": item["answer"].replace("déchetterie", "déchèterie"),
                    "source": item["verified_via"],
                }
            )

        for lst in grouped.values():
            for entry in lst:
                gid += 1
                entry["id"] = gid
                cards.append(entry)

    if len(cards) != 209:
        raise ValueError(f"Expected 209 cards, got {len(cards)}")

    themes_export = [
        {"id": m["id"], "short": m["short"], "title": m["title"], "color": m["color"]}
        for m in THEME_META
    ]
    return (
        "// Auto-generated dataset: 209 official French Civic Exam (CR) QCM cards\n"
        f"window.CIVIC_THEMES = {json.dumps(themes_export, ensure_ascii=False)};\n"
        f"window.CIVIC_CARDS = {json.dumps(cards, ensure_ascii=False)};\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify site/questions-data.js is up to date")
    args = parser.parse_args()

    content = build_bundle()
    if args.check:
        if not OUT_PATH.exists() or OUT_PATH.read_text(encoding="utf-8") != content:
            print("ERROR: site/questions-data.js is out of date. Run scripts/build_data.py.", file=sys.stderr)
            return 1
        print("OK: 209 cards validated and site/questions-data.js is up to date.")
        return 0

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(content, encoding="utf-8")
    print(f"Built {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB, 209 cards)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
