import { ref, computed, watch, nextTick } from 'vue';
import { setThemeMode as miuixSetThemeMode } from 'miuix-vue';
import type {
  AccentKey, AppItem, BackupFile, ConfirmSpec, CoreMode, DeviceSnapshot, ProxyGroupInfo,
  SheetSpec, SubscriptionInfo, ThemeMode, ToastItem, TrafficSample,
} from './types';
import { DATA_DIR, isRealKsu, parsePackagesText, readDeviceSnapshot, runRoot, writeFileAtomic, shQuote, loadAppCandidates, isCoreProcessAlive, cleanupStaleTunRules, collectKernelDiagnostics, enableNativeEdgeToEdge } from './bridge';
import { MihomoApi } from './mihomoApi';
import { DemoEngine } from './demo';
import { addProvider, deleteProvider, listProviders, setClashConfigVar, setProviderUrl } from './yamlEdit';
import { labelForPackage } from './appMeta';

const CACHE_USAGE_KEY = 'aka_sub_usage_v2';
let fileWriteChain: Promise<unknown> = Promise.resolve();
function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = fileWriteChain.then(task, task);
  fileWriteChain = next.then(() => undefined, () => undefined);
  return next;
}

export interface SelftestState {
  pass: number; fail: number; warn: number;
  items: Array<{ kind: 'pass' | 'warn' | 'fail'; text: string }>;
  raw: string; ts: number;
}

export const isDemo = !isRealKsu();
const demo: DemoEngine | null = isDemo ? new DemoEngine() : null;

export const ready = ref(false);
export const snap = ref<DeviceSnapshot | null>(null);
export const running = ref<boolean | null>(null);
export const upSpeed = ref(0);
export const downSpeed = ref(0);
export const connCount = ref(0);
export const history = ref<TrafficSample[]>([]);
export const coreMode = ref<CoreMode>('rule');
export const groups = ref<ProxyGroupInfo[]>([]);
export const delays = ref<Map<string, number | null>>(new Map());
export const apiOnline = ref(false);
export const subs = ref<SubscriptionInfo[]>([]);
export const pendingReboot = ref(false);
export const busyKeys = ref<Set<string>>(new Set());
export const themeMode = ref<ThemeMode>('system');
export const accent = ref<AccentKey>('blue');
export const isDarkResolved = ref(false);

const ACCENT_HEX: Record<AccentKey, string> = { blue: '#3482ff', green: '#19b06b', orange: '#f47d2b', purple: '#7a5af8' };
export const sheet = ref<SheetSpec>(null);
export const confirmSpec = ref<ConfirmSpec | null>(null);
export const toasts = ref<ToastItem[]>([]);
export const logText = ref('');
export const selftest = ref<SelftestState | null>(null);
export const backups = ref<BackupFile[]>([]);
export const usageBusyAll = ref(false);
export const usageBusyName = ref<string | null>(null);
export const packagesText = ref('');

export const modeValue = computed(() => snap.value?.configValues.mode || 'blacklist');
export const subUrlMap = computed(() => {
  const m: Record<string, string> = {};
  for (const s of subs.value) m[s.name] = s.url;
  return m;
});

let toastId = 1;
let apiRef: MihomoApi | null = null;
let deadCleanDone = false;
let lastConn: { up: number; down: number; ts: number } | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let modalGuardInFlight = false;
let prevModalCount = 0;
let popClosedCount = 0;
let expectedPop = 0;
let inited = false;

export function setBusy(key: string, on: boolean) {
  const next = new Set(busyKeys.value);
  if (on) next.add(key); else next.delete(key);
  busyKeys.value = next;
}

export function pushToast(text: string, actionLabel?: string, onAction?: () => void) {
  const id = toastId++;
  toasts.value = [...toasts.value.slice(-2), { id, text, actionLabel, onAction }];
  const isError = /失败|异常|错误|未通过|拒绝|超时|未连通/.test(text);
  const duration = actionLabel ? 5200 : isError ? 4800 : 2600;
  setTimeout(() => { toasts.value = toasts.value.filter((t) => t.id !== id); }, duration);
}

export function openSheet(s: SheetSpec) { sheet.value = s; }
export function closeSheet() { sheet.value = null; }
export function askConfirm(c: ConfirmSpec) { confirmSpec.value = c; }
export function closeConfirm() { confirmSpec.value = null; }

