'use client'

import yaml from 'js-yaml'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MIHOMO_PATH } from './consts'
import { checkKernelCmd, installKernelCmd } from '../lib/kernel_cmd'
import { nextPaint, runRoot, runRootOk, safeToast as toast, shQuote, utf8ToBase64, writeFileAtomic } from '../lib/ksu'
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
type Tab = 'home' | 'sub' | 'app' | 'maint'
type RunKind = '' | 'start' | 'stop' | 'restart' | 'reload' | 'kcheck' | 'kinstall' | 'usage'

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

const USAGE_KEY = 'akaUsage'

/** 用量（含到期时间）记下查询时刻复用，重新打开 WebUI 不用每次都重新请求 */
function saveUsage(usage: Record<string, ProviderUsage>) {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(USAGE_KEY, JSON.stringify({ at: Date.now(), usage }))
  } catch {
    /* 忽略配额问题 */
  }
}

function loadUsage(): { at: number; usage: Record<string, ProviderUsage> } | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(USAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { at?: number; usage?: Record<string, ProviderUsage> } | null
    if (!parsed || typeof parsed.at !== 'number' || !parsed.usage || typeof parsed.usage !== 'object') return null
    return { at: parsed.at, usage: parsed.usage }
  } catch {
    return null
  }
}

