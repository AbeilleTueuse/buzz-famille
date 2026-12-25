# Architecture Technique — Buzz Famille (`buzz-famille-lab`)

## 1. Vue d'ensemble du monorepo

Monorepo TypeScript strict géré avec `npm workspaces` (`strict: true`, `noUncheckedIndexedAccess: true`, zéro `any`).

```text
buzz-famille-lab/
├── packages/
│   └── shared/                      # @buzz/shared — constantes, schémas Zod, contrats Socket.IO, typographie FR
├── apps/
│   ├── server/                      # @buzz/server — Fastify + Socket.IO + SQLite/Drizzle + GameEngine + RoundRegistry
│   │   └── src/
│   │       ├── app.ts               # Endpoints REST, service statique SPA, cache no-store, webBuildId, proxy poweroff PS4
│   │       ├── config.ts            # Chargement .env et surcharges
│   │       ├── network.ts           # Détection IPv4 LAN + QR Code PNG/SVG
│   │       ├── db/                  # Schéma Drizzle, migrations, players/questions/games/settings, seed
│   │       ├── engine/
│   │       │   ├── game-engine.ts   # Machine à états autoritaire serveur
│   │       │   └── host-reactions.ts# Répliques universelles taquines/cash + cooldown FAAAAHHHHH
│   │       ├── rounds/
│   │       │   ├── registry.ts      # RoundRegistry + createDefaultRoundRegistry()
│   │       │   ├── types.ts         # Interface RoundPlugin & hooks
│   │       │   └── plugins/         # point-builder, pie-fight, speed-buzzer, point-stealer, classic, final-countdown
│   │       └── scripts/             # import-openquizzdb.ts, generate-tts.ts, tts-batch.ts, sim-bots.ts
│   └── web/                         # @buzz/web — React 19 + Vite 6 + Tailwind + GSAP + Howler
│       └── src/
│           ├── pages/               # HomePage, TvPage, PlayPage, AdminPage
│           ├── stages/              # registry.ts, types.ts (registre modulaire des scènes TV par manche)
│           ├── components/
│           │   ├── BuzzStudioBackdrop.tsx     # Décor plateau 2.5D GPU-only (0 blur)
│           │   ├── TvCurtains.tsx             # Rideaux théâtre velours parallaxe 2 couches + galon or + lambrequin
│           │   ├── TvFxCanvas.tsx             # Unique <canvas> plein écran pour confettis/étincelles/ondes clash
│           │   ├── BuzzCountdownTimer.tsx     # Chrono radial 60 FPS canvas
│           │   ├── TvQuestionStage.tsx        # Scène question 3 colonnes + classement FLIP GPU
│           │   ├── TvActionPhaseStage.tsx     # Scène dédiée L'Entartage & Voleur de points
│           │   ├── TvFinalCountdownStage.tsx  # Scène Sprint Final · Or (tours élévatrices 2.5D)
│           │   ├── ConsoleHomeView.tsx        # Menu d'accueil TV style console
│           │   ├── QrPairingModal.tsx         # Modal QR Code instantané (sans rideaux, clic extérieur = retour)
│           │   ├── RickHost.tsx               # Animateur SVG / sprites optionnels
│           │   ├── CharacterAvatar.tsx        # Avatars cartoon SVG / sprites optionnels
│           │   ├── FamilyStatsPanel.tsx       # Profils & statistiques famille
│           │   ├── LobbyConfigurator.tsx      # Config avancée admin
│           │   ├── ProfileIdentifyView.tsx    # Identification téléphone en 1 tap
│           │   ├── RemoteControllerView.tsx   # Télécommande hôte mobile
│           │   └── WaitingHostView.tsx        # Écran d'attente / bouton monter sur le pupitre
│           └── lib/
│               ├── socket.ts                  # Hook useSocketConnection + auto-reload PWA si webBuildId change
│               ├── audio.ts                   # Moteur Web Audio / Howler + probe autoplay silencieux + TTS
│               ├── fxCanvas.ts                # Moteur particules canvas poolé (zéro alloc DOM en boucle)
│               ├── assetsManifest.ts          # Chargement manifeste sprites/SFX (zéro 404)
│               ├── playBackNavigation.ts      # Logique bouton retour matériel mobile
│               ├── useFullscreen.ts           # Plein écran mobile
│               └── useWakeLock.ts             # Wake lock écran mobile
├── scripts/ps4/
│   ├── buzz-power-agent.py          # Micro-agent HTTP local (port 9999) pour extinction propre PS4
│   ├── start-buzz-tv.sh             # Lanceur Chrome kiosque 1080p60 + flags Mesa validés
│   └── install-ps4-kiosk.sh         # Installateur autostart + sudoers poweroff
├── data/seed_questions.json         # 40 questions françaises de démo versionnées
├── assets/                          # Sprites et SFX optionnels (fallback SVG/Web Audio)
├── storage/                         # (hors Git) SQLite local + storage/tts/*.mp3
├── docs/                            # GAME_DESIGN.md, ARCHITECTURE.md, HANDOFF_CHATGPT_PROMPT.md
└── AGENTS.md
```

