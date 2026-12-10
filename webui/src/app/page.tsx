'use client'

import { toast } from 'kernelsu'
import yaml from 'js-yaml'
import { useEffect, useState } from 'react'
import { MIHOMO_PATH } from './consts'
import { checkKernelCmd, installKernelCmd } from '../lib/kernel_cmd'
import { runRoot, runRootOk, shQuote, utf8ToBase64, writeFileAtomic } from '../lib/ksu'
import { collectSnapshot, SEP, type Snapshot } from '../lib/collect'
import {
  configStats,
  insertProvider,
  parseProviders,
  parseUserInfo,
  removeProvider,
  setProviderUrl,
  type ConfigStats,
  type Provider,
  type ProviderUsage,
} from '../lib/config'

const CLASH_CONFIG = MIHOMO_PATH + '/clash.config'
const CONFIG_YAML = MIHOMO_PATH + '/config.yaml'
const PACKAGES_LIST = MIHOMO_PATH + '/packages.list'

type Mode = 'blacklist' | 'whitelist'

const EMPTY: Snapshot = {
  configOk: false,
  model: '—',
  sysName: '—',
  kernel: '—',
  rootFw: '—',
  rootVer: '',
  selfStart: false,
  mode: 'blacklist',
  modeRaw: '',
  udp: false,
  ipv6Off: false,
  moduleVersion: '',
  binName: 'mihomo',
  mihomoLine: '',
  pid: null,
  running: false,
  log: '',
  packagesText: '',
  configText: '',
  runConfigText: '',
  error: null,
}

/* ---------- 解析工具 ---------- */

function readVar(text: string, key: string): string | null {
  const m = text.match(new RegExp('^' + key + '=(.*)$', 'm'))
  if (!m) return null
  return m[1].replace(/^["']|["']$/g, '')
}

function setVar(text: string, key: string, value: string): string {
  const line = `${key}="${value}"`
  if (new RegExp('^' + key + '=', 'm').test(text)) {
    return text.replace(new RegExp('^' + key + '=.*$', 'm'), line)
  }
  return text.replace(/\n*$/, '\n') + line + '\n'
}

function versionOf(line: string): string | null {
  const m = line.match(/Mihomo(?:\s+Meta)?\s+(v?[0-9][^\s]*)/)
  return m ? m[1] : null
}

function shortKernel(kernel: string): string {
  const m = kernel.match(/^([0-9]+\.[0-9]+(?:\.[0-9]+)?)/)
  return m ? m[1] : kernel
}

interface PanelInfo {
  url: string | null
  takeover: string
}

function panelOf(runConfigText: string, configText: string): PanelInfo {
  const read = (text: string) => {
    try {
      const cfg = yaml.load(text) as {
        'external-controller'?: string
        secret?: string
        tun?: { enable?: boolean }
        'tproxy-port'?: number
        'redir-port'?: number
      } | null
      if (!cfg) return null
      const takeover = cfg.tun?.enable ? 'TUN' : cfg['tproxy-port'] ? 'TProxy' : cfg['redir-port'] ? 'Redirect' : '—'
      const ctrl = cfg['external-controller']
      if (!ctrl) return { url: null, takeover }
      const port = ctrl.split(':').pop() ?? '9090'
      let url = `http://127.0.0.1:${port}/ui/?hostname=127.0.0.1&port=${port}`
      if (cfg.secret) url += '&secret=' + encodeURIComponent(String(cfg.secret))
      return { url, takeover }
    } catch {
      return null
    }
  }
  return read(runConfigText) ?? read(configText) ?? { url: null, takeover: '—' }
}

function readApps(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
}

function saveCache(snapshot: Snapshot) {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem('akaSnapshot', JSON.stringify(snapshot))
  } catch {
    /* 忽略配额问题 */
  }
}

function loadCache(): Snapshot | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem('akaSnapshot')
    return raw ? (JSON.parse(raw) as Snapshot) : null
  } catch {
    return null
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url.slice(0, 60)
  }
}

