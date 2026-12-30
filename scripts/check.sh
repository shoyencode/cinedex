#!/usr/bin/env bash
# The checks of this project. The gate runs this same script (see conditions.json), so run it before pushing.
set -euo pipefail
cd "$(dirname "$0")/.."

npx biome ci .
npm run build
npm audit --omit=dev --audit-level=critical # Before any test: a test could change what it reads.
if [ "${GITHUB_ACTIONS:-}" = true ]; then
  # On a copy, in a closed container: the unit tests can change nothing that the acceptance tests use.
  # CI=true: a "test.only" or a snapshot that nobody saved must still fail, as outside the container.
  image=node:22-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
  docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges --user "$(id -u):$(id -g)" \
    -e CI=true -e HOME=/tmp -v "$PWD:/from:ro" "$image" bash -c 'cp -r /from /tmp/app && cd /tmp/app && npm test'
else
  npm test # No Docker in the agents' sessions: only the gate decides.
fi
rm -rf .cloudflare/state # The acceptance tests start from an empty database.
npm run db
npm run specs # Last: nothing runs after them.
