# Prompt de départ pour ChatGPT Astra 5.3 — `buzz-famille-lab`

Copie-colle l'intégralité du bloc ci-dessous dans une nouvelle conversation avec **ChatGPT Astra 5.3** ouverte sur le dossier `C:\Users\pierr\Desktop\PROJET\buzz-famille-lab`.

---

```text
Tu es mon architecte logiciel senior et expert en rendu 2.5D / 3D WebGL temps réel optimisé pour matériel contraint.

Tu travailles EXCLUSIVEMENT dans ce dossier Lab isolé :
C:\Users\pierr\Desktop\PROJET\buzz-famille-lab

Règle absolue d'isolation :
- Ce projet est un clone autonome détaché de GitHub (`origin` a été supprimé, branche locale `lab/buzz-next-gen`).
- Ne touche JAMAIS au dossier de mon frère (`C:\Users\pierr\Desktop\PROJET\buzz-famille`) ni à son dépôt GitHub.
- Tu as carte blanche ici pour pousser le projet très loin (vrai plateau 2.5D/3D, nouvelles manches, animations cinématiques, refonte UI, amélioration de la doc).

Commence par lire dans cet ordre :
1. `AGENTS.md` (règles d'ingénierie strictes, architecture autoritaire, contrats partagés, animations PS4, règles Lab/3D)
2. `README.md` (commandes, variables `.env`, scripts PS4, modes de jeu, `sim:bots`)
3. `docs/ARCHITECTURE.md` (machine à états, `RoundRegistry`, Socket.IO, PWA auto-reload, guide 2.5D/3D PS4 Mesa)
4. `docs/GAME_DESIGN.md` (vision produit, règles exactes des 5 manches, direction artistique)

### 1. Environnement de dev Windows (important)
- OS : Windows, PowerShell 5.1 (utilise `;` au lieu de `&&`/`||`, et `npm.cmd` au lieu de `npm`).
- Node.js requis : `v22.24.0` (ABI 127 pour `better-sqlite3`). Si ce n'est pas le Node actif :
  `$env:Path = "C:\Users\pierr\AppData\Roaming\fnm\node-versions\v22.24.0\installation;$env:Path"`
- `.env` et `storage/` (SQLite `buzz-famille.db` + 40 MP3 TTS locaux) sont déjà copiés dans ce clone.
- Porte de qualité obligatoire avant chaque commit : `npm.cmd run check` (`typecheck` + `lint` zéro `any` / zéro warning + `test` Vitest + `build`).
- Serveur dev : `npm.cmd run dev` (API `:3001`, web `:5173`).
- Serveur prod local (un seul port) : `npm.cmd run build; npm.cmd run start` (`http://<IP_LAN>:3001/tv`, `/play`, `/admin`).
- Simulateur de bots : `npm.cmd run sim:bots` (détecte automatiquement le Mode Compagnon si un téléphone humain est hôte : les bots répondent en `2,4–5,8 s`, rejoignent le salon automatiquement, gèrent les actions et respectent les éliminations).

### 2. Cible matérielle finale (non négociable — 60 FPS constants)
- **PS4 Fat jailbreakée sous Linux (Fedora 38)**
- CPU : AMD Jaguar 8 cœurs @ **1,6 GHz** (très faible perf mono-cœur)
- GPU : AMD Liverpool (**GCN 1.0**), pilotes open-source **Mesa**, RAM partagée
- Affichage : **Google Chrome kiosque en 1920×1080 @ 60 Hz** sur TV 65" (zéro souris / zéro manette câblée en soirée ; tout se pilote depuis les smartphones `/play`).
- Flags Chrome validés à 60 FPS (`scripts/ps4/start-buzz-tv.sh`) :
  `--kiosk --autoplay-policy=no-user-gesture-required --ignore-gpu-blocklist --enable-gpu-rasterization --use-gl=angle --use-angle=gl`
- **Interdictions CSS absolues sur `/tv`** : zéro `filter: blur()`, zéro `backdrop-filter`, zéro `filter: drop-shadow()`, zéro `box-shadow` animé.
- **Si tu introduis du vrai 3D WebGL (ex. Three.js)** :
  - Force `pixelRatio = 1`, vise `< 35–50` draw calls et `< 40k` triangles.
  - Privilégie shaders toon/basic/lambert légers, `InstancedMesh`, lightmaps/gradients pré-cuits.
  - Évite shadow maps dynamiques multiples, SSAO, bloom lourd et post-processing multi-passes.
  - Découple strictement la boucle `requestAnimationFrame` de React/Socket.IO (lecture via `useRef`, zéro `setState` par frame).
  - Appelle `.dispose()` sur toutes les ressources GPU au démontage de chaque manche.
  - Garde un fallback 2.5D propre en cas de perte WebGL (`webglcontextlost`) et valide avec le compteur FPS (`?fps=1` ou touche `F`).

