# 삽화 정제 A/B 시험: jobs.json 을 공방(127.0.0.1:28201)에 하나씩 맡기고 /tmp/rf/img/<id>.png 로 저장해요
import json, time, base64, urllib.request, urllib.parse, os, sys
B = 'http://127.0.0.1:28201'
ROOT = '/workspace/gongbang/data/bot/'
def req(path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(B + path, data=data, headers={'Content-Type': 'application/json'} if data else {})
    with urllib.request.urlopen(r, timeout=60) as f:
        raw = f.read()
    try: return json.loads(raw)
    except Exception: return raw
jobs = json.load(open(sys.argv[1]))
only = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
os.makedirs('/tmp/rf/img', exist_ok=True)
log = open('/tmp/rf/times.txt', 'a')
for j in jobs:
    if only and j['id'] not in only: continue
    out = f"/tmp/rf/img/{j['id']}.png"
    if os.path.exists(out): continue
    t0 = time.time()
    try:
        if j['kind'] == 'multi':
            for rg in j.get('register', []): req('/api/dusk/scene/character', rg)
            pid = req('/api/dusk/scene', j['body'])['id']
            while True:
                time.sleep(1); st = req('/api/dusk/scene/' + pid)
                if st.get('state') == 'completed': break
                if st.get('state') in ('error', 'gone', 'failed', 'cancelled'): raise Exception(str(st)[:300])
                if time.time() - t0 > 300: raise Exception('timeout')
            img = req('/api/dusk/scene/' + pid + '/image')
        else:
            body = j['body']
            if j.get('ref'):
                body['reference'] = {'b64': base64.b64encode(open(ROOT + j['ref']['file'], 'rb').read()).decode(), 'ext': 'webp', 'strength': j['ref']['strength']}
            r = req('/api/dusk/batch', body); jid = r.get('id') or r['job']['id']
            while True:
                time.sleep(1); st = req('/api/dusk/batch/' + jid); it = (st.get('items') or [{}])[0]
                if it.get('state') == 'done': break
                if it.get('state') in ('error', 'failed') or st.get('state') in ('error', 'failed', 'cancelled'): raise Exception(str(st)[:300])
                if time.time() - t0 > 300: raise Exception('timeout')
            f = it.get('file') or (it.get('result') or {}).get('filename')
            seg = lambda x: urllib.parse.quote(str(x), safe='')
            img = req(f"/api/asset/asset_mode/characters/{seg(st.get('character') or body['character'])}/outfits/{seg(it['outfit'])}/expressions/{seg(it['scene'])}/images/{seg(str(f).split('/')[-1])}")
        open(out, 'wb').write(img)
        print(j['id'], 'ok', round(time.time() - t0, 1), file=log, flush=True)
    except Exception as e:
        print(j['id'], 'ERR', round(time.time() - t0, 1), str(e)[:300], file=log, flush=True)
print('ALLDONE', file=log, flush=True)
