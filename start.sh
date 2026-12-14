#!/usr/bin/env bash
# 런팟 Pod 시작 스크립트 — Comfy공방(comfyui_hooking_server)을 네트워크 볼륨 위에서 실행한다.
#
# 모든 설치물(원본 코드, Python, ComfyUI, 모델, 생성물)은 /workspace(네트워크 볼륨)에 저장되어
# Pod 를 지우고 새로 만들어도 유지된다. 처음 한 번만 오래 걸리고, 그다음부터는 몇 분 안에 켜진다.
#
# 환경변수 (런팟 템플릿에서 설정)
#   GONGBANG_PASSWORD   필수. 폰 브라우저 로그인 비밀번호 (8자 이상). 런팟 Secret 사용 권장.
#   PROXY_PORT          웹 접속 포트 (기본 8080, 템플릿의 HTTP 포트와 같아야 함)
#   AUTO_UPDATE         1 이면 켤 때마다 원본 저장소 최신 버전으로 업데이트 (기본 1)
#   UPSTREAM_REPO       원본 저장소 (기본 https://github.com/lbh848/comfyui_hooking_server)
#   UPSTREAM_BRANCH     기본 main
#   IDLE_STOP_MINUTES   이 시간(분) 동안 접속·GPU 사용이 없으면 Pod 를 스스로 종료 (기본 60, 0=끄기)
#   WARM_CACHE          0 이면 켜질 때 파일 미리 읽기(예열)를 끔 (기본 1)
#   PUBLIC_KEY          (런팟이 자동 설정) SSH 공개키 — 설정되어 있으면 sshd 를 켠다
set -uo pipefail

WS="${WORKSPACE:-/workspace}"
APP="$WS/gongbang"                       # 원본 저장소 체크아웃 (src/ config/ data/)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOOLS="$WS/.tools"
LOG_DIR="$WS/logs"
UV_VERSION="0.11.8"
NODE_VERSION="22.12.0"
UPSTREAM_REPO="${UPSTREAM_REPO:-https://github.com/lbh848/comfyui_hooking_server}"
UPSTREAM_BRANCH="${UPSTREAM_BRANCH:-main}"
AUTO_UPDATE="${AUTO_UPDATE:-1}"
export PROXY_PORT="${PROXY_PORT:-8080}"
export IDLE_STOP_MINUTES="${IDLE_STOP_MINUTES:-60}"

mkdir -p "$TOOLS" "$LOG_DIR"
exec > >(tee -a "$LOG_DIR/start-$(date +%Y%m%d).log") 2>&1

# 네트워크 볼륨 캐시 예열 (Comfy 가 켜지며 읽을 파일들을 미리 동시에 읽어 둔다 — 켜지는 시간 단축). 끄려면 WARM_CACHE=0
if [ "${WARM_CACHE:-1}" != "0" ] && [ -f "$HERE/scripts/warm_cache.sh" ]; then
    nohup nice -n 10 bash "$HERE/scripts/warm_cache.sh" >> "$LOG_DIR/warm.log" 2>&1 &
fi

step() { echo; echo "==== [$(date +%H:%M:%S)] $* ===="; }
die()  { echo "[오류] $*"; echo "로그: $LOG_DIR"; sleep infinity; }  # Pod 가 재시작 루프에 빠지지 않게 멈춰 둔다

# 볼륨에 두어야 Pod 를 새로 만들어도 Python/패키지가 남는다
# 캐시는 복사 모드라 다시 안 써도 돼서(33GB까지 커짐) 볼륨 대신 Pod 임시 디스크에 둔다
export UV_CACHE_DIR="${UV_CACHE_DIR_OVERRIDE:-/tmp/uv-cache}"
export UV_PYTHON_INSTALL_DIR="$WS/.uv/python"
export UV_LINK_MODE=copy
export HF_HOME="$WS/.cache/huggingface"
export PATH="$TOOLS/uv:$TOOLS/node/bin:$PATH"
export AIOHTTP_NOSENDFILE=1
export PYTHONUNBUFFERED=1

