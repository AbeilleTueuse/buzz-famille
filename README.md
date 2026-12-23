# Buzz Famille — Antisèche Développeur

Jeu de quiz familial local (usage personnel, non commercial) inspiré de *Buzz!* en style **2D Cartoon**.
Monorepo TypeScript strict : `@buzz/shared`, `@buzz/server` (Fastify + Socket.IO + SQLite/Drizzle) et `@buzz/web` (React + Vite + Tailwind + GSAP + Howler).

## 1. Démarrage rapide

### Prérequis
- **Node.js `22+`** (testé sur `v22.24.0`, `npm 10.9+`)
- **`ffmpeg` et `ffprobe`** dans le `PATH` (requis uniquement pour `tts:generate`)
- Un réseau Wi-Fi local commun entre le PC (TV) et les téléphones

### Installer et lancer
```powershell
npm.cmd install
npm.cmd run dev
```

`dev` recompile `@buzz/shared` en watch, démarre le serveur API/Socket.IO (`:3001`) et le frontend Vite (`:5173`, `host: true`).

### URLs utiles
| Route | URL | Rôle |
| --- | --- | --- |
| TV | `http://localhost:5173/tv` | Écran plateau plein écran (`F11`) + QR Code LAN |
| Manette | `http://<IP_LAN>:5173/play` | Buzzers smartphones (via QR Code affiché sur `/tv`) |
| Admin | `http://localhost:5173/admin` | Santé serveur, contrôles hôte et stats famille |
| Santé API | `http://127.0.0.1:3001/api/health` | Statut serveur, SQLite et manches enregistrées |

> **Note PowerShell Windows** : si `npm` est bloqué par la politique d'exécution (`npm.ps1`), utilise `npm.cmd` comme dans les exemples ci-dessus, ou autorise les scripts locaux une fois :
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

> **Pare-feu LAN** : au premier lancement, autorise Node.js sur les **réseaux privés** dans le pare-feu Windows pour que les téléphones sur le Wi-Fi accèdent à `/play` et aux WebSockets.

### Raccourcis clavier sur `/tv` & endpoints ajoutés
| Touche | Action |
| --- | --- |
| `Flèches` | Déplacer le curseur dans le menu console / régler un paramètre |
| `Entrée` | Valider (`OK`) / fermer le modal QR Code |
| `Échap` | Retour / fermer le modal QR Code ou le panneau stats |
| `Q` | Ouvrir / fermer manuellement le modal QR Code (dans `HOME_MENU` / `LOBBY`) |

Endpoints REST utiles : `/api/settings` (`GET` / `PATCH`), `/api/stats/champion` (`GET`), `/api/stats/leaderboard` (`GET`), `/api/players` (`GET` / `POST`), `/api/players/:id` (`PATCH` / `DELETE`), `/api/players/:id/stats` (`GET`).

> **Sprites personnalisés (optionnel)** : dépose des PNG dans `assets/characters/<id>/<pose>.png` (`char-1` à `char-8` ; poses : `idle`, `thinking`, `happy`, `shocked`). Le client `/tv` les charge en priorité avec repli automatique sur les SVG.

---

## 2. Tests, qualité & débogage

### Porte de vérification obligatoire (avant chaque commit)
```powershell
npm.cmd run check
```
Exécute dans l'ordre : `typecheck` + `lint` + `test` + `build`.

### Commandes individuelles
```powershell
npm.cmd run typecheck                 # Compile @buzz/shared puis vérifie les types des 3 workspaces
npm.cmd run lint                      # ESLint (zéro any, règles React/TS)
npm.cmd run test                      # Compile @buzz/shared puis lance Vitest (vitest run)
npm.cmd run build                     # Build complet (@buzz/shared, @buzz/server, @buzz/web)
npm.cmd run format                    # Formate le dépôt avec Prettier
npm.cmd run format:check              # Vérifie le formatage Prettier sans modifier les fichiers
npm.cmd run build -w @buzz/shared     # Recompile uniquement le contrat partagé
npm.cmd run start -w @buzz/server     # Démarre le serveur compilé (dist/index.js)
npm.cmd run preview -w @buzz/web      # Prévisualise le build Vite de production
```

### Simulateur de bots (`sim:bots`)
Avec le serveur lancé (`npm.cmd run dev` ou `npm.cmd run start -w @buzz/server`) dans un premier terminal :
```powershell
npm.cmd run sim:bots
```

