/**
 * 内核更新相关的 shell 脚本模板。
 * 单独抽出来是为了能脱离 WebUI 在本地直接跑一遍（见 test/kernelcmd.mjs）。
 *
 * 关键点：
 * 1. 只从 clash.config 里 grep 需要的变量（ghproxy / bin_name），不 source：source 会连带执行
 *    clash.env 里十几次 yamlcli 与 zcat，光是进脚本就要白等 1~2 秒；
 * 2. 显式把模块自带的 bin 目录加进 PATH，用模块内的 curl，不依赖系统是否带 curl；
 * 3. 版本号按「先镜像、再备用镜像、最后直连」顺序尝试，任何一个通就能拿到；
 * 4. 下载同样多镜像兜底，并校验体积、能否解压、能否运行，全部通过才替换。
 */

const VAR_READER = `getvar() {
  grep -m1 "^$1=" "\${P}/clash.config" 2>/dev/null | cut -d= -f2- | tr -d "\\"'"
}
`;

/** 取远端最新版本号；成功输出 `OK vX.Y.Z`，失败输出 `FAIL` */
export function checkKernelCmd(P: string): string {
  return `P='${P}'
${VAR_READER}GP="$(getvar ghproxy)"
[ -n "\${GP}" ] || GP="https://ghfast.top/"
export PATH="\${P}/bin:\${PATH}"
C="\${P}/bin/curl"
[ -x "\${C}" ] || C="$(command -v curl 2>/dev/null)"
[ -n "\${C}" ] || C=curl
try_one() {
  "\${C}" --connect-timeout 5 -Ls --max-time 15 "$1" 2>/dev/null | tr -d '\\r\\n'
}
V=""
for U in "\${GP}https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt" \\
         "https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt" \\
         "https://github.com/MetaCubeX/mihomo/releases/latest/download/version.txt" ; do
  V="$(try_one "\${U}")"
  case "\${V}" in
    v[0-9]*) break ;;
  esac
  V=""
done
if [ -n "\${V}" ]; then
  echo "OK \${V}"
else
  echo "FAIL"
fi`
}

/** 下载并安装指定版本；成功输出 `OK <版本>`，失败输出 `FAIL <原因>` */
export function installKernelCmd(P: string, target: string): string {
  return `P='${P}'
${VAR_READER}GP="$(getvar ghproxy)"
[ -n "\${GP}" ] || GP="https://ghfast.top/"
BN="$(getvar bin_name)"
[ -n "\${BN}" ] || BN=mihomo
export PATH="\${P}/bin:\${PATH}"
C="\${P}/bin/curl"
[ -x "\${C}" ] || C="$(command -v curl 2>/dev/null)"
[ -n "\${C}" ] || C=curl
case "$(getprop ro.product.cpu.abi)" in
  arm64*) A=arm64-v8 ;;
  armeabi*) A=armv7 ;;
  x86_64) A=amd64 ;;
  x86) A=386 ;;
  *) A=arm64-v8 ;;
esac
T="\${P}/kernel/temp"
rm -rf "\${T}"
mkdir -p "\${T}"
GOT=""
for U in "\${GP}https://github.com/MetaCubeX/mihomo/releases/latest/download/mihomo-android-\${A}-${target}.gz" \\
         "https://gh-proxy.com/https://github.com/MetaCubeX/mihomo/releases/latest/download/mihomo-android-\${A}-${target}.gz" ; do
  "\${C}" --connect-timeout 6 -Ls --max-time 300 -o "\${T}/mihomo.gz" "\${U}" 2>/dev/null
  [ -s "\${T}/mihomo.gz" ] || continue
  SZ="$(wc -c < "\${T}/mihomo.gz" | tr -d ' ')"
  [ "\${SZ}" -gt 3000000 ] || continue
  ( busybox gunzip -f "\${T}/mihomo.gz" 2>/dev/null || gzip -d -f "\${T}/mihomo.gz" 2>/dev/null ) || continue
  [ -f "\${T}/mihomo" ] || continue
  chmod 755 "\${T}/mihomo"
  "\${T}/mihomo" -v > /dev/null 2>&1 || continue
  GOT="\${U}"
  break
done
if [ -z "\${GOT}" ]; then
  rm -rf "\${T}"
  echo "FAIL 下载或校验失败，未改动现有内核"
  exit 0
fi
cp -f "\${P}/kernel/\${BN}" "\${P}/kernel/\${BN}.bak" 2>/dev/null
if mv -f "\${T}/mihomo" "\${P}/kernel/\${BN}" ; then
  chown root:net_admin "\${P}/kernel/\${BN}" 2>/dev/null
  chmod 6755 "\${P}/kernel/\${BN}"
  rm -rf "\${T}"
  echo "OK ${target}"
else
  rm -rf "\${T}"
  echo "FAIL 覆盖内核失败"
fi`
}