# ---------------------------------------------------------------- 네트워크 대기
# Pod 재시작 직후에는 DNS 가 늦게 살아나 github.com 을 못 찾는 경우가 있다. 최대 2분 기다린다.
for i in $(seq 1 24); do
    getent hosts github.com >/dev/null 2>&1 && break
    [ "$i" = 1 ] && echo "네트워크(DNS) 준비 기다리는 중..."
    sleep 5
done
getent hosts github.com >/dev/null 2>&1 || echo "[경고] github.com 에 연결할 수 없습니다. 업데이트·설치가 실패할 수 있습니다. Pod 를 Edit Pod 로 다시 만들어 보세요."

# ---------------------------------------------------------------- SSH
if [ -n "${PUBLIC_KEY:-}" ]; then
    step "SSH 켜기"
    mkdir -p ~/.ssh && chmod 700 ~/.ssh
    grep -qxF "$PUBLIC_KEY" ~/.ssh/authorized_keys 2>/dev/null || echo "$PUBLIC_KEY" >> ~/.ssh/authorized_keys
    chmod 600 ~/.ssh/authorized_keys
    if ! command -v sshd >/dev/null 2>&1; then
        apt-get update -qq && apt-get install -y -qq openssh-server >/dev/null
    fi
    mkdir -p /run/sshd && ssh-keygen -A >/dev/null 2>&1
    /usr/sbin/sshd || echo "[경고] sshd 시작 실패 (웹 접속에는 영향 없음)"
fi

