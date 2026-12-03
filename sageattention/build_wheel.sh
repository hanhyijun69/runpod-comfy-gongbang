#!/usr/bin/env bash
# SageAttention 2.2 리눅스 휠 빌드 (GPU 불필요). nvidia/cuda *-devel 컨테이너 안에서 실행한다.
#
#   CUDA_TAG   cu128 | cu130   — Comfy공방 설치기의 PyTorch 프로필과 같아야 한다
#   TORCH      2.10.0          — 설치기 매니페스트의 torch 버전과 정확히 같아야 한다 (C++ ABI)
#   ARCHS      빌드할 GPU 세대 (기본: A100, 3090/A40/A6000, 4090/L40S/L4, H100, 5090/RTX PRO 6000)
#   OUT        결과 휠 저장 폴더 (기본 /out)
#   TORCH_INDEX  기본 https://download.pytorch.org/whl/$CUDA_TAG  (빈 값이면 PyPI 기본 torch)
#
# 원본(Comfy공방)의 docker/modal-runtime/Dockerfile 과 같은 SageAttention 커밋을 쓴다.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CUDA_TAG="${CUDA_TAG:-cu128}"
TORCH="${TORCH:-2.10.0}"
ARCHS="${ARCHS:-8.0;8.6;8.9;9.0;12.0}"
OUT="${OUT:-/out}"
SAGE_REF="${SAGE_REF:-eb615cf6cf4d221338033340ee2de1c37fbdba4a}"
TORCH_INDEX="${TORCH_INDEX-https://download.pytorch.org/whl/$CUDA_TAG}"
JOBS="${JOBS:-$(nproc)}"
VERSION="2.2.0+${CUDA_TAG}torch${TORCH}"

echo "== SageAttention $VERSION  (archs: $ARCHS, jobs: $JOBS)"
export DEBIAN_FRONTEND=noninteractive
if ! command -v git >/dev/null || ! command -v curl >/dev/null; then
    apt-get update -qq && apt-get install -y -qq --no-install-recommends git curl ca-certificates >/dev/null
fi
if ! command -v uv >/dev/null; then
    curl -LsSf https://astral.sh/uv/0.11.8/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
fi

uv venv -q --python 3.12 --seed /opt/build-venv
PY=/opt/build-venv/bin/python
if [ -n "$TORCH_INDEX" ]; then
    uv pip install -q --python "$PY" --index-url "$TORCH_INDEX" "torch==${TORCH}+${CUDA_TAG}"
else
    uv pip install -q --python "$PY" "torch==${TORCH}"
fi
uv pip install -q --python "$PY" ninja packaging wheel "setuptools<81"
"$PY" -c "import torch; print('torch', torch.__version__, 'cuda', torch.version.cuda)"

rm -rf /tmp/SageAttention
git init -q /tmp/SageAttention
git -C /tmp/SageAttention remote add origin https://github.com/thu-ml/SageAttention.git
git -C /tmp/SageAttention fetch -q --depth 1 origin "$SAGE_REF"
git -C /tmp/SageAttention checkout -q --detach FETCH_HEAD
cd /tmp/SageAttention
# 휠 이름과 내부 버전에 CUDA/torch 조합을 새겨 둔다 (cu128/cu130 휠이 같은 이름이 되지 않게)
grep -q "version='2.2.0'" setup.py || { echo "setup.py 버전 표기가 예상과 다릅니다"; exit 1; }
sed -i "s/version='2.2.0'/version='${VERSION}'/" setup.py
# 원본 setup.py 는 모든 GPU 세대 옵션을 모든 커널에 넣어 H100 전용 커널이 다른 세대에서 컴파일 실패한다
"$PY" "$HERE/split_arch_flags.py" setup.py

export TORCH_CUDA_ARCH_LIST="$ARCHS" MAX_JOBS="$JOBS" EXT_PARALLEL="${EXT_PARALLEL:-2}" NVCC_APPEND_FLAGS="--threads 2"
mkdir -p "$OUT"
"$PY" -m pip wheel . --no-build-isolation --no-deps -w "$OUT"

# 요청한 GPU 세대의 커널이 실제로 들어갔는지 확인 (GPU 없이 cuobjdump 로 검사)
whl="$(ls "$OUT"/sageattention-*.whl | head -1)"
check="$(mktemp -d)"
"$PY" -m zipfile -e "$whl" "$check"
found="$(find "$check" -name '*.so' -exec cuobjdump --list-elf {} \; 2>/dev/null | grep -o 'sm_[0-9]*' | sort -u | tr '\n' ' ')"
echo "커널: $found"
for a in ${ARCHS//;/ }; do
    sm="sm_${a/./}"
    echo "$found" | grep -qw "$sm" || { echo "[오류] $sm 커널이 없습니다"; exit 1; }
done
rm -rf "$check"
sha256sum "$whl"; stat -c '%s bytes' "$whl"
echo "== 완료: $whl"
