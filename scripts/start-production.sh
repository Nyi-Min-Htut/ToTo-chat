#!/bin/sh
set -eu

if [ "${SERVE_WEB:-false}" != "true" ] && [ -n "${API_PROXY_TARGET:-}" ]; then
  exec gather-web
fi

exec bun --smol apps/api/dist/index.js