### 3. État actuel (déjà propre, testé et 100 % vert : 74/74 tests)
- **Monorepo** : `@buzz/shared` (contrats Zod/Socket.IO exclusifs), `@buzz/server` (Fastify + Socket.IO + SQLite/Drizzle + `RoundRegistry`), `@buzz/web` (React 18 + Vite 6 + Tailwind + GSAP + Howler).
- **Architecture autoritaire serveur** : transitions, timers, validation, scores, `correctIndex` masqué jusqu'à `REVEAL`. Reconnexion mobile résiliente (`socketId`, `sessionToken`, fallback `deviceId`).
- **PWA auto-reload** : `index.html` servi en `no-store` + `webBuildId` sur `/api/health` → les téléphones `/play` se rechargent automatiquement si le serveur a été recompilé.
- **3 modes de jeu** : `Partie courte` (`point-builder` → `pie-fight` → `final-countdown`), `Partie longue` (`point-builder` → `pie-fight` → `speed-buzzer` → `point-stealer` → `final-countdown`), `Partie personnalisée` (`CUSTOM_ROUNDS` à la carte, *Sprint Final* toujours en dernier).
- **5 manches jouables** :
  - `point-builder` (*Accumul' points*) : `+250 pts` / bonne réponse.
  - `pie-fight` (*L'Entartage*) : **2 vies**, `0 pt`/question, questions illimitées (cap 60) jusqu'au dernier survivant, bonus fin de manche `1000..0` (4j = `1000 / 500 / 250 / 0`, géré de 2 à 8 joueurs).
  - `speed-buzzer` (*Rapid-O-Buzzer*) : barème vitesse `500 / 350 / 250 / 175 / 125 / 100 / 75 / 50`.
  - `point-stealer` (*Voleur de points*) : `0 pt`/question pour tous, le `#1` vole `300 pts` (cible `-300` plancher `0`, voleur `+300` avec complément banque).
  - `final-countdown` (*Sprint Final · Or*) : tours élévatrices proportionnelles aux points accumulés (`leader = 24 s`, plancher `3 s`), plateformes vertes/rouges, dernier debout gagne.
- **UI/UX actuelle `/tv` & `/play`** :
  - Rideaux de théâtre velours cramoisi 2 couches parallaxe + galon or + lambrequin (GPU pur `translate3d`/`scaleX`, **désactivés sur le modal QR Code**, clic hors modal = retour).
  - Couleurs & design des 4 réponses **100 % identiques** entre TV et téléphone (`#FF5A5F`, `#00C2FF`, `#FFD166`, `#06D6A0`, `rounded-3xl`, `ring-white/30`).
  - Bouche de Rick fixée (`transform-box: fill-box`), réactions universelles drôles/taquines/cash (zéro lore Rick & Morty) et stinger « FAAAAHHHHH ! » rare (cooldown 5 questions).
  - Autoplay audio silencieux (plus de bandeau intrusif) + extinction propre PS4 depuis le téléphone hôte (double confirmation, masqué sur PC).
  - Fins de ligne `LF` obligatoires dans `scripts/ps4/`.

### 4. Sujets ouverts intéressants pour la suite
1. **Vrai rendu 2.5D / 3D du plateau TV** (pupitres joueurs, caméras dynamiques entre question / révélation / entartage / podium, tours en or du *Sprint Final* en 3D légère calibrée PS4 Mesa).
2. **Repenser la colonne centrale de `TvQuestionStage.tsx`** (actuellement occupée par Rick, un peu vide pendant la question : soit passer en 2 grandes colonnes plus lisibles canapé, soit la transformer en fil d'action live).
3. **Mode test solo strictement `DEV`** (ex. caché derrière `import.meta.env.DEV` / flag serveur non-prod afin qu'il disparaisse totalement du build de production).
4. **Nouvelles manches modulaires** (`RoundPlugin` + `stages/registry.ts`) : `pass-the-bomb`, `high-stakes`, `stop-the-clock`, `true-or-false`, `mystery-box`.

Confirme brièvement que tu as lu `AGENTS.md`, `README.md`, `docs/ARCHITECTURE.md` et `docs/GAME_DESIGN.md`, puis propose un plan concret et ambitieux pour commencer (en gardant toujours le cap : **esprit Buzz! PS3 maximal + 60 FPS constants sur PS4 Fat Linux**).
```
