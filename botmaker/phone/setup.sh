#!/data/data/com.termux/files/usr/bin/bash
# 📱 공방 폰 서버 — 처음 한 번만 실행 (Termux)
#
#   curl -fsSL https://raw.githubusercontent.com/hanhyijun69/runpod-comfy-gongbang/main/botmaker/phone/setup.sh -o gongbang-setup.sh && bash gongbang-setup.sh
#
# 하는 일: Node·cloudflared·rclone 설치 → 앱 최신판 받기 → 우편함(수파베이스) 연결 → 명령 만들기 → (원하면) 폰 켜면 자동 시작
# 다시 실행해도 괜찮아요 (있는 데이터는 그대로 둬요).
set -e
SITE="${GB_SITE:-https://hanhyijun69.github.io/runpod-comfy-gongbang/}"
APP="$HOME/gongbang-app"
DATA="$HOME/gongbang-data"
if [ -z "$PREFIX" ] || [ ! -d "$PREFIX/bin" ]; then echo "Termux 안에서 실행해 주세요."; exit 1; fi

# 질문은 항상 화면(키보드)에서 받아요. 붙여 넣은 글이 명령으로 실행되는 일 막기.
TTY=/dev/tty; [ -r "$TTY" ] || TTY=/dev/stdin
ask() { local __v; IFS= read -r __v < "$TTY" || __v=""; printf '%s' "$__v" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'; }
APT_OPTS=(-o Dpkg::Options::=--force-confnew -o Dpkg::Options::=--force-confdef)

echo "① 필요한 프로그램 설치 (몇 분 걸려요)…"
echo "   먼저 Termux 전체를 최신으로 맞춰요 (안 그러면 node 가 'libicu… not found' 로 안 켜져요)."
export DEBIAN_FRONTEND=noninteractive
yes | pkg upgrade -y "${APT_OPTS[@]}" >/dev/null 2>&1 || pkg upgrade -y "${APT_OPTS[@]}" || true
pkg install -y "${APT_OPTS[@]}" nodejs-lts cloudflared rclone unzip curl >/dev/null
if ! NODEV=$(node --version 2>&1); then
  echo "   node 다시 깔아 볼게요…"
  pkg install -y --reinstall "${APT_OPTS[@]}" libicu nodejs-lts >/dev/null 2>&1 || true
  if ! NODEV=$(node --version 2>&1); then
    echo
    echo "❌ node 가 아직 안 켜져요:"
    echo "   $NODEV"
    echo "   이렇게 해 주세요:"
    echo "     1) termux-change-repo  (아무 미러나 골라요)"
    echo "     2) pkg upgrade -y"
    echo "     3) bash gongbang-setup.sh  (다시)"
    echo "   그래도 안 되면 이 화면을 Claude 에게 보여 주세요."
    exit 1
  fi
fi
echo "   Node $NODEV · $(cloudflared --version 2>/dev/null | head -1)"

echo "② 다운로드 폴더 쓰기 허락 (백업 zip 을 거기 둬요). 허용을 눌러 주세요."
[ -d "$HOME/storage/downloads" ] || termux-setup-storage || true
sleep 2

echo "③ 앱 최신판 받기…"
mkdir -p "$APP" "$DATA"
rm -rf "$APP/new" && mkdir -p "$APP/new"
curl -fsSL "${SITE}app.zip" -o "$APP/app.zip"
unzip -q -o "$APP/app.zip" -d "$APP/new"
[ -f "$APP/new/phone/server.mjs" ] || { echo "앱 묶음이 이상해요 (phone/server.mjs 없음)"; exit 1; }
[ -d "$APP/current" ] && { rm -rf "$APP/prev"; mv "$APP/current" "$APP/prev"; }
mv "$APP/new" "$APP/current"
echo "   앱 버전 $(cat "$APP/current/app-version.txt" 2>/dev/null || echo '?')"

echo "④ 명령 만들기 (gongbang, gongbang-stop, gongbang-update, gongbang-backup, gongbang-pc, gongbang-drive, gongbang-import, gongbang-log)…"
for f in "$APP/current/phone/bin/"*; do install -m 755 "$f" "$PREFIX/bin/$(basename "$f")"; done

echo
echo "⑤ 우편함(수파베이스) 연결"
echo "   Claude가 고친 봇을 받고, PC가 폰 주소를 찾으려면 필요해요."
echo "   '연결-링크' 파일의 ① 링크(https://hanhyijun69.github.io/...#cloud=...&key=...&code=...)를"
echo "   지금 그대로 붙여 넣고 엔터. 따옴표 필요 없어요. (모르면 그냥 엔터 → 나중에 bash gongbang-setup.sh 다시)"
LINK=""; EMPTY=0
while :; do
  printf '   링크> '
  LINK=$(ask)
  if [ -z "$LINK" ]; then
    EMPTY=$((EMPTY+1)); [ "$EMPTY" -ge 2 ] && break
    echo "   링크 없이 넘어갈까요? 한 번 더 엔터 = 넘어가기, 아니면 링크를 붙여 넣어 주세요."; continue
  fi
  EMPTY=0
  case "$LINK" in *'#cloud='*'&key='*'&code='*) break ;; esac
  echo "   그건 링크가 아닌 것 같아요. '#cloud=' 로 시작하는 긴 링크 한 줄을 다시 붙여 넣어 주세요 (건너뛰려면 엔터)."
done
GB_LINK="$LINK" node -e '
const fs = require("fs"), f = process.env.HOME + "/gongbang-data/config.json";
let c = {}; try { c = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
const m = String(process.env.GB_LINK || "").trim().match(/#cloud=([^&]+)&key=([^&]+)&code=([A-Za-z0-9]+)/);
if (m) { c.mail = { url: decodeURIComponent(m[1]), key: decodeURIComponent(m[2]) }; c.code = m[3].toUpperCase(); console.log("   ✅ 우편함 연결: " + c.mail.url); }
else if (!c.mail) console.log("   (우편함 없이 시작해요. Claude 고침 받기·PC 주소 따라가기는 꺼져 있어요)");
if (c.tunnel === undefined) c.tunnel = true;
fs.mkdirSync(require("path").dirname(f), { recursive: true });
fs.writeFileSync(f, JSON.stringify(c, null, 2));
'

echo
printf '%s' "⑥ 폰을 켤 때 공방 서버도 저절로 켤까요? (Termux:Boot 앱 필요) [y/N] "
BOOT=$(ask)
if [[ "$BOOT" =~ ^[yY] ]]; then
  mkdir -p "$HOME/.termux/boot"
  cat > "$HOME/.termux/boot/gongbang-start" <<'EOB'
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
gongbang --boot
EOB
  chmod 755 "$HOME/.termux/boot/gongbang-start"
  echo "   ✅ 켜 뒀어요. F-Droid 에서 'Termux:Boot' 앱을 깔고 한 번 열어 주세요 (안 열면 동작 안 해요)."
else
  rm -f "$HOME/.termux/boot/gongbang-start"
fi

echo
echo "설치 끝! 이제:"
echo "  gongbang          켜기 (앱이 폰 브라우저에서 열려요)"
echo "  gongbang-pc       PC용 링크 보기"
echo "  gongbang-import   예전 수파베이스에 있던 봇·이야기·그림 가져오기 (처음 한 번)"
echo "  gongbang-drive    구글 드라이브 백업 켜기 (선택)"
echo "  gongbang-stop     끄기"
echo
echo "⚠️ 꼭: 안드로이드 설정 → 앱 → Termux → 배터리 → '제한 없음'(최적화 안 함). 안 하면 화면 끌 때 서버가 죽어요."
