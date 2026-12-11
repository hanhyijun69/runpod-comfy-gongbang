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
gongbang risu      # 리스에 넣을 삽화 주소 (클립보드 복사는 termux-api 필요)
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

## 리스(RisuAI)에서 채팅하며 삽화 보기

Comfy공방의 원래 쓰임새예요. 리스 대화가 진행되면 공방이 장면마다 삽화를 그려 채팅에 넣어요.
리스는 공방의 **삽화 통로(28202)** 로 붙어요. 런팟에서는 이 통로가 `https://<Pod ID>-28202.proxy.runpod.net` 이에요.

```
폰 리스 ──https──▶ 런팟 프록시 ──▶ 공방 삽화 통로 :28202 ──▶ ComfyUI (GPU)
```

1. 공방 **삽화 → 외부 연결**의 연결 가이드에서 개조 삽화 모듈·Soya Comfy 플러그인을 받아 리스에 넣고 켭니다.
2. `gongbang start` (또는 `gongbang risu`) 가 마지막에 **리스 삽화 주소**를 보여 주고 클립보드에 복사해요.
3. 리스 **설정 › 기타봇 › 이미지 생성**: 공급자 Comfy, **ComfyUI 요청 URL** 에 그 주소, Workflow JSON 은 가이드 것, Timeout 12000.
4. **Soya Comfy 플러그인** 설정의 **서버 HTTPS 주소**에도 같은 주소 → 저장 및 연결 확인.
5. 공방 **삽화 → 봇** 에서 쓸 삽화 봇을 활성으로 고릅니다(봇 만들기에서 📤 로 보내면 자동으로 골라져요).

알아둘 것:
- **주소는 Pod 를 새로 만들 때마다 바뀌어요.** 켤 때마다 위 3·4번 두 칸만 새 주소로 바꿔 주세요.
- 28202 통로는 원본 그대로 **비밀번호 없이** 열려요(원본이 쓰는 Cloudflare 임시 주소와 같은 방식). 삽화 요청만 받고
  설정·관리 화면은 없지만, 주소를 남에게 알려 주지 마세요. 다 쓰면 `gongbang stop`.
- 채팅만 하고 그림을 안 그리면 60분 뒤 자동으로 꺼져요(그림을 그리는 동안은 GPU 사용으로 쳐서 안 꺼짐).
- 이 기능이 들어가기 전에 만든 Pod 는 28202 포트가 없어요. `gongbang stop` → `gongbang start` 로 새로 켜세요.

### ⏳ 시기별 모습 (나이 들어 바뀌는 인물)

"초기 → 10년 후"처럼 시간이 흘러 인물 모습이 바뀌는 이야기에서, 삽화가 **지금 시기 모습으로 확실하게** 그려지게 해요.

1. 봇 만들기 ⋯ → **⏳ 시기 (연표)** 에서 시기를 순서대로 적어요(예: 초기 → 10년 후 → 대격변 후).
   봇에 "답변 끝에 `[시기: 10년 후]` 를 적는다"는 **시기 표시 규칙** 로어북(언제나 활성화)이 자동으로 들어가요.
2. 인물의 🎨 화면 아래 **시기별 모습**에서 바뀌는 시기만 체크하고 외형·옷차림을 적어요(✨ 로 AI가 나이 든 모습을 채워 줘요).
   눈 색·머리 색처럼 같은 사람임을 알려 주는 태그는 그대로 두세요. "🎨 그 시기 모습 그리기"로 시기별 대표 그림도 그려요.
3. 📤 로 공방에 보내면 시기마다 `[10년 후] 평소` 같은 카드가 생겨요.

채팅에 `[시기: 10년 후]` 가 나오면(봇 답변이든 내가 쓴 말이든) 런팟 공방이 **다른 시기 카드를 후보에서 빼고** 그 시기 카드로만 그려요.
표시가 없는 턴은 그 대화에서 마지막으로 본 시기를 이어 써요. 회상 장면은 `[시기: 초기]` 라고 쓰면 그때 모습으로 돌아가요.
(공방 원래 방식은 AI가 대화를 읽고 카드를 고르는 것이라 가끔 틀려요. 이 고정은 이 저장소의 `patches/era_cards.py` 가 해요.)

### ⭐ 얼굴 고정

봇 만들기에서 공방으로 그린 그림 중 마음에 드는 걸 그림 목록에서 **☆ 얼굴 기준으로** 누르면:
- 그 인물(시기)의 **대표 그림**이 되고, 📤 로 공방에 보내면 리스 삽화가 이 그림을 기준(SnapRef)으로 얼굴을 맞춰요.
- 그 그림의 **시드**를 기억해서, 다음 감정 그림부터 같은 시드로 그려 얼굴이 비슷하게 나와요(그리기 화면의 ⭐ 체크로 끌 수 있어요).