export function applyThemeAndStatusBar(m: ThemeMode) {
  const dark = m === 'dark' || (m === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  isDarkResolved.value = dark;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  // 同步 miuix-vue 内部主题类（.m-theme-dark），保证 Switch / ProgressIndicator 等组件拿到正确的明暗变量
  miuixSetThemeMode(m);
  syncMiuixPrimary();
  nextTick(() => {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (bg) {
      let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (!meta) { meta = document.createElement('meta'); meta.setAttribute('name', 'theme-color'); document.head.appendChild(meta); }
      meta.removeAttribute('media');
      meta.setAttribute('content', bg);
    }
  });
}

function syncMiuixPrimary() {
  // 内联写 --m-color-primary，覆盖 :root 与 .m-theme-dark 默认值，让 miuix-vue 组件跟随自定义强调色
  document.documentElement.style.setProperty('--m-color-primary', ACCENT_HEX[accent.value] || ACCENT_HEX.blue);
  document.documentElement.style.setProperty('--m-color-on-primary', '#ffffff');
}

export function setThemeMode(m: ThemeMode) {
  themeMode.value = m;
  try { localStorage.setItem('aka_theme_mode', m); } catch { /* ignore */ }
  applyThemeAndStatusBar(m);
}

export function setAccent(a: AccentKey) {
  accent.value = a;
  try { localStorage.setItem('aka_accent', a); } catch { /* ignore */ }
  document.documentElement.dataset.accent = a;
  syncMiuixPrimary();
}

function setupHistoryBack() {
  const onPopState = () => {
    if (expectedPop > 0) { expectedPop -= 1; return; }
    if (confirmSpec.value) {
      popClosedCount += 1;
      confirmSpec.value = null;
    } else if (sheet.value && !modalGuardInFlight) {
      modalGuardInFlight = true;
      popClosedCount += 1;
      try { window.history.pushState({ __akaGuard: true }, ''); } catch { /* ignore */ }
      window.dispatchEvent(new Event('aka:sheet-back'));
    }
  };
  window.addEventListener('popstate', onPopState);
  watch(() => (sheet.value ? 1 : 0) + (confirmSpec.value ? 1 : 0), (mc) => {
    const prev = prevModalCount;
    prevModalCount = mc;
    if (mc > prev) {
      for (let i = 0; i < mc - prev; i++) { try { window.history.pushState({ __akaModal: mc }, ''); } catch { /* ignore */ } }
    } else if (mc < prev) {
      const wasBack = modalGuardInFlight;
      modalGuardInFlight = false;
      let diff = prev - mc;
      const covered = Math.min(diff, popClosedCount);
      popClosedCount -= covered;
      diff -= covered;
      if (wasBack) {
        try {
          if (window.history.state && window.history.state.__akaGuard) {
            expectedPop += 1;
            window.history.go(-1);
          }
        } catch { expectedPop = Math.max(0, expectedPop - 1); }
      } else if (diff > 0) {
        expectedPop += diff;
        try { window.history.go(-diff); } catch { expectedPop = Math.max(0, expectedPop - diff); }
      }
    }
  });
}

function syncFromDemo() {
  const d = demo!;
  apiOnline.value = true;
  running.value = d.running;
  groups.value = d.groupsWithNow();
  delays.value = d.nodeDelayMap();
  subs.value = [...d.subs];
  coreMode.value = d.coreMode;
}

async function initLoad() {
  if (isDemo) {
    const d = demo!;
    const cfgYaml = [
      'mode: rule', 'mixed-port: 7890', 'external-controller: 127.0.0.1:9090', 'secret: demo',
      'proxy-providers:', ...d.subs.map((s) => `  ${s.name}:\n    url: '${s.url}'`), '',
    ].join('\n');
    snap.value = {
      model: '小米 17 Pro Max', osName: 'HyperOS 4.0', android: '16', kernel: '6.12.30-android16',
      rootFw: 'KernelSU', rootVer: 'Next 1.0.5 (12068)', moduleVersion: 'v5.3-personal-20261226b',
      binName: 'mihomo', mihomoVersion: 'v1.19.42', corePid: '23456', configOk: true, configValues: d.clashCfg,
      packagesText: [...d.selectedPackages].join('\n'), configText: cfgYaml, runConfigText: '',
      panelPort: 9090, secret: 'demo', externalController: '127.0.0.1:9090', zashboardPath: 'zashboard',
    };
    packagesText.value = [...d.selectedPackages].join('\n');
    syncFromDemo();
    setTimeout(() => {
      const s0 = d.sampleSpeed(); const s1 = d.sampleSpeed();
      upSpeed.value = s0.up; downSpeed.value = s0.down;
      connCount.value = d.connectionsCount();
      history.value = [{ up: s0.up, down: s0.down, ts: Date.now() - 3000 }, { up: s1.up, down: s1.down, ts: Date.now() }];
    }, 200);
    ready.value = true;
    return;
  }
  try {
    const s = await readDeviceSnapshot();
    apiRef = new MihomoApi(s.panelPort, s.secret);
    snap.value = s;
    running.value = !!s.corePid;
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_USAGE_KEY) || '{}') as Record<string, Omit<SubscriptionInfo, 'name' | 'url'>>;
      subs.value = listProviders(s.configText).map((p) => ({
        name: p.name, url: p.url,
        upload: cached[p.name]?.upload || 0, download: cached[p.name]?.download || 0,
        total: cached[p.name]?.total || 0, expire: cached[p.name]?.expire || 0,
        queriedAt: cached[p.name]?.queriedAt,
      }));
    } catch {
      subs.value = listProviders(s.configText).map((p) => ({ name: p.name, url: p.url, upload: 0, download: 0, total: 0, expire: 0 }));
    }
    packagesText.value = s.packagesText;
    try {
      const v = await apiRef.version();
      apiOnline.value = true;
      running.value = true;
      snap.value = snap.value ? { ...snap.value, mihomoVersion: v.version || '' } : null;
      const { groups: g, delays: dm } = await apiRef.groupsWithDelays();
      groups.value = g; delays.value = dm;
      try { coreMode.value = await apiRef.configsMode(); } catch { /* ignore */ }
      const c = await apiRef.connections();
      connCount.value = c.count;
      lastConn = { up: c.uploadTotal, down: c.downloadTotal, ts: Date.now() };
    } catch {
      apiOnline.value = false;
      if (!s.corePid) running.value = false;
    }
  } catch (e) {
    pushToast(`读取模块状态失败：${String(e)}`);
    running.value = false;
  }
  ready.value = true;
}

