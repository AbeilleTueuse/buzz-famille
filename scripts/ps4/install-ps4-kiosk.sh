#!/usr/bin/env bash
set -euo pipefail

# Installe le lanceur kiosque Buzz Family en autostart XDG sur PS4 Linux.
# Usage : ./scripts/ps4/install-ps4-kiosk.sh [URL_TV]
# Exemple : ./scripts/ps4/install-ps4-kiosk.sh http://192.168.1.78:3001/tv

URL="${1:-http://192.168.1.78:3001/tv}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_SCRIPT="$HOME/start-buzz-tv.sh"
POWER_AGENT_TARGET="$HOME/buzz-power-agent.py"
AUTOSTART_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
DESKTOP_FILE="$AUTOSTART_DIR/buzz-tv.desktop"

cp "$SCRIPT_DIR/start-buzz-tv.sh" "$TARGET_SCRIPT"
chmod +x "$TARGET_SCRIPT"

if [ -f "$SCRIPT_DIR/buzz-power-agent.py" ]; then
  cp "$SCRIPT_DIR/buzz-power-agent.py" "$POWER_AGENT_TARGET"
  chmod +x "$POWER_AGENT_TARGET"
fi

# Autoriser l'extinction propre sans mot de passe via sudoers.d/buzz-power
SUDOERS_LINE="${USER} ALL=(ALL) NOPASSWD: /sbin/poweroff, /usr/sbin/poweroff"
SUDOERS_FILE="/etc/sudoers.d/buzz-power"
if command -v sudo >/dev/null 2>&1 && command -v visudo >/dev/null 2>&1; then
  TMP_SUDOERS="$(mktemp)"
  printf '%s\n' "$SUDOERS_LINE" > "$TMP_SUDOERS"
  if visudo -cf "$TMP_SUDOERS" >/dev/null 2>&1 && sudo cp "$TMP_SUDOERS" "$SUDOERS_FILE" && sudo chmod 440 "$SUDOERS_FILE"; then
    echo "[buzz-kiosk] Sudoers configuré : $SUDOERS_FILE"
  else
    echo "[buzz-kiosk] Sudoers non configuré automatiquement. Lance manuellement :"
    echo "  echo '$SUDOERS_LINE' | sudo tee $SUDOERS_FILE && sudo chmod 440 $SUDOERS_FILE"
  fi
  rm -f "$TMP_SUDOERS"
else
  echo "[buzz-kiosk] Configure manuellement sudoers pour l'extinction sans mot de passe :"
  echo "  echo '$SUDOERS_LINE' | sudo tee $SUDOERS_FILE && sudo chmod 440 $SUDOERS_FILE"
fi

mkdir -p "$AUTOSTART_DIR"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Buzz Family TV
Comment=Lance Buzz Family en plein écran kiosque optimisé PS4 Linux
Exec=$TARGET_SCRIPT $URL
X-GNOME-Autostart-enabled=true
Terminal=false
EOF

echo ""
echo "=== Installation kiosque PS4 Linux terminée ==="
echo "Script     : $TARGET_SCRIPT"
echo "Autostart  : $DESKTOP_FILE"
echo "URL cible  : $URL"
echo ""
echo "Les flags GPU validés sur PS4 Fedora 38 sont déjà injectés automatiquement par le script :"
echo "  --ignore-gpu-blocklist --enable-gpu-rasterization --use-gl=angle --use-angle=gl"
echo ""
echo "Vérifie chrome://gpu : Canvas / Compositing / Rasterization / WebGL en 'Hardware accelerated' (AMD Liverpool)."
echo "Astuce : ajoute ?fps=1 à l'URL ou appuie sur F pour afficher le compteur FPS diagnostic."
echo "=============================================="
