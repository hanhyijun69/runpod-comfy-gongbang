#!/usr/bin/env bash
# 리스 엔진 묶기: RisuAI(GPL-3.0) 원본을 정해 둔 커밋으로 받아, 화면 없이 엔진만 묶어 botmaker/risu/ 에 넣어요.
# 사이트 올리기(GitHub Actions)에서 돌고, 내 컴퓨터에서도 `bash botmaker/engine/build.sh`로 돌릴 수 있어요 (Node 22.13+).
set -euo pipefail
RISU_COMMIT="${RISU_COMMIT:-b50f29ab63d644626fd90c065f037d786da30056}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../risu"
WORK="${RISU_WORK:-${TMPDIR:-/tmp}/gongbang-risuai}"
if [ ! -d "$WORK/.git" ]; then
  git init -q "$WORK"
  git -C "$WORK" remote add origin https://github.com/kwaroran/RisuAI.git
fi
git -C "$WORK" fetch -q --depth 1 origin "$RISU_COMMIT"
git -C "$WORK" checkout -q --force FETCH_HEAD
cd "$WORK"
npx -y pnpm@11 install --frozen-lockfile --ignore-scripts >/dev/null
cp "$HERE/gb-entry.ts" "$HERE/gb-fetch.ts" "$HERE/gb.vite.config.ts" "$WORK/"
npx vite build -c gb.vite.config.ts --logLevel warn
rm -rf "$OUT"; mkdir -p "$OUT"
cp -r gb-out/. "$OUT/"
cp -r public/lua "$OUT/"
# 시험에 안 쓰는 큰 묶음(임베딩 모델 transformers 58MB)은 빼요. 장기기억·임베딩을 켜지 않으면 불리지 않아요.
rm -f "$OUT"/transformers.web-*.js
cp node_modules/wasmoon/dist/glue.wasm "$OUT/"
echo "$RISU_COMMIT" > "$OUT/RISU_COMMIT.txt"
echo "리스 엔진 묶음: $(du -sh "$OUT" | cut -f1) → $OUT"
