#!/usr/bin/env bash
# 일정 시간 동안 아무도 안 쓰면 Pod 를 스스로 끈다 (깜빡하고 켜 둬서 요금이 새는 것 방지).
# '사용 중'으로 보는 경우:
#   - 폰/브라우저에서 화면을 연 지 얼마 안 됨 (중계 서버가 /tmp/gongbang_activity 를 갱신)
#   - GPU 사용률이 10% 이상 (그림 생성, LoRA 학습 등)
#   - SSH 접속이 열려 있음
IDLE_STOP_MINUTES="${IDLE_STOP_MINUTES:-60}"
ACTIVITY_FILE=/tmp/gongbang_activity
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
touch "$ACTIVITY_FILE"
echo "[idle] $(date '+%F %T') 감시 시작: ${IDLE_STOP_MINUTES}분 미사용 시 종료"
while true; do
    sleep 60
    now=$(date +%s)
    gpu=$(nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits 2>/dev/null | sort -n | tail -1)
    if [ -n "$gpu" ] && [ "$gpu" -ge 10 ] 2>/dev/null; then touch "$ACTIVITY_FILE"; fi
    if pgrep -f 'sshd: .*@' >/dev/null 2>&1; then touch "$ACTIVITY_FILE"; fi
    idle=$(( (now - $(stat -c %Y "$ACTIVITY_FILE")) / 60 ))
    if [ "$idle" -ge "$IDLE_STOP_MINUTES" ]; then
        echo "[idle] $(date '+%F %T') ${idle}분 동안 사용 없음 → Pod 종료"
        bash "$HERE/stop_pod.sh" "${idle}분 미사용" && exit 0
        sleep 600   # 실패하면 10분 뒤 다시 시도
    fi
done
