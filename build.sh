#!/bin/sh
# 还原二进制依赖并打包
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
M="$ROOT/module"
ABI="${ABI:-arm64-v8}"

say() { echo "==> $1"; }

say "1/6 准备目录"
mkdir -p "$M/bin" "$M/webroot" "$ROOT/geodata"

if [ ! -f "$M/bin/mihomo-android-$ABI.gz" ]; then
  say "2/6 拉取内核"
  V="$(curl -Ls --max-time 20 https://ghfast.top/https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt | tr -d '\r\n')"
  echo "    最新版本：$V"
  curl -L --max-time 300 -o "$M/bin/mihomo-android-$ABI.gz" \
    "https://ghfast.top/https://github.com/MetaCubeX/mihomo/releases/latest/download/mihomo-android-$ABI-$V.gz"
fi

if [ ! -f "$ROOT/geodata/GeoIP.dat" ]; then
  say "3/6 拉取 GeoIP/GeoSite"
  curl -L --max-time 300 -o "$ROOT/geodata/GeoIP.dat" \
    https://ghfast.top/https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download/geoip.dat
  curl -L --max-time 300 -o "$ROOT/geodata/GeoSite.dat" \
    https://ghfast.top/https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download/geosite.dat
fi

if [ ! -d "$M/src/zashboard" ]; then
  say "4/6 拉取 zashboard 面板"
  curl -L --max-time 300 -o /tmp/zash.zip \
    https://ghfast.top/https://github.com/Zephyruso/zashboard/releases/latest/download/dist-no-fonts.zip
  unzip -q -o /tmp/zash.zip -d "$M/src/zashboard"
fi

say "5/6 构建 WebUI"
if command -v pnpm >/dev/null 2>&1 && [ -d "$ROOT/webui/node_modules" ]; then
  ( cd "$ROOT/webui" && ./node_modules/.bin/next build )
  rm -rf "$M/webroot" && cp -r "$ROOT/webui/out" "$M/webroot"
else
  echo "    跳过：webui/node_modules 不存在（先 cd webui && pnpm i，构建用 ./node_modules/.bin/next build，不要用 pnpm build）"
fi

say "6/6 打包"
if [ ! -x "$M/src/bin/yamlcli" ] || [ ! -x "$M/src/bin/curl" ]; then
  echo "    ! module/src/bin 缺 yamlcli 或 curl，从已安装模块拷："
  echo "      adb pull /data/adb/akashaProxy/bin/* module/src/bin/"
fi
rm -f "$ROOT/akashaProxy-full.zip"
( cd "$M" && zip -rq "$ROOT/akashaProxy-full.zip" . -x 'bin/mihomo-android-*.gz' )
( cd "$ROOT" && zip -q akashaProxy-full.zip geodata/* )
echo "    产物：$ROOT/akashaProxy-full.zip"
