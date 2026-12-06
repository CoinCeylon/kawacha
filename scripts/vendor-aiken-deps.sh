#!/usr/bin/env bash
# Fallback for networks where Aiken cannot download its dependencies
# (GitHub API rate limits / blocked codeload — common on campus Wi-Fi):
# fetches aiken-lang/stdlib v4.0.0 and aiken-lang/fuzz v3.0.0 with plain git.
set -euo pipefail
cd "$(dirname "$0")/../contracts/cardano"
mkdir -p build/packages
fetch() { # repo tag dir
  if [ ! -d "build/packages/$3" ]; then
    git clone -q --depth 1 --branch "$2" "https://github.com/$1" "build/packages/$3"
    rm -rf "build/packages/$3/.git"
  fi
}
fetch aiken-lang/stdlib v4.0.0 aiken-lang-stdlib
fetch aiken-lang/fuzz v3.0.0 aiken-lang-fuzz
cat > build/packages/packages.toml <<'TOML'
[[packages]]
name = "aiken-lang/stdlib"
version = "v4.0.0"
source = "github"

[[packages]]
name = "aiken-lang/fuzz"
version = "v3.0.0"
source = "github"
TOML
echo "✓ Aiken dependencies ready in contracts/cardano/build/packages"
