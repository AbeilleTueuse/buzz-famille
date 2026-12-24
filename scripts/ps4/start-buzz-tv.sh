#!/usr/bin/env bash
set -euo pipefail

# Buzz Family — Lancement automatique plein écran kiosque pour PS4 Fat Linux (Mesa GCN 1.0)
# Usage : ~/start-buzz-tv.sh [URL_TV]
# Exemple : ~/start-buzz-tv.sh http://192.168.1.78:3001/tv

URL="${1:-${BUZZ_TV_URL:-http://192.168.1.78:3001/tv}}"
HEALTH_URL="$(printf '%s' "$URL" | sed -E 's#^(https?://[^/]+).*#\1/api/health#')"

# Désactiver la veille écran / DPMS X11
if command -v xset >/dev/null 2>&1; then
  xset s off || true
  xset -dpms || true
  xset s noblank || true
fi

# Masquer automatiquement le curseur de la souris si unclutter est installé
if command -v unclutter >/dev/null 2>&1; then
  unclutter -idle 1 -root >/dev/null 2>&1 &
fi

# Attendre que le Wi-Fi et le serveur Buzz Family soient prêts (max 30 s)
if command -v curl >/dev/null 2>&1; then
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1 || curl -fsS --max-time 2 "$URL" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
fi

# Détection automatique du binaire Chrome / Chromium
CHROME_BIN=""
for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
  if command -v "$candidate" >/dev/null 2>&1; then
    CHROME_BIN="$candidate"
    break
  fi
done

if [ -z "$CHROME_BIN" ]; then
  echo "[buzz-tv] Erreur : aucun navigateur google-chrome/chromium trouvé dans PATH." >&2
  exit 1
fi

exec "$CHROME_BIN" \
  --kiosk "$URL" \
  --autoplay-policy=no-user-gesture-required \
  --ignore-gpu-blocklist \
  --enable-gpu-rasterization \
  --enable-accelerated-2d-canvas \
  --use-gl=angle \
  --use-angle=gl-egl \
  --force-device-scale-factor=1 \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --disable-session-crashed-bubble \
  --disable-features=TranslateUI \
  --overscroll-history-navigation=0 \
  --password-store=basic
