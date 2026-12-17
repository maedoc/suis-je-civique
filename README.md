# Suis-je civique ? 🇫🇷

Application web légère (mobile-first, zéro dépendance) de révision par répétition espacée (algorithme SM-2 style Anki) pour préparer l'**examen civique français — Carte de résident (CR)**.

- **App en ligne (GitHub Pages)** : https://maedoc.github.io/suis-je-civique/
- **Guide PDF imprimable (2 colonnes à masquer)** : inclus dans [`site/Examen_Civique_France_CR_Questions_Reponses.pdf`](site/Examen_Civique_France_CR_Questions_Reponses.pdf)

## Fonctionnalités

- **209 questions officielles (100 %)** issues de [formation-civique.interieur.gouv.fr](https://formation-civique.interieur.gouv.fr/examen-civique/liste-officielle-des-questions-de-connaissance-cr/), réparties sur les 5 thèmes officiels.
- **Format QCM (4 choix)** avec distracteurs réalistes et explication complète vérifiée (Légifrance, Vie-publique, Service-public, Insee, OIF, Wikipédia) affichée immédiatement après réponse.
- **Algorithme de répétition espacée (SM-2)** adapté à la date d'examen : les mauvaises réponses reviennent dans la session en cours, et les bonnes réponses ajustent l'intervalle (*Difficile / Bien / Facile*) sans dépasser la date d'examen.
- **Graphique Burn-down** : saisissez votre date d'examen pour suivre la courbe des questions restantes face à l'objectif idéal.
- **100 % local (`localStorage`)** : aucun compte ni serveur requis, avec export/import JSON pour sauvegarder ou transférer sa progression entre appareils.

## Structure du dépôt

```
├── data/          # Questions officielles, réponses vérifiées et QCM (JSON)
├── scripts/       # Génération/validation du bundle JS (build_data.py) et du PDF (build_pdf.py)
├── site/          # SPA statique déployée sur GitHub Pages (+ guide PDF)
└── .github/       # Workflow GitHub Actions de build et déploiement Pages
```

## Développement local

```bash
# Reconstruire et valider site/questions-data.js depuis data/
python3 scripts/build_data.py && python3 scripts/build_data.py --check

# Lancer un serveur local
python3 -m http.server 8000 --directory site
```
