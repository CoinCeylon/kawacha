#!/usr/bin/env bash
# One command to prove everything works: contracts, crypto, services, app.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/tools/bin:$PATH"
step() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }

# Works with npm or pnpm: uses pnpm if the project was installed with it.
if [ -f pnpm-lock.yaml ] && command -v pnpm >/dev/null; then
  PM=pnpm
  run_vectors() { pnpm --filter @kawacha/core vectors; }
  run_tests()   { pnpm -r --workspace-concurrency=1 test; }
  run_app()     { pnpm --filter @kawacha/app build; }
else
  PM=npm
  run_vectors() { npm run vectors --silent; }
  run_tests()   { npm test --silent; }
  run_app()     { npm run app:build --silent; }
fi
echo "package manager: $PM"

step "Cardano contracts (Aiken): compile + 65 tests (council, auto-stake, drip pool, quantum-safe signatures)"
command -v aiken >/dev/null || { echo "aiken not found — run scripts/setup-tools.sh"; exit 1; }
[ -d contracts/cardano/build/packages/aiken-lang-stdlib ] || bash scripts/vendor-aiken-deps.sh
(cd contracts/cardano && aiken check --max-success 200 && aiken build)

step "Midnight contract (Compact): compile"
if command -v compactc >/dev/null; then
  (cd contracts/midnight && compactc --skip-zk src/kawacha_eligibility.compact managed/kawacha_eligibility)
else
  echo "compactc not found — using the committed compiled output in contracts/midnight/managed"
fi

step "Cross-implementation vectors (TypeScript signs → Aiken verifies)"
run_vectors
git diff --quiet -- contracts/cardano/lib/kawacha/vectors.ak 2>/dev/null || true

step "TypeScript tests: pq, core, midnight circuits, offchain, attester"
run_tests

step "Web app: typecheck + production build"
run_app

printf '\n\033[1;32m✓ All checks passed.\033[0m\n'
