"""Comfy공방(comfyui_hooking_server)을 리눅스(런팟)에서 돌리기 위한 최소 패치.

원본 저장소는 Windows/macOS만 지원한다. 이 스크립트는 원본을 받은 뒤 매번 실행되며
같은 패치를 두 번 적용하지 않는다(idempotent). 원본 코드가 바뀌어 기준 문장을 못 찾으면
해당 패치만 건너뛰고 경고를 남긴다.

사용법: python3 linux_support.py <설치 루트(= src 의 부모 폴더)>
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

MARK = "# [runpod-linux-patch]"
HERE = Path(__file__).resolve().parent

PATCHES: list[tuple[str, str, str, str]] = [
    (
        "설치기 OS 검사에 Linux 추가",
        "src/comfy_installer/system_probe.py",
        'SUPPORTED_INSTALL_PLATFORMS = frozenset({"Windows", "Darwin"})',
        'SUPPORTED_INSTALL_PLATFORMS = frozenset({"Windows", "Darwin", "Linux"})  ' + MARK,
    ),
    (
        # 매니페스트의 가속 패키지는 Windows 휠이다. 리눅스에서는 _runpod_linux_profile.py 가
        # SageAttention 을 리눅스 휠로 바꾸고, 못 하면 원본의 '호환 설치'로 진행한다.
        # (호환 설치일 때는 실행 시 server.py 가 SageAttention 노드를 자동으로 끈다.)
        "리눅스용 가속 패키지 프로필",
        "src/comfy_installer/install_modes.py",
        "    mode = normalize_install_mode(install_mode)\n    effective = copy.deepcopy(profile)\n",
        "    mode = normalize_install_mode(install_mode)\n"
        "    import platform as _platform  " + MARK + "\n"
        "    if _platform.system() == \"Linux\" and mode == INSTALL_MODE_STANDARD and profile.get(\"kind\") == \"nvidia\":  " + MARK + "\n"
        "        from comfy_installer._runpod_linux_profile import linux_gpu_profile  " + MARK + "\n"
        "        _linux = linux_gpu_profile(profile)  " + MARK + "\n"
        "        if _linux is None:  " + MARK + "\n"
        "            mode = INSTALL_MODE_NVIDIA_COMPATIBILITY  " + MARK + "\n"
        "        else:  " + MARK + "\n"
        "            profile = _linux  " + MARK + "\n"
        "    effective = copy.deepcopy(profile)\n",
    ),
    (
        # 네트워크 볼륨은 느려서 첫 ComfyUI 기동(노드 import, 캐시 생성)이 원본의 900초를 넘길 수 있다.
        # 리눅스에서는 기동 대기 시간을 GONGBANG_E2E_TIMEOUT 초(기본 2700) 이상으로 늘린다.
        "ComfyUI 기동 대기 시간 연장",
        "src/comfy_installer/e2e.py",
        '            raise ComfyE2EError(f"ComfyUI 시작 실패: {exc}") from exc\n\n'
        "        deadline = time.monotonic() + timeout\n",
        '            raise ComfyE2EError(f"ComfyUI 시작 실패: {exc}") from exc\n\n'
        "        if __import__(\"sys\").platform.startswith(\"linux\"):  " + MARK + "\n"
        "            timeout = max(timeout, float(os.environ.get(\"GONGBANG_E2E_TIMEOUT\", \"2700\")))  " + MARK + "\n"
        "        deadline = time.monotonic() + timeout\n",
    ),
    # ---- Dusk Studio 연결 (patches/dusk_bridge.py → src/_gongbang_dusk_bridge.py) ----
    # 통로를 못 붙여도 삽화·에셋 등 원래 기능은 그대로 돌아가도록 모두 try 로 감싼다.
    (
        "Dusk 통로: 작업 서버에 등록",
        "src/internal_lora_runtime.py",
        "    register_asset_runtime(server)\n",
        "    register_asset_runtime(server)\n"
        "    try:  " + MARK + "\n"
        "        __import__(\"_gongbang_dusk_bridge\").register(server)  " + MARK + "\n"
        "    except Exception as _dusk_exc:  " + MARK + "\n"
        "        print(f\"[DUSK] 통로를 켜지 못함: {_dusk_exc}\", flush=True)  " + MARK + "\n",
    ),
    (
        "Dusk 통로: 허용 경로",
        "src/settings_assets.py",
        "def allowed_asset_path(path: str, method: str) -> bool:\n    if not path.startswith(\"/api/\"):\n",
        "def allowed_asset_path(path: str, method: str) -> bool:\n"
        "    if path.startswith(\"/api/dusk/\"):  " + MARK + "\n"
        "        return __import__(\"_gongbang_dusk_bridge\").allowed(path, method)  " + MARK + "\n"
        "    if not path.startswith(\"/api/\"):\n",
    ),
    (
        "Dusk 통로: 설정 서버에서 작업 서버로 넘기기",
        "src/settings_assets.py",
        '    app.router.add_route("DELETE", "/api/asset/{path:.+}", gateway)\n',
        '    app.router.add_route("DELETE", "/api/asset/{path:.+}", gateway)\n'
        "    try:  " + MARK + "\n"
        "        __import__(\"_gongbang_dusk_bridge\").register_settings(app, runtime)  " + MARK + "\n"
        "    except Exception as _dusk_exc:  " + MARK + "\n"
        "        print(f\"[DUSK] 설정 서버 통로를 켜지 못함: {_dusk_exc}\", flush=True)  " + MARK + "\n",
    ),
    (
        "Dusk 통로: 네거티브·시드 적용",
        "src/modes/asset_mode.py",
        '            if not positive:\n                return {"success": False, "error": "프롬프트가 비어있음"}\n',
        '            if not positive:\n                return {"success": False, "error": "프롬프트가 비어있음"}\n'
        '            _dusk = preset_selections or {}  ' + MARK + "\n"
        '            if _dusk.get("dusk_negative") or _dusk.get("dusk_seed") not in (None, ""):  ' + MARK + "\n"
        '                positive, negative = __import__("_gongbang_dusk_bridge").apply_overrides(positive, negative, _dusk)  ' + MARK + "\n",
    ),
    # ---- 시기별 모습 고정 (patches/era_cards.py → src/_gongbang_era.py) ----
    # 채팅의 [시기: ...] 표시에 맞는 프로필 카드만 남긴다. 실패하면 원래 카드 그대로.
    (
        "시기별 모습: 삽화 파이프라인",
        "src/server.py",
        "            effective_visual_profiles = _timed_pre_character_step(\n"
        "                \"build_effective_visual_profiles\",\n"
        "                build_effective_visual_profiles,\n"
        "                active_bot,\n"
        "                pre_character_trace_id,\n"
        "                lb_extra_request_cache,\n"
        "            )\n",
        "            effective_visual_profiles = _timed_pre_character_step(\n"
        "                \"build_effective_visual_profiles\",\n"
        "                build_effective_visual_profiles,\n"
        "                active_bot,\n"
        "                pre_character_trace_id,\n"
        "                lb_extra_request_cache,\n"
        "            )\n"
        "            effective_visual_profiles = __import__(\"_gongbang_era\").apply(effective_visual_profiles, payload, active_bot)  " + MARK + "\n",
    ),
    (
        "시기별 모습: 심플 모드",
        "src/server.py",
        "        effective_visual_profiles = build_effective_visual_profiles(active_bot, session_id, lb_cache)\n",
        "        effective_visual_profiles = build_effective_visual_profiles(active_bot, session_id, lb_cache)\n"
        "        effective_visual_profiles = __import__(\"_gongbang_era\").apply(effective_visual_profiles, payload, active_bot)  " + MARK + "\n",
    ),
    (
        "시기별 모습: 심플 라이브",
        "src/server.py",
        "        visual_profiles = build_effective_visual_profiles(active_bot, session_id, lb_cache)\n",
        "        visual_profiles = build_effective_visual_profiles(active_bot, session_id, lb_cache)\n"
        "        visual_profiles = __import__(\"_gongbang_era\").apply(visual_profiles, {\"session_id\": session_id, \"chats\": chats}, active_bot)  " + MARK + "\n",
    ),
    # ---- 장소 카드 (patches/place_cards.py → src/_gongbang_places.py) ----
    # 지금 장면 장소의 배경 태그를 삽화 AI 공통 지침 끝에 붙인다. 실패하면 원래 지침 그대로.
    # (심플 모드 두 곳은 같은 줄이 두 번 있어서, 바로 위 시기 패치 줄을 기준으로 붙인다.)
    (
        "장소 카드: 삽화 파이프라인",
        "src/server.py",
        "            extra_instruction = _timed_pre_character_step(\n"
        "                \"build_active_lb_instruction\",\n"
        "                build_active_lb_instruction,\n"
        "                active_bot,\n"
        "                pre_character_trace_id,\n"
        "                lb_extra_request_cache,\n"
        "            )\n",
        "            extra_instruction = _timed_pre_character_step(\n"
        "                \"build_active_lb_instruction\",\n"
        "                build_active_lb_instruction,\n"
        "                active_bot,\n"
        "                pre_character_trace_id,\n"
        "                lb_extra_request_cache,\n"
        "            )\n"
        "            extra_instruction = __import__(\"_gongbang_places\").inject(extra_instruction, payload, active_bot, _load_bot_data_readonly)  " + MARK + "\n",
    ),
    (
        "장소 카드: 심플 모드",
        "src/server.py",
        "        effective_visual_profiles = build_effective_visual_profiles(active_bot, session_id, lb_cache)\n"
        "        effective_visual_profiles = __import__(\"_gongbang_era\").apply(effective_visual_profiles, payload, active_bot)  " + MARK + "\n",
        "        effective_visual_profiles = build_effective_visual_profiles(active_bot, session_id, lb_cache)\n"
        "        effective_visual_profiles = __import__(\"_gongbang_era\").apply(effective_visual_profiles, payload, active_bot)  " + MARK + "\n"
        "        extra_instruction = __import__(\"_gongbang_places\").inject(extra_instruction, payload, active_bot, _load_bot_data_readonly)  " + MARK + "\n",
    ),
    (
        "장소 카드: 심플 라이브",
        "src/server.py",
        "        visual_profiles = __import__(\"_gongbang_era\").apply(visual_profiles, {\"session_id\": session_id, \"chats\": chats}, active_bot)  " + MARK + "\n",
        "        visual_profiles = __import__(\"_gongbang_era\").apply(visual_profiles, {\"session_id\": session_id, \"chats\": chats}, active_bot)  " + MARK + "\n"
        "        extra_instruction = __import__(\"_gongbang_places\").inject(extra_instruction, {\"session_id\": session_id, \"chats\": chats}, active_bot, _load_bot_data_readonly)  " + MARK + "\n",
    ),
    # ---- Dusk 통로 그림도 에셋 모델 프리셋(터보 등)으로 그리기 ----
    (
        "Dusk 통로: 모델 프리셋 적용",
        "src/server.py",
        '            preset_selections=body,\n            character=body.get("character", ""),\n',
        '            preset_selections=body,\n            model_preset=body.get("_gongbang_model_preset"),  ' + MARK + "\n"
        '            character=body.get("character", ""),\n',
    ),
    # ---- 삽화 뒤 대기 줄이기: 삽화를 그린 뒤 다음 일감(단일 인물 그림 등)을 10초 쉬었다 시작하던 것을 1초로 ----
    (
        "큐: 삽화 뒤 대기 1초",
        "src/queue_manager.py",
        "        self._illust_wait_seconds: float = 10.0\n",
        "        self._illust_wait_seconds: float = 1.0  " + MARK + "\n",
    ),
]

# 원본 저장소에 없는 파일로 복사 (git 이 추적하지 않으므로 업데이트와 충돌하지 않음)
COPIES = [
    (HERE / "runpod_linux_profile.py", "src/comfy_installer/_runpod_linux_profile.py"),
    (HERE / "linux_wheels.json", "src/comfy_installer/_runpod_linux_wheels.json"),
    (HERE / "dusk_bridge.py", "src/_gongbang_dusk_bridge.py"),
    (HERE / "era_cards.py", "src/_gongbang_era.py"),
    (HERE / "place_cards.py", "src/_gongbang_places.py"),
]


def _restore_from_git(root: Path, relative: str) -> str | None:
    """예전 버전의 패치가 들어 있으면 원본으로 되돌린 뒤 새로 적용한다."""
    result = subprocess.run(["git", "-C", str(root), "checkout", "--", relative],
                            capture_output=True, text=True)
    if result.returncode != 0:
        print(f"[linux-patch] 원본 복구 실패: {relative} {result.stderr.strip()}")
        return None
    return (root / relative).read_text(encoding="utf-8")


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    root = Path(sys.argv[1]).resolve()
    failed = 0
    # 같은 파일에 패치가 여럿일 수 있어 파일별로 묶어 처리한다.
    by_file: dict[str, list[tuple[str, str, str]]] = {}
    for title, relative, old, new in PATCHES:
        by_file.setdefault(relative, []).append((title, old, new))
    for relative, patches in by_file.items():
        path = root / relative
        if not path.is_file():
            for title, _, _ in patches:
                print(f"[linux-patch] 건너뜀(파일 없음): {title} - {relative}")
            failed += len(patches)
            continue
        text = path.read_text(encoding="utf-8")
        if all(new in text for _, _, new in patches):
            for title, _, _ in patches:
                print(f"[linux-patch] 이미 적용됨: {title}")
            continue
        if MARK in text:
            # 예전 버전의 패치가 섞여 있으면 원본으로 되돌린 뒤 전부 새로 적용한다.
            text = _restore_from_git(root, relative)
            if text is None:
                failed += len(patches)
                continue
        for title, old, new in patches:
            if text.count(old) != 1:
                print(f"[linux-patch] 경고: 기준 문장을 찾지 못해 건너뜀: {title} - {relative}")
                failed += 1
                continue
            text = text.replace(old, new, 1)
            print(f"[linux-patch] 적용: {title}")
        path.write_text(text, encoding="utf-8")
    for source, relative in COPIES:
        target = root / relative
        if not source.is_file():
            print(f"[linux-patch] 경고: {source.name} 없음")
            failed += 1
            continue
        if target.parent.is_dir():
            shutil.copyfile(source, target)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
