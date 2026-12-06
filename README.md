# runpod-comfy-gongbang

[Comfy공방(lbh848/comfyui_hooking_server)](https://github.com/lbh848/comfyui_hooking_server)을
**런팟(RunPod) 클라우드 GPU**에서 돌리고, **폰 브라우저**로 쓰기 위한 배포 스크립트 모음입니다.

- 원본 코드는 이 저장소에 없습니다. Pod 가 켜질 때마다 원본 저장소에서 최신 버전을 받아 옵니다.
- 모든 설치물(ComfyUI, 모델, 생성한 그림, 봇, 설정)은 **네트워크 볼륨**에 저장됩니다.
  Pod 를 지워도 남고, 다음에 켜면 이어서 씁니다.
- 쓸 때만 켜고 끄는 **종량제**입니다. 깜빡해도 **60분 동안 안 쓰면 스스로 꺼집니다**.

```
폰 브라우저 ──https──▶ 런팟 프록시 ──▶ [로그인 중계 :8080] ──▶ Comfy공방 :28201 ──▶ ComfyUI (GPU)
폰 Termux  ──런팟 API──▶ Pod 만들기 / 지우기
```

## 요금 감 잡기

| 항목 | 대략 |
|---|---|
| RTX 4090 | 시간당 약 $0.6 ~ 0.9 |
| RTX 5090 / L40S | 시간당 약 $0.9 ~ 1.4 |
| 네트워크 볼륨 150GB | 월 약 $10.5 ($0.07/GB/월) |

한 달에 10시간 쓰면 대략 **$6~9 + 볼륨 $10.5** 정도입니다. 가격은 시점·지역마다 다르니 런팟 화면에서 확인하세요.
볼륨 요금은 켜지 않아도 나갑니다. 오래 안 쓸 거면 볼륨을 지우면 됩니다(설치를 처음부터 다시 해야 함).

---

## 처음 한 번만 하는 준비

### 1. 런팟 계정과 충전
[runpod.io](https://www.runpod.io) 가입 → **Billing** 에서 크레딧 충전($10~25).
잔액이 0이 되면 볼륨이 삭제될 수 있으니 **Low balance 알림**을 켜 두세요.

### 2. 네트워크 볼륨 만들기
**Storage → New Network Volume**
- 데이터센터: GPU(특히 RTX 4090)가 많은 곳. 목록에서 4090 재고가 "High" 인 곳을 고르세요.
  볼륨은 한 데이터센터에 묶이고, Pod 도 그 데이터센터에서만 켜집니다.
- 크기: **150GB** 권장. 기본 모델과 LoRA 만 수십 GB 이고, 워크플로우를 다 설치하면 100GB 를 넘습니다.
  (나중에 늘릴 수는 있지만 줄일 수는 없습니다.)

### 3. API 키 만들기
**Settings → API Keys → Create API Key** (권한: Read/Write 또는 All).
이 키는 폰 Termux 에만 저장됩니다.

### 4. (선택) SSH 키 등록
문제가 생겼을 때 직접 들어가 보려면 **Settings → SSH Public Keys** 에 공개키를 등록하세요. 웹 사용에는 필요 없습니다.

### 5. 폰 Termux 준비
```bash
pkg install curl jq git termux-api
```
`termux-api` 는 브라우저를 자동으로 열 때 씁니다. 플레이스토어/F-Droid 의 **Termux:API 앱**도 같이 설치해야 합니다.
없어도 주소가 화면에 찍히니 복사해서 열면 됩니다.

```bash
git clone https://github.com/hanhyijun69/runpod-comfy-gongbang ~/runpod-comfy-gongbang
ln -sf ~/runpod-comfy-gongbang/termux/gongbang $PREFIX/bin/gongbang
gongbang setup
```
`setup` 에서 API 키, 볼륨, **폰 로그인 비밀번호**(8자 이상)를 입력합니다.
설정은 `~/.config/gongbang/config` 에 본인만 읽을 수 있게 저장됩니다.

> 이 저장소를 **Private** 으로 두면 Pod 가 코드와 SageAttention 휠을 받아 오지 못합니다.
> 비밀 정보는 하나도 들어 있지 않으니 **Public** 으로 바꾸는 것을 권장합니다
> (GitHub → Settings → General → Danger Zone → Change visibility).

---

## 쓰기

```bash
gongbang start     # Pod 만들기 → 준비되면 브라우저 자동 열림
```
브라우저에서 비밀번호로 로그인하면 Comfy공방 화면이 나옵니다. 주소를 홈 화면에 추가해 두면 편합니다.
(주소는 Pod 를 새로 만들 때마다 바뀝니다. `gongbang open` 이 항상 현재 주소를 엽니다.)

```bash
gongbang status    # 켜져 있는지, 시간당 요금
gongbang log       # 진행 상황 (처음 설치할 때 보기 좋음)
gongbang stop      # 끄기 = Pod 삭제. 요금 멈춤. 데이터는 볼륨에 그대로
```

GPU 는 RTX 4090 → 5090 → L40S → RTX 6000 Ada → A6000 → A40 순서로, 자리가 있는 것을 잡습니다.
순서는 `~/.config/gongbang/config` 의 `GPUS` 에서 바꿀 수 있습니다.

### 첫 실행: Comfy공방 초기 설치
처음 켜면 ComfyUI 가 아직 없습니다. 브라우저에서 **설정 → 설치 및 업데이트 → 초기 설치**:
1. **Civitai API 키** 입력
2. **암호키** 입력 (워크플로우 복호화용. 원본 배포처에서 받은 키)
3. **기본설치** 누르기 (SageAttention 리눅스 휠이 자동으로 들어갑니다. 문제가 있으면 **호환 설치**)

모델 다운로드 때문에 처음 한 번은 **30분~1시간** 걸릴 수 있습니다. 설치 중에는 GPU 를 안 써도 꺼지지 않도록
화면을 열어 두거나, 끝날 때까지 `gongbang log` 로 지켜보세요.
그다음부터는 켜는 데 몇 분이면 됩니다.

### 자동 종료
- 다음이 모두 **60분** 동안 없으면 Pod 가 스스로 삭제됩니다: 브라우저 접속, GPU 사용(그림 생성·학습), SSH 접속
- Comfy공방 화면의 **프로그램 종료** 버튼을 눌러도 Pod 가 삭제됩니다.
- 시간은 `gongbang setup` 에서 바꿀 수 있습니다 (0 = 끄기, 비추천).
- 그래도 가끔 `gongbang status` 나 런팟 앱으로 꺼졌는지 확인하세요.

---

## 원본과 다른 점 (리눅스용 패치)

원본은 Windows/macOS 전용이라, Pod 가 켜질 때 `patches/linux_support.py` 가 다음만 고칩니다.

1. 설치기의 운영체제 검사에 Linux 추가
2. 가속 패키지를 리눅스용으로 교체
   - **SageAttention 2.2**: 원본 매니페스트의 Windows 휠 대신, 이 저장소의 GitHub Actions 가
     원본과 같은 PyTorch 버전으로 빌드한 **리눅스 휠**(Releases)을 설치합니다.
     설치기가 GPU 에서 실제로 돌려 보고 검증합니다.
   - **FlashAttention 2 / triton**: 리눅스 PyTorch 에 이미 들어 있어 따로 설치하지 않습니다.
   - 원본이 PyTorch 버전을 올려 휠과 맞지 않게 되면, 자동으로 원본의 **호환 설치**(가속 패키지 없이)로
     진행합니다. 그때는 `.github/workflows/sageattention.yml` 의 `TORCH` 를 맞춰 바꾸고 다시 빌드하세요.
   - 가속을 끄고 싶으면 Pod 환경변수 `GONGBANG_SAGEATTENTION=0`.
   - 지원 GPU: A100, RTX 30xx/A40/A6000, RTX 4090/L40S/L4, H100, RTX 5090/RTX PRO 6000

그 밖에 알아둘 것:
- **업데이트는 Pod 재시작으로**: Pod 가 켜질 때마다 원본 최신 버전을 받습니다. 앱 안의 "업데이트" 버튼은
  쓰지 않는 것을 권장합니다(써도 다음 재시작 때 패치가 다시 적용됩니다).
  자동 업데이트를 끄려면 Pod 환경변수 `AUTO_UPDATE=0`.
- **영상 업스케일(Real-ESRGAN)**, **Gemma4 이미지 분석**은 원본이 Windows/macOS 바이너리만 제공해서 리눅스에서는 동작하지 않을 수 있습니다.
- 런팟 HTTP 프록시는 **한 요청당 100초** 제한이 있습니다. 아주 큰 파일 업로드가 중간에 끊기면 나눠서 올리세요.
- 원본 라이선스는 **CC BY-NC-SA 4.0 (비상업)** 입니다. 개인 용도로만 쓰세요.

## 파일 구성

| 파일 | 하는 일 |
|---|---|
| `start.sh` | Pod 시작 스크립트. 도구 설치 → 원본 받기/업데이트 → 패치 → Python·화면 준비 → 실행 |
| `patches/linux_support.py` | 리눅스 지원 패치 (여러 번 실행해도 안전) |
| `proxy/auth_proxy.py` | 비밀번호 로그인 중계 서버. 로그인한 요청만 Comfy공방(127.0.0.1 전용)으로 넘김 |
| `scripts/idle_watch.sh` | 미사용 자동 종료 감시 |
| `scripts/stop_pod.sh` | Pod 스스로 삭제 (런팟이 넣어 주는 Pod 전용 API 키 사용) |
| `patches/runpod_linux_profile.py` | 리눅스용 가속 패키지 선택 (SageAttention 휠 / 호환 설치) |
| `patches/linux_wheels.json` | SageAttention 휠 주소·해시 (Actions 가 자동 갱신) |
| `sageattention/build_wheel.sh`, `.github/workflows/sageattention.yml` | SageAttention 리눅스 휠 빌드 |
| `termux/gongbang` | 폰용 리모컨 |

## 런팟 웹에서 직접 켜기 (Termux 없이)

**Pods → Deploy** 에서:
- 네트워크 볼륨 선택, GPU 선택
- **Edit Template**
  - Container Image: `runpod/pytorch:2.2.0-cu1281-torch291-ubuntu2404`
  - Container Disk: 30 GB, Volume Mount Path: `/workspace`
  - Expose HTTP Ports: `8080`, Expose TCP Ports: `22`
  - Environment Variables: `GONGBANG_PASSWORD` = 비밀번호(8자 이상)
  - Container Start Command:
    ```
    bash -c 'R=/workspace/runpod-comfy-gongbang; if [ -d $R/.git ]; then git -C $R pull --ff-only || true; else git clone https://github.com/hanhyijun69/runpod-comfy-gongbang $R || exit 1; fi; exec bash $R/start.sh'
    ```
- 켜지면 Pod 의 **Connect → HTTP 8080** 으로 접속

## 문제 해결

| 증상 | 확인 |
|---|---|
| 접속하면 "아직 켜지는 중" | 첫 실행은 Python·화면 준비에 5~10분. `gongbang log` 확인 |
| `gongbang start` 가 GPU 자리 없음 | 잠시 뒤 다시, 또는 config 의 `GPUS` 에 다른 GPU 추가 (네트워크 볼륨은 Secure Cloud 전용이라 Community 로는 못 켭니다) |
| 로그인 화면이 계속 뜸 | 비밀번호 확인. 10분에 10번 틀리면 잠시 막힘 |
| 로그 파일 | 볼륨의 `/workspace/logs/` (start-날짜.log, proxy.log, idle.log) |
