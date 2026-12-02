#!/bin/sh
set -eu

if [ "${SERVE_WEB:-false}" = "true" ]; then
  exec bun --smol ../api/dist/index.js
fi

if command -v gather-web >/dev/null 2>&1; then
  cd ../..
  exec gather-web
fi

exec bun --smol serve.mjs