## 2. Machine à états autoritaire du serveur (`GameEngine`)

Le serveur (`apps/server/src/engine/game-engine.ts`) est la **seule source de vérité** et diffuse un `GameStateSnapshot` immuable via Socket.IO. `correctIndex` n'est jamais exposé avant `REVEAL`.

```mermaid
stateDiagram-v2
    [*] --> HOME_MENU
    HOME_MENU --> LOBBY : Menu JOUER
    LOBBY --> HOME_MENU : Retour
    state LOBBY {
        [*] --> SELECT_PRESET
        SELECT_PRESET --> CUSTOM_ROUNDS : Partie personnalisée
        CUSTOM_ROUNDS --> SELECT_PRESET : Retour
        CUSTOM_ROUNDS --> SEATING : Valider
        SELECT_PRESET --> SEATING : Partie courte / longue
        SEATING --> SELECT_PRESET : Retour
    }
    LOBBY --> ROUND_INTRO : Démarrer la partie
    ROUND_INTRO --> THEME_SELECT : Manche avec choix de thème
    ROUND_INTRO --> QUESTION_READING : skipThemeSelection (pie-fight, final-countdown)
    THEME_SELECT --> QUESTION_READING : Thème choisi (ou chrono)
    QUESTION_READING --> ANSWERING : Fin lecture TTS / délai sécurité
    ANSWERING --> REVEAL : Tous les éligibles ont répondu ou timer écoulé
    REVEAL --> ACTION_PHASE : hasActionPhase & acteur #1 le plus rapide
    REVEAL --> QUESTION_READING : Question suivante (sans action)
    REVEAL --> SCOREBOARD : Fin de manche (sans action)
    ACTION_PHASE --> QUESTION_READING : Question suivante (ou refill si unlimitedUntilWinner)
    ACTION_PHASE --> SCOREBOARD : Fin de manche (ou 1 seul survivant pie-fight)
    SCOREBOARD --> ROUND_INTRO : Manche suivante
    SCOREBOARD --> PODIUM_FINAL : Toutes les manches terminées
    PODIUM_FINAL --> LOBBY : Nouvelle partie
    PODIUM_FINAL --> HOME_MENU : Menu principal
```

