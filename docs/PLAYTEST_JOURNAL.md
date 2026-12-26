# Journal automatique des parties & Rapports de playtest

Ce document décrit le système local d'observabilité, d'analyse post-soirée et d'évaluation des commentaires vocaux de **Buzz Famille**.

## 1. Activation & confidentialité

- Réglage persistant dans `/admin` : **« Journal détaillé des parties »** (`playtestJournalEnabled`, activé par défaut).
- Désactivable à tout moment ; s'applique à partir de la partie suivante.
- **100 % local** : aucune donnée n'est envoyée vers un service externe, aucun microphone n'est enregistré, et les exports excluent systématiquement les clés API, tokens de session, cookies et variables `.env`.
- Les pseudonymes peuvent être anonymisés à la volée (`?anonymize=1` ou case à cocher dans `/admin`).
- **Sécurité anti-triche** : `correctIndex` est masqué (`null`) tant que la partie est au statut `RUNNING`.

## 2. Stockage SQLite & exports disque

La source de vérité structurée réside dans SQLite (`storage/buzz-famille.db`, migration `0004_playtest_journal.sql`) :

- `playtest_sessions` : métadonnées historiques complètes, statut (`RUNNING`, `FINISHED`, `INTERRUPTED`, `ABANDONED`), version du format (`1.0.0`), version applicative et commit Git.
- `playtest_timeline_events` : chronologie horodatée dédoublonnée (`UNIQUE(game_id, event_key)`).
- `playtest_audio_occurrences` : suivi réel des interventions vocales (`selected` → `received` → `started` → `completed` | `interrupted` | `error` | `unavailable` | `blocked`), durée théorique vs réelle, chevauchement, répétitions partie/soirée.
- `playtest_host_line_reviews` : notes (1–5 étoiles), verdicts durée/fréquence, décision éditoriale (`keep`, `modify`, `rerecord`, `delete`, `review`) et commentaire libre.
- `playtest_question_records` : snapshot historique de chaque question jouée et des réponses par joueur.
- `playtest_question_flags` : signalements éditoriaux des questions (`too_hard`, `too_easy`, `ambiguous`, `wrong_answer`, `pronunciation_issue`, `wording_issue`, `theme_irrelevant`).
- `playtest_tech_samples` : métriques techniques agrégées décorrélées de `requestAnimationFrame`.

Les exports complets peuvent être générés à la demande depuis `/admin` dans :

```text
storage/playtests/
  YYYY-MM-DD/
    <game-id>/
      report.html       # Autonome, sans CDN, graphiques SVG inline
      summary.json      # Résumé structuré (format v1.0.0)
      timeline.json     # Chronologie complète horodatée
      statistics.xlsx   # Classeur multi-feuilles (en-têtes figés, auto-filtres, anti-injection formule)
      feedback.json     # Évaluations éditoriales
```

Les fichiers MP3, modèles 3D et assets ne sont jamais dupliqués.

## 3. Endpoints REST (`/api/playtests/*`)

| Méthode | Endpoint | Rôle |
| --- | --- | --- |
| `GET` | `/api/playtests/games` | Historique filtrable (`date`, `player`, `roundType`, `status`) |
| `GET` | `/api/playtests/games/:id` | Rapport complet (`correctIndex` masqué si `RUNNING`) |
| `GET` | `/api/playtests/comments` | Catalogue vocal filtrable & recherchable |
| `POST` | `/api/playtests/comments/review` | Enregistre une évaluation globale ou d'occurrence |
| `POST` | `/api/playtests/questions/flag` | Signale une question |
| `GET` | `/api/playtests/analytics` | Analyse globale multi-parties et soirées |
| `GET` / `PATCH` | `/api/playtests/retention` | Politique de conservation (désactivée par défaut) |
| `GET` | `/api/playtests/games/:id/export/:format` | Export `json`, `ai`, `html`, `xlsx`, `feedback` (`?anonymize=1`) |
| `POST` | `/api/playtests/games/:id/save-bundle` | Écrit le dossier complet dans `storage/playtests/` |
| `POST` | `/api/playtests/export-batch` | Export groupé multi-parties pour audit IA |

## 4. Performances PS4 Fat

- `PlaytestReportsPanel` est chargé en `React.lazy()` uniquement sur `/admin` : zéro code ajouté dans `/tv` ou `/play`.
- L'export Excel `.xlsx` est généré côté serveur en TypeScript pur avec `node:zlib` (aucune nouvelle dépendance lourde).
- La télémétrie audio est événementielle (aucune écriture disque par frame) et la boucle `requestAnimationFrame` n'est jamais bloquée.
- En cas de redémarrage serveur, toute partie restée en `RUNNING` est automatiquement passée à `INTERRUPTED`.
