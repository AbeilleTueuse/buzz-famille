# Buzz Famille — Antisèche Développeur (`buzz-famille-lab`)

> **Environnement Lab isolé** : ce dossier (`C:\Users\pierr\Desktop\PROJET\buzz-famille-lab`) est un **clone autonome détaché** de `buzz-famille` (remote Git `origin` supprimé, branche locale `lab/buzz-next-gen`). Tu peux expérimenter librement (vrai 2.5D / 3D WebGL, nouvelles manches, refontes visuelles, docs) sans jamais risquer d'impacter le dépôt de référence `..\buzz-famille` ni GitHub.

Jeu de quiz familial local (usage personnel, non commercial) inspiré de *Buzz! PS3* en style **2D / 2.5D Cartoon**.
Monorepo TypeScript strict : `@buzz/shared`, `@buzz/server` (Fastify + Socket.IO + SQLite/Drizzle) et `@buzz/web` (React + Vite + Tailwind + GSAP + Howler).

## 1. Démarrage rapide

### Prérequis
- **Node.js `22+`** (ABI **127** requis pour `better-sqlite3` déjà compilé ; sur ce PC Windows, `v22.24.0` est installé via `fnm` dans `C:\Users\pierr\AppData\Roaming\fnm\node-versions\v22.24.0\installation`)
- **`ffmpeg` et `ffprobe`** dans le `PATH` (requis uniquement pour `tts:generate` et `tts:batch`)
- Un réseau Wi-Fi local commun entre le PC (serveur / dev), la PS4 Linux (TV) et les téléphones

### Activer Node `v22.24.0` dans PowerShell (si besoin)
```powershell
$env:Path = "C:\Users\pierr\AppData\Roaming\fnm\node-versions\v22.24.0\installation;$env:Path"
node -v   # doit afficher v22.24.0
```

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

`start` exécute `node dist/index.js --serve-web` : Fastify sert directement `apps/web/dist` (bundles compilés sous `/static/`), l'API, Socket.IO et l'audio sur le port **`3001`** (`http://<IP_LAN>:3001/tv`, `/play`, `/admin`). Le QR Code pointe automatiquement vers le port `3001`.

> **Mise à jour automatique des PWA mobiles** : `index.html` est servi avec `Cache-Control: no-store, no-cache, must-revalidate` et `GET /api/health` expose `webBuildId` (nom du bundle `/static/index-*.js`). À chaque connexion Socket.IO en production, `/play` et `/tv` comparent leur bundle actif et se rechargent automatiquement une fois si le serveur a été recompilé.

### URLs utiles
| Route | URL (dev) | URL (déploiement) | Rôle |
| --- | --- | --- | --- |
| TV | `http://localhost:5173/tv` | `http://<IP_LAN>:3001/tv` | Écran plateau plein écran (`F11`) + QR Code LAN |
| Manette | `http://<IP_LAN>:5173/play` | `http://<IP_LAN>:3001/play` | Buzzers smartphones (via QR Code affiché sur `/tv`) |
| Admin | `http://localhost:5173/admin` | `http://<IP_LAN>:3001/admin` | Santé serveur, contrôles hôte et stats famille |
| Santé API | `http://127.0.0.1:3001/api/health` | `http://127.0.0.1:3001/api/health` | Statut serveur, SQLite, `webBuildId` et manches enregistrées |

> **Note PowerShell 5.1 Windows** : utilise `npm.cmd` (si `npm.ps1` est bloqué) et `;` (pas `&&` ni `||`).

> **Pare-feu LAN** : autorise Node.js sur les **réseaux privés** dans le pare-feu Windows pour que la PS4 et les téléphones accèdent à `/tv`, `/play` et aux WebSockets.

### Raccourcis clavier sur `/tv` & endpoints REST
| Touche | Action |
| --- | --- |
| `Flèches` | Déplacer le curseur dans le menu console / régler un paramètre |
| `Entrée` | Valider (`OK`) / fermer le modal QR Code |
| `Échap` | Retour / fermer le modal QR Code ou le panneau stats |
| `Q` | Ouvrir / fermer manuellement le modal QR Code (dans `HOME_MENU` / `LOBBY`, sans rideaux ; clic hors du modal = retour) |
| `F` | Afficher / masquer le compteur FPS diagnostic (également activable via `?fps=1`) |

