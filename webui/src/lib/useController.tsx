'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AccentKey, AppItem, BackupFile, ConfirmSpec, CoreMode, DeviceSnapshot, ProxyGroupInfo,
  SheetSpec, SubscriptionInfo, ThemeMode, ToastItem, TrafficSample,
} from './types';
import { DATA_DIR, isRealKsu, parsePackagesText, readDeviceSnapshot, runRoot, writeFileAtomic, shQuote, loadAppCandidates, isCoreProcessAlive, cleanupStaleTunRules, collectKernelDiagnostics, enableNativeEdgeToEdge } from './bridge';
import { MihomoApi } from './mihomoApi';
import { DemoEngine } from './demo';
import { addProvider, deleteProvider, getClashConfigVars, listProviders, setClashConfigVar, setProviderUrl } from './yamlEdit';
import { labelForPackage } from './appMeta';

const CACHE_USAGE_KEY = 'aka_sub_usage_v2';

// 串行化文件写入任务，杜绝快速连点开关/连续保存时的「读旧-改-写回」竞态覆盖
let fileWriteChain: Promise<unknown> = Promise.resolve();
function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = fileWriteChain.then(task, task);
  fileWriteChain = next.then(() => undefined, () => undefined);
  return next;
}

interface SelftestState {
  pass: number;
  fail: number;
  warn: number;
  items: Array<{ kind: 'pass' | 'warn' | 'fail'; text: string }>;
  raw: string;
  ts: number;
}

interface ControllerValue {
  isDemo: boolean;
  ready: boolean;
  snap: DeviceSnapshot | null;
  running: boolean;
  upSpeed: number;
  downSpeed: number;
  connCount: number;
  history: TrafficSample[];
  coreMode: CoreMode;
  groups: ProxyGroupInfo[];
  delays: Map<string, number | null>;
  apiOnline: boolean;
  subs: SubscriptionInfo[];
  pendingReboot: boolean;
  busyKeys: Set<string>;
  themeMode: ThemeMode;
  accent: AccentKey;
  sheet: SheetSpec;
  confirm: ConfirmSpec | null;
  toasts: ToastItem[];
  logText: string;
  selftest: SelftestState | null;
  backups: BackupFile[];
  refreshCore: () => Promise<void>;
  refreshProxies: () => Promise<void>;
  loadLogs: () => Promise<void>;
  togglePower: () => Promise<void>;
  restartCore: (silent?: boolean) => Promise<boolean>;
  changeCoreMode: (m: CoreMode) => Promise<void>;
  selectNode: (group: string, node: string) => Promise<void>;
  testGroup: (group: string) => Promise<void>;
  setClashVar: (key: string, value: string, needReboot?: boolean) => Promise<void>;
  changeAppMode: (m: 'blacklist' | 'whitelist') => Promise<void>;
  savePackages: (pkgs: string[]) => Promise<void>;
  saveSubUrl: (name: string, url: string) => Promise<boolean>;
  createSub: (name: string, url: string, tag: string) => Promise<boolean>;
  removeSub: (name: string) => Promise<void>;
  updateSubNodes: (name: string) => Promise<void>;
  queryUsage: (name?: string) => Promise<void>;
  usageBusyAll: boolean;
  usageBusyName: string | null;
  runSelftest: () => Promise<void>;
  doBackup: () => Promise<void>;
  loadBackups: () => Promise<void>;
  restoreBackup: (path: string) => Promise<void>;
  clearTempCache: () => Promise<void>;
  resetKernelCache: () => Promise<void>;
  rollbackKernel: () => Promise<void>;
  openPanel: (mode: 'zashboard' | 'external') => void;
  setThemeMode: (m: ThemeMode) => void;
  setAccent: (a: AccentKey) => void;
  openSheet: (s: SheetSpec) => void;
  closeSheet: () => void;
  askConfirm: (c: ConfirmSpec) => void;
  closeConfirm: () => void;
  pushToast: (text: string, actionLabel?: string, onAction?: () => void) => void;
  getCurrentConfigText: () => Promise<string>;
  modeValue: string;
  packagesText: string;
  subUrlMap: Record<string, string>;
}

const Ctx = createContext<ControllerValue | null>(null);

export function useController(): ControllerValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useController outside provider');
  return v;
}

