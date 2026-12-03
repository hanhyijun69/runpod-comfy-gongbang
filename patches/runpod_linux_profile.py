"""[runpod-linux-patch] 리눅스용 GPU 설치 프로필.

linux_support.py 가 이 파일을 src/comfy_installer/_runpod_linux_profile.py 로,
linux_wheels.json 을 src/comfy_installer/_runpod_linux_wheels.json 으로 복사한다.

원본 매니페스트의 가속 패키지(SageAttention, FlashAttention 2, triton-windows)는 Windows 휠이다.
리눅스에서는
  - SageAttention: 이 저장소의 GitHub Actions 가 같은 torch 버전으로 빌드한 리눅스 휠로 교체
  - FlashAttention 2: 리눅스 PyTorch 에 이미 내장(SDPA)되어 있으므로 제외
  - triton: 리눅스 PyTorch 가 함께 설치하므로 제외
torch 버전이 휠과 다르거나 휠 정보가 없으면 None 을 돌려주고, 호출 쪽은 원본의
'호환 설치'(가속 패키지 없이 설치)로 진행한다.
"""
from __future__ import annotations

import copy
import json
import os
from pathlib import Path
from typing import Any

WHEELS_FILE = Path(__file__).with_name("_runpod_linux_wheels.json")


def _log(message: str) -> None:
    print(f"[COMFY_INSTALL][RUNPOD_LINUX] {message}", flush=True)


def linux_gpu_profile(profile: dict[str, Any]) -> dict[str, Any] | None:
    if profile.get("kind") != "nvidia":
        return None
    if os.environ.get("GONGBANG_SAGEATTENTION", "1") == "0":
        _log("GONGBANG_SAGEATTENTION=0 → 호환 설치(가속 패키지 없음)")
        return None
    try:
        wheels = json.loads(WHEELS_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        _log(f"리눅스 휠 정보를 읽지 못해 호환 설치로 진행: {exc}")
        return None
    entry = (wheels.get("profiles") or {}).get(str(profile.get("id")))
    if not entry or not entry.get("sageattention"):
        _log(f"프로필 {profile.get('id')} 용 SageAttention 리눅스 휠이 없어 호환 설치로 진행")
        return None
    wanted_torch = f"torch=={entry.get('torch')}"
    if wanted_torch not in (profile.get("packages") or []):
        _log(
            f"torch 버전 불일치 (설치기={profile.get('packages')}, 휠={entry.get('torch')}) → 호환 설치로 진행. "
            "runpod-comfy-gongbang 저장소의 SageAttention 빌드를 다시 돌려야 합니다."
        )
        return None
    linux = copy.deepcopy(profile)
    linux["sageattention"] = dict(entry["sageattention"])
    linux.pop("flash_attn", None)
    linux.pop("triton_package", None)
    _log(f"SageAttention 리눅스 휠 사용: {entry['sageattention'].get('url')}")
    return linux
