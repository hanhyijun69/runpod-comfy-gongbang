#!/data/data/com.termux/files/usr/bin/bash
# 공방 봇 만들기 · 폰(Termux)에서 PC 없이 내 Claude 구독 쓰기 — 처음 한 번만 실행
#
# 하는 일:
#   1) Termux 안에 우분투(proot-distro)를 깔고
#   2) 그 안에 Anthropic 공식 설치 프로그램으로 Claude Code를 그대로(고치지 않고) 설치
#   3) 구독 연결 프로그램(subscription-relay.js)을 내려받고
#   4) `gongbang`(켜기) · `gongbang-login`(로그인) 명령을 만들어요
# 로그인 정보(토큰)는 읽지도, 보내지도 않아요. 공식 Claude Code가 스스로 로그인해요.
set -e
RAW="https://raw.githubusercontent.com/hanhyijun69/runpod-comfy-gongbang/main/botmaker/relay"
SITE="https://hanhyijun69.github.io/runpod-comfy-gongbang/"
if [ -z "$PREFIX" ] || [ ! -d "$PREFIX/bin" ]; then echo "Termux 안에서 실행해 주세요."; exit 1; fi

echo "① Termux 준비 (몇 분 걸려요)…"
pkg update -y && pkg install -y proot-distro curl
proot-distro install ubuntu 2>/dev/null || echo "   우분투는 이미 깔려 있어요."

echo "② 우분투 안에 Node.js와 공식 Claude Code 설치…"
proot-distro login ubuntu -- bash -lc '
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y >/dev/null && apt-get install -y curl ca-certificates nodejs >/dev/null
  if ! [ -x "$HOME/.local/bin/claude" ]; then curl -fsSL https://claude.ai/install.sh | bash; fi
  grep -q ".local/bin" "$HOME/.bashrc" 2>/dev/null || echo "export PATH=\"\$HOME/.local/bin:\$PATH\"" >> "$HOME/.bashrc"
  mkdir -p "$HOME/gongbang"
  curl -fsSL "'"$RAW"'/subscription-relay.js" -o "$HOME/gongbang/subscription-relay.js"
  echo "   Node $(node --version) · Claude Code $("$HOME/.local/bin/claude" --version 2>/dev/null || echo "확인 실패")"
'

echo "③ 명령 만들기…"
cat > "$PREFIX/bin/gongbang-login" <<'EOS'
#!/data/data/com.termux/files/usr/bin/bash
# 내 Claude 계정으로 로그인 (나오는 주소를 폰 브라우저에서 열고, 받은 코드를 붙여 넣기)
exec proot-distro login ubuntu -- bash -lc 'export PATH="$HOME/.local/bin:$PATH"; claude auth login || claude'
EOS
# 📱 폰 서버(phone/setup.sh)를 깔았으면 gongbang 명령은 그쪽 것을 그대로 둬요 (그쪽이 구독 연결도 같이 켜요)
if [ -d "$HOME/gongbang-app/current" ]; then echo "   폰 서버가 있어서 gongbang 명령은 그대로 둬요."; else
cat > "$PREFIX/bin/gongbang" <<EOS
#!/data/data/com.termux/files/usr/bin/bash
# 공방 런처: 구독 연결을 켜고 봇 만들기 사이트를 열어요. 끄려면 Ctrl+C.
command -v termux-wake-lock >/dev/null && termux-wake-lock
# 최신 연결 프로그램으로 (인터넷이 안 되면 있던 걸 그대로 써요)
proot-distro login ubuntu -- bash -lc 'curl -fsSL "$RAW/subscription-relay.js" -o "\$HOME/gongbang/relay.new" && mv "\$HOME/gongbang/relay.new" "\$HOME/gongbang/subscription-relay.js"' 2>/dev/null || true
(sleep 4; command -v termux-open-url >/dev/null && termux-open-url "$SITE#sub=http://127.0.0.1:8790") &
proot-distro login ubuntu -- bash -lc 'export PATH="\$HOME/.local/bin:\$PATH"; cd "\$HOME/gongbang" && node subscription-relay.js'
command -v termux-wake-unlock >/dev/null && termux-wake-unlock
EOS
fi
chmod +x "$PREFIX/bin/gongbang" "$PREFIX/bin/gongbang-login"

echo
echo "설치 끝! 이제 이렇게 하세요:"
echo "  1) gongbang-login   ← 처음 한 번, 내 Claude(Max) 계정으로 로그인"
echo "  2) gongbang         ← 쓸 때마다. 켜 두면 봇 만들기 사이트가 열려요"