export const ControllerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isDemo] = useState<boolean>(() => !isRealKsu());
  const demoRef = useRef<DemoEngine | null>(null);
  if (isDemo && !demoRef.current) demoRef.current = new DemoEngine();
  const demo = demoRef.current;

  const [ready, setReady] = useState(false);
  const [snap, setSnap] = useState<DeviceSnapshot | null>(null);
  const [running, setRunning] = useState(true);
  const [upSpeed, setUpSpeed] = useState(0);
  const [downSpeed, setDownSpeed] = useState(0);
  const [connCount, setConnCount] = useState(0);
  const [history, setHistory] = useState<TrafficSample[]>([]);
  const [coreMode, setCoreMode] = useState<CoreMode>('rule');
  const [groups, setGroups] = useState<ProxyGroupInfo[]>([]);
  const [delays, setDelays] = useState<Map<string, number | null>>(new Map());
  const [apiOnline, setApiOnline] = useState(false);
  const [subs, setSubs] = useState<SubscriptionInfo[]>([]);
  const [pendingReboot, setPendingReboot] = useState(false);
  const [busyKeys, setBusyKeys] = useState<Set<string>>(new Set());
  const [themeMode, setThemeModeState] = useState<ThemeMode>('system');
  const [accent, setAccentState] = useState<AccentKey>('blue');
  const [sheet, setSheet] = useState<SheetSpec>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);

  // 二级弹窗/确认框接入浏览器返回栈（含跨 document 连按防护）：
  // 1. 弹窗打开时 pushState 压入 { __akaModal: 1 } 记录，使 WebView canGoBack() 为 true；
  // 2. 用户按返回时（same-document popstate 一定触发），关闭最上层弹窗，并立刻压入一条同文档占位记录 __akaGuard，
  //    防止动画未结束连按返回退到 about:blank 等异文档历史项导致整个 WebUI 被卸载退出；
  // 3. 弹窗 state 归零时检查游标：若仍停在 __akaGuard 上则 history.go(-1) 退回原记录，保证后续按一次返回即可正常退出。
  const modalCount = (sheet ? 1 : 0) + (confirm ? 1 : 0);
  const prevModalCountRef = useRef(modalCount);
  const popClosedCountRef = useRef(0);
  const backCloseInFlightRef = useRef(false);
  const expectedPopRef = useRef(0);
  const sheetRef = useRef(sheet);
  const confirmRef = useRef(confirm);
  sheetRef.current = sheet;
  confirmRef.current = confirm;

  useEffect(() => {
    const onPopState = () => {
      if (expectedPopRef.current > 0) {
        expectedPopRef.current -= 1;
        return;
      }
      // 先关确认框，再关策略选择/表单/诊断等抽屉弹窗（抽屉走 220ms 滑出动画）
      if (confirmRef.current) {
        popClosedCountRef.current += 1;
        setConfirm(null);
      } else if (sheetRef.current && !backCloseInFlightRef.current) {
        backCloseInFlightRef.current = true;
        popClosedCountRef.current += 1;
        // 压入同文档占位锚点，防止动画窗口内连按返回退到异文档历史导致整个 WebUI 被卸载
        try { window.history.pushState({ __akaGuard: true }, ''); } catch { /* ignore */ }
        window.dispatchEvent(new Event('aka:sheet-back'));
      }
      // 若 confirm/sheet 均已关闭，不压任何哨兵，让浏览器正常后退退出 WebUI
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const prev = prevModalCountRef.current;
    prevModalCountRef.current = modalCount;
    if (modalCount > prev) {
      for (let i = 0; i < modalCount - prev; i++) {
        try { window.history.pushState({ __akaModal: modalCount }, ''); } catch { /* ignore */ }
      }
    } else if (modalCount < prev) {
      const wasBackClosing = backCloseInFlightRef.current;
      backCloseInFlightRef.current = false;
      let diff = prev - modalCount;
      const coveredByBrowser = Math.min(diff, popClosedCountRef.current);
      popClosedCountRef.current -= coveredByBrowser;
      diff -= coveredByBrowser;
      if (wasBackClosing) {
        // 返回手势关闭：游标若仍停在 __akaGuard 上则退回原位；若连按已被退回原位则无需再动
        try {
          if (window.history.state && window.history.state.__akaGuard) {
            expectedPopRef.current += 1;
            window.history.go(-1);
          }
        } catch { expectedPopRef.current = Math.max(0, expectedPopRef.current - 1); }
      } else if (diff > 0) {
        // 用户点击「×/取消」或遮罩关闭：精确回收对应压栈记录
        expectedPopRef.current += diff;
        try {
          window.history.go(-diff);
        } catch {
          expectedPopRef.current = Math.max(0, expectedPopRef.current - diff);
        }
      }
    }
  }, [modalCount]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [logText, setLogText] = useState('');
  const [selftest, setSelftest] = useState<SelftestState | null>(null);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [usageBusyAll, setUsageBusyAll] = useState(false);
  const [usageBusyName, setUsageBusyName] = useState<string | null>(null);
  const toastId = useRef(1);
  const apiRef = useRef<MihomoApi | null>(null);
  const deadCleanDoneRef = useRef(false);

  const setBusy = useCallback((key: string, on: boolean) => {
    setBusyKeys((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const pushToast = useCallback((text: string, actionLabel?: string, onAction?: () => void) => {
    const id = toastId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text, actionLabel, onAction }]);
    const isError = /失败|异常|错误|未通过|拒绝|超时|未连通/.test(text);
    const duration = actionLabel ? 5200 : isError ? 4800 : 2600;
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const themeModeRef = useRef<ThemeMode>(themeMode);
  themeModeRef.current = themeMode;

  const applyThemeAndStatusBar = useCallback((m: ThemeMode) => {
    const dark = m === 'dark' || (m === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    // 同步状态栏 theme-color 为 --bg 精确计算色值，使原生状态栏色块与网页底色分毫不差
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (bg) {
      let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        document.head.appendChild(meta);
      }
      meta.removeAttribute('media');
      meta.setAttribute('content', bg);
    }
  }, []);

  const setThemeMode = useCallback((m: ThemeMode) => {
    setThemeModeState(m);
    try { localStorage.setItem('aka_theme_mode', m); } catch { /* ignore */ }
    applyThemeAndStatusBar(m);
  }, [applyThemeAndStatusBar]);

  // 进入 WebUI 即请求宿主原生开启 edge-to-edge（去掉状态栏原生色块与底部导航条分层）
  useEffect(() => {
    enableNativeEdgeToEdge(true);
    // 部分宿主开启后会异步重排 WebView，延迟再确认一次幂等状态
    const t = setTimeout(() => enableNativeEdgeToEdge(true), 600);
    return () => clearTimeout(t);
  }, []);

  // 跟随系统模式下，手机系统深浅色切换时实时同步网页主题与状态栏底色
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (themeModeRef.current === 'system') applyThemeAndStatusBar('system');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [applyThemeAndStatusBar]);

  const setAccent = useCallback((a: AccentKey) => {
    setAccentState(a);
    try { localStorage.setItem('aka_accent', a); } catch { /* ignore */ }
    document.documentElement.dataset.accent = a;
  }, []);

  useEffect(() => {
    try {
      const m = (localStorage.getItem('aka_theme_mode') as ThemeMode) || 'system';
      const a = (localStorage.getItem('aka_accent') as AccentKey) || 'blue';
      setThemeMode(m);
      setAccent(a);
    } catch { /* ignore */ }
  }, [setThemeMode, setAccent]);

  const api = useCallback(() => apiRef.current, []);

  const syncFromDemo = useCallback(() => {
    const d = demo!;
    setApiOnline(true);
    setRunning(d.running);
    setGroups(d.groupsWithNow());
    setDelays(d.nodeDelayMap());
    setSubs([...d.subs]);
    setCoreMode(d.coreMode);
  }, [demo]);

  // 初始化：读设备与配置快照、用量缓存、首次 API 状态
  const initLoad = useCallback(async () => {
    if (isDemo) {
      const d = demo!;
      const cfgYaml = [
        'mode: rule', 'mixed-port: 7890', 'external-controller: 127.0.0.1:9090', 'secret: demo',
        'proxy-providers:', ...d.subs.map((s) => `  ${s.name}:\n    url: '${s.url}'`), '',
      ].join('\n');
      setSnap({
        model: '小米 17 Pro Max', osName: 'HyperOS 4.0', android: '16', kernel: '6.12.30-android16',
        rootFw: 'KernelSU', rootVer: 'Next 1.0.5 (12068)', moduleVersion: 'v5.3-personal-20261226b',
        binName: 'mihomo', mihomoVersion: 'v1.19.42', corePid: '23456', configOk: true, configValues: d.clashCfg,
        packagesText: [...d.selectedPackages].join('\n'), configText: cfgYaml, runConfigText: '',
        panelPort: 9090, secret: 'demo', externalController: '127.0.0.1:9090', zashboardPath: 'zashboard',
      });
      setPackagesText([...d.selectedPackages].join('\n'));
      syncFromDemo();
      setTimeout(() => {
        const s0 = d.sampleSpeed();
        const s1 = d.sampleSpeed();
        setUpSpeed(s0.up); setDownSpeed(s0.down);
        setConnCount(d.connectionsCount());
        setHistory([
          { up: s0.up, down: s0.down, ts: Date.now() - 3000 },
          { up: s1.up, down: s1.down, ts: Date.now() },
        ]);
      }, 200);
      setReady(true);
      return;
    }

    try {
      const s = await readDeviceSnapshot();
      apiRef.current = new MihomoApi(s.panelPort, s.secret);
      setSnap(s);
      setRunning(!!s.corePid);
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_USAGE_KEY) || '{}') as Record<string, Omit<SubscriptionInfo, 'name' | 'url'>>;
        const baseSubs = listProviders(s.configText).map((p) => ({
          name: p.name,
          url: p.url,
          upload: cached[p.name]?.upload || 0,
          download: cached[p.name]?.download || 0,
          total: cached[p.name]?.total || 0,
          expire: cached[p.name]?.expire || 0,
          queriedAt: cached[p.name]?.queriedAt,
        }));
        setSubs(baseSubs);
      } catch {
        setSubs(listProviders(s.configText).map((p) => ({ name: p.name, url: p.url, upload: 0, download: 0, total: 0, expire: 0 })));
      }
      setPackagesTextSafe(s.packagesText);
      try {
        const v = await apiRef.current.version();
        setApiOnline(true);
        setRunning(true);
        setSnap((prev) => (prev ? { ...prev, mihomoVersion: v.version || '' } : prev));
        const { groups: g, delays: dm } = await apiRef.current.groupsWithDelays();
        setGroups(g);
        setDelays(dm);
        try { setCoreMode(await apiRef.current.configsMode()); } catch { /* 忽略 */ }
        const c = await apiRef.current.connections();
        setConnCount(c.count);
        lastConnRef.current = { up: c.uploadTotal, down: c.downloadTotal, ts: Date.now() };
      } catch {
        // 控制器暂未连通不等于内核没运行：进程在则保持运行中，仅标记 API 离线
        setApiOnline(false);
        if (!s.corePid) setRunning(false);
      }
    } catch (e) {
      pushToast(`读取模块状态失败：${String(e)}`);
      setRunning(false);
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, demo, pushToast, syncFromDemo]);

  const [packagesText, setPackagesText] = useState('');
  const setPackagesTextSafe = setPackagesText;
  const lastConnRef = useRef<{ up: number; down: number; ts: number } | null>(null);

  useEffect(() => {
    initLoad();
  }, [initLoad]);

  // 轻量轮询：速率与连接数每 2s，策略组每 8s；只在页面可见时执行
  useEffect(() => {
    if (!ready) return;
    if (isDemo) {
      const timer = setInterval(() => {
        if (document.visibilityState !== 'visible') return;
        const s = demo!.sampleSpeed();
        setUpSpeed(s.up); setDownSpeed(s.down);
        setConnCount(demo!.connectionsCount());
        setHistory((prev) => [...prev.slice(-47), { ...s, ts: Date.now() }]);
      }, 2000);
      return () => clearInterval(timer);
    }
    let cancelled = false;
    let tick = 0;
    const poll = async () => {
      if (cancelled || !apiRef.current) return;
      try {
        const v = await apiRef.current.version();
        if (cancelled) return;
        setApiOnline(true); setRunning(true);
        deadCleanDoneRef.current = false;
        const now = Date.now();
        try {
          const c = await apiRef.current.connections();
          const prev = lastConnRef.current;
          if (prev) {
            const dt = Math.max(0.5, (now - prev.ts) / 1000);
            const up = Math.max(0, (c.uploadTotal - prev.up) / dt);
            const down = Math.max(0, (c.downloadTotal - prev.down) / dt);
            setUpSpeed(up); setDownSpeed(down);
            setHistory((h) => [...h.slice(-47), { up, down, ts: now }]);
          }
          lastConnRef.current = { up: c.uploadTotal, down: c.downloadTotal, ts: now };
          setConnCount(c.count);
        } catch { /* connections 失败忽略一次 */ }
        if (tick % 15 === 0) {
          const { groups: g, delays: dm } = await apiRef.current.groupsWithDelays();
          if (!cancelled) { setGroups(g); setDelays(dm); }
          try {
            const cm = await apiRef.current.configsMode();
            if (!cancelled) setCoreMode(cm);
          } catch { /* 忽略 */ }
        }
      } catch {
        // 接口连不上时先核实进程是否真活着，避免误把运行中的内核显示成已停止
        let alive = false;
        try { alive = await isCoreProcessAlive(); } catch { alive = false; }
        if (!cancelled) {
          setApiOnline(false);
          setRunning(alive);
          if (!alive) {
            setUpSpeed(0); setDownSpeed(0); setConnCount(0);
            // 只在刚发现内核消失时清一次残留 TUN 规则，避免守护也一起被杀后一直断网
            if (!deadCleanDoneRef.current) {
              deadCleanDoneRef.current = true;
              try { await cleanupStaleTunRules(); } catch { /* 忽略 */ }
              pushToast('检测到内核已退出，已自动清理残留规则恢复直连');
            }
          }
        }
      }
      tick++;
    };
    // 只在 WebUI 处于前台可见时轮询（3 秒一次）；切到后台/退到桌面立即停掉定时器，不空转耗电
    let timer: ReturnType<typeof setInterval> | null = null;
    const startTimer = () => {
      if (timer || cancelled) return;
      timer = setInterval(poll, 3000);
    };
    const stopTimer = () => {
      if (timer) { clearInterval(timer); timer = null; }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') { void poll(); startTimer(); }
      else stopTimer();
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (document.visibilityState === 'visible') startTimer();
    return () => {
      cancelled = true;
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready, isDemo, demo]);

  const loadLogs = useCallback(async () => {
    if (isDemo) {
      setLogText(demo!.logLines());
      return;
    }
    const r = await runRoot(`tail -n 180 ${DATA_DIR}/run/run.logs 2>/dev/null`, 8000);
    setLogText(r.out || (r.errno === 0 ? '' : r.err));
  }, [isDemo, demo]);

  const getCurrentConfigText = useCallback(async (): Promise<string> => {
    if (isDemo) return snap?.configText || '';
    const r = await runRoot(`cat ${DATA_DIR}/config.yaml`, 12000);
    if (r.errno !== 0 || !r.out) {
      const detail = r.errno === -1
        ? '当前 WebUI 没有 root 命令通道，请从 KernelSU/Next/SukiSU 模块页打开'
        : (r.err ? `root 命令失败：${r.err.replace(/\s+/g, ' ').trim().slice(0, 100)}` : 'config.yaml 不存在或为空，请先重刷模块');
      throw new Error(`无法读取最新 config.yaml（${detail}）`);
    }
    return r.out;
  }, [isDemo, snap]);

  const reloadRuntimeConfig = async (): Promise<boolean> => {
    if (isDemo) return true;
    const r = await runRoot(`sh ${DATA_DIR}/scripts/clash.tool -s`, 40000);
    if (r.errno !== 0) {
      pushToast(`热重载未生效：${(r.out + r.err).split('\n').filter(Boolean).slice(-1)[0] || '内核拒绝配置'}`);
      return false;
    }
    pushToast('配置已热重载生效');
    return true;
  };

  const togglePower = useCallback(async () => {
    if (isDemo) {
      setBusy('power', true);
      await new Promise((r) => setTimeout(r, 600));
      setBusy('power', false);
      setRunning(!running);
      setApiOnline(!running);
      pushToast(running ? '已停止代理（演示）' : '代理已启动（演示）');
      return;
    }
    setBusy('power', true);
    try {
      if (running) {
        await runRoot(`sh ${DATA_DIR}/tools/stop.sh`, 60000);
        await new Promise((r) => setTimeout(r, 1200));
        setRunning(false);
        setApiOnline(false);
        pushToast('已发送停止指令，正在恢复直连');
      } else {
        await runRoot(`sh ${DATA_DIR}/tools/start.sh`, 60000);
        await new Promise((r) => setTimeout(r, 1200));
        let ok = false;
        for (let i = 0; i < 15; i++) {
          try {
            if (!apiRef.current) break;
            await apiRef.current.version();
            ok = true;
            break;
          } catch { /* 未就绪 */ }
          await new Promise((r) => setTimeout(r, 1000));
        }
        if (ok) {
          setRunning(true);
          setApiOnline(true);
          if (apiRef.current) {
            try {
              const { groups: g, delays: dm } = await apiRef.current.groupsWithDelays();
              setGroups(g);
              setDelays(dm);
            } catch { /* 下次轮询补齐 */ }
          }
          pushToast('代理已启动，控制器连接正常');
        } else {
          pushToast('内核启动后控制器仍未响应，已收集诊断信息');
          try {
            const diag = await collectKernelDiagnostics(9090, '');
            setSheet({ kind: 'diag', title: '内核启动诊断', subtitle: '开启指令已发出，但控制器 15 秒内未就绪', detail: diag.text || '暂无详细输出' });
          } catch { /* 诊断弹窗打开失败仅保留提示 */ }
        }
      }
    } finally {
      setBusy('power', false);
    }
  }, [isDemo, running, pushToast, setBusy]);

  const restartCore = useCallback(async (silent = false): Promise<boolean> => {
    if (isDemo) {
      setBusy('restart', true);
      await new Promise((r) => setTimeout(r, 800));
      setBusy('restart', false);
      setRunning(true);
      setApiOnline(true);
      setPendingReboot(false);
      if (!silent) pushToast('内核已重启，最新配置已生效');
      return true;
    }
    // 与原版旧界面一致：拆成 stop.sh -> 缓冲 -> start.sh 分步执行（避免 reboot.sh 内 && 链与 iptables 清理互相阻塞导致无反馈）
    setBusy('restart', true);
    pushToast('正在重启内核（1/3）：停止旧进程与接管规则…');
    try {
      await runRoot(`sh ${DATA_DIR}/tools/stop.sh`, 25000);
    } catch { /* 停止超时/异常不阻断后续重新拉起 */ }

    await new Promise((r) => setTimeout(r, 1200));
    pushToast('正在重启内核（2/3）：启动服务并应用黑名单/分流规则…');
    const sr = await runRoot(`sh ${DATA_DIR}/tools/start.sh`, 60000);

    // 3/3：轮询等待控制器就绪（最长 20 秒），不再盲等 1.5 秒误判
    pushToast('正在重启内核（3/3）：等待控制器就绪…');
    let connected = false;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (!apiRef.current) continue;
      try {
        await apiRef.current.version();
        connected = true;
        break;
      } catch { /* 控制器未就绪，继续等 */ }
    }

    if (connected) {
      setBusy('restart', false);
      setRunning(true);
      setApiOnline(true);
      // 只有确认重启成功才清除「待重启」横幅；失败时保留供用户重试
      setPendingReboot(false);
      if (apiRef.current) {
        try {
          const { groups: g, delays: dm } = await apiRef.current.groupsWithDelays();
          setGroups(g);
          setDelays(dm);
          try { setCoreMode(await apiRef.current.configsMode()); } catch { /* 忽略 */ }
        } catch { /* 下次轮询自动补齐 */ }
      }
      pushToast('重启完成，最新配置已生效');
      return true;
    }

    // 控制器未连上，再核实内核进程本身是否存活
    let alive = false;
    try { alive = await isCoreProcessAlive(); } catch { alive = false; }
    setBusy('restart', false);
    if (alive) {
      setRunning(true);
      setPendingReboot(false);
      pushToast('内核进程已启动，控制器仍在初始化中');
      return true;
    }

    setRunning(false);
    setApiOnline(false);
    let detail = (sr.out + sr.err).split('\n').filter(Boolean).slice(-2).join('；');
    try {
      const lr = await runRoot(`tail -n 20 ${DATA_DIR}/run/run.logs 2>/dev/null | grep -E 'err:|失败' | tail -n 1`, 8000);
      if (lr.out.trim()) detail = lr.out.trim().replace(/^.*err:\s*/, '');
    } catch { /* 忽略日志读取异常 */ }
    pushToast(`重启失败，「待重启」提示已保留：${(detail || '内核未运行，请查看运行日志').slice(0, 68)}`);
    return false;
  }, [isDemo, pushToast, setBusy]);

  const changeCoreMode = useCallback(async (m: CoreMode) => {
    setCoreMode(m);
    if (isDemo) {
      demo!.coreMode = m;
      pushToast(`运行模式已切换为 ${m === 'rule' ? '规则模式' : m === 'global' ? '全局代理' : '直连模式'}`);
      return;
    }
    try {
      await apiRef.current?.patchMode(m);
      pushToast(`已切换为 ${m === 'rule' ? '规则模式' : m === 'global' ? '全局代理' : '直连模式'}`);
    } catch {
      pushToast('切换模式失败：内核控制接口无响应');
    }
  }, [isDemo, demo, pushToast]);

  const selectNode = useCallback(async (group: string, node: string) => {
    if (isDemo) {
      demo!.selectNode(group, node);
      setGroups(demo!.groupsWithNow());
      pushToast(`「${group}」已切换到 ${node}`);
      return;
    }
    try {
      await apiRef.current?.select(group, node);
      setGroups((prev) => prev.map((g) => (g.name === group ? { ...g, now: node } : g)));
      pushToast(`已切换至 ${node.length > 26 ? node.slice(0, 26) + '…' : node}`);
    } catch {
      pushToast(`选择失败：自动测速组或目标不可切换（可尝试切换手动组）`);
    }
  }, [isDemo, demo, pushToast]);

  const testGroup = useCallback(async (group: string) => {
    const key = `delay:${group}`;
    setBusy(key, true);
    if (isDemo) {
      await demo!.testGroup(group);
      setDelays(demo!.nodeDelayMap());
      setGroups(demo!.groupsWithNow());
      setBusy(key, false);
      return;
    }
    try {
      const api = apiRef.current;
      if (api) {
        await api.testGroup(group);
        const dm = await api.delayMap();
        setDelays(dm);
      }
      pushToast(`「${group}」延迟测速完成`);
    } catch {
      pushToast('测速超时，部分节点可能无响应');
    }
    setBusy(key, false);
  }, [isDemo, demo, pushToast, setBusy]);

  const writeYamlAtomically = useCallback(async (newContent: string): Promise<boolean> => {
    return enqueueWrite(async () => {
      const r = await writeFileAtomic(`${DATA_DIR}/config.yaml.candidate`, newContent);
      if (r.errno !== 0) {
        pushToast(`写入临时文件失败：${r.err}`);
        return false;
      }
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
      setSnap((prev) => (prev ? { ...prev, configText: newContent } : prev));
      return true;
    });
  }, [pushToast]);

  const setClashVar = useCallback(async (key: string, value: string, needReboot = true) => {
    if (isDemo) {
      demo!.clashCfg[key] = value;
      setSnap((prev) => (prev ? { ...prev, configValues: { ...demo!.clashCfg } } : prev));
      if (needReboot) setPendingReboot(true);
      return;
    }
    setBusy(`cfg:${key}`, true);
    const w = await enqueueWrite(async () => {
      const r = await runRoot(`cat ${DATA_DIR}/clash.config`, 8000);
      if (r.errno !== 0) return { errno: 1, err: '读取 clash.config 失败' };
      const next = setClashConfigVar(r.out, key, value);
      return writeFileAtomic(`${DATA_DIR}/clash.config`, next);
    });
    setBusy(`cfg:${key}`, false);
    if (w.errno !== 0) {
      pushToast(`保存开关失败：${w.err || '写入失败'}`);
      return;
    }
    setSnap((prev) => (prev ? { ...prev, configValues: { ...prev.configValues, [key]: value } } : prev));
    if (needReboot) {
      setPendingReboot(true);
      pushToast('已保存，重启后生效', '立即重启', () => { void restartCore(false); });
    } else {
      pushToast('设置已保存');
    }
  }, [isDemo, demo, pushToast, setBusy, restartCore]);

  const changeAppMode = useCallback(async (m: 'blacklist' | 'whitelist') => {
    await setClashVar('mode', m, true);
  }, [setClashVar]);

  const savePackages = useCallback(async (pkgs: string[]) => {
    const text = pkgs.join('\n') + (pkgs.length ? '\n' : '');
    if (isDemo) {
      demo!.selectedPackages = new Set(pkgs);
      setPackagesText(text);
      setPendingReboot(true);
      return;
    }
    const w = await enqueueWrite(() => writeFileAtomic(`${DATA_DIR}/packages.list`, text));
    if (w.errno !== 0) {
      pushToast('写入 packages.list 失败');
      return;
    }
    setPackagesText(text);
    setPendingReboot(true);
  }, [isDemo, demo, pushToast]);

  const saveSubUrl = useCallback(async (name: string, url: string): Promise<boolean> => {
    try {
      const base = isDemo ? (snap?.configText || '') : await getCurrentConfigText();
      const next = setProviderUrl(base, name, url);
      if (isDemo) {
        const s = demo!.subs.find((x) => x.name === name);
        if (s) s.url = url;
        setSubs([...demo!.subs]);
        setSnap((prev) => (prev ? { ...prev, configText: next } : prev));
        pushToast(`已更新「${name}」订阅链接，建议点击「更新节点」拉取最新节点`);
        return true;
      }
      setBusy('subWrite', true);
      const ok = await writeYamlAtomically(next);
      if (!ok) { setBusy('subWrite', false); return false; }
      await reloadRuntimeConfig();
      setBusy('subWrite', false);
      pushToast(`「${name}」链接已保存，正在后台拉取新节点`);
      try { await apiRef.current?.updateProvider(name); } catch { /* 可在订阅页手动点更新节点 */ }
      return true;
    } catch (e) {
      pushToast(`保存失败：${e instanceof Error ? e.message : String(e)}`.slice(0, 90));
      return false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, demo, snap, getCurrentConfigText, pushToast, setBusy, writeYamlAtomically]);

  const createSub = useCallback(async (name: string, url: string, tag: string): Promise<boolean> => {
    try {
      const base = isDemo ? (snap?.configText || '') : await getCurrentConfigText();
      const next = addProvider(base, name, url, tag);
      if (isDemo) {
        demo!.subs.push({
          name, url, upload: 0, download: 0, total: 200 * 1024 * 1024 * 1024,
          expire: Date.now() + 30 * 86400000, queriedAt: Date.now(),
        });
        setSubs([...demo!.subs]);
        setSnap((prev) => (prev ? { ...prev, configText: next } : prev));
        pushToast(`已新增订阅「${name}」`);
        return true;
      }
      setBusy('subWrite', true);
      const ok = await writeYamlAtomically(next);
      if (ok) {
        await reloadRuntimeConfig();
        pushToast(`已新增订阅「${name}」并热重载`);
        try { await apiRef.current?.updateProvider(name); } catch { /* 可稍后手动更新 */ }
      }
      setBusy('subWrite', false);
      return ok;
    } catch (e) {
      pushToast(`新增失败：${e instanceof Error ? e.message : String(e)}`.slice(0, 90));
      return false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, demo, snap, getCurrentConfigText, pushToast, setBusy, writeYamlAtomically]);

  const removeSub = useCallback(async (name: string) => {
    const base = isDemo ? (snap?.configText || '') : await getCurrentConfigText();
    try {
      const next = deleteProvider(base, name);
      if (isDemo) {
        demo!.subs = demo!.subs.filter((x) => x.name !== name);
        setSubs([...demo!.subs]);
        setSnap((prev) => (prev ? { ...prev, configText: next } : prev));
        pushToast(`已移除订阅「${name}」`);
        return;
      }
      setBusy('subWrite', true);
      const ok = await writeYamlAtomically(next);
      if (ok) {
        await reloadRuntimeConfig();
        pushToast(`已移除订阅「${name}」并热重载`);
      }
      setBusy('subWrite', false);
    } catch (e) {
      pushToast(`删除失败：${String(e)}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, demo, snap, getCurrentConfigText, pushToast, setBusy, writeYamlAtomically]);

  const updateSubNodes = useCallback(async (name: string) => {
    setBusy(`subNode:${name}`, true);
    if (isDemo) {
      await new Promise((r) => setTimeout(r, 1200));
      setBusy(`subNode:${name}`, false);
      pushToast(`「${name}」最新节点已拉取并应用`);
      return;
    }
    try {
      await apiRef.current?.updateProvider(name);
      pushToast(`「${name}」节点已重新拉取`);
    } catch {
      pushToast(`「${name}」拉取超时或失败，请检查订阅链接或网络`);
    }
    setBusy(`subNode:${name}`, false);
  }, [isDemo, pushToast, setBusy]);

  const subUrlMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const s of subs) m[s.name] = s.url;
    return m;
  }, [subs]);

  const queryUsage = useCallback(async (onlyName?: string) => {
    if (isDemo) {
      if (onlyName) setUsageBusyName(onlyName);
      else setUsageBusyAll(true);
      await new Promise((r) => setTimeout(r, 900));
      setSubs((prev) =>
        prev.map((s) => ({
          ...s,
          upload: s.upload + Math.round(Math.random() * 500 * 1024 * 1024),
          download: s.download + Math.round(Math.random() * 2.5 * 1024 * 1024 * 1024),
          queriedAt: Date.now(),
        })),
      );
      setUsageBusyAll(false);
      setUsageBusyName(null);
      pushToast(onlyName ? `「${onlyName}」流量信息已更新` : '全部订阅用量已刷新');
      return;
    }
    const mixPort = Number((snap?.configText.match(/^mixed-port:\s*(\d+)/m)?.[1] || '7890'));
    const targets = onlyName ? subs.filter((s) => s.name === onlyName) : subs;
    if (!targets.length) return;
    if (onlyName) setUsageBusyName(onlyName);
    else setUsageBusyAll(true);

    // 并发 shell 查询：先直连后走 mixed 代理兜底，互不串行等待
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
      const idx = Number(parts[i]);
      const body = parts[i + 1] || '';
      const sub = targets[idx];
      if (!sub) continue;
      const get = (k: string) => {
        const m = body.toLowerCase().match(new RegExp(`${k}=(\\d+)`));
        return m ? Number(m[1]) : 0;
      };
      const upload = get('upload'), download = get('download'), total = get('total'), expire = get('expire');
      if (total > 0 || upload > 0 || download > 0) {
        results[sub.name] = { upload, download, total, expire, queriedAt: Date.now() };
      }
    }
    setSubs((prev) => {
      const next = prev.map((s) => (results[s.name] ? { ...s, ...results[s.name] } : s));
      try {
        const store: Record<string, unknown> = {};
        for (const s of next) {
          store[s.name] = { upload: s.upload, download: s.download, total: s.total, expire: s.expire, queriedAt: s.queriedAt };
        }
        localStorage.setItem(CACHE_USAGE_KEY, JSON.stringify(store));
      } catch { /* ignore */ }
      return next;
    });
    setUsageBusyAll(false);
    setUsageBusyName(null);
    const found = Object.keys(results).length;
    pushToast(found ? `已更新 ${found} 个订阅的用量` : '未获取到用量信息（机场可能未返回 subscription-userinfo 头或网络超时）');
  }, [isDemo, subs, snap, pushToast]);

  const runSelftest = useCallback(async () => {
    setBusy('selftest', true);
    if (isDemo) {
      await new Promise((r) => setTimeout(r, 1600));
      const raw = demo!.selftestText();
      setSelftest(parseSelftest(raw));
      setBusy('selftest', false);
      pushToast('自检完成');
      return;
    }
    const r = await runRoot(`sh ${DATA_DIR}/tools/selftest.sh check 2>&1`, 120000);
    const raw = r.out || r.err || '无输出';
    setSelftest(parseSelftest(raw));
    setBusy('selftest', false);
  }, [isDemo, demo, pushToast, setBusy]);

  const loadBackups = useCallback(async () => {
    if (isDemo) { setBackups(demo!.backups()); return; }
    const r = await runRoot(
      `for f in /sdcard/Download/akasha-backup-*.tar.gz; do [ -f "$f" ] || continue; echo "$f|$(du -h "$f" 2>/dev/null | awk '{print $1}')|$(date -r "$f" '+%m-%d %H:%M' 2>/dev/null)"; done | sort -r`,
      10000,
    );
    const list: BackupFile[] = [];
    for (const line of r.out.split('\n')) {
      const [path, size, mt] = line.split('|');
      if (!path) continue;
      list.push({ path, name: path.split('/').pop() || path, sizeText: size || '-', mtimeText: mt || '' });
    }
    setBackups(list);
  }, [isDemo, demo]);

  const doBackup = useCallback(async () => {
    setBusy('backup', true);
    if (isDemo) {
      await new Promise((r) => setTimeout(r, 1200));
      setBackups([{ path: `/sdcard/Download/akasha-backup-20261226-${new Date().toTimeString().slice(0, 5).replace(':', '')}.tar.gz`, name: `akasha-backup-20261226-${new Date().toTimeString().slice(0, 5).replace(':', '')}.tar.gz`, sizeText: '18.6 MB', mtimeText: '刚刚' }, ...demo!.backups()]);
      setBusy('backup', false);
      pushToast('备份已保存到 Download 目录');
      return;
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
    if (r.out.includes('OK:')) {
      pushToast('备份已保存到 Download 目录');
      await loadBackups();
    } else {
      pushToast('备份失败，请确认内部存储可用空间');
    }
  }, [isDemo, demo, loadBackups, pushToast, setBusy]);

  const restoreBackup = useCallback(async (path: string) => {
    if (isDemo) {
      pushToast('已恢复所选备份配置');
      setPendingReboot(true);
      return;
    }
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
# 可选配置文件独立提取：包内有则恢复、无则保留用户现有文件，不因少一项可选文件误判整个备份损坏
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
      setPendingReboot(false);
      pushToast('备份已通过预检并恢复，内核已重启');
      const s = await readDeviceSnapshot();
      setSnap(s);
      setPackagesTextSafe(s.packagesText);
    } else {
      const msg = r.out.split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => l.includes('RESTORE_FAIL')).pop()
        || r.out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-1)[0] || '恢复未完成';
      pushToast(msg.replace('RESTORE_FAIL ', ''), undefined, undefined);
    }
  }, [isDemo, pushToast, setBusy]);

  const clearTempCache = useCallback(async () => {
    if (isDemo) { pushToast('已清理运行时临时日志与缓存文件'); return; }
    setBusy('clearCache', true);
    await runRoot(`rm -f ${DATA_DIR}/run/ip.dat ${DATA_DIR}/run/Google.dat ${DATA_DIR}/run/*.before_reload ${DATA_DIR}/run/selftest.log`, 10000);
    setBusy('clearCache', false);
    pushToast('已清理临时 IP 与 Google 列表缓存');
  }, [isDemo, pushToast, setBusy]);

  const resetKernelCache = useCallback(async () => {
    if (isDemo) { pushToast('已清除节点选择记录（cache.db），重启后重新测速分配'); return; }
    setBusy('clearCache', true);
    await runRoot(`rm -f ${DATA_DIR}/cache.db`, 10000);
    setBusy('clearCache', false);
    pushToast('已删除 cache.db，重启内核后重新分配节点选择');
    setPendingReboot(true);
  }, [isDemo, pushToast, setBusy]);

  const rollbackKernel = useCallback(async () => {
    setBusy('rollback', true);
    if (isDemo) {
      await new Promise((r) => setTimeout(r, 1200));
      setBusy('rollback', false);
      pushToast('内核已切换至备份版本 v1.19.40');
      return;
    }
    const r = await runRoot(`sh ${DATA_DIR}/tools/kernel-rollback.sh`, 30000);
    const ok = r.out.trim().startsWith('OK');
    pushToast(r.out.replace(/^OK |^FAIL /, ''));
    if (ok) await restartCore(true);
    setBusy('rollback', false);
  }, [isDemo, pushToast, restartCore, setBusy]);

  const refreshCore = useCallback(async () => {
    await initLoad();
  }, [initLoad]);

  const refreshProxies = useCallback(async () => {
    if (isDemo) return;
    if (!apiRef.current) return;
    setBusy('refreshProxies', true);
    try {
      const { groups: g, delays: dm } = await apiRef.current.groupsWithDelays();
      setGroups(g); setDelays(dm);
      try { setCoreMode(await apiRef.current.configsMode()); } catch { /* 忽略 */ }
    } catch {
      pushToast('拉取策略组失败：控制器接口暂未响应');
    }
    setBusy('refreshProxies', false);
  }, [isDemo, setBusy, pushToast]);

  const openPanel = useCallback((kind: 'zashboard' | 'external') => {
    const port = snap?.panelPort || 9090;
    const secret = snap?.secret || '';
    const url = `http://127.0.0.1:${port}/ui/?hostname=127.0.0.1&port=${port}&secret=${encodeURIComponent(secret)}`;
    if (typeof window !== 'undefined') {
      try {
        window.open(url, '_blank', 'noopener');
      } catch {
        window.location.href = url;
      }
    }
    void kind;
  }, [snap]);

  const modeValue = snap?.configValues.mode || 'blacklist';
  const value: ControllerValue = {
    isDemo, ready, snap, running, upSpeed, downSpeed, connCount, history, coreMode,
    groups, delays, apiOnline, subs, pendingReboot, busyKeys, themeMode, accent, sheet, confirm, toasts,
    logText, selftest, backups, refreshCore, refreshProxies, loadLogs, togglePower, restartCore, changeCoreMode,
    selectNode, testGroup, setClashVar, changeAppMode, savePackages, saveSubUrl, createSub, removeSub,
    updateSubNodes, queryUsage, usageBusyAll, usageBusyName, runSelftest, doBackup, loadBackups, restoreBackup,
    clearTempCache, resetKernelCache, rollbackKernel, openPanel, setThemeMode, setAccent,
    openSheet: (s) => setSheet(s), closeSheet: () => setSheet(null),
    askConfirm: (c) => setConfirm(c), closeConfirm: () => setConfirm(null),
    pushToast, getCurrentConfigText, modeValue, packagesText, subUrlMap,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

function parseSelftest(raw: string): SelftestState {
  const items: Array<{ kind: 'pass' | 'warn' | 'fail'; text: string }> = [];
  let pass = 0, fail = 0, warn = 0;
  for (const line of raw.split('\n')) {
    const pm = line.match(/^\s*\[(PASS|WARN|FAIL)\]\s*(.*)$/);
    if (pm) {
      const k = pm[1].toLowerCase() as 'pass' | 'warn' | 'fail';
      items.push({ kind: k, text: pm[2] });
      if (k === 'pass') pass++;
      if (k === 'warn') warn++;
      if (k === 'fail') fail++;
    }
  }
  return { pass, fail, warn, items, raw, ts: Date.now() };
}

export { labelForPackage, parsePackagesText, loadAppCandidates };
