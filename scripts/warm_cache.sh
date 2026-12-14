#!/usr/bin/env bash
# 켜지는 시간 줄이기: 네트워크 볼륨은 처음 읽을 때 작은 파일마다 지연이 길다(파이썬 패키지·커스텀 노드 수만 개).
# Comfy 가 하나씩 차례로 읽으며 기다리는 대신, 같은 파일들을 미리 여러 개 동시에 읽어서 캐시에 올려 둔다.
# 읽기만 하므로 실패해도 아무 영향이 없다. start.sh 맨 처음에 백그라운드로 실행된다.  (WARM_CACHE=0 이면 건너뜀)
WS="${WORKSPACE:-/workspace}"
APP="$WS/gongbang"
COMFY="$APP/data/comfy"
P="${WARM_PARALLEL:-32}"
t0=$(date +%s)
say() { echo "[warm] $(date +%H:%M:%S) (+$(( $(date +%s) - t0 ))s) $*"; }
rd() { xargs -0 -r -P"$P" -n24 cat > /dev/null 2>&1; }   # 파일 목록(NUL 구분)을 받아 동시에 읽기

# 1) 파이썬 패키지 (torch·CUDA 라이브러리 등 .so 와 .py/.pyc) — 설정 서버 + Comfy 둘 다
say "파이썬 패키지 읽기 시작"
for V in "$COMFY/.venv" "$APP/src/.venv"; do
    [ -d "$V/lib" ] || continue
    find "$V/lib" -type f \( -name '*.so' -o -name '*.so.*' -o -name '*.py' -o -name '*.pyc' \) -print0 2>/dev/null | rd &
done
# 2) Comfy 본체 + 커스텀 노드 코드 (모델·입출력·가상환경 폴더는 뺀다)
if [ -d "$COMFY" ]; then
    find "$COMFY" \( -path "$COMFY/.venv" -o -path "$COMFY/models" -o -path "$COMFY/input" -o -path "$COMFY/output" \
        -o -path "$COMFY/temp" -o -name .git -o -name node_modules \) -prune -o \
        -type f \( -name '*.py' -o -name '*.pyc' -o -name '*.json' -o -name '*.so' -o -name '*.js' \) -print0 2>/dev/null | rd &
fi
# 3) 공방 서버 코드
[ -d "$APP/src" ] && find "$APP/src" \( -name .venv -o -name node_modules -o -name .git \) -prune -o -type f -name '*.py' -print0 2>/dev/null | rd &
wait
say "코드·패키지 읽기 끝"

# 4) 모델: 설정에 적힌 파일 + 기본 구성 (글 인코더·VAE·터보 LoRA) + 얼굴 보정용 작은 모델들
M="$COMFY/models"
if [ -d "$M" ]; then
    {
        { grep -rhoE '[A-Za-z0-9_.()+ -]+\.safetensors' "$APP/config" 2>/dev/null; \
          printf '%s\n' qwen_3_06b_base.safetensors qwen_image_vae.safetensors Turbo-ANIMA-v4.safetensors; } | sort -u | while IFS= read -r n; do
            n="${n#"${n%%[![:space:]]*}"}"
            for d in diffusion_models text_encoders vae loras checkpoints unet clip; do
                [ -f "$M/$d/$n" ] && printf '%s\0' "$M/$d/$n"
            done
        done
        find "$M/ultralytics" "$M/upscale_models" "$M/soya_seg" "$M/anima_mod_guidance" -type f -print0 2>/dev/null
    } | xargs -0 -r -P4 -n1 cat > /dev/null 2>&1
fi
say "모델 읽기 끝"
