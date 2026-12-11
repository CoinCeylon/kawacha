# Scripts

| Script | What |
|---|---|
| `setup-tools.sh` | Downloads Aiken v1.1.24 and compactc 0.36.1 into `tools/bin` (Linux, macOS; Windows via WSL2) |
| `live-sandbox-e2e.py` | Headless-Chromium run of the app's Live mode in the in-browser sandbox: mint, create, claim, top-up, council stop |
| `verify-all.sh` | Compiles both contract languages, regenerates cross-implementation vectors, runs every test, builds the app (`npm run verify`) |
| `vendor-aiken-deps.sh` | Fetches Aiken stdlib/fuzz with plain `git` when the network blocks Aiken's own download (campus Wi-Fi, GitHub API limits) |
