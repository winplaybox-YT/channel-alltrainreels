#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
sha="$(node -p 'require("./versions.json")["remotion-live"]')"
out="${GOLDEN_OUTPUT:-$root/output/golden}"
out="$(realpath -m "$out")"
mkdir -p "$out"
source_repo="${LIVE_REPO_DIR:-$root/../Remotion}"
if ! git -C "$source_repo" cat-file -e "$sha^{commit}" 2>/dev/null; then
  if [ -n "${LIVE_REPO_DIR:-}" ]; then echo "Missing pinned commit $sha in $LIVE_REPO_DIR" >&2; exit 1; fi
  source_repo="$out/reference-repo"
  git init -q "$source_repo"
  git -C "$source_repo" fetch -q --depth=1 https://github.com/Winplaybox/Remotion.git "$sha"
fi

legacy="$out/legacy"
mkdir -p "$legacy"
git -C "$source_repo" archive "$sha" apps channels config content engines packages scripts \
  public/commons public/fonts public/sfx tsconfig.json remotion.config.ts package.json package-lock.json | tar -x -C "$legacy"
if [ ! -x "$legacy/node_modules/.bin/remotion" ]; then
  (cd "$legacy" && npm ci --no-audit --no-fund)
fi
echo "Golden baseline: Winplaybox/Remotion@$sha"
if [ "$#" -eq 0 ]; then set -- 1 4 7 10 14; fi
node_modules/.bin/tsx scripts/golden.ts "$legacy" "$out" "$@"
