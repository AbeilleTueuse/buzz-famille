#!/usr/bin/env bash
set -euo pipefail

# Buzz Family — Lancement automatique plein écran kiosque pour PS4 Fat Linux (Mesa GCN 1.0)
# Usage : ~/start-buzz-tv.sh [URL_TV]
# Exemple : ~/start-buzz-tv.sh http://192.168.1.78:3001/tv

URL="${1:-${BUZZ_TV_URL:-http://192.168.1.78:3001/tv}}"
HEALTH_URL="$(printf '%s' "$URL" | sed -E 's#^(https?://[^/]+).*#\1/api/health#')"

# Appliquer le 1920x1080 @ 60 Hz avant le lancement de Chrome (éviter les artefacts 120 Hz)
if command -v xrandr >/dev/null 2>&1; then
  sleep 2
  for o in HDMI-A-0 HDMI-A-1 HDMI-1; do
    xrandr --output "$o" --mode 1920x1080 --rate 60.00 2>/dev/null && break
  done
fi

# Désactiver la veille écran / DPMS X11
if command -v xset >/dev/null 2>&1; then
  xset s off || true
  xset -dpms || true
  xset s noblank || true
fi

# Masquer automatiquement le curseur de la souris (unclutter / unclutter-xfixes, sinon xdotool)
if command -v unclutter >/dev/null 2>&1; then
  if unclutter --help 2>&1 | grep -q -- '--timeout'; then
    unclutter --timeout 1 --start-hidden >/dev/null 2>&1 &
  else
    unclutter -idle 1 -root >/dev/null 2>&1 &
  fi
elif command -v xdotool >/dev/null 2>&1; then
  xdotool mousemove 9999 9999 >/dev/null 2>&1 || true
fi

# Démarrer le micro-agent d'extinction propre PS4 s'il est installé et pas déjà lancé
if [ -f "$HOME/buzz-power-agent.py" ] && command -v python3 >/dev/null 2>&1; then
  if ! pgrep -f "buzz-power-agent.py" >/dev/null 2>&1; then
    python3 "$HOME/buzz-power-agent.py" >/tmp/buzz-power-agent.log 2>&1 &
  fi
fi

# Attendre que le Wi-Fi et le serveur Buzz Family soient prêts (max 45 s)
if command -v curl >/dev/null 2>&1; then
  for _ in $(seq 1 45); do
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
  --use-gl=angle \
  --use-angle=gl \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --disable-session-crashed-bubble \
  --disable-features=TranslateUI \
  --overscroll-history-navigation=0 \
  --password-store=basic
