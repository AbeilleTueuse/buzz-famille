# AGENTS.md — Règles d'ingénierie pour Buzz Famille

Ce fichier définit les règles **strictes** à respecter par tout agent IA (et contributeur humain) intervenant sur le dépôt `buzz-famille`.

## 1. Architecture autoritaire serveur

- **Le serveur (`apps/server`) est la seule source de vérité** pour l'état de la partie, les timers, la sélection des questions, la validation des réponses, le calcul des scores et les transitions de phases (`LOBBY`, `ROUND_INTRO`, `QUESTION_READING`, `ANSWERING`, `REVEAL`, `ACTION_PHASE`, `SCOREBOARD`, `PODIUM_FINAL`).
- Les clients (`apps/web` : `/tv`, `/play`, `/admin`) **n'envoient que des intentions** (rejoindre, buzzer, répondre, pause/skip/relire) et rendent uniquement le `GameStateSnapshot` transmis par le serveur.
- Ne jamais faire confiance à un score, un chrono, un `correctIndex` ou une transition de manche envoyés par un client.
- Les bonnes réponses (`correctIndex`) ne doivent jamais être exposées aux clients tant que la phase n'est pas `REVEAL`.

## 2. Contrats partagés obligatoires (`packages/shared`)

- Tout type partagé, constante, schéma Zod, `RoundDefinition` et contrat Socket.IO (`SOCKET_EVENTS`, `ClientToServerEvents`, `ServerToClientEvents`, `SocketData`) doit être défini **exclusivement** dans `packages/shared` (`@buzz/shared`).
- Interdiction de dupliquer des interfaces métier ou d'écrire des noms d'événements Socket.IO en dur (`'game:state'`, `'system:ping'`, etc.) dans `apps/server` ou `apps/web`.
- Toute entrée HTTP ou Socket.IO doit être validée avec Zod côté serveur avant traitement.
- Après modification de `packages/shared`, recompiler le package (`npm run build -w @buzz/shared` ou `npm run check`).

## 3. Manches modulaires (`RoundPlugin` & `RoundRegistry`)

- Chaque type de manche (Classique, Bataille de tartes, Passe la bombe, etc.) est un plugin autonome respectant l'interface `RoundPlugin` et enregistré dans le `RoundRegistry`.
- Interdiction d'ajouter des blocs `if (roundType === '...')` ou `switch (roundType)` dans la machine à états principale du serveur pour gérer la logique propre à une manche.

## 4. Hygiène Git & données locales

- Ne **jamais** commiter :
  - `storage/` (bases SQLite `*.db`, fichiers audio MP3 TTS générés localement)
  - `.env` ou tout fichier contenant un secret/clé API
  - `node_modules/`, `dist/`, `coverage/`, logs et fichiers temporaires
- Le fichier `.env.example` doit rester propre et sans valeur sensible.
- Les questions de démonstration versionnées vivent dans `data/seed_questions.json` ; la base complète (~50 000 questions) vit localement dans `storage/`.

## 5. Qualité & porte de vérification obligatoire

- Avant **chaque** commit, la commande suivante doit passer à 100 % au vert :
  ```bash
  npm run check
  ```
  (`typecheck` + `lint` + `test` + `build`).
- TypeScript strict activé (`strict: true`, `noUncheckedIndexedAccess: true`). **Zéro `any`** (bloqué par ESLint).
- Toute nouvelle logique métier critique (schéma, DB, plugin de manche, endpoint HTTP) doit être accompagnée d'un test Vitest.

## 6. Conventions de nommage

