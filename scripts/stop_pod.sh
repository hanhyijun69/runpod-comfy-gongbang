#!/usr/bin/env bash
# 이 Pod 를 스스로 삭제(terminate)한다. 모든 데이터는 네트워크 볼륨(/workspace)에 남는다.
# 런팟이 Pod 안에 넣어 주는 RUNPOD_API_KEY(Pod 전용 키)와 RUNPOD_POD_ID 를 사용한다.
reason="${1:-알 수 없음}"
if [ -z "${RUNPOD_POD_ID:-}" ] || [ -z "${RUNPOD_API_KEY:-}" ]; then
    echo "[stop_pod] 런팟 밖이거나 API 키가 없어 Pod 를 끄지 못합니다 (사유: $reason). 런팟 화면에서 직접 끄세요."
    exit 1
fi
echo "[stop_pod] $(date '+%F %T') Pod 종료 요청 — 사유: $reason"
api="https://api.runpod.io/v2/pods/$RUNPOD_POD_ID"
code=$(curl -s -o /tmp/stop_pod.out -w '%{http_code}' -X DELETE -H "Authorization: Bearer $RUNPOD_API_KEY" "$api")
if [ "$code" = "204" ] || [ "$code" = "200" ]; then
    echo "[stop_pod] 삭제 요청 완료 (HTTP $code)"; exit 0
fi
echo "[stop_pod] 삭제 실패 (HTTP $code: $(head -c 300 /tmp/stop_pod.out)) — 정지(stop)로 다시 시도"
code=$(curl -s -o /tmp/stop_pod.out -w '%{http_code}' -X POST -H "Authorization: Bearer $RUNPOD_API_KEY" \
    -H 'Content-Type: application/json' -d '{"action":"stop"}' "$api/action")
echo "[stop_pod] 정지 요청 결과: HTTP $code $(head -c 300 /tmp/stop_pod.out)"
[ "$code" = "200" ]
