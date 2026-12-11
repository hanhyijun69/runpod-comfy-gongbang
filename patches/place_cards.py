"""장소 카드 (런팟 Comfy공방용, 이 저장소에서 새로 작성).

헌터 길드·던전 입구처럼 자주 나오는 장소의 배경이 매번 같게 그려지게 한다.
봇메이커가 삽화 봇(bot.json)에 넣어 둔 장소 목록을 읽는다.

  bot.json "gongbang_places": [{"name": "헌터 길드", "keys": ["길드", "협회"], "tags": "guild hall, indoors, ..."}]

지금 장면의 장소를 아래 순서로 고르고, 그 장소의 배경 태그를 공방 삽화 AI의 공통 지침
(봇 시스템 프롬프트 = extra_instruction) 끝에 붙인다. 그림 프롬프트를 쓰는 AI가 그 태그로 배경을 그린다.
  1. 가장 최근 봇 답변(없으면 사용자 입력)의 [장소: 이름]
  2. 가장 최근 봇 답변에 나온 장소 이름·별명
  3. 같은 대화에서 마지막으로 [장소: ...] 로 정한 장소 (data/places/state.json)

붙는 곳: server.py 의 extra_instruction = build_active_lb_instruction(...) 바로 뒤 (linux_support.py).
무슨 일이 있어도 원래 지침을 그대로 돌려준다.
"""
from __future__ import annotations

import json
import re
import threading
from pathlib import Path
from typing import Any, Callable

MARK_RE = re.compile(r"\[\s*(?:장소|place)\s*[:：]\s*([^\]\n]{1,40}?)\s*\]", re.IGNORECASE)
_lock = threading.Lock()
_state: dict[str, str] | None = None


def norm(text: Any) -> str:
    return re.sub(r"\s+", "", str(text or "")).casefold()


def _places(bot: dict) -> list[dict]:
    out = []
    for raw in (bot or {}).get("gongbang_places") or []:
        if not isinstance(raw, dict):
            continue
        name = str(raw.get("name") or "").strip()
        tags = str(raw.get("tags") or "").strip()
        if not name or not tags:
            continue
        keys = [str(k).strip() for k in raw.get("keys") or [] if str(k).strip()]
        out.append({"name": name, "keys": keys, "tags": tags[:600], "note": str(raw.get("note") or "").strip()[:200]})
    return out


def _texts(chats: Any) -> tuple[str, str]:
    """가장 최근 봇 답변과 그 뒤(또는 마지막) 사용자 입력."""
    last_char = last_user = ""
    if isinstance(chats, list):
        for chat in reversed(chats):
            if not isinstance(chat, dict):
                continue
            text = str(chat.get("data") or chat.get("content") or "")
            if chat.get("role") == "char" and not last_char:
                last_char = text
            elif chat.get("role") == "user" and not last_user:
                last_user = text
            if last_char and last_user:
                break
    return last_char, last_user


def _find(places: list[dict], name: str) -> dict | None:
    wanted = norm(name)
    return next((p for p in places if wanted in {norm(p["name"]), *map(norm, p["keys"])}), None)


def _state_file() -> Path:
    from app_paths import data_root
    return Path(data_root()) / "places" / "state.json"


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


def _remember(key: str, name: str) -> None:
    state = _load_state()
    if state.get(key) == name:
        return
    state[key] = name
    for old in list(state)[:-500]:
        state.pop(old, None)
    try:
        path = _state_file()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    except Exception as exc:
        print(f"[PLACE] 장소 기억 저장 실패: {exc}", flush=True)


def current_place(places: list[dict], payload: dict, bot_name: str) -> tuple[dict | None, str]:
    key = f"{bot_name}|{payload.get('session_id') or ''}"
    last_char, last_user = _texts(payload.get("chats"))
    with _lock:
        for text in (last_char, last_user):
            marks = MARK_RE.findall(text)
            if marks:
                place = _find(places, marks[-1])
                if place:
                    _remember(key, place["name"])
                    return place, "표시"
        hits = []
        folded = norm(last_char)
        for place in places:
            spots = [folded.rfind(norm(n)) for n in [place["name"], *place["keys"]] if len(norm(n)) >= 2]
            best = max(spots, default=-1)
            if best >= 0:
                hits.append((best, place))
        if hits:
            return max(hits, key=lambda h: h[0])[1], "이름"
        remembered = _load_state().get(key)
        place = _find(places, remembered) if remembered else None
        return place, "기억" if place else ""


def block(place: dict) -> str:
    names = ", ".join([place["name"], *place["keys"]])
    note = f" ({place['note']})" if place.get("note") else ""
    return (
        "\n\n[Registered location for the current scene]\n"
        f"The scene takes place at: {place['name']}{note} — also called: {names}.\n"
        f"Background tags for this location: {place['tags']}\n"
        "When a picture shows this location, describe the background with these tags so the place looks "
        "the same every time. If the picture clearly happens somewhere else, ignore this."
    )


def inject(extra_instruction: Any, payload: Any, bot_name: Any, load_bots: Callable[[], dict]) -> Any:
    try:
        payload = payload if isinstance(payload, dict) else {}
        bot = next((b for b in (load_bots() or {}).get("bots") or []
                    if isinstance(b, dict) and b.get("name") == bot_name), None)
        places = _places(bot)
        if not places:
            return extra_instruction
        place, how = current_place(places, payload, str(bot_name or ""))
        if not place:
            return extra_instruction
        print(f"[PLACE] 지금 장소 '{place['name']}' ({how}) 배경 태그를 삽화 지침에 붙임", flush=True)
        return str(extra_instruction or "") + block(place)
    except Exception as exc:
        print(f"[PLACE] 장소 카드 건너뜀: {exc}", flush=True)
        return extra_instruction