let pollTick = 0;
async function poll() {
  if (!apiRef) return;
  try {
    await apiRef.version();
    apiOnline.value = true; running.value = true; deadCleanDone = false;
    const now = Date.now();
    try {
      const c = await apiRef.connections();
      if (lastConn) {
        const dt = Math.max(0.5, (now - lastConn.ts) / 1000);
        const up = Math.max(0, (c.uploadTotal - lastConn.up) / dt);
        const down = Math.max(0, (c.downloadTotal - lastConn.down) / dt);
        upSpeed.value = up; downSpeed.value = down;
        history.value = [...history.value.slice(-47), { up, down, ts: now }];
      }
      lastConn = { up: c.uploadTotal, down: c.downloadTotal, ts: now };
      connCount.value = c.count;
    } catch { /* ignore */ }
    if (pollTick % 15 === 0) {
      const { groups: g, delays: dm } = await apiRef.groupsWithDelays();
      groups.value = g; delays.value = dm;
      try { coreMode.value = await apiRef.configsMode(); } catch { /* ignore */ }
    }
  } catch {
    let alive = false;
    try { alive = await isCoreProcessAlive(); } catch { alive = false; }
    apiOnline.value = false;
    running.value = alive;
    if (!alive) {
      upSpeed.value = 0; downSpeed.value = 0; connCount.value = 0;
      if (!deadCleanDone) {
        deadCleanDone = true;
        try { await cleanupStaleTunRules(); } catch { /* ignore */ }
        pushToast('检测到内核已退出，已自动清理残留规则恢复直连');
      }
    }
  }
  pollTick++;
}

function startPolling() {
  if (isDemo) {
    pollTimer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const s = demo!.sampleSpeed();
      upSpeed.value = s.up; downSpeed.value = s.down;
      connCount.value = demo!.connectionsCount();
      history.value = [...history.value.slice(-47), { ...s, ts: Date.now() }];
    }, 3000);
    return;
  }
  const startTimer = () => { if (!pollTimer) pollTimer = setInterval(() => { void poll(); }, 3000); };
  const stopTimer = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') { void poll(); startTimer(); } else stopTimer();
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (document.visibilityState === 'visible') startTimer();
}

export function initStore() {
  if (inited) return;
  inited = true;
  try {
    const m = (localStorage.getItem('aka_theme_mode') as ThemeMode) || 'system';
    const a = (localStorage.getItem('aka_accent') as AccentKey) || 'blue';
    setThemeMode(m); setAccent(a);
  } catch { /* ignore */ }
  enableNativeEdgeToEdge(true);
  setTimeout(() => enableNativeEdgeToEdge(true), 600);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (themeMode.value === 'system') applyThemeAndStatusBar('system');
  });
  setupHistoryBack();
  void initLoad();
  watch(ready, (r) => { if (r) startPolling(); });
}

export async function loadLogs() {
  if (isDemo) { logText.value = demo!.logLines(); return; }
  const r = await runRoot(`tail -n 180 ${DATA_DIR}/run/run.logs 2>/dev/null`, 8000);
  logText.value = r.out || (r.errno === 0 ? '' : r.err);
}

export async function getCurrentConfigText(): Promise<string> {
  if (isDemo) return snap.value?.configText || '';
  const r = await runRoot(`cat ${DATA_DIR}/config.yaml`, 12000);
  if (r.errno !== 0 || !r.out) {
    const detail = r.errno === -1
      ? '当前 WebUI 没有 root 命令通道，请从 KernelSU/Next/SukiSU 模块页打开'
      : (r.err ? `root 命令失败：${r.err.replace(/\s+/g, ' ').trim().slice(0, 100)}` : 'config.yaml 不存在或为空，请先重刷模块');
    throw new Error(`无法读取最新 config.yaml（${detail}）`);
  }
  return r.out;
}

async function reloadRuntimeConfig(): Promise<boolean> {
  if (isDemo) return true;
  const r = await runRoot(`sh ${DATA_DIR}/scripts/clash.tool -s`, 40000);
  if (r.errno !== 0) {
    pushToast(`热重载未生效：${(r.out + r.err).split('\n').filter(Boolean).slice(-1)[0] || '内核拒绝配置'}`);
    return false;
  }
  pushToast('配置已热重载生效');
  return true;
}

