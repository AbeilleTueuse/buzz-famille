# Buzz Famille — Antisèche Développeur

Jeu de quiz familial local (usage personnel, non commercial) inspiré de *Buzz!* en style **2D Cartoon**.
Monorepo TypeScript strict : `@buzz/shared`, `@buzz/server` (Fastify + Socket.IO + SQLite/Drizzle) et `@buzz/web` (React + Vite + Tailwind + GSAP + Howler).

## 1. Démarrage rapide

### Prérequis
- **Node.js `22+`** (testé sur `v22.24.0`, `npm 10.9+`)
- **`ffmpeg` et `ffprobe`** dans le `PATH` (requis uniquement pour `tts:generate`)
- Un réseau Wi-Fi local commun entre le PC (TV) et les téléphones

### Installer et lancer (développement)
```powershell
npm.cmd install
npm.cmd run dev
```

`dev` recompile `@buzz/shared` en watch, démarre le serveur API/Socket.IO (`:3001`) et le frontend Vite (`:5173`, `host: true`).

### Lancer en mode déploiement local (un seul port)
```powershell
npm.cmd run build
npm.cmd run start
```

`start` exécute `node dist/index.js --serve-web` : Fastify sert directement `apps/web/dist` (bundles compilés sous `/static/`) ainsi que l'API, Socket.IO et l'audio sur le port **`3001`** (`http://<IP_LAN>:3001/tv`, `/play`, `/admin`). Le QR Code pointe automatiquement vers le port `3001`.

### URLs utiles
| Route | URL (dev) | URL (déploiement) | Rôle |
| --- | --- | --- | --- |
| TV | `http://localhost:5173/tv` | `http://<IP_LAN>:3001/tv` | Écran plateau plein écran (`F11`) + QR Code LAN |
| Manette | `http://<IP_LAN>:5173/play` | `http://<IP_LAN>:3001/play` | Buzzers smartphones (via QR Code affiché sur `/tv`) |
| Admin | `http://localhost:5173/admin` | `http://<IP_LAN>:3001/admin` | Santé serveur, contrôles hôte et stats famille |
| Santé API | `http://127.0.0.1:3001/api/health` | `http://127.0.0.1:3001/api/health` | Statut serveur, SQLite et manches enregistrées |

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
| `F` | Afficher / masquer le compteur FPS diagnostic (également activable via `?fps=1`) |