### 🏞 장소 카드

로어북 종류를 **장소**로 두면 **🏞 삽화 배경** 칸이 생겨요(✨ 로 설명에서 배경 태그를 뽑아요). 📤 로 보내면 장소도 같이 가서,
리스 대화에 그 장소 이름·키가 나오거나 `[장소: 헌터 길드]` 표시가 있으면 공방이 그 배경 태그로 그려요.
봇에는 "답변 끝에 `[장소: …]` 를 적는다"는 **📍 장소 표시 규칙** 로어북이 자동으로 들어가요. (`patches/place_cards.py`)

### 배지

charx 로 내보내면 `[시기: 10년 후]` `[장소: 헌터 길드]` 줄이 리스 채팅 화면에서 **⏳ 10년 후 · 📍 헌터 길드** 배지로 보여요.
화면 표시만 바꾸는 리스 정규식이라 원래 글은 그대로 남고, 공방은 그 표시를 그대로 읽어요.

### 💡 보드 (브레인스토밍)

봇 화면의 **💡 보드** 탭: 아이디어 메모를 붙이고, 인물·장소 카드를 끌어서 배치하고, **🔗 관계 잇기**로 관계 선을 그어요.
- 메모 → **✨ AI로 펼치기**(로어북 항목으로 만들거나 고침, 적용 전에 보여 줌) 또는 **📘 로어북 항목으로 바꾸기**
- 관계 선은 **🔗 인물 관계** 로어북으로 모여서, 리스 대화에 그 인물이 나오면 AI가 참고해요.
- 배치·메모·관계는 charx 안에 같이 저장돼요. (Dusk Studio 의 브레인스토밍 아이디어를 참고했어요.)

## Dusk Studio 에서 쓰기 (PC)