function fmtBytes(n?: number): string {
  if (n === undefined || n === null || !isFinite(n)) return '—'
  if (n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = n
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}

function fmtDays(expire?: number): string {
  if (!expire) return ''
  const ms = expire * 1000 - Date.now()
  if (ms <= 0) return '已过期'
  return `${Math.ceil(ms / 86400000)} 天后到期`
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform .2s ease' }}>
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/* ---------- 页面 ---------- */

export default function Home() {
  const [snap, setSnap] = useState<Snapshot>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [updatedAt, setUpdatedAt] = useState('')
  const [logOpen, setLogOpen] = useState(false)
  const [kernelOpen, setKernelOpen] = useState(false)

  const [apps, setApps] = useState<string[]>([])
  const [providers, setProviders] = useState<Provider[]>([])
  const [stats, setStats] = useState<ConfigStats | null>(null)
  const [usage, setUsage] = useState<Record<string, ProviderUsage>>({})
  const [usageBusy, setUsageBusy] = useState(false)

  const [installed, setInstalled] = useState<string[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [appInput, setAppInput] = useState('')
  const [filter, setFilter] = useState('')
  const [confirmApp, setConfirmApp] = useState<string | null>(null)

  const [editingName, setEditingName] = useState<string | null>(null)
  const [editUrl, setEditUrl] = useState('')
  const [newName, setNewName] = useState('')
  const [newUrl, setNewUrl] = useState('')
  const [confirmProv, setConfirmProv] = useState<string | null>(null)

  const [modeConfirm, setModeConfirm] = useState(false)
  const [latestKernel, setLatestKernel] = useState<string | null>(null)
  const [kernelBusy, setKernelBusy] = useState(false)
  const [selfBusy, setSelfBusy] = useState(false)
  const [selfOut, setSelfOut] = useState('')
  const [maintBusy, setMaintBusy] = useState('')
  const [confirmRollback, setConfirmRollback] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)

  const applySnapshot = (next: Snapshot) => {
    setSnap(next)
    setApps(readApps(next.packagesText))
    setProviders(parseProviders(next.configText))
    setStats(configStats(next.configText))
    saveCache(next)
  }

  const refresh = async () => {
    setLoading(true)
    const next = await collectSnapshot()
    applySnapshot(next)
    const now = new Date()
    setUpdatedAt([now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'))
    setLoading(false)
  }

  useEffect(() => {
    const cached = loadCache()
    if (cached) applySnapshot({ ...cached, error: null })
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const running = snap.running
  const version = versionOf(snap.mihomoLine) ?? '未知'
  const panel = panelOf(snap.runConfigText, snap.configText)
  const modeLabel = snap.mode === 'whitelist' ? '白名单' : snap.mode === 'blacklist' ? '黑名单' : snap.modeRaw || '未知'

  /* ---------- 读写 clash.config ---------- */

  const patchClashConfig = async (key: string, value: string): Promise<boolean> => {
    const text = await runRootOk(`cat '${CLASH_CONFIG}'`)
    if (text === null) {
      toast('读不到 clash.config')
      return false
    }
    await runRoot(`cp -f '${CLASH_CONFIG}' '${CLASH_CONFIG}.bak' 2>/dev/null; true`)
    const res = await writeFileAtomic(CLASH_CONFIG, setVar(text, key, value))
    if (res.errno !== 0) {
      toast('写入失败：' + (res.err || res.out))
      return false
    }
    return true
  }

  const toggleSetting = async (key: 'udp' | 'ipv6Off' | 'selfStart') => {
    if (busy || !snap.configOk) return
    setBusy(true)
    const varName = key === 'selfStart' ? 'self_start' : key === 'udp' ? 'udp' : 'disable_ipv6'
    const current = key === 'selfStart' ? snap.selfStart : key === 'udp' ? snap.udp : snap.ipv6Off
    const next = !current
    const okWrite = await patchClashConfig(varName, next ? 'true' : 'false')
    if (okWrite) {
      setSnap((s) => ({
        ...s,
        selfStart: key === 'selfStart' ? next : s.selfStart,
        udp: key === 'udp' ? next : s.udp,
        ipv6Off: key === 'ipv6Off' ? next : s.ipv6Off,
      }))
      toast(key === 'selfStart' ? '开机自启已' + (next ? '开启' : '关闭') : '已保存，重启内核后生效')
    }
    setBusy(false)
  }

  const changeMode = async (mode: Mode) => {
    if (busy || !snap.configOk) return
    if (mode === snap.mode) return
    // 从黑名单切到白名单时语义反转，必须二次确认
    if (mode === 'whitelist' && !modeConfirm) {
      setModeConfirm(true)
      setTimeout(() => setModeConfirm(false), 5000)
      return
    }
    setModeConfirm(false)
    setBusy(true)
    const okWrite = await patchClashConfig('mode', mode)
    if (okWrite) {
      setSnap((s) => ({ ...s, mode, modeRaw: mode }))
      toast('已切换为' + (mode === 'blacklist' ? '黑名单' : '白名单') + '，请重启内核，否则规则不生效')
      await refresh()
    }
    setBusy(false)
  }

  /* ---------- 应用列表 ---------- */

  const commitApps = async (list: string[]) => {
    const content = list.join('\n') + (list.length ? '\n' : '')
    await runRoot(`cp -f '${PACKAGES_LIST}' '${PACKAGES_LIST}.bak' 2>/dev/null; true`)
    const res = await writeFileAtomic(PACKAGES_LIST, content)
    if (res.errno !== 0) {
      toast('写入失败：' + (res.err || res.out))
      return false
    }
    setApps(list)
    return true
  }

  const addAppByName = async (raw: string) => {
    const pkg = raw.trim()
    if (!pkg) return
    if (!/^[A-Za-z][A-Za-z0-9_.]*$/.test(pkg)) {
      toast('包名格式不对')
      return
    }
    if (apps.includes(pkg)) {
      toast('已经在列表里了')
      return
    }
    if (await commitApps([...apps, pkg])) toast('已添加，重启内核后生效')
  }

  const removeApp = async (pkg: string) => {
    if (confirmApp !== pkg) {
      setConfirmApp(pkg)
      setTimeout(() => setConfirmApp((cur) => (cur === pkg ? null : cur)), 3000)
      return
    }
    setConfirmApp(null)
    if (await commitApps(apps.filter((a) => a !== pkg))) toast('已移除，重启内核后生效')
  }

  const loadInstalled = async () => {
    const text = await runRootOk('pm list packages -3')
    if (text === null) {
      toast('读取应用列表失败')
      return
    }
    const list = text
      .split('\n')
      .map((l) => l.replace(/^package:/, '').trim())
      .filter(Boolean)
      .sort()
    setInstalled(list)
  }

  /* ---------- 订阅 ---------- */

  /** 写 config.yaml：先 mihomo -t 预检，通过才备份并落盘 */
  const writeConfigYaml = async (content: string): Promise<{ ok: boolean; message: string }> => {
    try {
      yaml.load(content)
    } catch (err) {
      return { ok: false, message: 'YAML 语法有误：' + String(err) }
    }
    const b64 = utf8ToBase64(content)
    const CAND = `${MIHOMO_PATH}/run/aka_cand.yaml`
    const TLOG = `${MIHOMO_PATH}/run/aka_test.log`
    const res = await runRoot(
      `mkdir -p '${MIHOMO_PATH}/run'
. '${CLASH_CONFIG}'
printf '%s' '${b64}' | base64 -d > '${CAND}'
'${MIHOMO_PATH}'/kernel/$bin_name -d '${MIHOMO_PATH}' -f '${CAND}' -t >'${TLOG}' 2>&1
if [ $? -ne 0 ]; then tail -n 4 '${TLOG}'; rm -f '${CAND}'; exit 3; fi
cp -f '${CONFIG_YAML}' '${CONFIG_YAML}.bak'
mv -f '${CAND}' '${CONFIG_YAML}'
chown root:net_admin '${CONFIG_YAML}' 2>/dev/null; chmod 644 '${CONFIG_YAML}'
echo OK`,
    )
    if (res.errno === 0) return { ok: true, message: 'OK' }
    return { ok: false, message: (res.out || res.err || '写入失败').trim() }
  }

  const reloadConfig = () => runRoot(`sh '${MIHOMO_PATH}/scripts/clash.tool' -s`)

  const afterConfigWrite = async (okMessage: string) => {
    toast(okMessage + '，正在重载')
    const res = await reloadConfig()
    if (res.errno !== 0) toast('重载失败：' + (res.out || res.err).slice(-140))
    await refresh()
  }

  const saveProviderUrl = async (name: string) => {
    const url = editUrl.trim()
    if (!/^https?:\/\/|^ssr?:\/\/|^vmess:\/\/|^trojan:\/\/|^vless:\/\/|^hysteria2?:\/\//i.test(url)) {
      toast('链接格式看着不对')
      return
    }
    const edit = setProviderUrl(snap.configText, name, url)
    if (!edit.ok || !edit.text) {
      toast(edit.error || '找不到这个订阅')
      return
    }
    setBusy(true)
    const res = await writeConfigYaml(edit.text)
    if (res.ok) {
      setEditingName(null)
      await afterConfigWrite('已保存')
    } else {
      toast('保存失败：' + res.message.slice(0, 160))
    }
    setBusy(false)
  }

  const addProvider = async () => {
    const name = newName.trim()
    const url = newUrl.trim()
    if (!name || !url) {
      toast('名称和链接都要填')
      return
    }
    if (!/^[A-Za-z0-9_\u4e00-\u9fa5][A-Za-z0-9_\u4e00-\u9fa5.\-]{0,47}$/.test(name)) {
      toast('名称只能用中文、字母、数字、下划线、点和短横线，且不超过 48 字')
      return
    }
    if (providers.some((p) => p.name === name)) {
      toast('名称重复了')
      return
    }
    if (!/^https?:\/\/|^ssr?:\/\/|^vmess:\/\/|^trojan:\/\/|^vless:\/\/|^hysteria2?:\/\//i.test(url)) {
      toast('链接格式看着不对')
      return
    }
    setBusy(true)
    const ins = insertProvider(snap.configText, name, url)
    if (!ins.ok || !ins.text) {
      toast(ins.error || '插入失败')
      setBusy(false)
      return
    }
    const res = await writeConfigYaml(ins.text)
    if (res.ok) {
      setNewName('')
      setNewUrl('')
      await afterConfigWrite('已添加')
    } else {
      toast('添加失败：' + res.message.slice(0, 160))
    }
    setBusy(false)
  }

  const removeProviderByName = async (name: string) => {
    if (confirmProv !== name) {
      setConfirmProv(name)
      setTimeout(() => setConfirmProv((cur) => (cur === name ? null : cur)), 3000)
      return
    }
    setConfirmProv(null)
    setBusy(true)
    const del = removeProvider(snap.configText, name)
    if (!del.ok || !del.text) {
      toast(del.error || '删除失败')
      setBusy(false)
      return
    }
    const res = await writeConfigYaml(del.text)
    if (res.ok) {
      // 顺手清掉这个订阅的节点缓存，免得同名重建时读到旧数据。
      // 名字来自配置文件，可能被手工写成带引号/斜杠的形式，这里必须先判再拼命令。
      if (/^[A-Za-z0-9_.\-\u4e00-\u9fa5]+$/.test(name)) {
        await runRoot(
          `rm -f ${shQuote(MIHOMO_PATH + '/proxies/' + name + '.yaml')} ${shQuote(
            MIHOMO_PATH + '/providers/' + name + '.yaml',
          )} 2>/dev/null; true`,
        )
      }
      await afterConfigWrite('已删除')
    } else {
      toast('删除失败：' + res.message.slice(0, 160))
    }
    setBusy(false)
  }

  const queryUsage = async () => {
    if (usageBusy || providers.length === 0) return
    setUsageBusy(true)
    const script = providers
      .map(
        (p) =>
          `printf '%s|' ${shQuote(p.name)}; curl -s -A 'clash.meta' -D - -o /dev/null --max-time 6 -L ${shQuote(p.url)} 2>/dev/null | grep -i '^subscription-userinfo' | tail -n 1; printf '${SEP}'`,
      )
      .join('\n')
    const res = await runRoot(script)
    const result: Record<string, ProviderUsage> = {}
    for (const chunk of res.out.split(SEP)) {
      if (!chunk.trim()) continue
      const [name, header] = chunk.split('|')
      if (!name) continue
      result[name] = { name, ...parseUserInfo(header ?? '') }
    }
    setUsage(result)
    const got = Object.values(result).filter((u) => u.total).length
    toast(got ? `已读取 ${got} 个机场的用量` : '没拿到用量信息，可能机场不返回该字段')
    setUsageBusy(false)
  }

  /* ---------- 内核 ---------- */

  const checkKernelUpdate = async () => {
    if (kernelBusy) return
    setKernelBusy(true)
    const res = await runRoot(checkKernelCmd(MIHOMO_PATH))
    setKernelBusy(false)
    const out = res.out.trim()
    if (!out.startsWith('OK ')) {
      toast('查询失败：内核侧取不到 GitHub 版本号（镜像不通，或代理未就绪）')
      return
    }
    const latest = out.slice(3).trim()
    setLatestKernel(latest)
    if (latest === version) toast('当前已是最新内核 ' + latest)
    else toast('发现新版本 ' + latest + '，点右侧按钮更新')
  }

  const installKernel = async () => {
    const target = latestKernel
    if (!target || kernelBusy) return
    if (!/^v?[0-9][0-9.]*$/.test(target)) {
      toast('版本号异常，已中止')
      return
    }
    setKernelBusy(true)
    toast('开始下载内核，约 21MB，请勿退出')
    const res = await runRoot(installKernelCmd(MIHOMO_PATH, target))
    setKernelBusy(false)
    const out = res.out.trim()
    if (out.startsWith('OK ')) {
      toast('内核已更新到 ' + target + '，正在重启')
      setLatestKernel(null)
      await doRestart()
    } else {
      toast(out.startsWith('FAIL ') ? out.slice(5) : '更新失败：' + (out.slice(-120) || '未知错误'))
    }
  }

  /* ---------- 维护 ---------- */

  const runSelftest = async () => {
    if (selfBusy) return
    setSelfBusy(true)
    const res = await runRoot(`sh '${MIHOMO_PATH}/tools/selftest.sh' check 2>&1`)
    setSelfOut((res.out || res.err || '无输出').trim())
    setSelfBusy(false)
  }

  const rollbackKernel = async () => {
    if (maintBusy) return
    if (!confirmRollback) {
      setConfirmRollback(true)
      setTimeout(() => setConfirmRollback(false), 5000)
      return
    }
    setConfirmRollback(false)
    setMaintBusy('rollback')
    const out = await runRootOk(`sh '${MIHOMO_PATH}/tools/kernel-rollback.sh'`)
    if (out && out.startsWith('OK')) {
      toast(out.slice(3))
      await doRestart()
    } else {
      toast(out ? out.replace(/^FAIL\s*/, '') : '回滚失败')
    }
    setMaintBusy('')
  }

  const backupConfig = async () => {
    if (maintBusy) return
    setMaintBusy('backup')
    const out = await runRootOk(`D='${MIHOMO_PATH}'
TS=$(date +%Y%m%d-%H%M%S)
F="/sdcard/Download/akasha-backup-$TS.tar.gz"
if tar -czf "$F" -C "$D" config.yaml clash.config clash.env packages.list 2>/dev/null; then :; else
  tar -cf "$F.tmp" -C "$D" config.yaml clash.config clash.env packages.list && gzip -f "$F.tmp" && mv -f "$F.tmp.gz" "$F"
fi
[ -s "$F" ] && echo "OK $F" || echo "FAIL 备份失败，检查 /sdcard 可写"`
    )
    if (out && out.startsWith('OK ')) toast('已备份到 ' + out.slice(3))
    else toast(out ? out.replace(/^FAIL\s*/, '') : '备份失败')
    setMaintBusy('')
  }

  const restoreConfig = async () => {
    if (maintBusy) return
    if (!confirmRestore) {
      setConfirmRestore(true)
      setTimeout(() => setConfirmRestore(false), 5000)
      return
    }
    setConfirmRestore(false)
    setMaintBusy('restore')
    const out = await runRootOk(`D='${MIHOMO_PATH}'
. "$D/clash.config" 2>/dev/null
F=$(ls -t /sdcard/Download/akasha-backup-*.tar.gz 2>/dev/null | head -1)
[ -n "$F" ] || { echo "FAIL 没有找到备份文件"; exit 0; }
T="$D/run/restore"
rm -rf "$T"; mkdir -p "$T"
tar -xzf "$F" -C "$T" 2>/dev/null || { echo "FAIL 解包失败"; rm -rf "$T"; exit 0; }
[ -f "$T/config.yaml" ] || { echo "FAIL 备份里没有 config.yaml"; rm -rf "$T"; exit 0; }
if ! "$D/kernel/\${bin_name}" -d "$D" -t -f "$T/config.yaml" >/dev/null 2>&1; then
  echo "FAIL 备份里的配置校验不过，未写入"; rm -rf "$T"; exit 0
fi
for f in config.yaml clash.config clash.env packages.list; do
  [ -f "$T/$f" ] || continue
  cp -f "$D/$f" "$D/$f.before-restore" 2>/dev/null
  cp -f "$T/$f" "$D/$f"
  chown 1000:1000 "$D/$f" 2>/dev/null
  chmod 770 "$D/$f"
done
rm -rf "$T"
echo "OK 已恢复 $F"`)
    if (out && out.startsWith('OK ')) {
      toast(out.slice(3))
      await doRestart()
    } else {
      toast(out ? out.replace(/^FAIL\s*/, '') : '恢复失败')
    }
    setMaintBusy('')
  }

  /* ---------- 启停 ---------- */

  const startMihomo = async () => {
    setBusy(true)
    const res = await runRoot(`sh '${MIHOMO_PATH}/tools/start.sh'`)
    if (res.errno !== 0) toast('启动失败：' + (res.out || res.err).slice(-140))
    await refresh()
    setBusy(false)
  }

  const stopMihomo = async () => {
    setBusy(true)
    const res = await runRoot(`sh '${MIHOMO_PATH}/tools/stop.sh'`)
    if (res.errno !== 0) toast('停止失败：' + (res.out || res.err).slice(-140))
    await refresh()
    setBusy(false)
  }

  const doReload = async () => {
    setBusy(true)
    const res = await reloadConfig()
    if (res.errno === 0) toast('配置已重载')
    else toast('重载失败：' + (res.out || res.err).slice(-140))
    await refresh()
    setBusy(false)
  }

  const doRestart = async () => {
    setBusy(true)
    const res = await runRoot(`sh '${MIHOMO_PATH}/tools/stop.sh'; sleep 1; sh '${MIHOMO_PATH}/tools/start.sh' && echo OK`)
    if (res.errno === 0) {
      // 重启后立刻验一次出口，别只说“已重启”
      const code = await runRootOk(`curl -s -o /dev/null -w '%{http_code}' --max-time 8 https://cp.cloudflare.com/generate_204`)
      if (code === '204') toast('内核已重启，出口正常')
      else toast('内核已重启，但出口不通（' + (code ?? '超时') + '），检查节点')
    } else {
      toast('重启失败：' + (res.out || res.err).slice(-140))
    }
    await refresh()
    setBusy(false)
  }

  const deleteCache = async () => {
    const res = await runRoot(`sh '${MIHOMO_PATH}/tools/DeleteCache.sh'`)
    if (res.errno === 0) toast('缓存已清除')
    else toast('清除失败：' + (res.out || res.err).slice(-120))
  }

  const filteredInstalled = installed
    .filter((p) => (filter ? p.toLowerCase().includes(filter.toLowerCase()) : true))
    .slice(0, 120)

  return (
    <main>
      <header className="hd">
        <div>
          <h1>akashaProxy</h1>
          <p className="hd-sub">Mihomo 内核 · 终端透明代理</p>
        </div>
        <button className="icon-btn" onClick={refresh} disabled={loading || busy} aria-label="刷新">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            style={{ animation: loading || busy ? 'spin 1s linear infinite' : undefined }}>
            <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      {snap.error && (
        <div className="errbar">
          <span>{snap.error}</span>
          <button className="mini" onClick={refresh}>重试</button>
        </div>
      )}

      <section className={`hero${running ? '' : ' hero-off'}`}>
        <div className="hero-top">
          <span className="status">
            <span className={running ? 'dot dot-on' : 'dot'} />
            {running ? '运行中' : '已停止'}
          </span>
          {running && snap.pid !== null ? <span className="meta">PID {snap.pid}</span> : <span className="meta">未接管流量</span>}
        </div>
        <div className="hero-body">
          <h2>{running ? 'Mihomo 运行正常' : 'Mihomo 已停止'}</h2>
          <p>{running ? `内核 ${version} · ${panel.takeover} 接管` : '启动后终端流量将按配置分流'}</p>
        </div>
        <button
          className={`hero-btn${running ? ' is-stop' : ''}`}
          disabled={loading || busy}
          onClick={() => (running ? stopMihomo() : startMihomo())}
        >
          {busy ? '处理中…' : running ? '停止代理' : '启动代理'}
        </button>
      </section>

      <div className="grid">
        <button className="tile tile-wide" disabled={!running || !panel.url} onClick={() => panel.url && (window.location.href = panel.url)}>
          <span className="tile-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="14" rx="3" />
              <path d="M8 20h8" strokeLinecap="round" />
            </svg>
          </span>
          <span className="tile-text">
            <strong>网页面板</strong>
            <em>{running ? 'zashboard 控制台' : '需先启动内核'}</em>
          </span>
          <svg className="tile-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      <section className="card">
        <div className="card-head">设置</div>
        <div className="row">
          <span className="row-key">代理模式</span>
          <div className="seg">
            <button
              className={snap.mode === 'blacklist' ? 'on' : ''}
              onClick={() => changeMode('blacklist')}
              disabled={busy || !snap.configOk}
            >
              黑名单
            </button>
            <button
              className={snap.mode === 'whitelist' ? 'on' : ''}
              onClick={() => changeMode('whitelist')}
              disabled={busy || !snap.configOk}
            >
              {modeConfirm ? '确认？' : '白名单'}
            </button>
          </div>
        </div>
        <div className="row">
          <span className="row-key">UDP 转发</span>
          <button className={`switch${snap.udp ? ' on' : ''}`} onClick={() => toggleSetting('udp')} aria-label="UDP"><i /></button>
        </div>
        <div className="row">
          <span className="row-key">禁用 IPv6</span>
          <button className={`switch${snap.ipv6Off ? ' on' : ''}`} onClick={() => toggleSetting('ipv6Off')} aria-label="禁用 IPv6"><i /></button>
        </div>
        <div className="row">
          <span className="row-key">开机自启</span>
          <button className={`switch${snap.selfStart ? ' on' : ''}`} onClick={() => toggleSetting('selfStart')} aria-label="开机自启"><i /></button>
        </div>
        <p className="hint">
          {snap.mode === 'whitelist'
            ? '白名单：只有下面列表里的应用走代理，其他全部直连。'
            : snap.mode === 'blacklist'
              ? '黑名单：下面列表里的应用不走代理。'
              : `未知模式：${snap.modeRaw || '—'}`}
          {modeConfirm ? ' 再点一次「确认？」才会切换，切换后列表语义会反转，必须重启内核。' : ''}
        </p>
        <div className="btn-row">
          <button className="btn" disabled={busy} onClick={doReload}>重载配置</button>
          <button className="btn btn-primary" disabled={busy} onClick={doRestart}>重启并验证</button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          应用{modeLabel === '白名单' ? '代理' : '排除'}列表
          <span className="count">{apps.length}</span>
        </div>
        <div className="chips">
          {apps.map((pkg) => (
            <button key={pkg} className={`appchip${confirmApp === pkg ? ' danger' : ''}`} onClick={() => removeApp(pkg)}>
              {pkg}
              <em>{confirmApp === pkg ? '再点确认' : '×'}</em>
            </button>
          ))}
          {apps.length === 0 && <p className="empty">还没有条目</p>}
        </div>
        <div className="inline-form">
          <input className="input" placeholder="com.example.app" value={appInput} onChange={(e) => setAppInput(e.target.value)} spellCheck={false} />
          <button className="btn btn-primary" disabled={busy || !appInput.trim()} onClick={() => { addAppByName(appInput); setAppInput('') }}>添加</button>
        </div>
        <button className="link" onClick={() => { if (!pickerOpen && installed.length === 0) loadInstalled(); setPickerOpen(!pickerOpen) }}>
          {pickerOpen ? '收起已安装应用' : '从已安装应用中选择'}
        </button>
        {pickerOpen && (
          <>
            <input className="input" placeholder="筛选包名…" value={filter} onChange={(e) => setFilter(e.target.value)} spellCheck={false} />
            <div className="applist">
              {filteredInstalled.map((pkg) => (
                <button key={pkg} className={`appitem${apps.includes(pkg) ? ' added' : ''}`}
                  onClick={() => { if (apps.includes(pkg)) removeApp(pkg); else addAppByName(pkg) }}>
                  <span>{pkg}</span>
                  {apps.includes(pkg) && <em>已加入</em>}
                </button>
              ))}
              {filteredInstalled.length === 0 && <p className="empty">没找到应用（首次加载稍等几秒）</p>}
            </div>
          </>
        )}
        <p className="hint">改动写入 packages.list，模块重启时生成 tun 排除/包含规则，所以要重启内核才生效。</p>
      </section>

      <section className="card">
        <div className="card-head">
          订阅
          <button className="mini" disabled={usageBusy || busy || providers.length === 0} onClick={queryUsage}>
            {usageBusy ? '查询中…' : '查用量'}
          </button>
        </div>
        {providers.map((p) => {
          const u = usage[p.name]
          return (
            <div className="prov" key={p.name}>
              <div className="prov-top">
                <span className="prov-name">{p.name}</span>
                <div className="prov-actions">
                  <button className="mini" onClick={() => { setEditingName(p.name); setEditUrl(p.url) }}>编辑</button>
                  <button className={`mini${confirmProv === p.name ? ' danger' : ''}`} onClick={() => removeProviderByName(p.name)}>
                    {confirmProv === p.name ? '确认删除' : '删除'}
                  </button>
                </div>
              </div>
              {editingName === p.name ? (
                <div className="inline-form">
                  <input className="input mono" value={editUrl} onChange={(e) => setEditUrl(e.target.value)} spellCheck={false} />
                  <button className="btn btn-primary" disabled={busy} onClick={() => saveProviderUrl(p.name)}>保存</button>
                  <button className="btn" onClick={() => setEditingName(null)}>取消</button>
                </div>
              ) : (
                <p className="prov-url">{p.url ? hostOf(p.url) : '—'}</p>
              )}
              {u && (u.total || u.expire) && (
                <p className="prov-usage">
                  {u.total ? `${fmtBytes((u.upload ?? 0) + (u.download ?? 0))} / ${fmtBytes(u.total)}` : ''}
                  {u.expire ? `${u.total ? ' · ' : ''}${fmtDays(u.expire)}` : ''}
                </p>
              )}
            </div>
          )
        })}
        {providers.length === 0 && <p className="empty">没有读到订阅</p>}

        <div className="add-prov">
          <p className="sub-title">新增订阅</p>
          <input className="input" placeholder="名称，例如 新机场" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <input className="input mono" placeholder="订阅链接 https://…" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} spellCheck={false} />
          <button className="btn btn-primary" disabled={busy || !newName.trim() || !newUrl.trim()} onClick={addProvider}>添加</button>
        </div>
        <p className="hint">订阅是直接改 config.yaml 的 proxy-providers 段；写入前用内核 `-t` 预检，不通过就不落盘。新增会克隆现有订阅的完整字段，不依赖锚点。</p>
      </section>

      <section className="card">
        <div className="card-head">设备信息</div>
        <div className="row">
          <span className="row-key">机型</span>
          <span className="row-val">{snap.model}</span>
        </div>
        <div className="row">
          <span className="row-key">系统</span>
          <span className="row-val">{snap.sysName}</span>
        </div>
        <div className="row">
          <span className="row-key">内核</span>
          <button className="row-val mono-val val-toggle" onClick={() => setKernelOpen(!kernelOpen)}>
            {kernelOpen ? snap.kernel : shortKernel(snap.kernel)}
          </button>
        </div>
        <div className="row">
          <span className="row-key">Root 框架</span>
          <span className="row-val">
            {snap.rootFw}
            {snap.rootVer && <span className="val-sub">{snap.rootVer}</span>}
          </span>
        </div>
      </section>

      <section className="card">
        <div className="card-head">模块信息</div>
        <div className="row">
          <span className="row-key">Mihomo 版本</span>
          <span className={`chip${version !== '未知' ? '' : ' chip-warn'}`}>{version}</span>
        </div>
        <div className="row">
          <span className="row-key">模块版本</span>
          <span className={`chip${snap.moduleVersion ? '' : ' chip-warn'}`}>{snap.moduleVersion || '未知'}</span>
        </div>
        <div className="row">
          <span className="row-key">接管方式</span>
          <span className="row-val">{panel.takeover}</span>
        </div>
        <div className="row">
          <span className="row-key">应用模式</span>
          <span className="row-val">{modeLabel}</span>
        </div>
        <div className="row">
          <span className="row-key">配置规模</span>
          <span className="row-val">
            {stats ? `${stats.groups} 分组 / ${stats.rules} 规则 / ${stats.providers} 订阅` : '—'}
          </span>
        </div>
        <div className="row">
          <span className="row-key">内核更新</span>
          <div className="prov-actions">
            <button className="mini" disabled={kernelBusy} onClick={checkKernelUpdate}>
              {kernelBusy ? '处理中…' : '检查'}
            </button>
            {latestKernel && latestKernel !== version && (
              <button className="mini mini-primary" disabled={kernelBusy} onClick={installKernel}>
                更新到 {latestKernel}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">维护</div>
        <div className="btn-row">
          <button className="btn" disabled={selfBusy} onClick={runSelftest}>
            {selfBusy ? '自检中…' : '一键自检'}
          </button>
          <button className="btn" disabled={!!maintBusy} onClick={backupConfig}>
            {maintBusy === 'backup' ? '备份中…' : '备份配置'}
          </button>
        </div>
        <div className="btn-row">
          <button
            className={`btn${confirmRollback ? ' btn-danger' : ''}`}
            disabled={!!maintBusy}
            onClick={rollbackKernel}
          >
            {maintBusy === 'rollback' ? '回滚中…' : confirmRollback ? '确认回滚？' : '回滚内核'}
          </button>
          <button
            className={`btn${confirmRestore ? ' btn-danger' : ''}`}
            disabled={!!maintBusy}
            onClick={restoreConfig}
          >
            {maintBusy === 'restore' ? '恢复中…' : confirmRestore ? '确认恢复？' : '恢复最近备份'}
          </button>
        </div>
        {selfOut && <pre className="log">{selfOut}</pre>}
        <p className="hint">
          自检只读不改状态（PASS/FAIL/WARN 计数在末尾）。回滚把 kernel/mihomo.bak 换回正式位置，恢复用
          /sdcard/Download 下最新的备份，写入前先过内核 -t 预检，两项都会重启内核。
        </p>
      </section>

      {snap.log && (
        <section className="card card-log">
          <div className="log-head">
            <span className="log-title">运行日志</span>
            <div className="log-actions">
              <button className="ghost" onClick={() => setLogOpen(!logOpen)}>
                {logOpen ? '收起' : '展开'}
                <Chevron open={logOpen} />
              </button>
            </div>
          </div>
          {logOpen && <pre className="log">{snap.log}</pre>}
          {!logOpen && <p className="log-hint">最近 100 行，点击展开查看</p>}
        </section>
      )}

      <div className="footnote">
        <span>更新于 {updatedAt || '—'}</span>
        <button className="ghost ghost-danger" onClick={deleteCache}>清除缓存</button>
      </div>
    </main>
  )
}