Endpoints REST utiles : `/api/assets-manifest` (`GET`), `/api/settings` (`GET` / `PATCH`), `/api/stats/champion` (`GET`), `/api/stats/leaderboard` (`GET`), `/api/players` (`GET` / `POST`), `/api/players/:id` (`PATCH` / `DELETE`), `/api/players/:id/stats` (`GET`), `/api/system/power-status` (`GET`), `/api/system/poweroff` (`POST`, réservé à l'hôte).

> **Manches disponibles** : `point-builder` (*Accumul' points*), `pie-fight` (*L'Entartage* — le plus rapide entarte un rival `-300 pts`), `speed-buzzer` (*Rapid-O-Buzzer* — 500 / 350 / 250 / 175… pts), `point-stealer` (*Voleur de points* — le plus rapide pique jusqu'à `400 pts`), `classic` (*Classique*) et `final-countdown` (*Sprint Final · Or* — tours élévatrices proportionnelles aux points accumulés, plateforme verte si juste / rouge si faux, dernier debout gagne). Préréglage phare : `classic` (**Soirée Buzz! 5 manches** : `point-builder` → `pie-fight` → `speed-buzzer` → `point-stealer` → `final-countdown`) + modes individuels `quick`, `pie`, `steal`, `rapid`, `sprint`, `solo`.

> **Sprites & SFX personnalisés (optionnel)** :
> - Joueurs : `assets/characters/<id>/<pose>.png` (`char-1` à `char-8` ; poses : `idle`, `thinking`, `happy`, `shocked`).
> - Animateur Rick : `assets/host/rick/<mood>.png` (`idle`, `speaking`, `celebrate`, `impressed`, `sarcastic`, `clash`, `shocked`).
> - Effets sonores : `assets/sfx/` (ex. `clash-fahh.mp3` pour le « *FAAAAHHHHH !* » des clashs de Rick — voir `assets/sfx/README.md`).
> Le serveur expose le manifeste via `/api/assets-manifest` pour éviter toute requête 404 ; si un fichier est absent, le SVG / la synthèse Web Audio prend automatiquement le relais.

### Déploiement kiosque sur PS4 Fat Linux
Des scripts prêts à l'emploi sont fournis dans `scripts/ps4/` :
```bash
# Sur la PS4 Linux (une seule fois) :
./scripts/ps4/install-ps4-kiosk.sh http://192.168.1.78:3001/tv
```
Le lanceur `~/start-buzz-tv.sh` force le `1920x1080 @ 60 Hz` sur la sortie HDMI (`HDMI-A-0`, `HDMI-A-1` ou `HDMI-1`), désactive la veille X11, masque le curseur (`unclutter`, sinon `xdotool`), démarre en arrière-plan `~/buzz-power-agent.py` (port `9999`), attend que `/api/health` réponde (max 45 s), débloque l'autoplay audio et active l'accélération GPU Mesa validée à 60 FPS sur PS4 Fedora 38 (`--ignore-gpu-blocklist`, `--enable-gpu-rasterization`, `--use-gl=angle`, `--use-angle=gl`). L'installeur configure aussi `/etc/sudoers.d/buzz-power` (`NOPASSWD: /sbin/poweroff, /usr/sbin/poweroff`) pour permettre l'extinction propre depuis le téléphone hôte (le bouton « Éteindre la PS4 » est masqué automatiquement sur PC). Vérifie ensuite `chrome://gpu` pour confirmer que le rendu utilise bien le GPU AMD Liverpool (et non `llvmpipe`).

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
npm.cmd run start                     # Démarre le serveur compilé + frontend (dist/index.js --serve-web)
npm.cmd run start -w @buzz/server     # Équivalent direct dans le workspace serveur
npm.cmd run preview -w @buzz/web      # Prévisualise le build Vite (sans proxy LAN ni serveur backend)
```

### Simulateur de bots (`sim:bots`)
Avec le serveur lancé (`npm.cmd run dev` ou `npm.cmd run start -w @buzz/server`) dans un premier terminal :
```powershell
npm.cmd run sim:bots
```

> **Deux modes automatiques** :
> - **Mode compagnon** (si un téléphone humain est déjà hôte) : les bots restent connectés, montent automatiquement sur les pupitres dès que tu choisis le type de partie, jouent toutes les épreuves (y compris `L'Entartage`, `Voleur de points` et `Sprint Final`) et ne quittent pas la partie jusqu'à `Ctrl+C`.
> - **Mode autonome** (aucun hôte humain) : les bots ouvrent le salon, lancent une partie `classic`, vérifient les stats et se déconnectent proprement au podium.

Variables d'environnement acceptées par `apps/server/src/scripts/sim-bots.ts` :
| Variable | Défaut | Plage / effet |
| --- | --- | --- |
| `SERVER_URL` | `http://127.0.0.1:3001` | URL du serveur Socket.IO/HTTP |
| `BOT_COUNT` | `4` | Nombre de bots (`1` à `8`) |
| `QUESTIONS` | `4` | Nombre de questions par manche (`1` à `10`, mode autonome) |
| `TIME_LIMIT` | `6` | Chrono par question en secondes (`5` à `20`, mode autonome) |
| `SIM_TIMEOUT_MS` | `90000` | Timeout global de la simulation (ms, mode autonome) |

Exemple personnalisé en PowerShell :
```powershell
$env:BOT_COUNT='6'; $env:QUESTIONS='3'; $env:TIME_LIMIT='5'; npm.cmd run sim:bots
```

> Attention : les bots jouent contre la base active (`DATABASE_PATH`). Ils créent donc des profils `Bot*` et marquent des questions dans `played_questions`.

---

## 3. Base de données SQLite

- **Emplacements locaux (ignorés par Git)** :
  - `storage/buzz-famille.db` : base SQLite (`WAL`, `foreign_keys = ON`)
  - `storage/openquizzdb/` : copie locale des CSV bruts OpenQuizzDB (`category/category.csv` et `question/*.csv`)
  - `storage/tts/` : fichiers audio MP3 locaux de l'animateur et suivi des lots batch (`storage/tts/batches/state.json`)
- **Jeu de démonstration versionné** : `data/seed_questions.json` (40 questions françaises)

```powershell
npm.cmd run db:migrate                  # Applique les migrations Drizzle sur la base locale
npm.cmd run db:seed                     # Migre si besoin et insère les nouvelles questions de seed (idempotent)
npm.cmd run db:import-csv               # Importe les CSV OpenQuizzDB (idempotent, sous-thèmes = catégories)
npm.cmd run db:import-csv -- --clean-seed # Importe et supprime les 40 questions de démo (q-fr-*)
npm.cmd run db:generate -w @buzz/server # Génère une nouvelle migration SQL après modif de schema.ts
```

Flags CLI exacts de `db:import-csv` :
- `--dir <chemin>` ou `--dir=<chemin>` : dossier source contenant `category/category.csv` et `question/*.csv` (défaut : `storage/openquizzdb`)
- `--lang <code>` ou `--lang=<code>` : langue importée (défaut : `fr`)
- `--clean-seed` : supprime les questions de démonstration (`q-fr-*`) dans la même transaction SQLite

> L'importateur mélange déterministement les 4 propositions (car la 1ʳᵉ colonne réponse d'OpenQuizzDB est toujours la bonne), utilise le **sous-thème** comme `category`, stocke la grande catégorie et le nom de fichier dans `tags_json`, et ignore les questions déjà présentes (`oqdb-<fichier>-<index>`). Tu peux donc déposer de nouveaux CSV dans `storage/openquizzdb/question/` et relancer la commande à tout moment.

---

## 4. Audio & TTS (Gemini)

### Configuration `.env`
Copie `.env.example` vers `.env` (ne jamais commiter `.env`) :

| Variable | Défaut (`.env.example`) | Rôle |
| --- | --- | --- |
| `PORT` | `3001` | Port HTTP / Socket.IO du serveur |
| `HOST` | `0.0.0.0` | Interface d'écoute (`0.0.0.0` requis pour le LAN) |
| `WEB_PORT` | `5173` | Port du client Vite en mode dev (ignoré au profit de `PORT` en mode `--serve-web`) |
| `PUBLIC_WEB_URL` | *(vide)* | Surcharge optionnelle de l'URL publique du QR Code |
| `SERVE_WEB` | *(auto)* | `true`/`false` pour forcer le service de `apps/web/dist` (activé par `--serve-web` ou `NODE_ENV=production`) |
| `WEB_DIST_DIR` | `apps/web/dist` | Dossier du build frontend servi en mode déploiement |
| `DATABASE_PATH` | `storage/buzz-famille.db` | Chemin de la base SQLite (`:memory:` pour les tests) |
| `TTS_STORAGE_DIR` | `storage/tts` | Dossier des MP3 TTS servis sur `/audio/tts/` |
| `LOG_LEVEL` | `info` | Niveau de logs Fastify (`silent` désactive les logs) |
| `GEMINI_API_KEY` | *(vide)* | Clé API Gemini (obligatoire pour `tts:generate`) |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Modèle TTS par défaut |
| `GEMINI_TTS_VOICE` | `fr-fr-podcaster-2` | Voix française par défaut |
| `PS4_POWER_URL` | *(vide)* | URL complète de l'agent d'extinction PS4 (ex. `http://192.168.1.XX:9999/poweroff`). Si vide, auto-détectée depuis l'IP du client TV |
| `PS4_POWER_PORT` | `9999` | Port utilisé lors de l'auto-détection de `buzz-power-agent.py` sur la PS4 |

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

### Génération en masse via Gemini Batch API (`tts:batch`)
Pour de gros volumes (ex. 1 000+ questions), utilise l'endpoint asynchrone `batchGenerateContent` (tarif **-50 %**, sans limite 12 RPM). Les questions sont triées par sous-thème afin de sonoriser des **thèmes complets en priorité**, et l'état des lots est persisté dans `storage/tts/batches/state.json`.

```powershell
# Soumettre 1 000 questions par lots de 250 et quitter sans attendre
npm.cmd run tts:batch -- --limit 1000 --chunk-size 250 --submit-only

# Vérifier l'état des lots et la couverture audio en base SQLite
npm.cmd run tts:batch -- --status

# Récupérer et convertir en MP3 tous les lots terminés (concurrence ffmpeg)
npm.cmd run tts:batch -- --collect

# Suivre en boucle jusqu'à la fin de tous les lots actifs
npm.cmd run tts:batch -- --watch
```

Flags CLI exacts de `tts:batch` :
- `--limit N` ou `--limit=N` : nombre maximum de questions à soumettre
- `--chunk-size N` ou `--chunk-size=N` : taille d'un lot JSONL (défaut : `250`)
- `--submit-only` : upload et soumet les lots puis quitte sans attendre la fin
- `--collect` : vérifie, télécharge et convertit en MP3 les lots terminés
- `--watch` : boucle de polling jusqu'à la fin de tous les lots actifs
- `--status` : affiche la couverture audio et l'état des lots suivis (ne nécessite pas d'appel API)
- `--poll-interval N` ou `--poll-interval=N` : délai en secondes entre deux vérifications (défaut : `15`)
- `--concurrency N` ou `--concurrency=N` : nombre de conversions `ffmpeg` en parallèle (défaut : `4`)
- `--force` : soumet même les questions qui possèdent déjà un MP3
- `--model <nom>` ou `--model=<nom>` : surcharge `GEMINI_TTS_MODEL`
- `--voice <nom>` ou `--voice=<nom>` : surcharge `GEMINI_TTS_VOICE`

> En partie, `pickRandomThemeCategories` et `selectQuestionsForRoundTheme` priorisent automatiquement les sous-thèmes et questions déjà sonorisés. Sur `/tv`, clique sur **« Activer le son du plateau 🔊 »** une fois au début de la soirée pour débloquer l'autoplay du navigateur.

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
