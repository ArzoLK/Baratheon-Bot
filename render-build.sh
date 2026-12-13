#!/usr/bin/env bash
set -euo pipefail
npm ci --omit=dev --no-fund
command -v ffmpeg
node install-media.js --media
node -e "require('@snazzah/davey'); console.log(require('@discordjs/voice').generateDependencyReport())"
npm run check