export async function togglePower() {
  if (busyKeys.value.has('power') || running.value === null) return;
  if (isDemo) {
    setBusy('power', true);
    await new Promise((r) => setTimeout(r, 600));
    setBusy('power', false);
    running.value = !running.value;
    apiOnline.value = running.value;
    pushToast(running.value ? '代理已启动（演示）' : '已停止代理（演示）');
    return;
  }
  setBusy('power', true);
  try {
    if (running.value) {
      await runRoot(`sh ${DATA_DIR}/tools/stop.sh`, 60000);
      await new Promise((r) => setTimeout(r, 1200));
      running.value = false; apiOnline.value = false;
      pushToast('已发送停止指令，正在恢复直连');
    } else {
      await runRoot(`sh ${DATA_DIR}/tools/start.sh`, 60000);
      await new Promise((r) => setTimeout(r, 1200));
      let ok = false;
      for (let i = 0; i < 15; i++) {
        try { if (!apiRef) break; await apiRef.version(); ok = true; break; } catch { /* wait */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (ok) {
        running.value = true; apiOnline.value = true;
        if (apiRef) {
          try { const { groups: g, delays: dm } = await apiRef.groupsWithDelays(); groups.value = g; delays.value = dm; } catch { /* ignore */ }
        }
        pushToast('代理已启动，控制器连接正常');
      } else {
        pushToast('内核启动后控制器仍未响应，已收集诊断信息');
        try {
          const diag = await collectKernelDiagnostics(9090, '');
          sheet.value = { kind: 'diag', title: '内核启动诊断', subtitle: '开启指令已发出，但控制器 15 秒内未就绪', detail: diag.text || '暂无详细输出' };
        } catch { /* ignore */ }
      }
    }
  } finally { setBusy('power', false); }
}

export async function restartCore(silent = false): Promise<boolean> {
  if (isDemo) {
    setBusy('restart', true);
    await new Promise((r) => setTimeout(r, 800));
    setBusy('restart', false);
    running.value = true; apiOnline.value = true; pendingReboot.value = false;
    if (!silent) pushToast('内核已重启，最新配置已生效');
    return true;
  }
  setBusy('restart', true);
  pushToast('正在重启内核（1/3）：停止旧进程与接管规则…');
  try { await runRoot(`sh ${DATA_DIR}/tools/stop.sh`, 25000); } catch { /* ignore */ }
  await new Promise((r) => setTimeout(r, 1200));
  pushToast('正在重启内核（2/3）：启动服务并应用黑名单/分流规则…');
  const sr = await runRoot(`sh ${DATA_DIR}/tools/start.sh`, 60000);
  pushToast('正在重启内核（3/3）：等待控制器就绪…');
  let connected = false;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (!apiRef) continue;
    try { await apiRef.version(); connected = true; break; } catch { /* wait */ }
  }
  if (connected) {
    setBusy('restart', false);
    running.value = true; apiOnline.value = true; pendingReboot.value = false;
    if (apiRef) {
      try {
        const { groups: g, delays: dm } = await apiRef.groupsWithDelays();
        groups.value = g; delays.value = dm;
        try { coreMode.value = await apiRef.configsMode(); } catch { /* ignore */ }
      } catch { /* ignore */ }
    }
    pushToast('重启完成，最新配置已生效');
    return true;
  }
  let alive = false;
  try { alive = await isCoreProcessAlive(); } catch { alive = false; }
  setBusy('restart', false);
  if (alive) {
    running.value = true; pendingReboot.value = false;
    pushToast('内核进程已启动，控制器仍在初始化中');
    return true;
  }
  running.value = false; apiOnline.value = false;
  let detail = (sr.out + sr.err).split('\n').filter(Boolean).slice(-2).join('；');
  try {
    const lr = await runRoot(`tail -n 20 ${DATA_DIR}/run/run.logs 2>/dev/null | grep -E 'err:|失败' | tail -n 1`, 8000);
    if (lr.out.trim()) detail = lr.out.trim().replace(/^.*err:\s*/, '');
  } catch { /* ignore */ }
  pushToast(`重启失败，「待重启」提示已保留：${(detail || '内核未运行，请查看运行日志').slice(0, 68)}`);
  return false;
}

export async function changeCoreMode(m: CoreMode) {
  coreMode.value = m;
  const label = m === 'rule' ? '规则模式' : m === 'global' ? '全局代理' : '直连模式';
  if (isDemo) { demo!.coreMode = m; pushToast(`运行模式已切换为 ${label}`); return; }
  try { await apiRef?.patchMode(m); pushToast(`已切换为 ${label}`); }
  catch { pushToast('切换模式失败：内核控制接口无响应'); }
}

export async function selectNode(group: string, node: string) {
  if (isDemo) {
    demo!.selectNode(group, node); groups.value = demo!.groupsWithNow();
    pushToast(`「${group}」已切换到 ${node}`); return;
  }
  try {
    await apiRef?.select(group, node);
    groups.value = groups.value.map((g) => (g.name === group ? { ...g, now: node } : g));
    pushToast(`已切换至 ${node.length > 26 ? node.slice(0, 26) + '…' : node}`);
  } catch {
    pushToast('选择失败：自动测速组或目标不可切换（可尝试切换手动组）');
  }
}

export async function testGroup(group: string) {
  const key = `delay:${group}`;
  setBusy(key, true);
  if (isDemo) {
    await demo!.testGroup(group);
    delays.value = demo!.nodeDelayMap(); groups.value = demo!.groupsWithNow();
    setBusy(key, false); return;
  }
  try {
    if (apiRef) { await apiRef.testGroup(group); delays.value = await apiRef.delayMap(); }
    pushToast(`「${group}」延迟测速完成`);
  } catch { pushToast('测速超时，部分节点可能无响应'); }
  setBusy(key, false);
}

async function writeYamlAtomically(newContent: string): Promise<boolean> {
  return enqueueWrite(async () => {
    const r = await writeFileAtomic(`${DATA_DIR}/config.yaml.candidate`, newContent);
    if (r.errno !== 0) { pushToast(`写入临时文件失败：${r.err}`); return false; }
    const checkScript = `
P=${DATA_DIR}
KB="$P/kernel/mihomo"
mkdir -p "$P/run" 2>/dev/null
OLD_META=$(stat -c '%u:%g:%a' "$P/config.yaml" 2>/dev/null || echo "0:0:600")
U=\${OLD_META%%:*}; REST=\${OLD_META#*:}; G=\${REST%%:*}; PERM=\${OLD_META##*:}
[ -n "$PERM" ] || PERM=600
if [ ! -x "$KB" ]; then
  echo "KERNEL_MISSING_ABORT"; rm -f "$P/config.yaml.candidate"; exit 3
fi
if ! "$KB" -d "$P" -t -f "$P/config.yaml.candidate" > "$P/run/ui_test.log" 2>&1; then
  echo "PRECHECK_FAIL"
  tail -n 4 "$P/run/ui_test.log"
  rm -f "$P/config.yaml.candidate"
  exit 2
fi
cp -f "$P/config.yaml" "$P/config.yaml.before_ui" 2>/dev/null && chmod 0600 "$P/config.yaml.before_ui" 2>/dev/null
chown "$U:$G" "$P/config.yaml.candidate" 2>/dev/null
chmod "$PERM" "$P/config.yaml.candidate" 2>/dev/null || chmod 0600 "$P/config.yaml.candidate"
mv -f "$P/config.yaml.candidate" "$P/config.yaml" || exit 4
chmod "$PERM" "$P/config.yaml" 2>/dev/null
echo "WRITE_OK"
`;
    const res = await runRoot(checkScript, 60000);
    if (!res.out.includes('WRITE_OK')) {
      const reason = res.out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3).join(' | ') || '未知错误';
      pushToast(`配置预检未通过，原配置未改动：${reason}`.slice(0, 110));
      return false;
    }
    snap.value = snap.value ? { ...snap.value, configText: newContent } : snap.value;
    return true;
  });
}