- Variables, fonctions et propriétés TypeScript/JSON API : `camelCase`.
- Types, interfaces, classes, schémas Zod (`*Schema`) et composants React : `PascalCase`.
- Constantes globales : `UPPER_SNAKE_CASE`.
- Colonnes SQLite et clés de données brutes (`data/seed_questions.json`, ex. `text_screen`, `text_tts`, `correct_index`) : `snake_case`.
- Identifiants de manches (`RoundTypeId`), dossiers d'assets et routes : `kebab-case` (ex. `pie-fight`, `pass-the-bomb`).
- Messages de commit : **Conventional Commits** (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`).

## 7. Flux de travail Git obligatoire (branches dédiées)

- **Toute nouvelle fonctionnalité ou correction doit être développée sur une branche dédiée** (`feat/...` ou `fix/...`), jamais directement sur `main`.
- Ne jamais fusionner dans `main` sans test réel et feu vert explicite de l'utilisateur.
- Pousser la branche dédiée sur `origin` une fois `npm run check` au vert et les vérifications manuelles ou simulées passées.

## 8. Documentation vivante (`README.md`) & commentaires animateur (`data/host_lines.json`)

- **À chaque ajout, renommage ou modification d'un script npm, d'une variable `.env` ou d'une option CLI**, l'agent doit obligatoirement mettre à jour [README.md](./README.md) dans la même branche.
- Ne documenter dans `README.md` que des commandes, variables et options réellement présentes et vérifiées dans le dépôt.
- **À chaque ajout d'une nouvelle grande catégorie de questions** (colonne 2 de `storage/openquizzdb/category/category.csv` / premier tag dans `questions.tags_json`), ajouter 3 à 5 répliques `theme.<slug>` dans `data/host_lines.json` puis lancer `npm run tts:host` (mode Gemini Batch) pour générer les MP3 correspondants. Sans cela, l'animateur bascule automatiquement sur `theme.generic`.
- **Genre grammatical des commentaires animateur (`m` / `f` / `any`)** :
  - Le genre est **fixé une fois pour toutes dans le code** sur chaque personnage de `DEFAULT_CHARACTERS` (`CharacterDescriptor.gender` dans `packages/shared/src/constants.ts`), **jamais choisi par le joueur** ni déduit de son prénom. À chaque ajout d'un nouveau personnage dans le dépôt, l'agent doit lui attribuer directement `'m'` (masculin) ou `'f'` (féminin) selon le personnage (et `'any'` uniquement si le personnage est volontairement neutre).
  - Dans `data/host_lines.json`, privilégier une formulation neutre (`gender: "any"`, par défaut) dès qu'elle reste tout aussi percutante ; sinon, décliner la réplique en paire `gender: "m"` et `gender: "f"` (ID suffixé `-f`), puis lancer `npm run tts:host`.
- **Prononciation TTS française** :
  - Les règles de correction phonétique (mots à consonnes muettes ou pièges comme `cerf` → `cère`, `nerf` → `nère`, `faon` → `fan`, `Metz` → `Messe`, etc.) sont centralisées dans `normalizeFrenchTtsPronunciation()` (`apps/server/src/tts/pronunciation.ts`) et appliquées uniquement sur `textTts` avant envoi à Gemini TTS (sans jamais altérer `textScreen`).

## 9. Animations UI & performances cible PS4 Linux (`apps/web`)

- **Transitions d'écrans en CSS `@keyframes` (compositor GPU)** :
  - Pour les animations d'entrée de vues/panneaux (ex. `.tv-phase-card`), utiliser des `@keyframes` CSS animant uniquement `transform` (`translate3d` / `scale`) et `opacity` avec `animation-fill-mode: both` et `will-change: transform, opacity`, couplées à des `key` React explicites et stables, et respecter `prefers-reduced-motion: reduce`.
  - Interdiction d'utiliser `gsap.from()` dans un `useEffect` pour les entrées de panneaux (risque de flash à `scale(1)` avant peinture suivi d'un rollback visuel).
- **Séparation stricte GSAP vs transitions CSS Tailwind** :
  - Ne jamais cumuler un tween GSAP (`transform`, `opacity`) et des classes Tailwind `transition-*` / `scale-*` / `opacity-*` sur le même nœud DOM.
  - Isoler l'animation GSAP sur un wrapper externe sans classe de transition CSS, et conserver les transitions d'état Tailwind sur l'élément interne.
- **Effets GSAP immunes aux snapshots Socket.IO (`GameStateSnapshot`)** :
  - Utiliser `useLayoutEffect` (jamais `useEffect`) et `gsap.fromTo()` (plutôt que `gsap.from()`) pour les animations d'entrée pilotées par GSAP.
  - Le tableau de dépendances d'un effet GSAP ne doit contenir que des **primitives stables** (`phase`, `questionId`, `revealKey`, `phaseStartedAt`), jamais des objets ou tableaux recréés à chaque `GameStateSnapshot` (`snapshot`, `reveal`, `orderedPlayers`, `stageConfig` — à lire via `useRef` si besoin), afin d'éviter qu'un message Socket.IO ne déclenche `ctx.revert()` en pleine animation.
  - Toujours préciser `overwrite: 'auto'` et nettoyer les tweens au démontage (`gsap.context().revert()` / `gsap.killTweensOf()`).
- **Interactions UI pilotées par le serveur sur `/tv`** :
  - Ne pas combiner `hover:scale-*` avec un `scale-*` piloté par l'état serveur sur le même bouton.
  - Éviter les émissions Socket.IO redondantes sur les interactions pointeur (ex. garde `if (!focused)` dans `onMouseEnter`).
- **Lissage global GSAP** :
  - Conserver `gsap.ticker.lagSmoothing(120, 16)` dans `apps/web/src/main.tsx` pour absorber les micro-stalls CPU sur PS4.

## 10. Environnement Lab isolé (`buzz-famille-lab`) & évolution 2.5D / 3D

- **Isolation stricte** : ce dossier (`C:\Users\pierr\Desktop\PROJET\buzz-famille-lab`) est un clone autonome détaché de GitHub (`origin` supprimé, branche locale `lab/buzz-next-gen`). Ne **jamais** modifier le dépôt de référence `..\buzz-famille`.
- **Environnement Windows** : utiliser Node.js `v22.24.0` (`C:\Users\pierr\AppData\Roaming\fnm\node-versions\v22.24.0\installation` pour ABI 127 de `better-sqlite3`), `npm.cmd`, et syntaxe PowerShell 5.1 (`;` au lieu de `&&`/`||`).
- **Garde-fous WebGL / 3D (`3D · High` est le mode par défaut sur `/tv`)** :
  - Moteur 3D unique piloté par les presets `low` / `medium` / `high` (par défaut **`high`**, validé à **59,5 FPS réels** sur PS4 Fat Linux 1080p ; `medium` à **59,9 FPS** reste disponible en 1 clic dans `/admin`).
  - Cible matérielle inchangée : **PS4 Fat Linux (Fedora 38), CPU AMD Jaguar 1,6 GHz, GPU AMD Liverpool (Mesa GCN 1.0), Chrome kiosque 1920×1080 @ 60 Hz**.
  - Capper `pixelRatio` à `1`, garder un faible nombre de draw calls (`< 50` en `medium`) et de triangles (`< 40k` en `medium`), éviter les shadow maps dynamiques multiples, le SSAO, le bloom lourd et les post-processings multi-passes.
  - Découpler totalement la boucle de rendu `requestAnimationFrame` de React et de Socket.IO (lire l'état via `useRef`, zéro `setState` par frame).
  - Libérer systématiquement les ressources GPU (`.dispose()` sur géométries, matériaux, textures, render targets) au démontage de chaque manche pour éviter les fuites RAM/VRAM.
  - Conserver un fallback 2.5D/CSS automatique uniquement si WebGL échoue ou en cas de `webglcontextlost`, et valider la fluidité avec `?fps=1` (ou touche `F`).

## Infrastructure & Déploiement (Production)

- **Serveur de production** : VM Oracle Cloud Always Free (région Milan, Ubuntu 24.04 ARM64 `aarch64`, 2 OCPU / 12 Go RAM), Reserved Public IP `130.110.2.210`, domaine DuckDNS `buzz-family.duckdns.org`.
- **Accès SSH** : utiliser l'alias local `ssh buzz-oracle` (défini dans `~/.ssh/config` sur le PC Windows ; la clé privée reste strictement hors Git).
- **Architecture sur la VM** :
  - Code et données dans `/home/ubuntu/buzz-famille` (Node.js 22, Fastify écoute uniquement sur `127.0.0.1:3001`).
  - Service `systemd` : `buzz-famille.service` (`NODE_ENV=production`, `Restart=always`).
  - Reverse proxy Caddy (`/etc/caddy/Caddyfile`) : HTTPS automatique Let's Encrypt (indispensable pour `navigator.wakeLock` sur `/play`), `basic_auth /admin*` (utilisateur `admin`), `reverse_proxy 127.0.0.1:3001`.
  - URLs de production : `https://buzz-family.duckdns.org/tv`, `/play`, `/admin` (protégé), `/api/health`.
- **CI/CD automatique** : tout `push` sur `main` déclenche `.github/workflows/deploy-oracle.yml` (`npm run check` → backup SQLite dans `/home/ubuntu/backups/` avec rétention de 10 copies → `rsync -az --delete` vers `/home/ubuntu/buzz-famille/` → `npm ci && npm run build && sudo systemctl restart buzz-famille` → vérification HTTP 200 sur `/api/health`). Secrets configurés sur GitHub : `ORACLE_HOST`, `ORACLE_USER`, `ORACLE_SSH_KEY`.
- **Règles strictes de données** : ne **jamais** écraser `.env` ni `storage/buzz-famille.db` sur la VM (données de production). Les nouveaux fichiers audio TTS générés en local (`storage/tts/`, hors Git) doivent être synchronisés ponctuellement de manière additive vers `buzz-oracle:/home/ubuntu/buzz-famille/storage/tts/` sans toucher à la base via `npm run sync:tts` (aperçu sans transfert : `npm run sync:tts -- -DryRun`).
- **Client TV salon (PS4)** : PS4 sous Fedora 38 en mode kiosque (IP LAN habituelle `192.168.1.74`, utilisateur `DF_AUS`, mot de passe non stocké dans le dépôt). Lanceur autostart : `/home/DF_AUS/.config/autostart/buzz-tv.desktop` pointant vers `https://buzz-family.duckdns.org/tv`. **Règle stricte** : ne jamais lancer `dnf` ni modifier la stack graphique de la PS4.