function fmtClock(ts: number): string {
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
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

/* ---------- 图标 ---------- */

const PATHS = {
  home: 'M4 10.6 12 4l8 6.6V19a1.5 1.5 0 0 1-1.5 1.5H14.6v-5.2H9.4v5.2H5.5A1.5 1.5 0 0 1 4 19z',
  sub: 'M4 6.5h16M4 12h16M4 17.5h10',
  app: 'M4.5 5h5.2v5.2H4.5zM14.3 5h5.2v5.2h-5.2zM4.5 13.8h5.2V19H4.5zM14.3 13.8h5.2V19h-5.2z',
  maint:
    'M14.6 6.4a4.1 4.1 0 0 0-5.3 5.3L4 17v3h3l5.3-5.3a4.1 4.1 0 0 0 5.3-5.3l-2.5 2.5-2.4-.6-.6-2.4z',
  refresh: 'M20 12a8 8 0 1 1-2.4-5.7M20 3.8v4.8h-4.8',
  globe:
    'M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6M3.4 9.2h17.2M3.4 14.8h17.2M12 3.2c2.4 2.5 3.7 5.4 3.7 8.8s-1.3 6.3-3.7 8.8c-2.4-2.5-3.7-5.4-3.7-8.8S9.6 5.7 12 3.2z',
  reload: 'M4.5 12a7.5 7.5 0 0 1 12.9-5.2M19.5 12a7.5 7.5 0 0 1-12.9 5.2M17.6 3.6v3.6H14M6.4 20.4v-3.6H10',
  power: 'M12 3.8v8.4M7.6 6.9a7.4 7.4 0 1 0 8.8 0',
  check: 'M5 12.6l4.4 4.4L19 7.6',
  trash: 'M4.8 7h14.4M9.4 7V4.8h5.2V7M7 7l.9 12.2h8.2L17 7',
  edit: 'M4.5 19.5h4L19 9l-4-4L4.5 15.5z',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 4.2a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6M20 20l-3.9-3.9',
  right: 'M9.5 6l6 6-6 6',
  down: 'M6 9.5l6 6 6-6',
  shield: 'M12 3.4l7 2.9v5.9c0 4.1-2.9 7.4-7 8.9-4.1-1.5-7-4.8-7-8.9V6.3z',
  info: 'M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6M12 11.2v5M12 7.6v.6',
  download: 'M12 4.2v10.6M7.6 10.6 12 15l4.4-4.4M5 19.2h14',
  log: 'M5 6.2h14M5 11.4h14M5 16.6h9',
  bolt: 'M13.2 3.2 5.4 13.8h5.6l-.8 7 7.8-10.6h-5.6z',
  copy: 'M9 9h9.5v9.5H9zM6 15H4.5V4.5H15V6',
} as const

type IconName = keyof typeof PATHS

function Ic({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

/* ---------- 基础组件 ---------- */

function Switch({
  on,
  onClick,
  label,
  disabled,
}: {
  on: boolean
  onClick: () => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      className={`sw${on ? ' on' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <i />
    </button>
  )
}

function Row({
  icon,
  title,
  sub,
  value,
  right,
  last,
}: {
  icon?: IconName
  title: string
  sub?: string
  value?: string
  right?: ReactNode
  last?: boolean
}) {
  return (
    <div className={`row${last ? ' last' : ''}`}>
      {icon && (
        <span className="row-ic">
          <Ic name={icon} size={18} />
        </span>
      )}
      <span className="row-main">
        <span className="row-title">{title}</span>
        {sub && <span className="row-sub">{sub}</span>}
      </span>
      {value !== undefined && <span className="row-val">{value}</span>}
      {right}
    </div>
  )
}

function Card({ title, extra, children }: { title?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {title && (
        <div className="card-hd">
          <h3>{title}</h3>
          {extra}
        </div>
      )}
      {children}
    </section>
  )
}

function Pill({ kind, children }: { kind: 'ok' | 'warn' | 'off'; children: ReactNode }) {
  return <span className={`pill pill-${kind}`}>{children}</span>
}

/* ---------- 页面 ---------- */

export default function Home() {
  const [tab, setTab] = useState<Tab>('home')
  /** 正在滑出的旧标签页；过渡结束后清空，避免两块内容同时占着页面 */
  const [outTab, setOutTab] = useState<Tab | null>(null)
  /** 滑动方向：f = 往右边的页走（新内容从右边进来），b = 往回走 */
  const [dir, setDir] = useState<'f' | 'b'>('f')
  const outTimer = useRef<number | null>(null)
  const [snap, setSnap] = useState<Snapshot>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [runBusy, setRunBusy] = useState<RunKind>('')
  const [runSecs, setRunSecs] = useState(0)
  const [updatedAt, setUpdatedAt] = useState('')
  const [logOpen, setLogOpen] = useState(false)

  const [apps, setApps] = useState<string[]>([])
  const [providers, setProviders] = useState<Provider[]>([])
  const [stats, setStats] = useState<ConfigStats | null>(null)
  const [usage, setUsage] = useState<Record<string, ProviderUsage>>({})
  const [usageAt, setUsageAt] = useState(0)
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

  /** 删掉某条订阅的用量缓存：改链接 / 删订阅后旧数字不再有效 */
  const dropUsage = (name: string) => {
    if (!(name in usage)) return
    const next = { ...usage }
    delete next[name]
    setUsage(next)
    saveUsage(next)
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
    const cachedUsage = loadUsage()
    if (cachedUsage) {
      setUsage(cachedUsage.usage)
      setUsageAt(cachedUsage.at)
    }
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 等待遮罩上的秒表：让人知道是在等，而不是界面卡死
  useEffect(() => {
    if (!runBusy) {
      setRunSecs(0)
      return
    }
    const t = window.setInterval(() => setRunSecs((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [runBusy])

  const running = snap.running
  const version = versionOf(snap.mihomoLine) ?? '未知'
  const panel = panelOf(snap.runConfigText, snap.configText)
  const modeLabel = snap.mode === 'whitelist' ? '白名单' : snap.mode === 'blacklist' ? '黑名单' : snap.modeRaw || '未知'
  const selfSummary = (() => {
    const m = selfOut.match(/PASS=(\d+)\s+FAIL=(\d+)\s+WARN=(\d+)/)
    return m ? { pass: Number(m[1]), fail: Number(m[2]), warn: Number(m[3]) } : null
  })()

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
    if (await commitApps([...apps, pkg])) {
      setAppInput('')
      toast('已添加，重启内核后生效')
    }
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
    if (!pickerOpen) {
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
    setPickerOpen(!pickerOpen)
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
      dropUsage(name) // 链接换了，旧用量不再对应当前订阅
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
      dropUsage(name)
      await afterConfigWrite('已删除')
    } else {
      toast('删除失败：' + res.message.slice(0, 160))
    }
    setBusy(false)
  }

  const queryUsage = async () => {
    if (usageBusy || providers.length === 0) return
    setUsageBusy(true)
    setRunBusy('usage')
    await nextPaint() // 遮罩先上屏，再发可能阻塞的 exec
    try {
      // 每家机场一个子 shell 并发请求，各写各的临时文件，最后按订阅顺序拼回来。
      // 原来是串行，7 家 × 最长 6 秒最坏要等 40 多秒；并发后总耗时约等于一次 6 秒超时。
      const jobs = providers
        .map((p, i) => {
          const idx = String(i).padStart(2, '0')
          return `( printf '%s|' ${shQuote(p.name)}; curl -s -A 'clash.meta' -D - -o /dev/null --max-time 6 -L ${shQuote(p.url)} 2>/dev/null | grep -i '^subscription-userinfo' | tail -n 1; printf '${SEP}' ) > "\${T}.${idx}" 2>/dev/null &`
        })
        .join('\n')
      const script = `T="${MIHOMO_PATH}/run/usage.$$"
mkdir -p '${MIHOMO_PATH}/run'
rm -f "\${T}".* 2>/dev/null
${jobs}
wait
cat "\${T}".* 2>/dev/null
rm -f "\${T}".*
echo`
      const res = await runRoot(script)
      const result: Record<string, ProviderUsage> = {}
      for (const chunk of res.out.split(SEP)) {
        if (!chunk.trim()) continue
        const cut = chunk.indexOf('|')
        if (cut <= 0) continue
        const name = chunk.slice(0, cut)
        result[name] = { name, ...parseUserInfo(chunk.slice(cut + 1)) }
      }
      setUsage(result)
      setUsageAt(Date.now())
      saveUsage(result)
      const got = Object.values(result).filter((u) => u.total).length
      toast(got ? `已读取 ${got} 个机场的用量` : '没拿到用量信息，可能机场不返回该字段')
    } finally {
      setUsageBusy(false)
      setRunBusy('')
    }
  }

  /* ---------- 内核 ---------- */

  const checkKernelUpdate = async () => {
    if (kernelBusy) return
    setKernelBusy(true)
    setRunBusy('kcheck')
    await nextPaint()
    try {
      const res = await runRoot(checkKernelCmd(MIHOMO_PATH))
      const out = res.out.trim()
      if (!out.startsWith('OK ')) {
        toast('查询失败：内核侧取不到 GitHub 版本号（镜像不通，或代理未就绪）')
        return
      }
      const latest = out.slice(3).trim()
      setLatestKernel(latest)
      if (latest === version) toast('当前已是最新内核 ' + latest)
      else toast('发现新版本 ' + latest + '，点右侧按钮更新')
    } finally {
      setKernelBusy(false)
      setRunBusy('')
    }
  }

  const installKernel = async () => {
    const target = latestKernel
    if (!target || kernelBusy) return
    if (!/^v?[0-9][0-9.]*$/.test(target)) {
      toast('版本号异常，已中止')
      return
    }
    setKernelBusy(true)
    setRunBusy('kinstall')
    await nextPaint() // 下载 21MB 可能要几十秒，先让遮罩和秒表上屏
    let ok = false
    try {
      const res = await runRoot(installKernelCmd(MIHOMO_PATH, target))
      const out = res.out.trim()
      if (out.startsWith('OK ')) {
        setLatestKernel(null)
        ok = true
      } else {
        toast(out.startsWith('FAIL ') ? out.slice(5) : '更新失败：' + (out.slice(-120) || '未知错误'))
      }
    } finally {
      setKernelBusy(false)
      setRunBusy('')
    }
    if (ok) {
      toast('内核已更新到 ' + target + '，正在重启')
      await doRestart()
    }
  }

  /* ---------- 维护 ---------- */

  const runSelftest = async () => {
    if (selfBusy) return
    setSelfBusy(true)
    await nextPaint() // 自检会连着跑几次 mihomo -t，先让「自检中…」上屏
    try {
      const res = await runRoot(`sh '${MIHOMO_PATH}/tools/selftest.sh' check 2>&1`)
      setSelfOut((res.out || res.err || '无输出').trim())
    } finally {
      setSelfBusy(false)
    }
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
[ -s "$F" ] && echo "OK $F" || echo "FAIL 备份失败，检查 /sdcard 可写"`)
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
    if (busy) return
    setBusy(true)
    setRunBusy('start')
    await nextPaint() // 先让遮罩上屏，再发可能同步阻塞的 exec
    try {
      const res = await runRoot(`sh '${MIHOMO_PATH}/tools/start.sh'`)
      if (res.errno !== 0) toast('启动失败：' + (res.out || res.err).slice(-140))
      else toast('代理已启动')
      await refresh()
    } finally {
      setRunBusy('')
      setBusy(false)
    }
  }

  const stopMihomo = async () => {
    if (busy) return
    setBusy(true)
    setRunBusy('stop')
    await nextPaint()
    try {
      const res = await runRoot(`sh '${MIHOMO_PATH}/tools/stop.sh'`)
      if (res.errno !== 0) toast('停止失败：' + (res.out || res.err).slice(-140))
      else toast('代理已停止')
      await refresh()
    } finally {
      setRunBusy('')
      setBusy(false)
    }
  }

  const doReload = async () => {
    if (busy) return
    setBusy(true)
    setRunBusy('reload')
    await nextPaint()
    try {
      const res = await reloadConfig()
      if (res.errno === 0) toast('配置已重载')
      else toast('重载失败：' + (res.out || res.err).slice(-140))
      await refresh()
    } finally {
      setRunBusy('')
      setBusy(false)
    }
  }

  const doRestart = async () => {
    if (busy) return
    setBusy(true)
    setRunBusy('restart')
    await nextPaint()
    try {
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
    } finally {
      setRunBusy('')
      setBusy(false)
    }
  }

  const deleteCache = async () => {
    const res = await runRoot(`sh '${MIHOMO_PATH}/tools/DeleteCache.sh'`)
    if (res.errno === 0) toast('缓存已清除')
    else toast('清除失败：' + (res.out || res.err).slice(-120))
  }

  const filteredInstalled = installed
    .filter((p) => (filter ? p.toLowerCase().includes(filter.toLowerCase()) : true))
    .slice(0, 120)

  const runMeta: Record<RunKind, { title: string; note: string }> = {
    '': { title: '', note: '' },
    start: {
      title: '正在启动代理',
      note: runSecs >= 6 ? '正在等待默认路由就绪，最长约 20 秒' : '正在拉起内核并接管流量',
    },
    stop: { title: '正在停止代理', note: '正在停止进程并清理 iptables 规则' },
    restart: { title: '正在重启内核', note: '停止后重新启动，随后会验证出口' },
    reload: { title: '正在重载配置', note: '正在让内核重新加载配置' },
    kcheck: { title: '正在检查内核更新', note: '向 GitHub 查询最新版本号（走镜像，单次最长约 15 秒）' },
    kinstall: { title: '正在更新内核', note: '正在下载 mihomo（约 21MB）并校验，完成后会自动重启，请勿退出' },
    usage: { title: '正在查询订阅用量', note: `并发请求 ${providers.length} 家订阅地址，单家超时 6 秒` },
  }
  const runTitle = runMeta[runBusy].title
  const runNote = runMeta[runBusy].note

  const tabs: { id: Tab; label: string; icon: IconName }[] = [
    { id: 'home', label: '概览', icon: 'home' },
    { id: 'sub', label: '订阅', icon: 'sub' },
    { id: 'app', label: '应用', icon: 'app' },
    { id: 'maint', label: '维护', icon: 'maint' },
  ]

  /** 切页：新旧两块同时在屏做左右滑动，结束后把旧块卸掉 */
  const switchTab = (next: Tab) => {
    if (next === tab) return
    const order: Tab[] = ['home', 'sub', 'app', 'maint']
    setDir(order.indexOf(next) > order.indexOf(tab) ? 'f' : 'b')
    if (outTimer.current !== null) {
      window.clearTimeout(outTimer.current)
      outTimer.current = null
    }
    // 系统开了「减少动态效果」时不走滑动：CSS 已经禁用动画，再留一层旧页会白白叠在上面 0.4 秒
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setOutTab(null)
      setTab(next)
      window.scrollTo({ top: 0 })
      return
    }
    setOutTab(tab)
    setTab(next)
    window.scrollTo({ top: 0 })
    outTimer.current = window.setTimeout(() => {
      setOutTab(null)
      outTimer.current = null
    }, 420)
  }

  useEffect(() => {
    return () => {
      if (outTimer.current !== null) window.clearTimeout(outTimer.current)
    }
  }, [])

  /* 四个标签页的内容都按 id 现算：切换时新旧两块要同时在屏，才能做左右滑动 */
  const renderPane = (id: Tab): ReactNode => (
    <>

        {/* ================= 概览 ================= */}
        {id === 'home' && (
          <>
            <section className={`status${running ? ' on' : ''}`}>
              <div className="status-top">
                <span className={`badge${running ? ' on' : ''}`}>
                  <i />
                  {running ? '运行中' : '已停止'}
                </span>
                <span className="status-meta">{running && snap.pid !== null ? `PID ${snap.pid}` : '未接管流量'}</span>
              </div>
              <div className="status-body">
                <span className={`ring${running ? ' on' : ''}`}>
                  <Ic name="power" size={26} />
                </span>
                <div className="status-text">
                  <h2>{running ? 'Mihomo 运行正常' : 'Mihomo 已停止'}</h2>
                  <p>{running ? `内核 ${version} · ${panel.takeover} 接管` : '启动后终端流量将按配置分流'}</p>
                </div>
              </div>
              <button
                className={`power-btn${running ? ' stop' : ''}`}
                disabled={loading || busy}
                onClick={() => (running ? stopMihomo() : startMihomo())}
              >
                {running ? '停止代理' : '启动代理'}
              </button>
            </section>

            <div className="quick">
              <button
                className="quick-item"
                disabled={!running || !panel.url}
                onClick={() => panel.url && (window.location.href = panel.url)}
              >
                <span className="quick-ic">
                  <Ic name="globe" size={20} />
                </span>
                <strong>网页面板</strong>
                <em>{running ? 'zashboard' : '需先启动'}</em>
              </button>
              <button className="quick-item" disabled={busy} onClick={doReload}>
                <span className="quick-ic">
                  <Ic name="reload" size={20} />
                </span>
                <strong>重载配置</strong>
                <em>不重启内核</em>
              </button>
              <button className="quick-item" disabled={busy} onClick={doRestart}>
                <span className="quick-ic">
                  <Ic name="bolt" size={20} />
                </span>
                <strong>重启并验证</strong>
                <em>顺带测出口</em>
              </button>
            </div>

            <Card title="设置">
              <div className="row">
                <span className="row-ic">
                  <Ic name="shield" size={18} />
                </span>
                <span className="row-main">
                  <span className="row-title">代理模式</span>
                  <span className="row-sub">
                    {snap.mode === 'whitelist' ? '只有列表内应用走代理' : snap.mode === 'blacklist' ? '列表内应用不走代理' : `未知模式：${snap.modeRaw || '—'}`}
                  </span>
                </span>
                <div className="seg" data-v={snap.mode === 'whitelist' ? 'w' : 'b'}>
                  <i className="seg-thumb" aria-hidden="true" />
                  <button className={snap.mode === 'blacklist' ? 'on' : ''} onClick={() => changeMode('blacklist')} disabled={busy || !snap.configOk}>
                    黑名单
                  </button>
                  <button className={snap.mode === 'whitelist' ? 'on' : ''} onClick={() => changeMode('whitelist')} disabled={busy || !snap.configOk}>
                    {modeConfirm ? '确认？' : '白名单'}
                  </button>
                </div>
              </div>
              <Row
                icon="globe"
                title="UDP 转发"
                sub="关闭后 UDP 流量不走代理"
                right={<Switch on={snap.udp} onClick={() => toggleSetting('udp')} label="UDP 转发" disabled={busy || !snap.configOk} />}
              />
              <Row
                icon="info"
                title="禁用 IPv6"
                sub="部分网络下可减少解析失败"
                right={<Switch on={snap.ipv6Off} onClick={() => toggleSetting('ipv6Off')} label="禁用 IPv6" disabled={busy || !snap.configOk} />}
              />
              <Row
                icon="power"
                title="开机自启"
                sub="随系统启动自动拉起内核"
                last
                right={<Switch on={snap.selfStart} onClick={() => toggleSetting('selfStart')} label="开机自启" disabled={busy || !snap.configOk} />}
              />
              {modeConfirm && <p className="hint warn">再点一次「确认？」才会切换。切换后应用列表语义会反转，必须重启内核。</p>}
            </Card>

            <Card title="模块信息">
              <Row icon="bolt" title="Mihomo 版本" value={version} />
              <Row icon="info" title="模块版本" value={snap.moduleVersion || '未知'} />
              <Row icon="globe" title="接管方式" value={panel.takeover} />
              <Row icon="shield" title="应用模式" value={modeLabel} />
              <Row
                icon="sub"
                title="配置规模"
                last
                value={stats ? `${stats.providers} 订阅 · ${stats.groups} 组 · ${stats.rules} 规则` : '—'}
              />
            </Card>

            <Card title="设备">
              <Row icon="info" title="机型" value={snap.model} />
              <Row icon="info" title="系统" value={snap.sysName} />
              <Row icon="bolt" title="内核" value={snap.kernel} />
              <Row icon="shield" title="Root 框架" last value={snap.rootFw + (snap.rootVer ? ` ${snap.rootVer}` : '')} />
            </Card>
          </>
        )}

        {/* ================= 订阅 ================= */}
        {id === 'sub' && (
          <>
            <Card
              title={`订阅 · ${providers.length}`}
              extra={
                <span className="sub-actions">
                  {usageAt > 0 && !usageBusy && <em className="stamp">{fmtClock(usageAt)} 更新</em>}
                  <button className="btn btn-ghost" onClick={queryUsage} disabled={usageBusy || providers.length === 0}>
                    {usageBusy ? '查询中…' : '查用量'}
                  </button>
                </span>
              }
            >
              {providers.length === 0 && <p className="empty">没有读到订阅，检查 config.yaml 的 proxy-providers 段</p>}
              {providers.map((p, idx) => {
                const u = usage[p.name]
                const used = u ? (u.upload ?? 0) + (u.download ?? 0) : undefined
                const pct = u?.total && used !== undefined ? Math.min(100, Math.round((used / u.total) * 100)) : null
                const editing = editingName === p.name
                return (
                  <div key={p.name} className={`prov${idx === providers.length - 1 ? ' last' : ''}`}>
                    <div className="prov-head">
                      <div className="prov-id">
                        <span className="prov-name">{p.name}</span>
                        <span className="prov-host">{hostOf(p.url)}</span>
                      </div>
                      {!editing && (
                        <div className="prov-tools">
                          <button
                            className="tool"
                            aria-label={`修改「${p.name}」的订阅链接`}
                            onClick={() => {
                              setEditingName(p.name)
                              setEditUrl(p.url)
                            }}
                            disabled={busy}
                          >
                            <Ic name="edit" size={16} />
                          </button>
                          <button
                            className={`tool${confirmProv === p.name ? ' danger' : ''}`}
                            aria-label={`删除订阅「${p.name}」`}
                            onClick={() => removeProviderByName(p.name)}
                            disabled={busy}
                          >
                            <Ic name="trash" size={16} />
                            {confirmProv === p.name && <span>再点确认</span>}
                          </button>
                        </div>
                      )}
                    </div>
                    {u && u.total ? (
                      <div className="usage">
                        <div className="usage-bar">
                          <i style={{ width: `${pct ?? 0}%` }} />
                        </div>
                        <div className="usage-text">
                          <span>
                            {fmtBytes(used)} / {fmtBytes(u.total)}
                          </span>
                          <span>{fmtDays(u.expire)}</span>
                        </div>
                      </div>
                    ) : u ? (
                      <p className="prov-note">机场没返回用量字段</p>
                    ) : null}
                    <div className="fold" data-open={editing ? '1' : '0'}>
                      <div className="prov-edit">
                        <input
                          className="input mono"
                          value={editUrl}
                          onChange={(e) => setEditUrl(e.target.value)}
                          placeholder="订阅链接 https://…"
                          spellCheck={false}
                        />
                        <div className="prov-actions">
                          <button className="btn btn-ghost" onClick={() => setEditingName(null)}>
                            取消
                          </button>
                          <button className="btn btn-primary" onClick={() => saveProviderUrl(p.name)} disabled={busy}>
                            保存
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </Card>

            <Card title="新增订阅">
              <div className="form">
                <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="名称，例如 新机场" />
                <input
                  className="input mono"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="订阅链接 https://…"
                  spellCheck={false}
                />
                <button className="btn btn-primary btn-block" onClick={addProvider} disabled={busy}>
                  <Ic name="plus" size={16} />
                  添加订阅
                </button>
              </div>
              <p className="hint">
                订阅直接改 config.yaml 的 proxy-providers 段；写入前用内核 -t 预检，不通过就不落盘。新增会克隆现有订阅的完整字段，不依赖锚点。
              </p>
            </Card>
          </>
        )}

        {/* ================= 应用 ================= */}
        {id === 'app' && (
          <>
            <Card
              title={`${modeLabel === '白名单' ? '应用代理' : '应用排除'} · ${apps.length}`}
              extra={<Pill kind={snap.mode === 'whitelist' ? 'warn' : 'ok'}>{modeLabel}</Pill>}
            >
              <div className="chips">
                {apps.map((pkg) => (
                  <button key={pkg} className={`chip${confirmApp === pkg ? ' danger' : ''}`} onClick={() => removeApp(pkg)}>
                    {pkg}
                    <em>{confirmApp === pkg ? '再点确认' : '×'}</em>
                  </button>
                ))}
                {apps.length === 0 && <p className="empty">还没有条目</p>}
              </div>
              <div className="form-row">
                <input
                  className="input mono"
                  value={appInput}
                  onChange={(e) => setAppInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addAppByName(appInput)}
                  placeholder="com.example.app"
                  spellCheck={false}
                />
                <button className="btn btn-primary" onClick={() => addAppByName(appInput)} disabled={!appInput.trim()}>
                  添加
                </button>
              </div>
              <button className="btn btn-ghost btn-block" onClick={loadInstalled}>
                <Ic name={pickerOpen ? 'down' : 'search'} size={16} />
                {pickerOpen ? '收起应用列表' : '从已安装应用中选择'}
              </button>
              <div className="fold" data-open={pickerOpen ? '1' : '0'}>
                <div className="picker">
                  <input
                    className="input"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="搜索包名"
                    spellCheck={false}
                  />
                  <div className="picker-list">
                    {filteredInstalled.map((pkg) => (
                      <button
                        key={pkg}
                        className={`picker-item${apps.includes(pkg) ? ' added' : ''}`}
                        onClick={() => addAppByName(pkg)}
                      >
                        <span>{pkg}</span>
                        {apps.includes(pkg) && <Ic name="check" size={16} />}
                      </button>
                    ))}
                    {filteredInstalled.length === 0 && <p className="empty">没有匹配的应用</p>}
                  </div>
                  {installed.length > 120 && <p className="hint">只显示前 120 个，用搜索缩小范围</p>}
                </div>
              </div>
              <p className="hint">
                改动写入 packages.list，模块重启时生成 TUN 排除/包含规则，所以要重启内核才生效。
                {modeLabel === '白名单' ? '白名单模式下，列表里的应用才走代理。' : '黑名单模式下，列表里的应用不走代理。'}
              </p>
            </Card>
          </>
        )}

        {/* ================= 维护 ================= */}
        {id === 'maint' && (
          <>
            <Card title="自检">
              <button className="btn btn-primary btn-block" onClick={runSelftest} disabled={selfBusy}>
                <Ic name="shield" size={16} />
                {selfBusy ? '自检中…' : '一键自检'}
              </button>
              <p className="hint">只读不改状态，会依次检查内核、端口、TUN/iptables、DNS 与出口，末尾给出 PASS/FAIL/WARN 计数。</p>
              <div className="fold" data-open={selfOut ? '1' : '0'}>
                <div>
                  {selfSummary && (
                    <div className="self-sum">
                      <span className={`pill ${selfSummary.fail ? 'pill-off' : 'pill-ok'}`}>PASS {selfSummary.pass}</span>
                      <span className={`pill ${selfSummary.fail ? 'pill-warn' : 'pill-off'}`}>FAIL {selfSummary.fail}</span>
                      <span className={`pill ${selfSummary.warn ? 'pill-warn' : 'pill-off'}`}>WARN {selfSummary.warn}</span>
                    </div>
                  )}
                  <pre className="log full">{selfOut}</pre>
                </div>
              </div>
            </Card>

            <Card title="配置备份">
              <div className="btn-grid">
                <button className="btn" onClick={backupConfig} disabled={!!maintBusy}>
                  <Ic name="copy" size={16} />
                  {maintBusy === 'backup' ? '备份中…' : '备份到 /sdcard'}
                </button>
                <button className={`btn${confirmRestore ? ' danger' : ''}`} onClick={restoreConfig} disabled={!!maintBusy}>
                  <Ic name="download" size={16} />
                  {maintBusy === 'restore' ? '恢复中…' : confirmRestore ? '再点确认恢复' : '恢复最近备份'}
                </button>
              </div>
              <p className="hint">备份包含 config.yaml、clash.config、clash.env、packages.list。恢复前会用内核 -t 预检，不通过就不写入，随后自动重启。</p>
            </Card>

            <Card title="内核">
              <Row icon="bolt" title="当前内核" value={version} />
              <Row
                icon="download"
                title="内核更新"
                sub={latestKernel && latestKernel !== version ? `发现新版本 ${latestKernel}` : '从 GitHub 拉最新稳定版'}
                last
                right={
                  <span className="row-btns">
                    <button className="btn btn-ghost" onClick={checkKernelUpdate} disabled={kernelBusy}>
                      {kernelBusy ? '…' : '检查'}
                    </button>
                    {latestKernel && latestKernel !== version && (
                      <button className="btn btn-primary" onClick={installKernel} disabled={kernelBusy}>
                        更新
                      </button>
                    )}
                  </span>
                }
              />
              <div style={{ marginTop: 12 }}>
                <button className={`btn btn-block${confirmRollback ? ' danger' : ''}`} onClick={rollbackKernel} disabled={!!maintBusy}>
                  <Ic name="reload" size={16} />
                  {maintBusy === 'rollback' ? '回滚中…' : confirmRollback ? '再点确认回滚' : '回滚到上一版内核'}
                </button>
              </div>
              <p className="hint">更新前会自动把现有内核备份为 mihomo.bak；回滚就是把它换回来，两项都会重启内核。</p>
            </Card>

            <Card
              title="运行日志"
              extra={
                <button className="link" onClick={() => setLogOpen(!logOpen)}>
                  {logOpen ? '收起' : '展开'}
                </button>
              }
            >
              <p className="hint">内核最近 100 行输出，默认收起。</p>
              <div className="fold" data-open={logOpen ? '1' : '0'}>
                <div>
                  <pre className="log">{snap.log || '（暂无日志）'}</pre>
                </div>
              </div>
              <div style={{ marginTop: 4 }}>
                <button className="btn btn-ghost btn-block" onClick={deleteCache}>
                  <Ic name="trash" size={16} />
                  清除缓存
                </button>
              </div>
              <p className="hint">清除缓存会丢掉已选节点和 fake-ip 记录，一般只在节点异常时用。</p>
            </Card>
          </>
        )}
            </>
  )

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-title">
          <h1>akashaProxy</h1>
          <p>{updatedAt ? `更新于 ${updatedAt}` : 'Mihomo 内核 · 终端透明代理'}</p>
        </div>
        <button className="icon-btn" onClick={refresh} disabled={loading || busy} aria-label="刷新">
          <span className={loading || busy ? 'spin' : ''}>
            <Ic name="refresh" size={20} />
          </span>
        </button>
      </header>

      {snap.error && (
        <div className="errbar">
          <Ic name="info" size={16} />
          <span>{snap.error}</span>
          <button className="link" onClick={refresh}>
            重试
          </button>
        </div>
      )}

      <main className="page">
        <div className="track" data-dir={dir}>
          {outTab && outTab !== tab && (
            <div className="pane out" key={`out-${outTab}`} aria-hidden="true">
              {renderPane(outTab)}
            </div>
          )}
          <div className="pane in" key={`in-${tab}`}>
            {renderPane(tab)}
          </div>
        </div>
      </main>

      <nav className="tabbar">
        {tabs.map((t) => (
          <button key={t.id} className={`tab${tab === t.id ? ' on' : ''}`} onClick={() => switchTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <Ic name={t.icon} size={22} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {/* 全局等待遮罩：常驻 DOM，只切 data-on；显示时不新建节点、不触发重新布局 */}
      <div className="scrim" data-on={runBusy ? '1' : '0'} role="status" aria-live="polite" aria-busy={runBusy ? 'true' : 'false'}>
        <div className="scrim-box">
          <span className="spinner" aria-hidden="true" />
          <strong>{runTitle}</strong>
          <em>{runNote}</em>
          <span className="scrim-sec">{runSecs > 0 ? `已等待 ${runSecs} 秒` : '请稍候'}</span>
          <div className="scrim-bar" aria-hidden="true">
            <i />
          </div>
        </div>
      </div>
    </div>
  )
}
