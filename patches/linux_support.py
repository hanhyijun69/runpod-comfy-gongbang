"""Comfy공방(comfyui_hooking_server)을 리눅스(런팟)에서 돌리기 위한 최소 패치.

원본 저장소는 Windows/macOS만 지원한다. 이 스크립트는 원본을 받은 뒤 매번 실행되며
같은 패치를 두 번 적용하지 않는다(idempotent). 원본 코드가 바뀌어 기준 문장을 못 찾으면
해당 패치만 건너뛰고 경고를 남긴다.

사용법: python3 linux_support.py <설치 루트(= src 의 부모 폴더)>
"""
from __future__ import annotations

import sys
from pathlib import Path

MARK = "# [runpod-linux-patch]"

PATCHES: list[tuple[str, str, str, str]] = [
    (
        "설치기 OS 검사에 Linux 추가",
        "src/comfy_installer/system_probe.py",
        'SUPPORTED_INSTALL_PLATFORMS = frozenset({"Windows", "Darwin"})',
        'SUPPORTED_INSTALL_PLATFORMS = frozenset({"Windows", "Darwin", "Linux"})  ' + MARK,
    ),
    (
        # 매니페스트의 SageAttention / flash-attn / triton-windows 는 Windows 휠이다.
        # 리눅스에서는 원본의 'NVIDIA 호환 설치'와 같은 방식으로 가속 패키지를 빼고 설치한다.
        # 실행 시 server.py 가 SageAttention 노드를 자동으로 끈다.
        "리눅스에서 Windows 전용 가속 휠 제외",
        "src/comfy_installer/install_modes.py",
        "    mode = normalize_install_mode(install_mode)\n    effective = copy.deepcopy(profile)\n",
        "    mode = normalize_install_mode(install_mode)\n"
        "    import platform as _platform  " + MARK + "\n"
        "    if _platform.system() == \"Linux\" and mode == INSTALL_MODE_STANDARD:  " + MARK + "\n"
        "        mode = INSTALL_MODE_NVIDIA_COMPATIBILITY  " + MARK + "\n"
        "    effective = copy.deepcopy(profile)\n",
    ),
]


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    root = Path(sys.argv[1]).resolve()
    failed = 0
    for title, relative, old, new in PATCHES:
        path = root / relative
        if not path.is_file():
            print(f"[linux-patch] 건너뜀(파일 없음): {title} - {relative}")
            failed += 1
            continue
        text = path.read_text(encoding="utf-8")
        if new in text:
            print(f"[linux-patch] 이미 적용됨: {title}")
            continue
        if text.count(old) != 1:
            print(f"[linux-patch] 경고: 기준 문장을 찾지 못해 건너뜀: {title} - {relative}")
            failed += 1
            continue
        path.write_text(text.replace(old, new, 1), encoding="utf-8")
        print(f"[linux-patch] 적용: {title}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
