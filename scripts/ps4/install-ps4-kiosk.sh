#!/usr/bin/env bash
set -euo pipefail

# Installe le lanceur kiosque Buzz Family en autostart XDG sur PS4 Linux.
# Usage : ./scripts/ps4/install-ps4-kiosk.sh [URL_TV]
# Exemple : ./scripts/ps4/install-ps4-kiosk.sh http://192.168.1.78:3001/tv

URL="${1:-http://192.168.1.78:3001/tv}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_SCRIPT="$HOME/start-buzz-tv.sh"
AUTOSTART_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
DESKTOP_FILE="$AUTOSTART_DIR/buzz-tv.desktop"

cp "$SCRIPT_DIR/start-buzz-tv.sh" "$TARGET_SCRIPT"
chmod +x "$TARGET_SCRIPT"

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
echo "Rappel chrome://flags (une seule fois sur la PS4) :"
echo "  1. #ignore-gpu-blocklist     -> Enabled"
echo "  2. #enable-gpu-rasterization -> Enabled"
echo "  3. #canvas-oop-rasterization -> Enabled"
echo "  4. #enable-zero-copy         -> Enabled (remettre Default si artefacts)"
echo ""
echo "Puis vérifie chrome://gpu : Canvas / Compositing / Rasterization / WebGL en 'Hardware accelerated'."
echo "Astuce : ajoute ?fps=1 à l'URL ou appuie sur F pour afficher le compteur FPS diagnostic."
echo "=============================================="
