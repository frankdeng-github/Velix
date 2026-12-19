#!/bin/sh
set +e

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
fi

TARGET_USER=""
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  TARGET_USER="$SUDO_USER"
else
  TARGET_USER=$(awk -F: '$3 >= 1000 && $3 < 65534 && $6 ~ /^\/home\// { print $1; exit }' /etc/passwd 2>/dev/null || true)
fi

if [ -n "$TARGET_USER" ] && [ -f /usr/share/applications/Velix.desktop ]; then
  USER_HOME=$(getent passwd "$TARGET_USER" | cut -d: -f6 2>/dev/null || true)
  DESKTOP_DIR=$(su - "$TARGET_USER" -c 'xdg-user-dir DESKTOP' 2>/dev/null || true)
  if [ -z "$DESKTOP_DIR" ] || [ ! -d "$DESKTOP_DIR" ]; then
    if [ -d "$USER_HOME/Desktop" ]; then
      DESKTOP_DIR="$USER_HOME/Desktop"
    elif [ -d "$USER_HOME/桌面" ]; then
      DESKTOP_DIR="$USER_HOME/桌面"
    fi
  fi
  if [ -n "$DESKTOP_DIR" ] && [ -d "$DESKTOP_DIR" ]; then
    cp /usr/share/applications/Velix.desktop "$DESKTOP_DIR/Velix.desktop" 2>/dev/null || true
    chown "$TARGET_USER:" "$DESKTOP_DIR/Velix.desktop" 2>/dev/null || true
    chmod +x "$DESKTOP_DIR/Velix.desktop" 2>/dev/null || true
    su - "$TARGET_USER" -c "gio set '$DESKTOP_DIR/Velix.desktop' metadata::trusted true" >/dev/null 2>&1 || true
  fi
fi

exit 0