export async function setClashVar(key: string, value: string, needReboot = true) {
  if (isDemo) {
    demo!.clashCfg[key] = value;
    if (snap.value) snap.value = { ...snap.value, configValues: { ...demo!.clashCfg } };
    if (needReboot) pendingReboot.value = true;
    return;
  }
  setBusy(`cfg:${key}`, true);
  const w = await enqueueWrite(async () => {
    const r = await runRoot(`cat ${DATA_DIR}/clash.config`, 8000);
    if (r.errno !== 0) return { errno: 1, err: '读取 clash.config 失败' };
    return writeFileAtomic(`${DATA_DIR}/clash.config`, setClashConfigVar(r.out, key, value));
  });
  setBusy(`cfg:${key}`, false);
  if (w.errno !== 0) { pushToast(`保存开关失败：${w.err || '写入失败'}`); return; }
  if (snap.value) snap.value = { ...snap.value, configValues: { ...snap.value.configValues, [key]: value } };
  if (needReboot) {
    pendingReboot.value = true;
    pushToast('已保存，重启后生效', '立即重启', () => { void restartCore(false); });
  } else pushToast('设置已保存');
}

export async function changeAppMode(m: 'blacklist' | 'whitelist') { await setClashVar('mode', m, true); }

export async function savePackages(pkgs: string[]) {
  const text = pkgs.join('\n') + (pkgs.length ? '\n' : '');
  if (isDemo) {
    demo!.selectedPackages = new Set(pkgs);
    packagesText.value = text; pendingReboot.value = true; return;
  }
  const w = await enqueueWrite(() => writeFileAtomic(`${DATA_DIR}/packages.list`, text));
  if (w.errno !== 0) { pushToast('写入 packages.list 失败'); return; }
  packagesText.value = text; pendingReboot.value = true;
}

export async function saveSubUrl(name: string, url: string): Promise<boolean> {
  try {
    const base = isDemo ? (snap.value?.configText || '') : await getCurrentConfigText();
    const next = setProviderUrl(base, name, url);
    if (isDemo) {
      const s = demo!.subs.find((x) => x.name === name);
      if (s) s.url = url;
      subs.value = [...demo!.subs];
      if (snap.value) snap.value = { ...snap.value, configText: next };
      pushToast(`已更新「${name}」订阅链接，建议点击「更新节点」拉取最新节点`);
      return true;
    }
    setBusy('subWrite', true);
    const ok = await writeYamlAtomically(next);
    if (!ok) { setBusy('subWrite', false); return false; }
    await reloadRuntimeConfig();
    setBusy('subWrite', false);
    pushToast(`「${name}」链接已保存，正在后台拉取新节点`);
    try { await apiRef?.updateProvider(name); } catch { /* ignore */ }
    return true;
  } catch (e) {
    pushToast(`保存失败：${e instanceof Error ? e.message : String(e)}`.slice(0, 90));
    return false;
  }
}

