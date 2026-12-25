#!/bin/sh
# SessionStart (startup): warns when Node.js is missing or older than 20 — the
# Loon CLI bundled with the skill needs it. Never blocks the session: always
# exits 0, and prints nothing when all is well.
MIN_MAJOR=20
MESSAGE=""

if ! command -v node >/dev/null 2>&1; then
  MESSAGE="Plugin Loon : Node.js est introuvable. Installe la version LTS depuis https://nodejs.org (bouton LTS), puis redémarre Claude."
else
  VERSION=$(node -p 'process.versions.node' 2>/dev/null || echo "")
  MAJOR=${VERSION%%.*}
  case "$MAJOR" in
    ''|*[!0-9]*)
      MESSAGE="Plugin Loon : impossible de lire la version de Node.js. Installe la version LTS depuis https://nodejs.org, puis redémarre Claude."
      ;;
    *)
      if [ "$MAJOR" -lt "$MIN_MAJOR" ]; then
        MESSAGE="Plugin Loon : Node.js $VERSION est trop ancien (il faut la version $MIN_MAJOR ou plus). Installe la version LTS depuis https://nodejs.org, puis redémarre Claude."
      fi
      ;;
  esac
fi

if [ -n "$MESSAGE" ]; then
  # No quotes or backslashes in MESSAGE: safe to embed as a JSON string
  printf '{"systemMessage": "%s"}\n' "$MESSAGE"
fi
exit 0
