#!/bin/sh
set +e

DO_REMOVE=0
case "${1:-}" in
  0|remove|purge) DO_REMOVE=1 ;;
esac

if [ "$DO_REMOVE" -eq 1 ]; then
  TARGET_USER=""
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
    TARGET_USER="$SUDO_USER"
  else
    TARGET_USER=$(awk -F: '$3 >= 1000 && $3 < 65534 && $6 ~ /^\/home\// { print $1; exit }' /etc/passwd 2>/dev/null || true)
  fi
  if [ -n "$TARGET_USER" ]; then
    USER_HOME=$(getent passwd "$TARGET_USER" | cut -d: -f6 2>/dev/null || true)
    for d in "$USER_HOME/Desktop" "$USER_HOME/桌面"; do
      if [ -f "$d/Velix.desktop" ]; then
        rm -f "$d/Velix.desktop" 2>/dev/null || true
      fi
    done
  fi
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
fi

exit 0