export async function createSub(name: string, url: string, tag: string): Promise<boolean> {
  try {
    const base = isDemo ? (snap.value?.configText || '') : await getCurrentConfigText();
    const next = addProvider(base, name, url, tag);
    if (isDemo) {
      demo!.subs.push({ name, url, upload: 0, download: 0, total: 200 * 1024 * 1024 * 1024, expire: Date.now() + 30 * 86400000, queriedAt: Date.now() });
      subs.value = [...demo!.subs];
      if (snap.value) snap.value = { ...snap.value, configText: next };
      pushToast(`已新增订阅「${name}」`);
      return true;
    }
    setBusy('subWrite', true);
    const ok = await writeYamlAtomically(next);
    if (ok) {
      await reloadRuntimeConfig();
      pushToast(`已新增订阅「${name}」并热重载`);
      try { await apiRef?.updateProvider(name); } catch { /* ignore */ }
    }
    setBusy('subWrite', false);
    return ok;
  } catch (e) {
    pushToast(`新增失败：${e instanceof Error ? e.message : String(e)}`.slice(0, 90));
    return false;
  }
}

export async function removeSub(name: string) {
  try {
    const base = isDemo ? (snap.value?.configText || '') : await getCurrentConfigText();
    const next = deleteProvider(base, name);
    if (isDemo) {
      demo!.subs = demo!.subs.filter((x) => x.name !== name);
      subs.value = [...demo!.subs];
      if (snap.value) snap.value = { ...snap.value, configText: next };
      pushToast(`已移除订阅「${name}」`);
      return;
    }
    setBusy('subWrite', true);
    const ok = await writeYamlAtomically(next);
    if (ok) { await reloadRuntimeConfig(); pushToast(`已移除订阅「${name}」并热重载`); }
    setBusy('subWrite', false);
  } catch (e) { pushToast(`删除失败：${String(e)}`); }
}

export async function updateSubNodes(name: string) {
  setBusy(`subNode:${name}`, true);
  if (isDemo) {
    await new Promise((r) => setTimeout(r, 1200));
    setBusy(`subNode:${name}`, false);
    pushToast(`「${name}」最新节点已拉取并应用`);
    return;
  }
  try { await apiRef?.updateProvider(name); pushToast(`「${name}」节点已重新拉取`); }
  catch { pushToast(`「${name}」拉取超时或失败，请检查订阅链接或网络`); }
  setBusy(`subNode:${name}`, false);
}