# ---------------------------------------------------------------- 시스템 도구
step "시스템 도구 확인 (git, ffmpeg)"
need=()
command -v git >/dev/null 2>&1 || need+=(git)
command -v ffmpeg >/dev/null 2>&1 || need+=(ffmpeg)
command -v curl >/dev/null 2>&1 || need+=(curl)
command -v xz >/dev/null 2>&1 || need+=(xz-utils)
if [ ${#need[@]} -gt 0 ]; then
    apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need[@]}" libgl1 libglib2.0-0 >/dev/null \
        || echo "[경고] apt 설치 실패: ${need[*]}"
fi
command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader

step "uv 확인 (최소 $UV_VERSION)"
uv_ok() {  # uv 가 있고 버전이 UV_VERSION 이상이면 0
    local v; v="$(uv --version 2>/dev/null | awk '{print $2}')"
    [ -n "$v" ] && [ "$(printf '%s\n%s\n' "$UV_VERSION" "$v" | sort -V | head -1)" = "$UV_VERSION" ]
}
if ! uv_ok; then
    curl -LsSf "https://astral.sh/uv/$UV_VERSION/install.sh" \
        | env UV_INSTALL_DIR="$TOOLS/uv" UV_NO_MODIFY_PATH=1 sh || die "uv 설치 실패"
fi
uv --version || die "uv 를 찾을 수 없음"

# ---------------------------------------------------------------- 원본 코드
step "Comfy공방 코드 준비 ($UPSTREAM_REPO)"
PATCHED_FILES=(src/comfy_installer/system_probe.py src/comfy_installer/install_modes.py src/comfy_installer/e2e.py
              src/internal_lora_runtime.py src/settings_assets.py src/modes/asset_mode.py src/server.py src/queue_manager.py)
if [ ! -d "$APP/.git" ]; then
    git clone --branch "$UPSTREAM_BRANCH" "$UPSTREAM_REPO" "$APP" || die "원본 저장소를 받지 못했습니다"
elif [ "$AUTO_UPDATE" = "1" ]; then
    # 리눅스 패치로 바뀐 파일만 되돌린 뒤 받는다. config/ data/ 는 Git 이 건드리지 않는다.
    git -C "$APP" checkout -- "${PATCHED_FILES[@]}" 2>/dev/null
    if git -C "$APP" pull --ff-only origin "$UPSTREAM_BRANCH"; then
        echo "업데이트 완료: $(git -C "$APP" log -1 --format='%h %cd' --date=short)"
    else
        echo "[경고] 업데이트 실패 — 기존 버전으로 계속합니다. (원본 파일을 직접 수정했다면 git -C $APP status 확인)"
    fi
fi
python3 "$HERE/patches/linux_support.py" "$APP" || echo "[경고] 일부 리눅스 패치가 적용되지 않았습니다 (원본이 바뀌었을 수 있음)"

# ---------------------------------------------------------------- Python 패키지
step "Python 3.12 환경 준비 (처음엔 몇 분 걸림)"
cd "$APP/src" || die "src 폴더 없음"
uv sync --frozen 2>&1 | tail -3 || uv sync 2>&1 | tail -3 || die "uv sync 실패"
PY="$APP/src/.venv/bin/python"
[ -x "$PY" ] || die "Python 환경을 만들지 못했습니다"

# ---------------------------------------------------------------- 설정 화면(React) 빌드
step "화면 빌드 확인"
UI="$APP/src/settings_ui"
ui_hash="$(cd "$UI" && cat package-lock.json index.html vite.config.ts tsconfig.json $(find src public -type f | sort) 2>/dev/null | sha256sum | cut -c1-16)"
if [ ! -f "$UI/dist/index.html" ] || [ "$(cat "$UI/dist/.build-hash" 2>/dev/null)" != "$ui_hash" ]; then
    if ! command -v npm >/dev/null 2>&1; then
        echo "Node.js $NODE_VERSION 설치"
        rm -rf "$TOOLS/node" && mkdir -p "$TOOLS/node"
        curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" \
            | tar --no-same-owner -xJ -C "$TOOLS/node" --strip-components=1 || die "Node.js 설치 실패"
    fi
    (cd "$UI" && npm ci --no-audit --no-fund --loglevel=error && npm run build 2>&1 | tail -3) || die "화면 빌드 실패"
    echo "$ui_hash" > "$UI/dist/.build-hash"
else
    echo "변경 없음 — 빌드 생략"
fi

step "폴더 초기화"
"$PY" app_paths.py || die "config/data 폴더 준비 실패"
"$PY" ensure_models.py || echo "[경고] 기본 모델 확인 실패"

# ---------------------------------------------------------------- 실행
if [ "${#GONGBANG_PASSWORD}" -lt 8 ]; then
    die "GONGBANG_PASSWORD 환경변수(8자 이상)를 런팟 템플릿에 설정하세요. 비밀번호 없이는 외부 접속을 열지 않습니다."
fi

step "로그인 중계 서버 시작 (포트 $PROXY_PORT)"
PROXY_SECRET_FILE="$WS/.gongbang_proxy_secret" "$PY" -u "$HERE/proxy/auth_proxy.py" >> "$LOG_DIR/proxy.log" 2>&1 &

if [ "$IDLE_STOP_MINUTES" != "0" ]; then
    step "자동 종료 감시 시작 (${IDLE_STOP_MINUTES}분 미사용 시)"
    bash "$HERE/scripts/idle_watch.sh" >> "$LOG_DIR/idle.log" 2>&1 &
fi

step "Comfy공방 시작"
if [ -n "${RUNPOD_POD_ID:-}" ]; then
    echo "폰 브라우저 주소:  https://${RUNPOD_POD_ID}-${PROXY_PORT}.proxy.runpod.net/"
    echo "리스 삽화 주소:    https://${RUNPOD_POD_ID}-28202.proxy.runpod.net  (Pod 의 HTTP 포트에 28202 가 있어야 함)"
fi
while true; do
    # 앱 안의 '업데이트'는 수정된 파일을 원본으로 되돌리므로, 켤 때마다 리눅스 패치를 다시 확인한다
    python3 "$HERE/patches/linux_support.py" "$APP" >/dev/null || true
    "$PY" -u settings_server.py --no-browser
    code=$?
    if [ "$code" = "0" ]; then
        echo "[$(date +%H:%M:%S)] '프로그램 종료'로 끝났습니다."
        if [ "${STOP_POD_ON_EXIT:-1}" = "1" ]; then
            bash "$HERE/scripts/stop_pod.sh" "프로그램 종료 버튼"
        fi
        echo "10초 뒤 다시 켭니다."
    else
        echo "[$(date +%H:%M:%S)] 비정상 종료(code=$code). 10초 뒤 다시 켭니다."
    fi
    sleep 10
done