### Contrôles transversaux
- `pause` / `resume` : suspend et reprend les timers serveur (y compris le drain d'altitude du *Sprint Final*).
- `skip` : force proprement la transition vers la phase suivante.
- `replay_audio` : rediffuse la voix TTS sur `/tv`.
- `restart` / `quit` : retour propre au `LOBBY` ou `HOME_MENU` avec `dispose()` des plugins.

## 3. Système modulaire `RoundRegistry` / `RoundPlugin`

Aucune logique spécifique à une manche ne vit dans `GameEngine` : tout passe par `RoundPlugin` (`apps/server/src/rounds/types.ts`) et `RoundRegistry` (`apps/server/src/rounds/registry.ts`).

### Métadonnées (`RoundDefinition` dans `@buzz/shared`)
- `id`, `name`, `shortDescription`
- `minPlayers`, `maxPlayers`, `defaultQuestionCount`, `defaultTimeLimitSec`
- `hasActionPhase`, `supportsWager`
- `skipThemeSelection?` (`pie-fight`, `final-countdown`)
- `unlimitedUntilWinner?` (`pie-fight` : recharge dynamique par paquets de 10 questions, plafond de sécurité `60`)

### Hooks `RoundPlugin`
- Cycle de vie : `onRoundStart`, `onQuestionStart`, `onAnsweringStart`, `onAnsweringPause`, `onPlayerAnswerSubmitted`, `onReveal`, `onRoundEnd`, `dispose`
- Éligibilité & scoring : `canPlayerAnswer(playerId)`, `onAnswer(context, input)`
- Phases d'action génériques (`ACTION_PHASE`) : `createActionPrompt(context, reveal)`, `resolveAction(context, actorId, targetId)`
- Survie & classement final : `shouldEndRoundEarly()`, `getPublicRoundState()`, `getFinalRankingOrder()`, `getRecentlyEliminatedPlayerIds()`, `getRoundEndPointBonuses(context)`

### Plugins enregistrés (6)
1. `point-builder` (`+250 pts` / bonne réponse)
2. `pie-fight` (factory `createPieFightRoundPlugin()` — 2 vies, `0 pt`/question, élimination, bonus `1000..0`)
3. `speed-buzzer` (`500 / 350 / 250 / 175 / 125 / 100 / 75 / 50`)
4. `point-stealer` (`0 pt`/question, `#1` vole `300 pts`)
5. `classic` (socle historique, masqué de la sélection personnalisée par défaut)
6. `final-countdown` (factory `createFinalCountdownRoundPlugin()` — tours élévatrices proportionnelles au score)

### Côté frontend (`/tv`)
`apps/web/src/stages/registry.ts` mappe chaque `RoundTypeId` vers sa configuration visuelle (`badgeLabel`, `badgeClass`, `studioMood`, `musicMode`, `introTagline`, `QuestionStageComponent`, `formatBuzzPill`, `formatRevealPoints`, `triggerRevealFx`).

## 4. Contrats temps réel Socket.IO (`@buzz/shared`)

| Événement | Direction | Rôle |
| --- | --- | --- |
| `client:register` | Client → Serveur | Enregistre le rôle (`tv`, `player`, `admin`) |
| `controller:register` | Téléphone → Serveur | Enregistre la manette (`deviceId`, `rememberedPlayerId?`) et resynchronise `seatedPlayer.socketId` en cas de reconnexion en partie |
| `controller:identify` | Téléphone → Serveur | Associe un profil validé ; le 1ᵉʳ appareil `ready` devient hôte unique (`hostControllerId`) |
| `menu:navigate` | Hôte / TV → Serveur | Navigation télécommande (`up/down/left/right/ok/back`, anti-spam `120 ms`) |
| `menu:select_view` | Hôte / TV → Serveur | Changement de vue, entrée/sortie `LOBBY`, `openCustomRounds`, `toggleCustomRound`, `confirmCustomRounds` |
| `qr:toggle` | Hôte / TV → Serveur | Ouverture/fermeture explicite du modal QR Code (zéro rideau sur `/tv`) |
| `settings:update` | Hôte / TV → Serveur | Mise à jour persistante `app_settings` (`muted` autorisé en partie par tout joueur assis) |
| `family:delete_profile` / `family:update_avatar` | Hôte / TV → Serveur | Gestion des profils famille |
| `lobby:toggle_seat` | Téléphone `ready` → Serveur | Monter/descendre du pupitre en étape `SEATING` |
| `lobby:update_config` | Hôte / TV → Serveur | Met à jour `GameConfig` |
| `game:start` / `game:reset` | Hôte / TV → Serveur | Démarrer ou réinitialiser une partie |
| `player:select_theme` | Joueur désigné → Serveur | Choisit la catégorie pendant `THEME_SELECT` |
| `player:answer` | Joueur → Serveur | Envoie `choiceIndex` (0..3) |
| `player:action` | Acteur `#1` → Serveur | Envoie `targetPlayerId` pendant `ACTION_PHASE` |
| `tv:question_audio_ended` | TV → Serveur | Signale la fin exacte du MP3 TTS (déclenche la micro-pause puis `ANSWERING`) |
| `host:control` | Hôte / Joueur actif / TV → Serveur | `pause`, `resume`, `skip`, `replay_audio`, `restart`, `quit` |
| `game:state` | Serveur → Tous | `GameStateSnapshot` complet (inclut `roundState` sur `ROUND_INTRO`, `QUESTION_READING`, `ANSWERING`, `REVEAL`, `ACTION_PHASE`, `SCOREBOARD`, `PODIUM_FINAL`) |
| `player:session` | Serveur → Téléphone | Jeton de reconnexion (`sessionToken`) |
| `audio:replay` | Serveur → TV | Ordre de relecture TTS |
| `system:ping` / `system:pong` | Bidirectional | Mesure RTT |
| `system:error` | Serveur → Client | Erreur métier validée |

### Résilience reconnexion mobile
`resolvePlayerIdForSocket()` vérifie dans l'ordre :
1. `socketId` direct,
2. `sessionToken` (`tokenToPlayerId`),
3. Fallback `socketToDeviceId -> controllersByDeviceId` (si `status === 'ready'`), ce qui évite les erreurs `NOT_JOINED` après micro-coupure Wi-Fi mobile.

## 5. Production statique, auto-reload PWA & extinction PS4

- Fastify (`apps/server/src/app.ts`) sert `apps/web/dist` avec :
  - `/static/*` en `Cache-Control: public, max-age=31536000, immutable`
  - `index.html` et fallback SPA en `Cache-Control: no-store, no-cache, must-revalidate`
  - `webBuildId` (nom `/static/index-*.js`) retourné dans `GET /api/health`
- `apps/web/src/lib/socket.ts` compare automatiquement `webBuildId` à son script `<script type="module" src="/static/index-*.js">` à chaque reconnexion Socket.IO et recharge la page une fois (`sessionStorage` anti-boucle) si le serveur a changé de build.
- Extinction PS4 : `GET /api/system/power-status` et `POST /api/system/poweroff` (protégé hôte) appellent `scripts/ps4/buzz-power-agent.py` (port `9999`) via `PS4_POWER_URL` ou auto-détection de l'IP du client Socket.IO TV. Le bouton mobile est masqué automatiquement sur PC.

## 6. Architecture Graphique 2.5D actuelle & Guide d'évolution 3D (PS4 Fat Linux 60 FPS)

### Matériel cible validé
- **PS4 Fat jailbreakée sous Linux (Fedora 38)**
- CPU : AMD Jaguar 8 cœurs @ **1,6 GHz** (très faible perf mono-cœur)
- GPU : AMD Liverpool (**GCN 1.0**), pilotes open-source **Mesa**, RAM unifiée partagée
- Navigateur : **Google Chrome kiosque 1920×1080 @ 60 Hz**, flags validés :
  `--ignore-gpu-blocklist --enable-gpu-rasterization --use-gl=angle --use-angle=gl`
- **Aucune souris ni manette câblée en salon** : tout se pilote depuis `/play`.

### Pipeline 2.5D actuel (60 FPS constants validés)
- **Zéro** `filter: blur()`, `backdrop-filter`, `filter: drop-shadow()`, ni `box-shadow` animé sur `/tv`.
- **Décor 2.5D** (`BuzzStudioBackdrop.tsx`) : perspective CSS, grilles et projecteurs en `transform: translate3d` / `rotate`.
- **Rideaux théâtre** (`TvCurtains.tsx`) : 2 couches parallaxe velours cramoisi + galon or + lambrequin, `translate3d` + `scaleX` (`will-change: transform`, `backface-visibility: hidden`, `contain: strict`), **pas de rideaux sur le modal QR**.
- **FX** (`TvFxCanvas.tsx` / `fxCanvas.ts`) : unique `<canvas>` plein écran avec pool d'objets pré-alloué (confettis, étincelles, ondes de choc) — zéro création DOM par particule.
- **Animations GSAP** (`TvQuestionStage.tsx`, `TvFinalCountdownStage.tsx`) : `useLayoutEffect`, `gsap.fromTo`, dépendances primitives uniquement, `overwrite: 'auto'`, `gsap.ticker.lagSmoothing(120, 16)`.

### Garde-fous pour passer en vrai 2.5D / 3D WebGL (ex. Three.js) sur PS4 Fat Mesa
1. **Résolution & pixel ratio** : forcer `renderer.setPixelRatio(1)` (jamais `window.devicePixelRatio > 1`) et désactiver l'anti-aliasing coûteux si la scène devient chargée (`antialias: false` ou test comparatif sur PS4).
2. **Budget géométrie & draw calls** : viser `< 35–50` draw calls par frame, `< 40k` triangles visibles, privilégier `InstancedMesh` et textures atlas pré-cuites (lightmaps / gradients au lieu d'éclairage dynamique multiple).
3. **Shaders & lumières** : `MeshBasicMaterial` / `MeshLambertMaterial` / shaders custom simples (cel-shading / toon léger). Éviter `PCFSoftShadowMap`, les ombres dynamiques temps réel multiples, le SSAO, le `Bloom` multi-passes et les `EnvironmentMap` HDR lourdes.
4. **Séparation stricte** : le moteur de rendu 3D lit le `GameStateSnapshot` via des `ref` (zéro `setState` React par frame dans `requestAnimationFrame`). La boucle `rAF` 60 FPS ne doit jamais bloquer la réception Socket.IO des buzz.
5. **Gestion mémoire VRAM partagée** : chaque scène de manche doit impérativement appeler `.dispose()` sur ses géométries, matériaux, textures et render targets lors du démontage afin d'éviter toute fuite mémoire sur une longue soirée.
6. **Mesure réelle** : utiliser `?fps=1` ou la touche `F` sur `/tv` pour vérifier les FPS avant toute intégration, et prévoir un fallback 2.5D propre si le contexte WebGL est perdu (`webglcontextlost`).

## 7. Base de données SQLite (Drizzle ORM)

Base locale (`storage/buzz-famille.db`), `better-sqlite3` en mode `WAL` + `foreign_keys = ON`.

| Table | Rôle |
| --- | --- |
| `players` | Profils familiaux (`name_normalized` unique) + stats cumulées à vie |
| `games` | Historique des parties, config JSON, vainqueur |
| `game_players` | Participation par joueur (siège, avatar, score, stats partie) |
| `questions` | Banque cible 50 000 questions (`text_screen`, `text_tts`, `choices_json`, `correct_index`, `tts_filename`, `tts_duration_ms`) |
| `played_questions` | Historique des questions déjà jouées (`NOT EXISTS` indexé anti-répétition) |
| `round_events` | Journal des événements (`ANSWER_*`, `PIE_THROW`, `POINT_STEAL`, `ROUND_PLACEMENT_BONUS`, temps de réponse) |
| `app_settings` | Paramètres persistants (QR auto, volumes, mute) |

## Plateau 3D optionnel de la TV

`TvPage` charge `Stage3DExperience` à la demande avec `?stage3d=1`. Le code Three.js reste dans le chunk asynchrone `vendor-three`. En cas de perte du contexte, le composant rend la main à la scène 2.5D jusqu’au rechargement. Le serveur et les contrôleurs ne changent pas de session.

- `Stage3DEngine` lit les données courantes par référence dans sa boucle de rendu. Le ratio de pixels est plafonné à 1. Les éléments fixes fusionnés, les instances par segment articulé et la visibilité selon le champ caméra limitent les appels. Les ressources partagées sont libérées par référence au démontage. Les profils low et medium utilisent les personnages procéduraux. High peut charger le modèle et les clips FBX locaux.
- `liveAdapter` et `roundFacts` traduisent le snapshot en données d’affichage. L’identité repose sur le joueur et le siège, indépendamment du rang et de l’avatar. Pendant la lecture et la réponse, le choix reste secret. Au dévoilement, la TV distingue vote, verdict, gain et déplacement des lignes du classement. Le mode de mouvement réduit privilégie les coupes.
- Rapid-O-Buzzer affiche le rang de vitesse et le temps individuels. La bataille de tartes attend une cible résolue pour lancer le projectile. Une TV arrivée tardivement restitue le résultat acquis. Pour le vol, la variation négative de la victime donne le débit réel. La différence avec le crédit du voleur vient de la banque. Les deux flux sont distincts et ne modifient aucun score.
- `roundProps` dessine les jetons, les tours du Sprint et le podium. La hauteur affichée suit l’altitude serveur diminuée du temps de descente écoulé depuis `drainStartedAtMs`, pondéré par `drainRate`. La pause suspend la descente. Le plancher reste commun aux concurrents. Le podium lit les rangs transmis par le serveur, y compris si le vainqueur n’a pas le plus grand score.
- Les tests `audit-invariants.test.ts` et `stage3dLiveAdapter.test.ts` contrôlent respectivement le moteur avec les plugins réels et la traduction visuelle des snapshots. Les mesures de fluidité sur console et la lisibilité à distance nécessitent une recette matérielle.
