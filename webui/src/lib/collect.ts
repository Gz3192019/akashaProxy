'use client'

import { runRoot } from './ksu'

/** 字段分隔符：ASCII 0x1F（Unit Separator），正常配置内容里不会出现 */
export const SEP = '\u001f'

export interface Snapshot {
  /** clash.config 是否可读；false 时界面要显式提示，不能显示成默认值 */
  configOk: boolean
  model: string
  sysName: string
  kernel: string
  rootFw: string
  rootVer: string
  selfStart: boolean
  mode: 'blacklist' | 'whitelist' | 'other'
  modeRaw: string
  udp: boolean
  ipv6Off: boolean
  moduleVersion: string
  binName: string
  mihomoLine: string
  pid: number | null
  running: boolean
  log: string
  packagesText: string
  configText: string
  runConfigText: string
  error: string | null
}

/** 一次 shell 调用把系统信息、运行状态、clash.config 变量、日志全取回来 */
const STAT_SCRIPT = `P=/data/adb/akashaProxy
C="$P/clash.config"
if [ -r "$C" ]; then printf '1${SEP}'; else printf '0${SEP}'; fi
# 只读用得到的几个变量：source 整个 clash.config 会连带执行 clash.env 里十几次 yamlcli + zcat，
# 每次刷新页面都要白等 1~2 秒
getvar() { grep -m1 "^$1=" "$C" 2>/dev/null | cut -d= -f2- | tr -d '"'; }
self_start=$(getvar self_start)
mode=$(getvar mode)
bin_name=$(getvar bin_name)
[ -n "$bin_name" ] || bin_name=mihomo
udp=$(getvar udp)
disable_ipv6=$(getvar disable_ipv6)
Module_version=$(grep -m1 '^version=' /data/adb/modules/akashaProxy/module.prop 2>/dev/null | cut -d= -f2-)
printf '%s${SEP}' "$(getprop ro.product.marketname)"
printf '%s${SEP}' "$(getprop ro.product.model)"
printf '%s${SEP}' "$(getprop ro.mi.os.version.name)"
printf '%s${SEP}' "$(getprop ro.build.version.release)"
printf '%s${SEP}' "$(uname -r)"
RF=未知
RV=
if [ -d /data/adb/ksu ]; then RF=KernelSU; RV=$(/data/adb/ksud -V 2>/dev/null); elif [ -d /data/adb/magisk ]; then RF=Magisk; RV=$(/data/adb/magisk/magisk -v 2>/dev/null); elif [ -d /data/adb/ap ]; then RF=APatch; fi
printf '%s${SEP}' "$RF"
printf '%s${SEP}' "$RV"
printf '%s${SEP}' "$self_start"
printf '%s${SEP}' "$mode"
printf '%s${SEP}' "$Module_version"
printf '%s${SEP}' "$bin_name"
KB="$P/kernel/$bin_name"
if [ -x "$KB" ]; then printf '%s${SEP}' "$("$KB" -v 2>/dev/null | head -n 1)"; else printf '${SEP}'; fi
PID=$(busybox pidof "$bin_name" 2>/dev/null | awk '{print $1}')
[ -z "$PID" ] && PID=$(busybox pidof "$KB" 2>/dev/null | awk '{print $1}')
printf '%s${SEP}' "$PID"
if [ -n "$PID" ] && [ "$(realpath "/proc/$PID/exe" 2>/dev/null)" = "$(realpath "$KB" 2>/dev/null)" ]; then printf '1${SEP}'; else printf '0${SEP}'; fi
printf '%s${SEP}' "$udp"
printf '%s${SEP}' "$disable_ipv6"
tail -n 100 "$P/run/run.logs" 2>/dev/null
`

/** 一次 shell 调用把 packages.list、config.yaml、run/config.yaml 三份文件取回来 */
const FILES_SCRIPT = `P=/data/adb/akashaProxy
cat "$P/packages.list" 2>/dev/null
printf '${SEP}'
cat "$P/config.yaml" 2>/dev/null
printf '${SEP}'
cat "$P/run/config.yaml" 2>/dev/null
`

function pick(parts: string[], index: number): string {
  return (parts[index] ?? '').trim()
}

export async function collectSnapshot(): Promise<Snapshot> {
  const [stat, files] = await Promise.all([runRoot(STAT_SCRIPT), runRoot(FILES_SCRIPT)])

  const statParts = stat.out.split(SEP)
  const fileParts = files.out.split(SEP)

  const configOk = pick(statParts, 0) === '1'
  const marketname = pick(statParts, 1)
  const model = marketname || pick(statParts, 2)
  const osName = pick(statParts, 3)
  const android = pick(statParts, 4)
  const kernel = pick(statParts, 5)
  const rootFw = pick(statParts, 6) || '未知'
  const rootVer = pick(statParts, 7).replace(/\s+/g, ' ')
  const selfStart = pick(statParts, 8) === 'true'
  const modeRaw = pick(statParts, 9)
  const moduleVersion = pick(statParts, 10)
  const binName = pick(statParts, 11)
  const mihomoLine = pick(statParts, 12)
  const pidStr = pick(statParts, 13)
  const matched = pick(statParts, 14) === '1'
  const udp = pick(statParts, 15) === 'true'
  const ipv6Off = pick(statParts, 16) === 'true'
  const log = (statParts[17] ?? '').replace(/\s+$/, '')

  const pid = /^\d+$/.test(pidStr) ? Number(pidStr) : null

  const mode: Snapshot['mode'] =
    modeRaw === 'blacklist' || modeRaw === 'whitelist' ? modeRaw : modeRaw ? 'other' : 'blacklist'

  let error: string | null = null
  if (stat.errno !== 0) error = stat.err || '读取设备信息失败'
  else if (!configOk) error = '读不到 clash.config，设置项无法确认'

  return {
    configOk,
    model: model || '—',
    sysName: (osName || '—') + (android ? ' · Android ' + android : ''),
    kernel: kernel || '—',
    rootFw,
    rootVer,
    selfStart,
    mode,
    modeRaw,
    udp,
    ipv6Off,
    moduleVersion,
    binName,
    mihomoLine,
    pid,
    running: matched && pid !== null,
    log,
    packagesText: fileParts[0] ?? '',
    configText: fileParts[1] ?? '',
    runConfigText: fileParts[2] ?? '',
    error,
  }
}