Variables d'environnement acceptées par `apps/server/src/scripts/sim-bots.ts` :
| Variable | Défaut | Plage / effet |
| --- | --- | --- |
| `SERVER_URL` | `http://127.0.0.1:3001` | URL du serveur Socket.IO/HTTP |
| `BOT_COUNT` | `4` | Nombre de bots (`2` à `8`) |
| `QUESTIONS` | `4` | Nombre de questions par manche (`1` à `10`) |
| `TIME_LIMIT` | `6` | Chrono par question en secondes (`5` à `20`) |
| `SIM_TIMEOUT_MS` | `90000` | Timeout global de la simulation (ms) |

Exemple personnalisé en PowerShell :
```powershell
$env:BOT_COUNT='6'; $env:QUESTIONS='3'; $env:TIME_LIMIT='5'; npm.cmd run sim:bots
```

> Attention : les bots jouent contre la base active (`DATABASE_PATH`). Ils créent donc des profils `Bot*` et marquent des questions dans `played_questions`.

---

## 3. Base de données SQLite

- **Emplacements locaux (ignorés par Git)** :
  - `storage/buzz-famille.db` : base SQLite (`WAL`, `foreign_keys = ON`)
  - `storage/tts/` : fichiers audio MP3 locaux de l'animateur
- **Jeu de démonstration versionné** : `data/seed_questions.json` (40 questions françaises)

```powershell
npm.cmd run db:migrate                  # Applique les migrations Drizzle sur la base locale
npm.cmd run db:seed                     # Migre si besoin et insère les nouvelles questions de seed (idempotent)
npm.cmd run db:generate -w @buzz/server # Génère une nouvelle migration SQL après modif de schema.ts
```

---

## 4. Audio & TTS (Gemini)

### Configuration `.env`
Copie `.env.example` vers `.env` (ne jamais commiter `.env`) :

| Variable | Défaut (`.env.example`) | Rôle |
| --- | --- | --- |
| `PORT` | `3001` | Port HTTP / Socket.IO du serveur |
| `HOST` | `0.0.0.0` | Interface d'écoute (`0.0.0.0` requis pour le LAN) |
| `WEB_PORT` | `5173` | Port du client Vite utilisé dans les URLs / QR Code |
| `PUBLIC_WEB_URL` | *(vide)* | Surcharge optionnelle de l'URL publique du QR Code |
| `DATABASE_PATH` | `storage/buzz-famille.db` | Chemin de la base SQLite (`:memory:` pour les tests) |
| `TTS_STORAGE_DIR` | `storage/tts` | Dossier des MP3 TTS servis sur `/audio/tts/` |
| `LOG_LEVEL` | `info` | Niveau de logs Fastify (`silent` désactive les logs) |
| `GEMINI_API_KEY` | *(vide)* | Clé API Gemini (obligatoire pour `tts:generate`) |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Modèle TTS par défaut |
| `GEMINI_TTS_VOICE` | `fr-fr-podcaster-2` | Voix française par défaut |

### Génération des MP3 (`tts:generate`)
Le script `apps/server/src/scripts/generate-tts.ts` est **idempotent** : il ignore tout fichier `storage/tts/<tts_filename>` déjà présent (`> 0` octet), espace les appels de **5,5 s** (anti-429 avec backoff exponentiel), convertit en MP3 mono 64 kbps normalisé via `ffmpeg`, et enregistre la durée réelle (`tts_duration_ms`) dans SQLite.

```powershell
# Générer toutes les questions manquantes
npm.cmd run tts:generate

# Tester sur 1 seule question
npm.cmd run tts:generate -- --limit 1

# Forcer la régénération même si le MP3 existe déjà
npm.cmd run tts:generate -- --force
```

Flags CLI exacts :
- `--limit N` ou `--limit=N` : limite le nombre de fichiers **générés** sur l'exécution (les fichiers déjà présents ne comptent pas)
- `--force` : régénère les MP3 même s'ils existent déjà
- `--model <nom>` : surcharge `GEMINI_TTS_MODEL`
- `--voice <nom>` : surcharge `GEMINI_TTS_VOICE`

> Sur `/tv`, clique sur **« Activer le son du plateau 🔊 »** une fois au début de la soirée pour débloquer l'autoplay du navigateur.

---

## 5. Workflow Git & documentation

- **Branches dédiées obligatoires** : toute nouvelle fonctionnalité ou correction se développe sur `feat/...` ou `fix/...`, jamais directement sur `main`.
- **Avant chaque commit** : `npm.cmd run check` doit être 100 % au vert.
- **Messages de commit** : Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
- **Merge dans `main`** : uniquement après test réel et feu vert explicite.
- **Documentation de référence** :
  - [AGENTS.md](./AGENTS.md) — règles strictes d'architecture et conventions
  - [docs/GAME_DESIGN.md](./docs/GAME_DESIGN.md) — vision produit, manches et personnages
  - [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — machine à états, `RoundRegistry`, SQLite et audio
