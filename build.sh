#!/bin/sh
# 还原二进制依赖并打包完整模块（不含任何个人订阅）
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
M="$ROOT/module"
ABI="${ABI:-arm64-v8}"

say() { echo "==> $1"; }

say "1/7 准备目录"
mkdir -p "$M/bin" "$M/webroot" "$M/src/bin" "$ROOT/geodata"

if [ ! -f "$M/bin/mihomo-android-$ABI.gz" ]; then
  say "2/7 拉取内核"
  V="$(curl -Ls --max-time 20 https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt | tr -d '\r\n')"
  echo "    最新版本：$V"
  curl -fL --max-time 300 -o "$M/bin/mihomo-android-$ABI.gz" \
    "https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/download/$V/mihomo-android-$ABI-$V.gz"
fi

if [ ! -f "$M/geodata/GeoIP.dat" ]; then
  say "3/7 拉取 GeoIP/GeoSite"
  curl -fL --max-time 300 -o "$M/geodata/GeoIP.dat" \
    https://gh-proxy.com/https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download/geoip.dat
  curl -fL --max-time 300 -o "$M/geodata/GeoSite.dat" \
    https://gh-proxy.com/https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download/geosite.dat
fi

if [ ! -f "$M/src/zashboard/index.html" ]; then
  say "4/7 拉取 zashboard 面板"
  rm -rf "$M/src/zashboard" && mkdir -p "$M/src/zashboard"
  curl -fL --max-time 300 -o /tmp/zash.zip \
    https://gh-proxy.com/https://github.com/Zephyruso/zashboard/releases/latest/download/dist-no-fonts.zip
  rm -rf /tmp/zash && mkdir -p /tmp/zash
  unzip -q /tmp/zash.zip -d /tmp/zash
  SRC=$(find /tmp/zash -maxdepth 2 -name index.html -printf '%h\n' | head -1)
  [ -n "$SRC" ] && cp -a "$SRC"/. "$M/src/zashboard/"
fi

say "5/7 构建 WebUI"
if [ -d "$ROOT/webui/node_modules" ]; then
  ( cd "$ROOT/webui" && ./node_modules/.bin/next build --webpack )
  rm -rf "$M/webroot" && cp -a "$ROOT/webui/out" "$M/webroot"
else
  echo "    跳过：先 cd webui && npm install"
fi
[ -f "$M/webroot/index.html" ] || { echo "缺少 webroot/index.html"; exit 1; }

say "6/7 准备模板配置（不含个人订阅）"
cp -f "$M/src/config.example.yaml" "$M/src/config.yaml"
grep -q 'https://example.com/airport' "$M/src/config.yaml"

say "7/7 打包"
if [ ! -x "$M/src/bin/yamlcli" ] || [ ! -x "$M/src/bin/curl" ]; then
  echo "    ! module/src/bin 缺 yamlcli 或 curl，从已安装模块拷："
  echo "      adb pull /data/adb/akashaProxy/bin/* module/src/bin/"
  exit 1
fi
rm -f "$ROOT/akashaProxy-full.zip"
( cd "$M" && zip -rq -X "$ROOT/akashaProxy-full.zip" . -x '.*' )
echo "    产物：$ROOT/akashaProxy-full.zip"