export async function queryUsage(onlyName?: string) {
  if (isDemo) {
    if (onlyName) usageBusyName.value = onlyName; else usageBusyAll.value = true;
    await new Promise((r) => setTimeout(r, 900));
    subs.value = subs.value.map((s) => ({
      ...s,
      upload: s.upload + Math.round(Math.random() * 500 * 1024 * 1024),
      download: s.download + Math.round(Math.random() * 2.5 * 1024 * 1024 * 1024),
      queriedAt: Date.now(),
    }));
    usageBusyAll.value = false; usageBusyName.value = null;
    pushToast(onlyName ? `「${onlyName}」流量信息已更新` : '全部订阅用量已刷新');
    return;
  }
  const mixPort = Number((snap.value?.configText.match(/^mixed-port:\s*(\d+)/m)?.[1] || '7890'));
  const targets = onlyName ? subs.value.filter((s) => s.name === onlyName) : subs.value;
  if (!targets.length) return;
  if (onlyName) usageBusyName.value = onlyName; else usageBusyAll.value = true;
  const script = [
    `CURL="${DATA_DIR}/bin/curl"; [ -x "$CURL" ] || CURL=curl`,
    `TMPD="${DATA_DIR}/run/.usage_q"; mkdir -p "$TMPD"; rm -f "$TMPD"/*`,
  ];
  targets.forEach((s, i) => {
    const uq = `'${s.url.replace(/'/g, `'\\''`)}'`;
    script.push(`( H=$($CURL -sI --connect-timeout 5 --max-time 9 -A "clash.meta" ${uq} 2>/dev/null | tr -d '\\r' | grep -i '^subscription-userinfo:' | tail -n 1); ` +
      `if [ -z "$H" ]; then H=$($CURL -sI --proxy http://127.0.0.1:${mixPort} --connect-timeout 5 --max-time 14 -A "clash.meta" ${uq} 2>/dev/null | tr -d '\\r' | grep -i '^subscription-userinfo:' | tail -n 1); fi; ` +
      `printf '%s' "$H" > "$TMPD/${i}" ) &`);
  });
  script.push('wait');
  targets.forEach((_, i) => script.push(`echo "===IDX_${i}==="; cat "$TMPD/${i}"; rm -f "$TMPD/${i}"`));
  const r = await runRoot(script.join('\n'), 45000);
  const parts = r.out.split(/===IDX_(\d+)===/);
  const results: Record<string, Partial<SubscriptionInfo>> = {};
  for (let i = 1; i < parts.length; i += 2) {
    const idx = Number(parts[i]); const body = parts[i + 1] || '';
    const sub = targets[idx]; if (!sub) continue;
    const get = (k: string) => { const m = body.toLowerCase().match(new RegExp(`${k}=(\\d+)`)); return m ? Number(m[1]) : 0; };
    const upload = get('upload'), download = get('download'), total = get('total'), expire = get('expire');
    if (total > 0 || upload > 0 || download > 0) results[sub.name] = { upload, download, total, expire, queriedAt: Date.now() };
  }
  subs.value = subs.value.map((s) => (results[s.name] ? { ...s, ...results[s.name] } : s));
  try {
    const store: Record<string, unknown> = {};
    for (const s of subs.value) store[s.name] = { upload: s.upload, download: s.download, total: s.total, expire: s.expire, queriedAt: s.queriedAt };
    localStorage.setItem(CACHE_USAGE_KEY, JSON.stringify(store));
  } catch { /* ignore */ }
  usageBusyAll.value = false; usageBusyName.value = null;
  const found = Object.keys(results).length;
  pushToast(found ? `已更新 ${found} 个订阅的用量` : '未获取到用量信息（机场可能未返回 subscription-userinfo 头或网络超时）');
}

function parseSelftest(raw: string): SelftestState {
  const items: Array<{ kind: 'pass' | 'warn' | 'fail'; text: string }> = [];
  let pass = 0, fail = 0, warn = 0;
  for (const line of raw.split('\n')) {
    const pm = line.match(/^\s*\[(PASS|WARN|FAIL)\]\s*(.*)$/);
    if (pm) {
      const k = pm[1].toLowerCase() as 'pass' | 'warn' | 'fail';
      items.push({ kind: k, text: pm[2] });
      if (k === 'pass') pass++; if (k === 'warn') warn++; if (k === 'fail') fail++;
    }
  }
  return { pass, fail, warn, items, raw, ts: Date.now() };
}

export async function runSelftest() {
  setBusy('selftest', true);
  if (isDemo) {
    await new Promise((r) => setTimeout(r, 1600));
    selftest.value = parseSelftest(demo!.selftestText());
    setBusy('selftest', false); pushToast('自检完成'); return;
  }
  const r = await runRoot(`sh ${DATA_DIR}/tools/selftest.sh check 2>&1`, 120000);
  selftest.value = parseSelftest(r.out || r.err || '无输出');
  setBusy('selftest', false);
}

export async function loadBackups() {
  if (isDemo) { backups.value = demo!.backups(); return; }
  const r = await runRoot(`for f in /sdcard/Download/akasha-backup-*.tar.gz; do [ -f "$f" ] || continue; echo "$f|$(du -h "$f" 2>/dev/null | awk '{print $1}')|$(date -r "$f" '+%m-%d %H:%M' 2>/dev/null)"; done | sort -r`, 10000);
  const list: BackupFile[] = [];
  for (const line of r.out.split('\n')) {
    const [path, size, mt] = line.split('|');
    if (!path) continue;
    list.push({ path, name: path.split('/').pop() || path, sizeText: size || '-', mtimeText: mt || '' });
  }
  backups.value = list;
}

export async function doBackup() {
  setBusy('backup', true);
  if (isDemo) {
    await new Promise((r) => setTimeout(r, 1200));
    const name = `akasha-backup-20261226-${new Date().toTimeString().slice(0, 5).replace(':', '')}.tar.gz`;
    backups.value = [{ path: `/sdcard/Download/${name}`, name, sizeText: '18.6 MB', mtimeText: '刚刚' }, ...demo!.backups()];
    setBusy('backup', false); pushToast('备份已保存到 Download 目录'); return;
  }
  const script = `
P=${DATA_DIR}
TS=$(date '+%Y%m%d-%H%M%S')
OUT="/sdcard/Download/akasha-backup-\${TS}.tar.gz"
FILES=""
for f in config.yaml clash.config packages.list rule.yaml; do
  [ -f "$P/$f" ] && FILES="$FILES $f"
done
if [ -z "$FILES" ]; then echo "FAIL 无可备份文件"; exit 1; fi
tar -czf "$OUT" -C "$P" $FILES 2>/dev/null
if [ $? -eq 0 ] && [ -s "$OUT" ]; then echo "OK:$OUT"; else rm -f "$OUT"; echo "FAIL 打包失败"; fi
`;
  const r = await runRoot(script, 60000);
  setBusy('backup', false);
  if (r.out.includes('OK:')) { pushToast('备份已保存到 Download 目录'); await loadBackups(); }
  else pushToast('备份失败，请确认内部存储可用空间');
}

export async function restoreBackup(path: string) {
  if (isDemo) { pushToast('已恢复所选备份配置'); pendingReboot.value = true; return; }
  setBusy('restore', true);
  const qpath = shQuote(path);
  const script = `
P=${DATA_DIR}
KB="$P/kernel/mihomo"
mkdir -p "$P/run" 2>/dev/null
TMPD=$(mktemp -d "$P/run/restore.XXXXXX" 2>/dev/null || mktemp -d /data/local/tmp/aka_restore.XXXXXX 2>/dev/null) || exit 1
cleanup() { rm -rf "$TMPD"; }
if ! tar -xzf ${qpath} -C "$TMPD" config.yaml 2>/dev/null || [ ! -s "$TMPD/config.yaml" ]; then
  cleanup; echo "RESTORE_FAIL 备份压缩包损坏或未包含 config.yaml，当前配置未改动"; exit 1
fi
tar -xzf ${qpath} -C "$TMPD" clash.config 2>/dev/null || true
tar -xzf ${qpath} -C "$TMPD" packages.list 2>/dev/null || true
if [ -x "$KB" ]; then
  if ! "$KB" -d "$P" -t -f "$TMPD/config.yaml" > "$P/run/restore_test.log" 2>&1; then
    REASON=$(tail -n 2 "$P/run/restore_test.log" | tr '\n' ' ')
    cleanup
    echo "RESTORE_FAIL 备份配置未通过内核预检($REASON)，已放弃恢复"
    exit 2
  fi
fi
cp -f "$P/config.yaml" "$P/config.yaml.before_restore" 2>/dev/null
chmod 0600 "$P/config.yaml.before_restore" 2>/dev/null
for f in config.yaml clash.config packages.list; do
  if [ -f "$TMPD/$f" ]; then
    if ! cp -f "$TMPD/$f" "$P/$f.new"; then cleanup; exit 3; fi
    chown 0:0 "$P/$f.new" 2>/dev/null
    if [ "$f" = "config.yaml" ]; then chmod 0600 "$P/$f.new"; else chmod 0644 "$P/$f.new"; fi
    if ! mv -f "$P/$f.new" "$P/$f"; then cleanup; exit 3; fi
  fi
done
cleanup
sh "$P/tools/reboot.sh"
if [ $? -eq 0 ]; then echo "RESTORE_OK"; else echo "RESTORE_FAIL 内核重启返回错误，请查看工具页日志"; exit 4; fi
`;
  const r = await runRoot(script, 90000);
  setBusy('restore', false);
  if (r.out.includes('RESTORE_OK')) {
    pendingReboot.value = false;
    pushToast('备份已通过预检并恢复，内核已重启');
    const s = await readDeviceSnapshot();
    snap.value = s; packagesText.value = s.packagesText;
  } else {
    const msg = r.out.split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => l.includes('RESTORE_FAIL')).pop()
      || r.out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-1)[0] || '恢复未完成';
    pushToast(msg.replace('RESTORE_FAIL ', ''));
  }
}

