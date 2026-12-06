#!/usr/bin/env bash
# Downloads the exact compiler versions this project is tested with into ./tools/bin.
#   Aiken   v1.1.24  (Cardano smart contracts, Plutus V3, stdlib v4.0.0)
#   compactc 0.36.1  (Midnight Compact, language 0.28.0, runtime 0.21.0)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p tools/bin && cd tools
os="$(uname -s)"; arch="$(uname -m)"
case "$os-$arch" in
  Linux-x86_64)  AIKEN=aiken-x86_64-unknown-linux-musl;  COMPACTC=compactc_v0.36.1_x86_64-unknown-linux-musl ;;
  Linux-aarch64) AIKEN=aiken-aarch64-unknown-linux-musl; COMPACTC=compactc_v0.36.1_aarch64-unknown-linux-musl ;;
  Darwin-arm64)  AIKEN=aiken-aarch64-apple-darwin;       COMPACTC=compactc_v0.36.1_aarch64-darwin ;;
  Darwin-x86_64) AIKEN=aiken-x86_64-apple-darwin;        COMPACTC=compactc_v0.36.1_x86_64-darwin ;;
  *) echo "Unsupported platform $os-$arch. Windows: use WSL2 (Ubuntu)."; exit 1 ;;
esac
echo "→ Aiken v1.1.24"
curl -fsSL -o aiken.tgz "https://github.com/aiken-lang/aiken/releases/download/v1.1.24/${AIKEN}.tar.gz"
tar xzf aiken.tgz && cp "${AIKEN}/aiken" bin/aiken && chmod +x bin/aiken
echo "→ Compact compiler 0.36.1"
curl -fsSL -o compactc.zip "https://github.com/midnightntwrk/compact/releases/download/compactc-v0.36.1/${COMPACTC}.zip"
mkdir -p compactc && (cd compactc && unzip -qo ../compactc.zip)
# The compactc launcher locates its siblings via its own directory, so wrap it (a symlink would break that).
printf '#!/usr/bin/env bash\nexec "%s/compactc/compactc" "$@"\n' "$PWD" > bin/compactc && chmod +x bin/compactc
cd ..
bash scripts/vendor-aiken-deps.sh
cd tools
echo "✓ installed. Run: export PATH=\"$PWD/bin:\$PATH\""
bin/aiken --version
bin/compactc --version