[Dusk Studio](https://github.com/Pyser08/Dusk-Studio) 의 "Dusk Comfy 일괄 생성"(인물 × 복장 × 씬)을
내 PC 대신 런팟 공방으로 그리게 할 수 있습니다.

```
Dusk Studio ──▶ PC 연결기 (127.0.0.1:8189) ──https + 비밀번호──▶ 런팟 로그인 중계 :8080 ──▶ Comfy공방 (Dusk 통로)
```

Dusk Studio 는 그림 서버 주소가 "내 컴퓨터 127.0.0.1:8189" 로 정해져 있어서, PC 에 작은 연결기를 켜 두고
그 연결기가 요청을 런팟으로 넘깁니다. 런팟 쪽에는 Pod 가 켜질 때 Dusk 통로(`patches/dusk_bridge.py`)가 자동으로 붙습니다.

1. 이 저장소의 `dusk` 폴더(`Dusk연결.bat`, `gongbang-dusk-relay.js`)를 PC 아무 곳에나 받아 둡니다.
2. 런팟 Pod 를 켭니다(이 기능이 들어간 뒤 처음이면 Stop → Start 로 한 번 다시 켜야 패치를 받습니다).
3. `Dusk연결.bat` 를 더블클릭 → 처음 한 번 **공방 주소**(`https://<Pod ID>-8080.proxy.runpod.net` 또는 Pod ID 만)와
   **비밀번호**(`GONGBANG_PASSWORD`)를 넣습니다. "Dusk 통로 정상 ✔" 이 뜨면 준비 끝. 창은 열어 둡니다.
4. Dusk Studio 를 켜고 평소처럼 인물 → Dusk Comfy 로 보내기를 쓰면 런팟에서 그려집니다.
   Dusk Studio 의 Dusk Comfy 화면을 열면 런팟 공방의 에셋 화면이 뜹니다.

알아둘 것:
- **Dusk Studio 의 로컬 Dusk Comfy 는 설치·실행하지 마세요.** 같은 자리(8189)를 두고 다툽니다.
  이미 설치했다면 연결기를 먼저 켠 뒤 Dusk Studio 를 켜면 연결기 쪽을 씁니다.
- Pod 를 새로 만들어 주소가 바뀌면 `Dusk연결.bat --setup` (또는 `gongbang-dusk.json` 삭제) 후 다시 입력합니다.
- 비밀번호는 연결기 폴더의 `gongbang-dusk.json` 에 그대로 저장됩니다. 남과 같이 쓰는 PC 라면 지우고 쓰세요.
- 연결기는 Node.js 가 있으면 그것으로, 없으면 Dusk Studio 프로그램 자체(`ELECTRON_RUN_AS_NODE`)로 돕니다.
- 그림을 그리는 동안은 사용 중으로 쳐서 자동 종료되지 않습니다. 다 끝나면 평소처럼 60분 뒤 꺼집니다.
- Dusk 개조판 전용 설정(Gemini Base64·Risu64 훅)은 원본 공방에 없어 적용되지 않습니다.

## 폰에서 리스 봇 만들기 (botmaker)

`botmaker/` 는 폰 브라우저에서 RisuAI 봇을 만드는 웹페이지예요. 런팟을 켜지 않아도 열려요.
주소: https://hanhyijun69.github.io/runpod-comfy-gongbang/

- 더스크 스튜디오와 비슷한 흐름: 홈(만들기 입력 + 내 작품) → 작업판 **카드 | 지도**, 위쪽 **시험 문장**(적으면 켜지는 로어북에 불), 아래 **AI에게 말로 시키기**(바꿀 내용 확인 후 적용·되돌리기), **💬 시험** 대화(간이)
- 로어북은 더스크와 같은 표시(`extentions.da_folder`·`da_parent`·`da_kind`)로 묶음·인물/설정/장소/시스템을 나눠요. 더스크에서 열면 같은 묶음으로 보여요.
- 봇 편집: 이름·설명·성격·상황, 첫 메시지·다른 인사말, 로어북, 대화 예시·시스템 프롬프트 등
- 그림: 폰 갤러리에서 대표·감정 그림 넣기
- 불러오기: charx·PNG 카드·JSON / 내보내기: charx(그림·로어북·리스 모듈 포함)·PNG 카드·JSON
- **공방에서 그리기**(선택, 런팟 켰을 때): 주인공·로어북 인물마다 외형 태그와 옷차림(무기·장신구 포함) 태그를 두고, 🎨 버튼으로 대표·감정 그림을 공방에 맡기면 다 그려진 뒤 봇 그림에 자동으로 들어가요. 설정에 공방 8080 주소와 비밀번호를 넣어요. 런팟 `auth_proxy` 가 `GONGBANG_CORS_ORIGINS`(기본 `https://hanhyijun69.github.io`)에서 오는 비밀번호 헤더 요청만 허락해요(쿠키 로그인은 다른 출처에서 안 받음). 반영하려면 파드를 껐다 켜요.
- **📤 공방 삽화 봇으로 보내기**(⋯ 메뉴, 또는 🎨): 주인공·로어북 인물의 외형·옷차림 태그와 대표 그림으로 공방 **삽화 봇**을 만들어요.
  리스 채팅에서 그 인물 이름(별명)이 나오면 공방이 같은 외형·옷차림으로 그려서 삽화가 일관돼요.
  - 옷차림마다 인물 카드가 하나씩 생기고(첫 옷차림이 기본), 공방이 장면에 맞는 카드를 골라요.
  - 공방은 봇·인물 이름을 영문으로만 저장해서, 한글 이름은 로마자로 바꾸고 한글 이름·로어북 키워드는 별명으로 넣어요(고칠 수 있음).
  - 런팟이 켜져 있으면 **공방에 바로 넣기**(넣고 활성 봇으로 고름), 아니면 **파일로 받기** → 공방 **삽화 → 봇 → 가져오기**.
  - 그림 설정·시스템 지침은 공방 기본 봇 것을 빌려 와요. 넣은 뒤 공방 화면에서 자유롭게 고치면 돼요.
  - 같은 이름이 있으면 덮어쓰지 않고 `이름_import` 처럼 새로 넣어요.
- AI(선택): Vertex AI 서비스 계정 JSON으로 새 봇 초안, 로어북 항목 만들기, 글 다듬기
- **✨ 첫 메시지 여러 개 뽑기**: 첫 메시지 칸의 버튼으로 상황이 다른 시작 장면을 몇 개 받아 골라 넣어요.
- **🗣 말투 점검**: 💬 시험 대화 아래 버튼. 캐릭터 답이 설정(성격·대화 예시)과 다른 곳과 고친 문장, 설정 고치기 팁을 보여 줘요.
- **🔍 로어북 점검**: 키워드가 없어 안 켜지는 항목, 빈 항목, 같은 키워드로 같이 켜지는 항목, 한 글자 키워드, 이름 겹침을 찾고, AI에게 빠진 설정을 찾게 해 새 항목으로 제안받아요(더스크 규칙·게이지·옷차림 항목은 건너뜀).
- **🎨 모두 한 번에 그리기**: 주인공·로어북 인물 전부의 대표·표정 그림을 한 번에 공방에 맡겨요. 외형 태그가 없는 인물은 AI로 태그부터 뽑아요.
- **🕘 버전 기록**: 💾 저장할 때마다(그리고 파일로 덮어쓰기 전에) 그때 모습을 이 브라우저에 남겨요(최근 20개). ⋯ → 버전 기록에서 되돌려요.
- **📋 템플릿**: ⋯ → 템플릿으로 저장(봇 전체 틀 또는 로어북 묶음만). 홈의 📋 템플릿으로 새 봇을 시작하거나, ⋯ → 템플릿 넣기로 다른 봇에 로어북 묶음을 붙여요.
- **AI를 내 구독으로**(선택, PC에서만): 설정 → AI 연결 → **내 구독 (PC)**. PC에 깔고 내 계정으로 로그인한 공식 Claude Code(`claude -p`)나 Codex(`codex exec`)가 글을 써요.
  - 설정의 "연결 프로그램 받기"로 `botmaker/relay/` 의 `구독연결.bat`·`subscription-relay.js` 를 받아 `구독연결.bat` 를 켜 두면 돼요(Node 18+ 또는 Dusk Studio.exe로 실행).
  - 연결 프로그램은 `127.0.0.1:8790` 에서만 열리고, 봇 만들기 페이지(Origin)에서 온 요청만 받아요. AI에게 도구는 주지 않고(`--tools ""`, Codex는 읽기 전용) 빈 임시 폴더에서 돌려요.
  - 로그인 토큰은 읽거나 보내지 않아요. 공식 프로그램을 본인 PC에서 본인 구독으로 그대로 실행하는 방식이라 Anthropic·OpenAI 약관의 개인 사용 범위예요. 남에게 열어 주거나 토큰을 빼서 쓰면 안 돼요.
  - 그 PC의 브라우저에서만 돼요(폰에서는 Vertex). 구독 사용량 한도가 그대로 적용돼요.
- 봇과 서비스 계정 JSON은 그 브라우저(IndexedDB) 안에만 저장돼요. 브라우저 데이터를 지우면 사라지니 💾 저장으로 백업하세요.
- `main` 에 올라가면 GitHub Actions(`botmaker-pages.yml`)가 GitHub Pages 로 올려요.
- **다른 기기로 옮기기**: 작업판 위 💾 저장을 누르면 charx 파일이 나와요(폰에선 공유 창 → 카톡 등). 다른 기기에서 "파일 가져오기"로 열면 이어서 해요. 같은 봇이면 덮어쓸지 물어봐요(카드 `extensions.gongbang_botmaker.id` 로 알아봄).
- **더스크·리스 호환**: 리스·더스크는 charx 안 `module.risum` 에 로어북이 있으면 그걸 써요. 그래서 불러온 charx의 module.risum 로어북을 편집하고, 내보낼 때 고친 로어북을 module.risum 에 다시 써 넣어요(정규식·트리거·더스크 규칙 필드 `extentions.da_*` 는 그대로). 끈 항목은 더스크처럼 본문 앞 `@@dont_activate` 로 적어요.
- `botmaker/` 는 리스 모듈을 읽고 쓰려고 RisuAI의 rpack 표(`botmaker/vendor/rpack_map.bin`)를 함께 넣어서 AGPL-3.0 이에요(`botmaker/vendor/README.md`).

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
3. Dusk Studio 통로 추가 (`patches/dusk_bridge.py` → `src/_gongbang_dusk_bridge.py`, 위 "Dusk Studio 에서 쓰기")
   - 작업 서버에 `/api/dusk/*` 를 붙이고, 설정 서버(28201)가 그 경로를 작업 서버로 넘기게 합니다.
   - 에셋 생성에 Dusk 가 보낸 네거티브·시드를 적용합니다(Dusk 가 보낸 요청에만).
   - 통로를 못 붙여도 다른 기능은 그대로 돕니다.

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
| `patches/dusk_bridge.py` | Dusk Studio 일괄 생성 통로 (런팟 공방 쪽) |
| `dusk/Dusk연결.bat`, `dusk/gongbang-dusk-relay.js` | Dusk Studio 연결기 (PC 쪽) |

## 런팟 웹에서 직접 켜기 (Termux 없이)

**Pods → Deploy** 에서:
- 네트워크 볼륨 선택, GPU 선택
- **Edit Template**
  - Container Image: `runpod/pytorch:2.2.0-cu1281-torch291-ubuntu2404`
  - Container Disk: 30 GB, Volume Mount Path: `/workspace`
  - Expose HTTP Ports: `8080,28202` (28202 = 리스 삽화 통로), Expose TCP Ports: `22`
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