export async function clearTempCache() {
  if (isDemo) { pushToast('已清理运行时临时日志与缓存文件'); return; }
  setBusy('clearCache', true);
  await runRoot(`rm -f ${DATA_DIR}/run/ip.dat ${DATA_DIR}/run/Google.dat ${DATA_DIR}/run/*.before_reload ${DATA_DIR}/run/selftest.log`, 10000);
  setBusy('clearCache', false); pushToast('已清理临时 IP 与 Google 列表缓存');
}

export async function resetKernelCache() {
  if (isDemo) { pushToast('已清除节点选择记录（cache.db），重启后重新测速分配'); return; }
  setBusy('clearCache', true);
  await runRoot(`rm -f ${DATA_DIR}/cache.db`, 10000);
  setBusy('clearCache', false); pushToast('已删除 cache.db，重启内核后重新分配节点选择'); pendingReboot.value = true;
}

export async function rollbackKernel() {
  setBusy('rollback', true);
  if (isDemo) {
    await new Promise((r) => setTimeout(r, 1200));
    setBusy('rollback', false); pushToast('内核已切换至备份版本 v1.19.40'); return;
  }
  const r = await runRoot(`sh ${DATA_DIR}/tools/kernel-rollback.sh`, 30000);
  const ok = r.out.trim().startsWith('OK');
  pushToast(r.out.replace(/^OK |^FAIL /, ''));
  if (ok) await restartCore(true);
  setBusy('rollback', false);
}

export async function refreshCore() { await initLoad(); }

export async function refreshProxies() {
  if (isDemo || !apiRef) return;
  setBusy('refreshProxies', true);
  try {
    const { groups: g, delays: dm } = await apiRef.groupsWithDelays();
    groups.value = g; delays.value = dm;
    try { coreMode.value = await apiRef.configsMode(); } catch { /* ignore */ }
  } catch { pushToast('拉取策略组失败：控制器接口暂未响应'); }
  setBusy('refreshProxies', false);
}

export function openPanel(_kind: 'zashboard' | 'external') {
  const port = snap.value?.panelPort || 9090;
  const secret = snap.value?.secret || '';
  const url = `http://127.0.0.1:${port}/ui/?hostname=127.0.0.1&port=${port}&secret=${encodeURIComponent(secret)}`;
  try { window.open(url, '_blank', 'noopener'); } catch { window.location.href = url; }
}

export { labelForPackage, parsePackagesText, loadAppCandidates, isCoreProcessAlive };
export type { AppItem };
