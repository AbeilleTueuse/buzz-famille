# Effets sonores locaux (`assets/sfx/`)

Ce dossier est scanné automatiquement par `GET /api/assets-manifest`.
Tous les fichiers sont **optionnels** : si un fichier est absent, le moteur audio (`apps/web/src/lib/audio.ts`) bascule proprement sur une synthèse Web Audio intégrée (zéro erreur 404).

Formats acceptés : `.mp3`, `.ogg`, `.wav`, `.m4a`.

| Nom de fichier (préfixe reconnu) | Moment déclenché |
| --- | --- |
| `clash-fahh.mp3` (ou `clash-fahh-*.mp3`) | Clashs de Rick (« *FAAAAHHHHH !* » façon réels Insta) — plusieurs variantes tirées au hasard |
| `buzz.mp3` | Verrouillage buzzer d'un joueur pendant la question |
| `correct.mp3` | Révélation avec au moins une bonne réponse |
| `wrong.mp3` | Révélation sans bonne réponse |
| `whoosh.mp3` / `rank-whoosh.mp3` | Échange de places au classement (`FLIP`) |
| `new-leader.mp3` | Prise de tête du classement général |
| `speed-king.mp3` | Réflexe éclair (≤ 2,5 s) |
| `sweep.mp3` | Sans-faute collectif |
| `tower-boost.mp3` | Sprint Final — boost d'altitude de la réponse la plus rapide |
| `tower-drop.mp3` | Sprint Final — chute d'une tour après mauvaise réponse |
| `tower-eliminated.mp3` | Sprint Final — élimination quand une tour touche le sol |
| `pie-splat.mp3` | L'Entartage — impact de la tarte à la crème |
| `point-steal.mp3` | Voleur de points — vol réussi |

> **Astuce sprites custom :** tu peux aussi déposer tes PNG transparents de Rick dans `assets/host/rick/<mood>.png` (`idle`, `speaking`, `celebrate`, `impressed`, `sarcastic`, `clash`, `shocked`) et ceux des joueurs dans `assets/characters/<id>/<pose>.png`.