Endpoints REST :
- `GET /api/health` (`status`, `questionCount`, `registeredRounds`, `webBuildId`)
- `GET /api/network-info` (IP LAN, URLs, QR Code PNG DataURL & SVG)
- `GET /api/assets-manifest` (liste des sprites/SFX présents dans `assets/` pour éviter les 404)
- `GET` / `PATCH /api/settings` (`autoOpenQrOnLaunch`, volumes, `muted`)
- `GET /api/stats/champion`, `GET /api/stats/leaderboard`
- `GET` / `POST /api/players`, `PATCH` / `DELETE /api/players/:id`, `GET /api/players/:id/stats`
- `GET /api/system/power-status`, `POST /api/system/poweroff` (réservé à l'hôte, auto-détecté sur PS4 Linux)

### Types de parties & manches actuelles
3 choix dans le menu **Type de partie** :
- **Partie courte (`short`)** — *2 manches + Sprint Final* : `point-builder` (6Q) → `pie-fight` (survie) → `final-countdown`
- **Partie longue (`long`)** — *4 manches + Sprint Final* : `point-builder` (6Q) → `pie-fight` (survie) → `speed-buzzer` (6Q) → `point-stealer` (5Q) → `final-countdown`
- **Partie personnalisée (`custom`)** — étape `CUSTOM_ROUNDS` : sélection des manches à la carte depuis la souris TV ou la télécommande téléphone (`Sprint Final` automatiquement placé en dernier si sélectionné)

Règles des manches enregistrées (`apps/server/src/rounds/plugins/`) :
| ID | Nom | Règles exactes |
| --- | --- | --- |
| `point-builder` | *Accumul' points* | `+250 pts` par bonne réponse |
| `pie-fight` | *L'Entartage* | **2 vies**, `0 pt`/question, questions illimitées (plafond sécurité `60`) jusqu'au dernier survivant. Le `#1` le plus rapide entarte un rival vivant (`-1 vie`). Bonus fin de manche : 2j `[1000, 0]`, 3j `[1000, 500, 0]`, 4j `[1000, 500, 250, 0]`, 5j `[1000, 600, 400, 200, 0]`, 6j `[1000, 700, 500, 300, 150, 0]`, 7j `[1000, 750, 550, 400, 250, 100, 0]`, 8j `[1000, 800, 600, 450, 300, 200, 100, 0]` |
| `speed-buzzer` | *Rapid-O-Buzzer* | Barème décroissant selon l'ordre des bonnes réponses : `500 / 350 / 250 / 175 / 125 / 100 / 75 / 50 pts` |
| `point-stealer` | *Voleur de points* | `0 pt`/question pour tous (`#1` et `#2+`). Le `#1` le plus rapide vole **`300 pts`** (la victime perd jusqu'à `-300 pts`, plancher `0` ; le voleur gagne toujours `+300 pts` avec complément banque) |
| `final-countdown` | *Sprint Final · Or* | Tours élévatrices proportionnelles aux points accumulés (`leader = 24 s`, plancher `3 s`), plateformes vertes si juste / rouge si faux, dernier survivant remporte la partie |
| `classic` | *Classique* | Enregistrée en socle de base (hors sélection personnalisée par défaut) |

> **Sprites & SFX personnalisés (optionnel)** :
> - Joueurs : `assets/characters/<id>/<pose>.png` (`char-1` à `char-8` ; poses : `idle`, `thinking`, `happy`, `shocked`).
> - Animateur : `assets/host/rick/<mood>.png` (`idle`, `speaking`, `celebrate`, `impressed`, `sarcastic`, `clash`, `shocked`).
> - Effets sonores : `assets/sfx/` (ex. `clash-fahh.mp3` pour le « *FAAAAHHHHH !* » rare des clashs — voir `assets/sfx/README.md`).
> Le serveur expose le manifeste via `/api/assets-manifest` ; si un fichier est absent, le SVG / la synthèse Web Audio prend automatiquement le relais.

### Déploiement kiosque sur PS4 Fat Linux (Fedora 38 / Mesa GCN 1.0)
Des scripts prêts à l'emploi sont fournis dans `scripts/ps4/` (**fins de ligne `LF` obligatoires**) :
```bash
# Sur la PS4 Linux (une seule fois) :
./scripts/ps4/install-ps4-kiosk.sh http://192.168.1.78:3001/tv
```
Le lanceur `~/start-buzz-tv.sh` :
- force le `1920x1080 @ 60 Hz` sur HDMI (`HDMI-A-0`, `HDMI-A-1` ou `HDMI-1`),
- désactive la veille X11 et masque le curseur (`unclutter`, sinon `xdotool`),
- démarre `~/buzz-power-agent.py` (port `9999`),
- attend `/api/health` (max 45 s),
- débloque l'autoplay audio et lance Chrome en kiosque avec les flags GPU Mesa **validés à 60 FPS** :
  `--ignore-gpu-blocklist --enable-gpu-rasterization --use-gl=angle --use-angle=gl`.

L'installeur configure `/etc/sudoers.d/buzz-power` (`NOPASSWD: /sbin/poweroff, /usr/sbin/poweroff`) pour l'extinction propre depuis le téléphone hôte (bouton masqué automatiquement sur PC). Vérifie `chrome://gpu` pour confirmer le GPU AMD Liverpool (et non `llvmpipe`).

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
Avec le serveur lancé (`npm.cmd run dev` ou `npm.cmd run start`) dans un premier terminal :
```powershell
npm.cmd run sim:bots
```

> **Deux modes automatiques** :
> - **Mode compagnon** (si un téléphone humain est déjà hôte) : les bots restent connectés, montent automatiquement sur les pupitres dès que tu choisis le type de partie, jouent avec un **délai humain réaliste (`2,4–5,8 s`)** pour te laisser gagner `#1` en test, gèrent l'action phase (`1,8 s`), ignorent les éliminés sur *Sprint Final* **et** *L'Entartage*, et restent présents jusqu'à `Ctrl+C`.
> - **Mode autonome** (aucun hôte humain) : les bots ouvrent le salon, lancent une partie, jouent vite (`0,35–1,5 s`), vérifient les stats et se déconnectent au podium.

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
  - `storage/buzz-famille.db` : base SQLite (`WAL`, `foreign_keys = ON`) — copiée dans ce clone Lab
  - `storage/openquizzdb/` : copie locale des CSV bruts OpenQuizzDB (`category/category.csv` et `question/*.csv`)
  - `storage/tts/` : fichiers audio MP3 locaux de l'animateur et suivi des lots batch (`storage/tts/batches/state.json`) — copiés dans ce clone Lab
- **Jeu de démonstration versionné** : `data/seed_questions.json` (40 questions françaises)

```powershell
npm.cmd run db:migrate                  # Applique les migrations Drizzle sur la base locale
npm.cmd run db:seed                     # Migre si besoin et insère les nouvelles questions de seed (idempotent)
npm.cmd run db:import-csv               # Importe les CSV OpenQuizzDB (idempotent, sous-thèmes = catégories)
npm.cmd run db:import-csv -- --clean-seed # Importe et supprime les 40 questions de démo (q-fr-*)
npm.cmd run db:generate -w @buzz/server # Génère une nouvelle migration SQL après modif de schema.ts
```

Flags CLI exacts de `db:import-csv` :
- `--dir <chemin>` ou `--dir=<chemin>` : dossier source (défaut : `storage/openquizzdb`)
- `--lang <code>` ou `--lang=<code>` : langue importée (défaut : `fr`)
- `--clean-seed` : supprime les questions de démonstration (`q-fr-*`) dans la même transaction SQLite

---

## 4. Audio & TTS (Gemini)

### Configuration `.env`
Copie `.env.example` vers `.env` (ne jamais commiter `.env`). Ce clone Lab contient déjà une copie de `.env`.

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
| `GEMINI_API_KEY` | *(vide)* | Clé API Gemini (obligatoire pour `tts:generate` / `tts:batch`) |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Modèle TTS par défaut |
| `GEMINI_TTS_VOICE` | `fr-fr-podcaster-2` | Voix française par défaut |
| `PS4_POWER_URL` | *(vide)* | URL complète de l'agent d'extinction PS4 (ex. `http://192.168.1.XX:9999/poweroff`). Si vide, auto-détectée depuis l'IP du client TV |
| `PS4_POWER_PORT` | `9999` | Port utilisé lors de l'auto-détection de `buzz-power-agent.py` sur la PS4 |

### Autoplay audio silencieux sur `/tv`
Aucun bandeau intrusif « Activer le son » n'est affiché par défaut : `/tv` sonde l'autoplay silencieusement (`audioEngine.probeAutoplayUnlock()`), débloque au premier geste utilisateur, et n'affiche une pastille discrète `🔇 Son` dans l'en-tête que si l'autoplay est effectivement bloqué.

### Génération des MP3 (`tts:generate` & `tts:batch`)
```powershell
npm.cmd run tts:generate                         # Génère les questions manquantes (idempotent, 5,5 s entre appels)
npm.cmd run tts:generate -- --limit 1            # Test sur 1 seule question
npm.cmd run tts:generate -- --force              # Régénère même si déjà présent

npm.cmd run tts:batch -- --limit 1000 --chunk-size 250 --submit-only
npm.cmd run tts:batch -- --status
npm.cmd run tts:batch -- --collect
npm.cmd run tts:batch -- --watch
```

Flags `tts:generate` : `--limit N`, `--force`, `--model <nom>`, `--voice <nom>`.
Flags `tts:batch` : `--limit N`, `--chunk-size N` (défaut `250`), `--submit-only`, `--collect`, `--watch`, `--status`, `--poll-interval N` (défaut `15`), `--concurrency N` (défaut `4`), `--force`, `--model <nom>`, `--voice <nom>`.

---

## 5. Workflow Git & documentation

- Dans ce clone Lab, `origin` est supprimé : travaille librement sur `lab/buzz-next-gen` (ou des sous-branches locales) sans jamais modifier `..\buzz-famille`.
- Avant chaque commit : `npm.cmd run check` doit être **100 % au vert** (`typecheck`, `lint`, `test`, `build`).
- Messages de commit : Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).
- Documentation de référence :
  - [AGENTS.md](./AGENTS.md) — règles strictes d'architecture, animations PS4 et garde-fous Lab / 3D
  - [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — architecture réelle, machine à états, plugins, réseau, PS4 60 FPS et guide 2.5D/3D
  - [docs/GAME_DESIGN.md](./docs/GAME_DESIGN.md) — vision produit, règles des manches et direction artistique
  - [docs/HANDOFF_CHATGPT_PROMPT.md](./docs/HANDOFF_CHATGPT_PROMPT.md) — prompt de passation complet prêt à copier pour ChatGPT Astra 5.3
