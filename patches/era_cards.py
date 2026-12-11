"""시기별 모습 고정 (런팟 Comfy공방용, 이 저장소에서 새로 작성).

헌터물 '초기 → 10년 후'처럼 같은 인물이 시기마다 다르게 생겼을 때, 삽화가 그 시기 모습으로
확실하게 그려지게 한다. 공방은 원래 AI가 대화를 읽고 프로필 카드를 고르는데, 그건 가끔 틀린다.
여기서는 대화에 적힌 시기 표시를 보고 다른 시기 카드를 아예 후보에서 뺀다.

  카드 이름(label)이 [시기] 로 시작하면 그 시기 카드다.   예) "[10년 후] 평소", "[초기] 전투복"
  채팅(봇 답변이나 사용자 입력)에 [시기: 10년 후] 가 있으면 가장 최근 것을 지금 시기로 본다.
  표시가 없으면 같은 대화에서 마지막으로 본 시기를 이어서 쓴다(data/era/state.json).

그 인물에게 지금 시기 카드가 있으면: 그 시기 카드와 시기 없는 카드만 남기고, 기본 카드도
그 시기 첫 카드로 바꾼다. 남은 카드가 하나면 공방은 AI 판단 없이 그 카드를 쓴다.
지금 시기 카드가 없는 인물은 건드리지 않는다.

붙는 곳: server.py 의 effective_visual_profiles = build_effective_visual_profiles(...) 바로 뒤
(linux_support.py 가 패치한다). 무슨 일이 있어도 원래 카드 그대로 돌려준다.
"""
from __future__ import annotations

import copy
import json
import re
import threading
from pathlib import Path
from typing import Any

MARK_RE = re.compile(r"\[\s*(?:시기|era)\s*[:：]\s*([^\]\n]{1,40}?)\s*\]", re.IGNORECASE)
LABEL_RE = re.compile(r"^\s*\[([^\]\n]{1,40})\]")
_lock = threading.Lock()
_state: dict[str, str] | None = None


def norm(text: Any) -> str:
    return re.sub(r"\s+", "", str(text or "")).casefold()


def card_era(profile: dict) -> str:
    match = LABEL_RE.match(str((profile or {}).get("label") or ""))
    return match.group(1).strip() if match else ""


def latest_mark(chats: Any) -> str:
    """가장 최근 채팅부터 [시기: ...] 를 찾는다. 한 메시지 안에서는 마지막 것."""
    if not isinstance(chats, list):
        return ""
    for chat in reversed(chats):
        if not isinstance(chat, dict):
            continue
        found = MARK_RE.findall(str(chat.get("data") or chat.get("content") or ""))
        if found:
            return found[-1].strip()
    return ""


def _state_file() -> Path:
    from app_paths import data_root
    return Path(data_root()) / "era" / "state.json"


def _load_state() -> dict[str, str]:
    global _state
    if _state is None:
        try:
            _state = json.loads(_state_file().read_text(encoding="utf-8"))
            if not isinstance(_state, dict):
                _state = {}
        except Exception:
            _state = {}
    return _state


def _remember(key: str, era: str) -> None:
    state = _load_state()
    if state.get(key) == era:
        return
    state[key] = era
    if len(state) > 500:
        for old in list(state)[:-500]:
            state.pop(old, None)
    try:
        path = _state_file()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    except Exception as exc:
        print(f"[ERA] 시기 기억 저장 실패: {exc}", flush=True)


def current_era(payload: dict, bot_name: str) -> str:
    payload = payload if isinstance(payload, dict) else {}
    key = f"{bot_name}|{payload.get('session_id') or ''}"
    with _lock:
        era = latest_mark(payload.get("chats"))
        if era:
            _remember(key, era)
            return era
        return _load_state().get(key, "")


def filter_profiles(visual_profiles: dict, era: str) -> tuple[dict, list[str]]:
    """지금 시기에 맞는 카드만 남긴 사본과, 바뀐 인물 이름 목록."""
    if not era or not isinstance(visual_profiles, dict):
        return visual_profiles, []
    wanted = norm(era)
    result = dict(visual_profiles)
    changed = []
    for name, entry in visual_profiles.items():
        if not isinstance(entry, dict):
            continue
        profiles = [p for p in entry.get("profiles") or [] if isinstance(p, dict)]
        matching = [p for p in profiles if norm(card_era(p)) == wanted]
        if not matching:
            continue
        kept = [p for p in profiles if norm(card_era(p)) == wanted or not card_era(p)]
        new_entry = copy.deepcopy(entry)
        new_entry["profiles"] = copy.deepcopy(kept)
        default_id = str(entry.get("default_visual_profile_id") or "")
        if not any(str(p.get("id")) == default_id and card_era(p) for p in matching):
            new_entry["default_visual_profile_id"] = matching[0].get("id")
        result[name] = new_entry
        changed.append(f"{name}({len(profiles)}→{len(kept)})")
    return result, changed


def apply(visual_profiles: Any, payload: Any, bot_name: Any = "") -> Any:
    try:
        era = current_era(payload, str(bot_name or ""))
        if not era:
            return visual_profiles
        result, changed = filter_profiles(visual_profiles, era)
        if changed:
            print(f"[ERA] 지금 시기 '{era}' 카드로 고정: {', '.join(changed)}", flush=True)
        return result
    except Exception as exc:
        print(f"[ERA] 시기 고정 건너뜀: {exc}", flush=True)
        return visual_profiles
