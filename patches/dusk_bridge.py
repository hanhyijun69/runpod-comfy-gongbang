"""Dusk Studio 일괄 생성 통로 (런팟 Comfy공방용, 이 저장소에서 새로 작성).

Dusk Studio(Pyser08/Dusk-Studio)는 자기 개조판 공방(Dusk Comfy)에 아래 HTTP 약속으로 그림을 맡긴다.
런팟에서 돌리는 원본 Comfy공방에는 이 약속이 없어서, 같은 모양의 통로를 원본 에셋 생성 경로 위에 얹는다.
(코드는 가져오지 않고 주고받는 모양만 맞췄다.)

  GET  /api/dusk/health
  POST /api/dusk/batch               {character, appearance?, items:[{key, outfit, scene, prompt, outfit_tags?,
                                      negative?, seed?, w?, h?, ...}], options?, reference?, meta?}
                                     reference = {b64, ext, strength?} : 이 그림을 보고 같은 얼굴·차림으로 그린다
                                     또는 예전 모양 {character, appearance, outfits:[{name,tags}], scenes:[{name,prompt,size?,seed?}], seed?}
  GET  /api/dusk/batch/{id}          진행 상태(current = 지금 그리는 항목)
  POST /api/dusk/batch/{id}/cancel
  POST /api/dusk/batch/{id}/retry    {keys?} 없으면 실패한 것만 다시
  GET  /api/dusk/batches
  GET  /api/dusk/style               기본 그림체와 그림체 목록
  POST /api/dusk/style               {style_preset: 이름 또는 id} 기본 그림체로 저장 ('' 이면 해제)
  (그림 맡길 때 options.style_preset 으로 한 번만 다른 그림체를 쓸 수도 있다)
  그림체에 LoRA 를 붙이려면 data/dusk/style_loras.json 에 {"그림체 이름": [{"lora_path", "str", "trigger"}]}
그림은 원래 경로 /api/asset_mode/characters/{c}/outfits/{o}/expressions/{e}/images/{file} 로 받는다.
(런팟 8080 에서는 설정 서버 통로 /api/asset/asset_mode/... 로 받는다.)

붙는 곳
  - 작업 서버(internal_lora_runtime.py → server.app): register(server)
  - 설정 서버(127.0.0.1:28201): register_settings(app, runtime) — /api/dusk/* 를 작업 서버로 넘긴다
  - modes/asset_mode.py: apply_overrides(...) — 네거티브 덧붙이기·시드 고정
작업 목록은 data/dusk/batches.json 에 남겨 서버가 다시 켜져도 이어 그린다.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import re
import time
import traceback
import uuid
from pathlib import Path
from typing import Any

from aiohttp import web

VERSION = "gongbang-dusk-1"
SIZES = {"portrait": (832, 1216), "landscape": (1216, 832), "square": (1024, 1024)}
KEEP_FINISHED = 30

_jobs: dict[str, dict[str, Any]] = {}
_queue: "asyncio.Queue[str] | None" = None
_runner: "asyncio.Task | None" = None
_file: Path | None = None


# ---------------------------------------------------------------- 작은 도우미
def _tags(text: Any) -> list[str]:
    return [t.strip() for t in str(text or "").replace("\n", ",").split(",") if t.strip()]


def _name(value: Any, fallback: str) -> str:
    text = " ".join(str(value or "").replace("/", " ").replace("\\", " ").split()).strip(" .")
    return text[:80] or fallback


def _wh(w: Any, h: Any, named: str = "") -> tuple[int, int]:
    try:
        w, h = int(w), int(h)
        if 64 <= w <= 4096 and 64 <= h <= 4096:
            return w, h
    except (TypeError, ValueError):
        pass
    return SIZES.get(named or "portrait", SIZES["portrait"])


def _seed(value: Any) -> int | None:
    try:
        return int(value) if value not in (None, "") else None
    except (TypeError, ValueError):
        return None


def apply_overrides(positive: str, negative: str, selections: dict | None) -> tuple[str, str]:
    """요청에 dusk_negative 가 있으면 네거티브 앞에 붙이고, dusk_seed 가 있으면 [SEED] 값을 바꾼다."""
    sel = selections or {}
    extra = str(sel.get("dusk_negative") or "").strip().strip(",").strip()
    if extra:
        negative = f"{extra}, {negative}" if str(negative or "").strip() else extra
    seed = _seed(sel.get("dusk_seed"))
    if seed is not None and seed >= 0 and "[SEED]" in str(positive):
        positive = re.sub(r"\[SEED\]\n-?\d+", f"[SEED]\n{seed % (2 ** 32)}", positive, count=1)
    return positive, negative


def _store_reference(ref: Any) -> dict:
    """요청에 실려 온 참조 그림을 data/dusk/refs 에 두고, 에셋 생성이 읽는 참조 옵션으로 바꾼다."""
    if _file is None or not ref:
        return {}
    if isinstance(ref, str):
        ref = {"b64": ref}
    if not isinstance(ref, dict):
        return {}
    raw = str(ref.get("b64") or "")
    ext = str(ref.get("ext") or "").lower().lstrip(".")
    m = re.match(r"data:image/([a-z0-9+]+);base64,", raw)
    if m:
        ext, raw = ext or m.group(1), raw[m.end():]
    ext = {"jpeg": "jpg"}.get(ext, ext)
    if ext not in ("png", "jpg", "webp"):
        ext = "png"
    try:
        data = base64.b64decode(raw, validate=False)
    except Exception:
        return {}
    if not 100 < len(data) <= 8 * 1024 * 1024:
        return {}
    folder = _file.parent / "refs"
    folder.mkdir(parents=True, exist_ok=True)
    now = time.time()
    for old in folder.iterdir():  # 두 주 넘게 안 쓴 참조 그림은 치운다
        try:
            if old.is_file() and now - old.stat().st_mtime > 14 * 86400:
                old.unlink()
        except OSError:
            pass
    path = folder / f"{hashlib.sha1(data).hexdigest()[:20]}.{ext}"
    if path.exists():
        os.utime(path, None)
    else:
        path.write_bytes(data)
    try:
        strength = max(-3.0, min(3.0, float(ref.get("strength") or 0.0)))
    except (TypeError, ValueError):
        strength = 0.0
    return {"snapref_enabled": True, "snapref_images": [{"local_path": str(path)}],
            "snapref_strength": strength, "snapref_mode": "char"}


def _view(job: dict) -> dict:
    out = {k: v for k, v in job.items() if not k.startswith("_")}
    now = next((i for i in job.get("items", []) if i.get("state") == "running"), None)
    out["current"] = {k: now[k] for k in ("key", "outfit", "scene") if k in now} if now else None
    return out


def _items(body: dict) -> list[dict]:
    raw = body.get("items")
    if not raw:  # 예전 모양: 복장 × 씬
        raw = []
        for o in body.get("outfits") or [{"name": "", "tags": ""}]:
            for s in body.get("scenes") or []:
                w, h = _wh(None, None, s.get("size") or "")
                raw.append({"key": f"{_name(o.get('name'), 'default')}|{_name(s.get('name'), '')}",
                            "outfit": o.get("name"), "scene": s.get("name"), "prompt": s.get("prompt") or "",
                            "outfit_tags": o.get("tags") or "", "w": w, "h": h, "negative": s.get("negative") or "",
                            "seed": s.get("seed") if s.get("seed") not in (None, "") else body.get("seed")})
    items = []
    for n, x in enumerate(raw):
        if not isinstance(x, dict) or not _name(x.get("scene"), ""):
            continue
        item = {k: v for k, v in x.items() if isinstance(k, str) and not k.startswith("_")}
        w, h = _wh(x.get("w"), x.get("h"), x.get("size") or "")
        item.update(key=str(x.get("key") or n), outfit=_name(x.get("outfit"), "default"), scene=_name(x.get("scene"), ""),
                    prompt=str(x.get("prompt") or ""), outfit_tags=str(x.get("outfit_tags") or ""),
                    negative=str(x.get("negative") or ""), seed=_seed(x.get("seed")), w=w, h=h, state="wait")
        items.append(item)
    return items


def _save() -> None:
    if _file is None:
        return
    try:
        done = sorted((j for j in _jobs.values() if j["state"] not in ("queued", "running")), key=lambda j: j.get("updated", 0))
        for j in done[:-KEEP_FINISHED]:
            _jobs.pop(j["id"], None)
        _file.parent.mkdir(parents=True, exist_ok=True)
        tmp = _file.with_suffix(".tmp")
        tmp.write_text(json.dumps(list(_jobs.values()), ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, _file)
    except Exception:
        traceback.print_exc()


def _load() -> list[str]:
    if _file is None or not _file.is_file():
        return []
    try:
        data = json.loads(_file.read_text(encoding="utf-8"))
    except Exception:
        traceback.print_exc()
        return []
    pending = []
    for job in data if isinstance(data, list) else []:
        if not isinstance(job, dict) or not job.get("id"):
            continue
        for i in job.get("items", []):
            if i.get("state") == "running":
                i["state"] = "wait"
        if job.get("state") in ("queued", "running"):
            job["state"] = "queued"
            pending.append(job["id"])
        _jobs[job["id"]] = job
    return pending


class _Body:
    """원본 에셋 생성 핸들러(handle_api_asset_mode_generate)에 요청 대신 넘기는 것."""

    def __init__(self, body: dict):
        self._body = body

    async def json(self) -> dict:
        return self._body


# ---------------------------------------------------------------- 작업 서버 쪽
def register(server) -> None:
    global _file
    from app_paths import data_root
    _file = Path(data_root()) / "dusk" / "batches.json"
    pending = _load()
    app: web.Application = server.app

    def set_preset(category: str, name: str, tags: list[str]) -> None:
        am = server.asset_mode
        store = am.get_local_tags()
        am._tags = store
        store.setdefault(category, {})[name] = list(tags)
        am.save_tags()

    async def generate_once(body: dict) -> dict:
        response = await server.handle_api_asset_mode_generate(_Body(body))
        try:
            return json.loads(response.body)
        except Exception:
            return {"success": False, "error": f"생성 응답을 읽지 못함 ({response.status})"}

    # 공방 에셋 설정이 설치하지 않은 워크플로우(예: 기본값 ILXL)를 가리키면 생성이 바로 실패한다.
    # 요청에 워크플로우 종류가 없을 때만, 설치된 다른 에셋 워크플로우로 바꿔 다시 시도하고 기억해 둔다.
    working_type: dict[str, str] = {}

    def _workflow_missing(r: dict) -> bool:
        err = str((r or {}).get("error") or "")
        return "워크플로우 준비 실패" in err or "워크플로우 소스 경로가 비어" in err

    async def generate(body: dict) -> dict:
        # 공방 '에셋 설정'의 모델 프리셋(터보 모델·스텝 등)을 이 통로로 그리는 그림에도 적용한다.
        # (공방 화면에서 만든 일감은 프리셋을 쓰는데, 이 통로는 예전 핸들러라 워크플로우 기본값(26스텝)으로 그려졌다)
        if not body.get("no_model_preset") and "_gongbang_model_preset" not in body:
            try:
                from asset_model_presets import AssetModelPresets
                snap = AssetModelPresets(server.CONFIG_FILE).snapshot(server.app_config)
                kind = str(((snap or {}).get("config") or {}).get("asset_workflow_type") or "")
                if kind and kind in ((snap.get("workflows") or {})):
                    body = {**body, "_gongbang_model_preset": snap,
                            "asset_workflow_type": body.get("asset_workflow_type") or kind}
                    # 프리셋의 공통 LoRA(Turbo 등)는 공방 화면이 일감을 만들 때 합쳐 주는데 이 통로엔 그 단계가 없어서 직접 합친다.
                    common = [dict(i) for i in (((snap["workflows"][kind].get("fields") or {}).get("STYLE_LORA_DATA") or {}).get("list") or [])
                              if isinstance(i, dict) and i.get("lora_path") and i.get("enabled", True) is not False]
                    if common:
                        try:
                            mine = json.loads(body.get("lora_data") or "{}").get("list") or []
                        except Exception:
                            mine = []
                        have = {str(i.get("lora_path")) for i in mine if isinstance(i, dict)}
                        merged = common + [i for i in mine if isinstance(i, dict)]
                        merged = [i for n, i in enumerate(merged) if str(i.get("lora_path")) not in {str(j.get("lora_path")) for j in merged[:n]}]
                        body["lora_activate"] = True
                        body["lora_data"] = json.dumps({"list": merged}, ensure_ascii=False)
            except Exception:
                traceback.print_exc()
        if body.get("asset_workflow_type"):
            return await generate_once(body)
        if working_type.get("type"):
            return await generate_once({**body, "asset_workflow_type": working_type["type"]})
        r = await generate_once(body)
        if not _workflow_missing(r):
            return r
        for kind in ("anima_only", "anima_ilxl", "moss", "ilxl"):
            retry = await generate_once({**body, "asset_workflow_type": kind})
            if not _workflow_missing(retry):
                if retry.get("success", True) and not retry.get("error"):
                    working_type["type"] = kind
                    print(f"[DUSK] 에셋 워크플로우를 설치된 '{kind}' 로 바꿔서 그립니다 (공방 에셋 설정의 워크플로우가 설치돼 있지 않음)")
                return retry
        return r

    # ---- 그림체(공방 에셋 '그림체 설정' 프리셋) ----
    # 공방 화면은 고른 그림체를 브라우저에만 기억하고 서버의 예전 생성 경로는 그걸 모른다.
    # 그래서 통로가 그림체 이름(요청의 options.style_preset, 없으면 data/dusk/style.json 기본값)을 받아
    # 프리셋의 이름 붙은 태그 프리셋은 생성 본문에, 직접 넣은 태그는 프롬프트·네거티브에 얹는다.
    style_file = Path(data_root()) / "dusk" / "style.json"

    def style_catalog() -> list[dict]:
        try:
            from asset_style_presets import AssetStylePresets
            return list(AssetStylePresets(server.CONFIG_FILE).catalog().get("presets") or [])
        except Exception:
            traceback.print_exc()
            return []

    def default_style() -> str:
        try:
            return str(json.loads(style_file.read_text(encoding="utf-8")).get("style_preset") or "")
        except Exception:
            return ""

    def find_style(name: str) -> dict | None:
        name = str(name or "").strip()
        if not name:
            return None
        presets = style_catalog()
        return (next((p for p in presets if p.get("id") == name), None)
                or next((p for p in presets if str(p.get("name", "")).casefold() == name.casefold()), None))

    def style_values(preset: dict) -> dict:
        settings = preset.get("settings") or {}
        return {**(settings.get("defaults") or {}), **(settings.get("values") or {})}

    style_lora_file = Path(data_root()) / "dusk" / "style_loras.json"

    def style_loras(preset: dict) -> list[dict]:
        try:
            table = json.loads(style_lora_file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return []
        except Exception:
            traceback.print_exc()
            return []
        raw = table.get(preset.get("id")) or table.get(preset.get("name")) or []
        out = []
        for x in raw if isinstance(raw, list) else []:
            if isinstance(x, dict) and isinstance(x.get("lora_path"), str) and x["lora_path"]:
                out.append({"lora_path": x["lora_path"], "str": float(x.get("str", 1.0)),
                            "BASE": str(x.get("BASE") or "anima"), "trigger": str(x.get("trigger") or "")})
        return out

    def apply_style(body: dict, item: dict, style_name: str) -> tuple[list[str], list[str]]:
        """그림체를 생성 본문에 얹고, 프롬프트에 더할 태그·네거티브에 더할 태그를 돌려준다."""
        preset = find_style(style_name)
        if not preset:
            if style_name:
                print(f"[DUSK] 그림체 '{style_name}' 를 찾지 못해 공방 기본값으로 그립니다", flush=True)
            return [], []
        values = style_values(preset)
        # 그림체 프리셋에는 LoRA 를 담을 수 없어서(공방 검사), data/dusk/style_loras.json 에
        # {"그림체 이름 또는 id": [{"lora_path", "str", "trigger"?}]} 로 따로 적어 두면 같이 건다.
        loras = style_loras(preset)
        if loras and "lora_activate" not in body and "lora_data" not in body:
            body["lora_activate"] = True
            body["lora_data"] = json.dumps({"list": loras}, ensure_ascii=False)
        for key in ("artist_preset", "anima_artist_preset", "quality_preset", "anima_quality_preset",
                    "negative_preset", "anima_negative_preset", "background_preset", "asset_workflow_type"):
            if isinstance(values.get(key), str) and values[key] and key not in body:
                body[key] = values[key]
        plus: list[str] = []
        minus: list[str] = []
        for key in ("raw_anima_artist_tags", "raw_artist_tags", "raw_anima_quality_tags", "raw_quality_tags", "raw_background_tags"):
            plus += [t for t in values.get(key) or [] if isinstance(t, str) and t.strip()]
        for key in ("raw_anima_negative_tags", "raw_negative_tags"):
            minus += [t for t in values.get(key) or [] if isinstance(t, str) and t.strip()]
        dedup = lambda xs: list(dict.fromkeys(x.strip() for x in xs))
        return dedup(plus), dedup(minus)

    async def draw(job: dict, item: dict) -> None:
        char = job["character"]
        body = {**job.get("_options", {}), "character": char,
                "appearance": f"Dusk · {char}" if job.get("_appearance") else "",
                "outfit": item["outfit"], "expression": item["scene"], "img_w": item["w"], "img_h": item["h"]}
        style_name = str(body.pop("style_preset", "") or default_style())
        plus, minus = apply_style(body, item, style_name)
        set_preset("outfits", item["outfit"], _tags(item.get("outfit_tags")))
        set_preset("expressions", item["scene"], _tags(item.get("prompt")) + [t for t in plus if t not in _tags(item.get("prompt"))])
        negative = ", ".join(x for x in [item.get("negative") or "", ", ".join(minus)] if x)
        if negative:
            body["dusk_negative"] = negative
        if item.get("seed") is not None:
            body["dusk_seed"] = item["seed"]
        item["started"] = time.time()
        r = await generate(body)
        item["ended"] = time.time()
        if isinstance(r, dict) and r.get("success", True) and not r.get("error"):
            item.update(state="done", file=r.get("filename") or r.get("file") or "", error="",
                        result={k: r[k] for k in ("filename", "path", "url") if k in r})
        else:
            item.update(state="error", error=str((r or {}).get("error") or "생성 실패"))

    async def run_forever() -> None:
        assert _queue is not None
        while True:
            jid = await _queue.get()
            job = _jobs.get(jid)
            if not job or job["state"] not in ("queued", "running"):
                continue
            job["state"] = "running"
            char = job["character"]
            try:
                if job.get("_appearance"):
                    set_preset("appearances", f"Dusk · {char}", job["_appearance"])
                try:
                    if char not in server.asset_mode.get_tags().get("characters", {}):
                        server.asset_mode.add_character(char)
                except Exception:
                    traceback.print_exc()
                while job["state"] != "cancelled":
                    item = next((i for i in job["items"] if i["state"] == "wait"), None)
                    if item is None:
                        break
                    item["state"] = "running"
                    _save()
                    try:
                        await draw(job, item)
                    except Exception as exc:
                        traceback.print_exc()
                        item.update(state="error", error=f"{type(exc).__name__}: {exc}")
                    job["done"] = sum(1 for i in job["items"] if i["state"] in ("done", "error"))
                    job["updated"] = time.time()
                    _save()
                if job["state"] != "cancelled":
                    job["state"] = "finished"
            except Exception as exc:
                traceback.print_exc()
                job.update(state="error", error=f"{type(exc).__name__}: {exc}")
            job["updated"] = time.time()
            _save()

    async def enqueue(jid: str) -> None:
        global _queue, _runner
        if _queue is None:
            _queue = asyncio.Queue()
        if _runner is None or _runner.done():
            _runner = asyncio.get_running_loop().create_task(run_forever())
        await _queue.put(jid)

    async def on_startup(_app) -> None:
        for jid in pending:
            await enqueue(jid)

    async def health(_r):
        return web.json_response({"ok": True, "version": VERSION, "reference": True, "scene": True})

    async def create(r):
        try:
            body = await r.json()
            char = _name(body.get("character"), "")
            if not char:
                return web.json_response({"success": False, "error": "인물 이름이 없어요"}, status=400)
            items = _items(body)
            if not items:
                return web.json_response({"success": False, "error": "씬이 없어요"}, status=400)
            jid = uuid.uuid4().hex[:12]
            now = time.time()
            _jobs[jid] = {"id": jid, "character": char, "state": "queued", "done": 0, "total": len(items),
                          "items": items, "created": now, "updated": now, "meta": body.get("meta") or {},
                          "_appearance": _tags(body.get("appearance")) if not body.get("items") else [],
                          "_options": {**_store_reference(body.get("reference")), **dict(body.get("options") or {})}}
            _save()
            await enqueue(jid)
            return web.json_response({"success": True, "id": jid, "total": len(items)})
        except Exception as exc:
            traceback.print_exc()
            return web.json_response({"success": False, "error": f"{type(exc).__name__}: {exc}"}, status=500)

    def find(r):
        return _jobs.get(r.match_info["jid"])

    async def status(r):
        job = find(r)
        return web.json_response(_view(job)) if job else web.json_response({"success": False, "error": "없는 작업"}, status=404)

    async def cancel(r):
        job = find(r)
        if not job:
            return web.json_response({"success": False, "error": "없는 작업"}, status=404)
        if job["state"] in ("queued", "running"):
            job.update(state="cancelled", updated=time.time())
            _save()
        return web.json_response({"success": True})

    async def retry(r):
        job = find(r)
        if not job:
            return web.json_response({"success": False, "error": "없는 작업"}, status=404)
        try:
            body = await r.json() if r.can_read_body else {}
        except Exception:
            body = {}
        keys = set(map(str, (body or {}).get("keys") or []))
        count = 0
        for i in job["items"]:
            if i["state"] != "running" and ((keys and i["key"] in keys) or (not keys and i["state"] == "error")):
                i.update(state="wait", error="", file="")
                count += 1
        if count:
            job["done"] = sum(1 for i in job["items"] if i["state"] in ("done", "error"))
            was_running = job["state"] == "running"
            job.update(state="running" if was_running else "queued", updated=time.time())
            _save()
            if not was_running:
                await enqueue(job["id"])
        return web.json_response({"success": True, "count": count})

    async def style(r):
        if r.method == "POST":
            try:
                body = await r.json()
            except Exception:
                body = {}
            name = str((body or {}).get("style_preset") or "").strip()
            if name and not find_style(name):
                return web.json_response({"success": False, "error": f"그림체 '{name}' 가 없어요"}, status=404)
            style_file.parent.mkdir(parents=True, exist_ok=True)
            style_file.write_text(json.dumps({"style_preset": name}, ensure_ascii=False), encoding="utf-8")
        return web.json_response({"success": True, "style_preset": default_style(),
                                  "styles": [{"id": p.get("id"), "name": p.get("name"), "scope": p.get("scope")} for p in style_catalog()]})

    async def listing(_r):
        return web.json_response([{k: v for k, v in _view(j).items() if k != "items"} for j in _jobs.values()])

    # ---- 여러 인물 장면 (공방 삽화 파이프라인) ----
    # 에셋 생성은 한 사람만 그린다. 두세 사람이 한 장면에 나오면 공방 '삽화'의
    # 영역 나누기(인물마다 다른 프롬프트) + 인물별 대표 이미지 참조 + 얼굴 보정을 써야
    # 얼굴·옷이 섞이지 않는다. 그 파이프라인은 리스 채팅이 /prompt 로 들어올 때만 돌아서,
    # 같은 모양의 요청을 안에서 만들어 큐에 넣는다. 인물은 공방 '봇'(영문 이름)에
    # 등록돼 있어야 하고(대표 이미지 = data/bot/<봇>/<인물>/), 봇은 요청마다 고른다.
    scene_dir = Path(data_root()) / "dusk" / "scenes"
    scene_ids: dict[str, dict] = {}

    def _clean(text: Any) -> str:
        return " ".join(str(text or "").replace("|", ",").split())[:4000]

    async def scene_create(r):
        try:
            body = await r.json()
            bot = str(body.get("bot") or "").strip()
            if not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", bot):
                return web.json_response({"success": False, "error": "봇 이름(영문)이 필요해요"}, status=400)
            people = [c for c in (body.get("characters") or []) if isinstance(c, dict)]
            if not 1 <= len(people) <= 3:
                return web.json_response({"success": False, "error": "인물은 1~3명이어야 해요"}, status=400)
            names, regions, chars = [], [], []
            for i, c in enumerate(people):
                name = str(c.get("name") or "").strip()
                if not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", name):
                    return web.json_response({"success": False, "error": f"인물 이름(영문)이 이상해요: {name!r}"}, status=400)
                prompt = _clean(c.get("prompt"))
                ref = c.get("ref") if c.get("ref") in ("body", "face") else "face"
                n = len(people)
                box = {k: float(c[k]) for k in ("x", "y", "width", "height") if isinstance(c.get(k), (int, float))}
                if len(box) != 4:
                    box = {"x": i / n, "y": 0.0, "width": 1.0 / n, "height": 1.0}
                names.append(name)
                chars.append({"name": name, "positive": prompt, "ref": ref})
                region = {"name": name, "character_prompt": prompt, "ref": ref, **box}
                if c.get("negative"):
                    region["negative"] = _clean(c.get("negative"))
                regions.append(region)
            setup = _clean(body.get("scene"))
            composition = _clean(body.get("composition"))
            supplement = _clean(body.get("supplement"))
            negative = _clean(body.get("negative"))
            # style_preset: 공방 그림체(이름 또는 id)의 태그·부정 태그·style_loras.json LoRA 를 장면에 얹는다.
            # 그 그림체에 LoRA 가 적혀 있으면 프리셋의 그림체 LoRA 는 빼고(Turbo 만 남김) 그 LoRA 로 바꾼다.
            style_name = str(body.get("style_preset") or "").strip()
            style_extra: list[dict] = []
            if style_name:
                preset_s = find_style(style_name)
                if preset_s:
                    plus, minus = apply_style({}, {}, style_name)
                    if plus:
                        setup = _clean(", ".join([", ".join(plus), setup] if setup else plus))
                    if minus:
                        negative = _clean(", ".join([negative, ", ".join(minus)] if negative else minus))
                    style_extra = style_loras(preset_s)
                    if style_extra and not body.get("style_lora_mode"):
                        body["style_lora_mode"] = "replace"
                else:
                    print(f"[DUSK] 장면 그림체 '{style_name}' 를 찾지 못했어요", flush=True)
            positive = (f"[NAME]\n{', '.join(names)}\n[SETUP]\n{setup}\n"
                        f"[CHAR]\n{' | '.join(c['positive'] for c in chars)}\n[SUPPLEMENT]\n{supplement}")
            prompt_data = {
                "1": {"class_type": "CLIPTextEncode", "inputs": {"text": positive}, "_meta": {"title": "긍정프롬프트"}},
                "2": {"class_type": "CLIPTextEncode", "inputs": {"text": negative}, "_meta": {"title": "부정프롬프트"}},
                "3": {"class_type": "SaveImage", "inputs": {"filename_prefix": "dusk_scene"}, "_meta": {"title": "Save Image"}},
            }
            layout = {"regions": regions, "background_prompt": setup, "composition_prompt": composition}
            multi = {"enable": True, "char_num": len(chars), "characters": chars, "character_order": names,
                     "background_prompt": setup, "composition_prompt": composition, "layout": layout,
                     "mask_location": "region_mask", "single_char_mask_skip_enabled": False,
                     "single_char_mask_skip_area_percent": 0}
            pid = uuid.uuid4().hex
            raw_body = {"prompt": prompt_data, "client_id": "dusk", "extra_data": {}, "illustration_multi_char": multi}
            config = json.loads(json.dumps(server.app_config))
            config["bot_selected"] = bot
            snapshot = server._capture_illustration_runtime_snapshot(config, workshop="illustration")
            # 그림체 LoRA 는 인물별로 걸면 다중 인물 샘플러가 거부한다(Spatial LoRA). 장면 전체 공통
            # LoRA(모델 프리셋의 STYLE_LORA_DATA)로 이 요청에만 얹는다. 공방 설정은 바꾸지 않는다.
            scene_loras = [
                {"lora_path": str(x["lora_path"]), "str": float(x.get("str", x.get("strength", 0.5))),
                 "BASE": str(x.get("BASE") or "anima"), "trigger": str(x.get("trigger") or "")}
                for x in (body.get("style_loras") or [])
                if isinstance(x, dict) and isinstance(x.get("lora_path"), str)
                and re.fullmatch(r"[A-Za-z0-9_.\- /]{1,200}\.safetensors", x["lora_path"])]
            have_l = {l["lora_path"] for l in scene_loras}
            scene_loras += [l for l in style_extra if l["lora_path"] not in have_l]
            # style_lora_mode "replace": 프리셋의 그림체 LoRA(애니 스크린샷풍 등)를 빼고 속도용 Turbo 만 남긴 뒤 얹는다.
            replace = str(body.get("style_lora_mode") or "add") == "replace"
            if scene_loras:
                preset = snapshot["illustration_model_preset"] = json.loads(
                    json.dumps(snapshot.get("illustration_model_preset") or {}))
                for entry in (preset.get("workflows") or {}).values():
                    fields = entry.setdefault("fields", {}) if isinstance(entry, dict) else None
                    if fields is None:
                        continue
                    data = fields.get("STYLE_LORA_DATA")
                    if not isinstance(data, dict):
                        data = fields["STYLE_LORA_DATA"] = {"list": []}
                    if replace:
                        data["list"] = [i for i in data.get("list") or []
                                        if isinstance(i, dict) and "turbo" in str(i.get("lora_path", "")).lower()]
                    have = {str(i.get("lora_path")) for i in data.setdefault("list", []) if isinstance(i, dict)}
                    data["list"] += [l for l in scene_loras if l["lora_path"] not in have]
            server.register_and_enqueue_illustration(
                prompt_id=pid, prompt_data=prompt_data, raw_body=raw_body,
                label=f"Dusk 장면: {', '.join(names)}", client_id="dusk", save_node_id="3",
                illustration_flow_auto_open=False)
            # 큐 작업은 다음 틱에 시작하므로 여기서 넣으면 고른 봇으로 그린다
            server.prompts[pid]["_illustration_runtime_snapshot"] = snapshot
            scene_ids[pid] = {"created": time.time(), "bot": bot, "names": names}
            print(f"[DUSK] 장면 접수 {pid[:8]}: bot={bot}, 인물={names}", flush=True)
            return web.json_response({"success": True, "id": pid})
        except Exception as exc:
            traceback.print_exc()
            return web.json_response({"success": False, "error": f"{type(exc).__name__}: {exc}"}, status=500)

    async def scene_status(r):
        pid = r.match_info["pid"]
        if pid not in scene_ids:
            return web.json_response({"success": False, "error": "없는 장면"}, status=404)
        entry = server.prompts.get(pid) or {}
        out = {"success": True, "id": pid, "state": entry.get("status") or "gone",
               "error": str(entry.get("error") or "")}
        data = entry.get("image_bytes")
        if out["state"] == "completed":
            if data:
                scene_dir.mkdir(parents=True, exist_ok=True)
                f = scene_dir / f"{pid}.png"
                if not f.exists():
                    f.write_bytes(data)
                out["file"] = str(f)
                out["bytes"] = len(data)
            else:
                out["state"] = "error"
                out["error"] = out["error"] or "그림이 나오지 않았어요 (공방 로그 확인)"
        return web.json_response(out)

    async def scene_image(r):
        pid = r.match_info["pid"]
        f = scene_dir / f"{pid}.png"
        if pid not in scene_ids or not f.exists():
            return web.json_response({"success": False, "error": "아직 그림이 없어요"}, status=404)
        return web.Response(body=f.read_bytes(), content_type="image/png")

    # ---- 장면용 봇·인물 등록 (앱이 대표 그림을 올려 두면 장면에서 그 얼굴을 참고) ----
    bot_file = Path(data_root()) / "asset_data" / "bot.json"
    bot_dir = Path(data_root()) / "bot"
    name_ok = re.compile(r"[A-Za-z0-9_.-]{1,64}")

    def read_bots() -> dict:
        try:
            return json.loads(bot_file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {"bots": []}

    def write_bots(data: dict) -> None:
        tmp = bot_file.with_suffix(".json.dusk-tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, bot_file)

    async def scene_bots(_r):
        data = read_bots()
        return web.json_response({"success": True, "bots": [
            {"name": b.get("name"), "characters": [
                {"name": c.get("name"), "rep_images": list(c.get("rep_images") or [])}
                for c in b.get("characters") or []]}
            for b in data.get("bots") or []]})

    def _tagl(value: Any) -> list[str]:
        if isinstance(value, list):
            return [str(t).strip() for t in value if str(t).strip()]
        return _tags(value)

    async def scene_character(r):
        try:
            body = await r.json()
            bot_name = str(body.get("bot") or "").strip()
            name = str(body.get("name") or "").strip()
            if not name_ok.fullmatch(bot_name) or not name_ok.fullmatch(name):
                return web.json_response({"success": False, "error": "봇·인물 이름은 영문/숫자/_.- 만 돼요"}, status=400)
            tags = _tagl(body.get("tags"))
            outfit = _tagl(body.get("outfit"))
            gender = next((t for t in tags if re.fullmatch(r"\d?(?:boy|girl|other)s?", t)), "") or str(body.get("gender") or "")
            image = body.get("image") or {}
            raw = b""
            if image.get("b64"):
                raw = base64.b64decode(str(image["b64"]).split(",")[-1])
                if len(raw) > 12 * 1024 * 1024:
                    return web.json_response({"success": False, "error": "그림이 너무 커요"}, status=400)
            data = read_bots()
            bots = data.setdefault("bots", [])
            bot = next((b for b in bots if b.get("name") == bot_name), None)
            if bot is None:
                base = next((b for b in bots if b.get("illust_settings_solo")), {})
                bot = {k: json.loads(json.dumps(v)) for k, v in base.items()
                       if k not in ("name", "characters", "persona_character_name", "npc_lifetime_flows")}
                bot.update(name=bot_name, persona_character_name="", genre="", characters=[])
                bots.append(bot)
            chars = bot.setdefault("characters", [])
            char = next((c for c in chars if c.get("name") == name), None)
            if char is None:
                char = {"name": name}
                chars.append(char)
            reps = list(char.get("rep_images") or [])
            if raw:
                ext = re.sub(r"[^a-z0-9]", "", str(image.get("ext") or "webp").lower())[:5] or "webp"
                folder = bot_dir / bot_name / name
                folder.mkdir(parents=True, exist_ok=True)
                for old in reps:
                    try:
                        (folder / old).unlink()
                    except OSError:
                        pass
                    for cache in folder.glob("cache.*"):
                        cache.unlink(missing_ok=True)
                fname = f"rep-{uuid.uuid4().hex[:8]}.{ext}"
                (folder / fname).write_bytes(raw)
                reps = [fname]
            face = ", ".join(_tagl(body.get("face_tags"))) or ", ".join(t for t in tags if "hair" in t)
            eyes = ", ".join(_tagl(body.get("eye_tags"))) or ", ".join(t for t in tags if "eye" in t)
            negative = ", ".join(_tagl(body.get("negative")))
            card = {"id": "card_1", "label": "기본", "selection_guide": f"Default profile for {name}.",
                    "visual_context": "", "aliases": [name] + [a for a in _tagl(body.get("aliases")) if a != name],
                    "appearance": [{"tag": t} for t in tags], "default_outfit": [{"tag": t} for t in outfit],
                    "outfit_presets": [], "skip_lb_extra_batch_refine": False, "absolute_tags": "",
                    "character_negative": negative, "rep_images": reps, "gender_tag": gender,
                    "eye_tags": eyes, "face_tags": face, "loras": []}
            char.update(gender_tag=gender, visual_cards=[card], rep_images=reps, absolute_tags="",
                        eye_tags=eyes, face_tags=face, character_negative=negative,
                        use_profile_embedding=False, loras=[])
            write_bots(data)
            print(f"[DUSK] 장면 인물 등록: {bot_name}/{name} (그림 {'새로' if raw else '유지'})", flush=True)
            return web.json_response({"success": True, "bot": bot_name, "name": name, "rep_images": reps})
        except Exception as exc:
            traceback.print_exc()
            return web.json_response({"success": False, "error": f"{type(exc).__name__}: {exc}"}, status=500)

    app.router.add_get("/api/dusk/scene/bots", scene_bots)
    app.router.add_post("/api/dusk/scene/character", scene_character)
    app.router.add_post("/api/dusk/scene", scene_create)
    app.router.add_get("/api/dusk/scene/{pid}", scene_status)
    app.router.add_get("/api/dusk/scene/{pid}/image", scene_image)

    app.on_startup.append(on_startup)
    app.router.add_get("/api/dusk/health", health)
    app.router.add_post("/api/dusk/batch", create)
    app.router.add_get("/api/dusk/batches", listing)
    app.router.add_get("/api/dusk/style", style)
    app.router.add_post("/api/dusk/style", style)
    app.router.add_get("/api/dusk/batch/{jid}", status)
    app.router.add_post("/api/dusk/batch/{jid}/cancel", cancel)
    app.router.add_post("/api/dusk/batch/{jid}/retry", retry)
    print(f"[DUSK] Dusk Studio 일괄 생성 통로 켬 ({VERSION}, 이어 그릴 작업 {len(pending)}개)", flush=True)


# ---------------------------------------------------------------- 설정 서버(28201) 쪽
def allowed(path: str, method: str) -> bool:
    if method in ("GET", "HEAD"):
        return (path in ("/api/dusk/health", "/api/dusk/batches", "/api/dusk/style")
                or bool(re.fullmatch(r"/api/dusk/batch/[0-9a-f]{1,32}", path))
                or path == "/api/dusk/scene/bots"
                or bool(re.fullmatch(r"/api/dusk/scene/[0-9a-f]{32}(?:/image)?", path)))
    return method == "POST" and (path in ("/api/dusk/batch", "/api/dusk/style", "/api/dusk/scene", "/api/dusk/scene/character") or bool(re.fullmatch(r"/api/dusk/batch/[0-9a-f]{1,32}/(?:cancel|retry)", path)))


def register_settings(app: web.Application, runtime) -> None:
    async def forward(request):
        return await runtime.request(request, asset=True)

    app.router.add_get("/api/{path:dusk/.+}", forward)
    app.router.add_post("/api/{path:dusk/.+}", forward)
