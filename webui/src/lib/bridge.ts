'use client';

import { labelForPackage } from './appMeta';
import { getClashConfigVars } from './yamlEdit';
import type { AppItem, DeviceSnapshot } from './types';

export const DATA_DIR = '/data/adb/akashaProxy';
export const MOD_DIR = '/data/adb/modules/akashaProxy';
export const SEP = '\u001f';

export interface RawResult {
  errno: number;
  out: string;
  err: string;
}

/**
 * 请求 KernelSU / KernelSU Next / SukiSU 开启真正的 WebView edge-to-edge：
 * 默认宿主会给 WebView 加原生 systemBars padding（顶部露出宿主 #FAFAFA 色块导致分层）；
 * 调用原生桥 enableEdgeToEdge(true)（KSU >=32265）或兼容旧名 enableInsets(true) 将原生 padding 置 0，
 * 使网页顶栏 --bg 背景直接铺到状态栏下方，配合 env(safe-area-inset-top) 自动避让状态栏内容。
 */
export function enableNativeEdgeToEdge(enable = true): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const ksu = (window as unknown as { ksu?: Record<string, unknown> }).ksu;
  if (!ksu || typeof ksu.exec !== 'function') return;
  for (const fnName of ['enableEdgeToEdge', 'enableInsets']) {
    try {
      if (typeof ksu[fnName] === 'function') {
        (ksu[fnName] as (v: boolean) => void).call(ksu, enable);
      }
    } catch { /* 单个接口未实现或异常时继续尝试另一个 */ }
  }
  // 官方约定的内置资源：请求它也会触发原生开启 edge-to-edge（仅 KSU 内加载，普通浏览器不注入）
  try {
    if (!document.querySelector('link[data-aka-insets]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.type = 'text/css';
      link.href = '/internal/insets.css';
      link.setAttribute('data-aka-insets', '1');
      document.head.appendChild(link);
    }
  } catch { /* ignore */ }
}

export function isRealKsu(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { ksu?: { exec?: unknown; spawn?: unknown } };
  return typeof w.ksu?.exec === 'function' || typeof w.ksu?.spawn === 'function';
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function shQuote(v: string): string {
  return `'${v.replace(/'/g, `'\\''`)}'`;
}

/**
 * 以 root 执行脚本（走 KSU exec 原生 root shell，不再多套一层 su -c 造成挂载命名空间偏差）：
 * 1. base64 传输杜绝中文与引号转义问题
 * 2. 内置超时 Promise.race 兜底，杜绝后台卡死导致界面永久 busy
 */
export async function runRoot(script: string, timeoutMs = 35000): Promise<RawResult> {
  if (!isRealKsu()) return { errno: -1, out: '', err: '当前不在 KernelSU/Magisk WebUI 环境' };
  try {
    const { exec } = await import('kernelsu');
    const timeout = <T,>(v: T) => new Promise<T>((resolve) =>
      setTimeout(() => resolve(v), timeoutMs),
    );
    // 首选：把脚本用单引号包成 sh -c 直接交给原生 exec（不依赖 base64、不依赖模块 run 目录存在）
    const direct = `sh -c ${shQuote(script)} < /dev/null`;
    const p1 = await Promise.race([
      exec(direct),
      timeout({ errno: 124, stdout: '', stderr: '命令执行超时，已中止等待' }),
    ]);
    if (p1.errno === 0 || p1.stdout) {
      return { errno: p1.errno ?? 0, out: p1.stdout ?? '', err: p1.stderr ?? '' };
    }
    // 兜底：部分管理器对超长/多行命令处理异常时，改用 /data/local/tmp 临时脚本 + base64 传输
    const b64 = utf8ToBase64(script);
    const tmp = `/data/local/tmp/.aka_wui_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}.sh`;
    const wrapped = `mkdir -p /data/local/tmp 2>/dev/null; T='${tmp}'; (printf '%s' '${b64}' | base64 -d > "$T") && sh "$T" < /dev/null; rc=$?; rm -f "$T"; exit $rc`;
    const p2 = await Promise.race([
      exec(wrapped),
      timeout({ errno: 124, stdout: '', stderr: '命令执行超时，已中止等待' }),
    ]);
    if (p2.errno === 0 || p2.stdout) {
      return { errno: p2.errno ?? 0, out: p2.stdout ?? '', err: p2.stderr ?? '' };
    }
    return {
      errno: p2.errno ?? (p1.errno || 1),
      out: '',
      err: (p2.stderr || p1.stderr || '').trim(),
    };
  } catch (err) {
    return { errno: 1, out: '', err: String(err) };
  }
}

/** 原子写文件：保留原文件属主与权限，不强行覆盖成 root:root 0644 */
export async function writeFileAtomic(path: string, content: string): Promise<RawResult> {
  const b64 = utf8ToBase64(content);
  const tmp = `${path}.tmp.${Math.random().toString(36).slice(2, 8)}`;
  const script = `
OLD_META=$(stat -c '%u:%g:%a' ${shQuote(path)} 2>/dev/null)
printf '%s' '${b64}' | base64 -d > ${shQuote(tmp)} || exit 1
if [ -n "$OLD_META" ]; then
  UG=\${OLD_META%:*}; A=\${OLD_META##*:}
  chown "$UG" ${shQuote(tmp)} 2>/dev/null
  chmod "$A" ${shQuote(tmp)} 2>/dev/null
fi
mv -f ${shQuote(tmp)} ${shQuote(path)}
`;
  return runRoot(script, 20000);
}


/** 将 readDeviceSnapshot 的 SEP 分段文本解析为 head/CFG/PKG/YAML；首段标记位于 rest[0] 而非 rest[1] */
export function parseSnapshotSections(out: string): {
  head: string; cfgBlock: string; pkgBlock: string; yamlBlock: string;
} {
  const [head, ...rest] = out.split(SEP);
  let cfgBlock = '', pkgBlock = '', yamlBlock = '';
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === 'CFG') { cfgBlock = rest[i + 1] || ''; i++; continue; }
    if (rest[i] === 'PKG') { pkgBlock = rest[i + 1] || ''; i++; continue; }
    if (rest[i] === 'YAML') { yamlBlock = rest.slice(i + 1).join(SEP); break; }
  }
  return { head, cfgBlock, pkgBlock, yamlBlock };
}

export async function readDeviceSnapshot(): Promise<DeviceSnapshot> {
  const script = `
P=${DATA_DIR}
C="$P/clash.config"
config_ok=0; [ -r "$C" ] && config_ok=1
echo "CFG_OK=$config_ok"
echo "MODEL=$(getprop ro.product.marketname 2>/dev/null)"
echo "MODEL2=$(getprop ro.product.model 2>/dev/null)"
echo "OSNAME=$(getprop ro.mi.os.version.name 2>/dev/null)"
echo "ANDROID=$(getprop ro.build.version.release 2>/dev/null)"
echo "KREL=$(uname -r 2>/dev/null)"
if [ -d /data/adb/ksu ]; then echo "RF=KernelSU"; echo "RV=$(/data/adb/ksud -V 2>/dev/null)"
elif [ -d /data/adb/magisk ]; then echo "RF=Magisk"; echo "RV=$(/data/adb/magisk/magisk -v 2>/dev/null)"
elif [ -d /data/adb/ap ]; then echo "RF=APatch"; else echo "RF=Unknown"; fi
echo "MVER=$(grep -m1 '^version=' ${MOD_DIR}/module.prop 2>/dev/null | cut -d= -f2-)"
PID=$(busybox pidof mihomo 2>/dev/null | awk '{print $1}')
[ -z "$PID" ] && PID=$(busybox pidof "${DATA_DIR}/kernel/mihomo" 2>/dev/null | awk '{print $1}')
echo "PID=\${PID:-}"
echo "COREVER=$("$P/kernel/mihomo" -v 2>/dev/null | head -n 1 | awk '{for(i=1;i<=NF;i++) if($i ~ /^v[0-9]/){print $i; exit}}')"
echo "${SEP}CFG${SEP}"
cat "$C" 2>/dev/null | grep -E '^[A-Za-z_][A-Za-z0-9_]*='
echo "${SEP}PKG${SEP}"
cat "$P/packages.list" 2>/dev/null
echo "${SEP}YAML${SEP}"
cat "$P/config.yaml" 2>/dev/null
`;
  const r = await runRoot(script, 20000);
  if (r.errno !== 0 && !r.out) throw new Error(r.err || '无法读取模块状态');
  const { head, cfgBlock, pkgBlock, yamlBlock } = parseSnapshotSections(r.out);
  const meta: Record<string, string> = {};
  for (const line of head.split('\n')) {
    const idx = line.indexOf('=');
    if (idx > 0) meta[line.slice(0, idx)] = line.slice(idx + 1).trim();
  }
  const cfgVals = getClashConfigVars('dummy\n' + cfgBlock.split('\n').join('\n'));
  const portMatch = yamlBlock.match(/^external-controller:\s*['"]?([^'"\n]+)/m);
  const secretMatch = yamlBlock.match(/^secret:\s*['"]?([^'"\n]+)/m);
  const ec = (portMatch?.[1] || '127.0.0.1:9090').trim();
  const portNum = Number(ec.split(':').pop()) || 9090;
  return {
    model: meta.MODEL || meta.MODEL2 || 'Android',
    osName: meta.OSNAME || '',
    android: meta.ANDROID || '',
    kernel: meta.KREL || '',
    rootFw: meta.RF || 'KernelSU',
    rootVer: (meta.RV || '').split('\n')[0],
    moduleVersion: meta.MVER || '',
    binName: cfgVals.bin_name || 'mihomo',
    mihomoVersion: (meta.COREVER || '').split('\n')[0].trim(),
    corePid: (meta.PID || '').split('\n')[0].trim(),
    configOk: meta.CFG_OK === '1',
    configValues: cfgVals,
    packagesText: pkgBlock.replace(/\r/g, '').trim(),
    configText: yamlBlock,
    runConfigText: '',
    panelPort: portNum,
    secret: (secretMatch?.[1] || '').trim(),
    externalController: ec,
    zashboardPath: 'zashboard',
  };
}

/** 应用候选列表：优先 KSU 原生 listPackages/getPackagesInfo 拿中文名和系统标记，兜底 shell pm */
export async function loadAppCandidates(checkedSet: Set<string>): Promise<AppItem[]> {
  const items: AppItem[] = [];
  const seen = new Set<string>();
  try {
    const ksuMod = await import('kernelsu');
    const lp = (ksuMod as unknown as { listPackages?: (t: string) => string[] }).listPackages;
    const gpi = (ksuMod as unknown as { getPackagesInfo?: (p: string[]) => Array<{ packageName: string; appLabel?: string; isSystem?: boolean }> }).getPackagesInfo;
    if (typeof lp === 'function' && typeof gpi === 'function') {
      const userPkgs = lp('user') || [];
      const sysPkgs = lp('system') || [];
      const info = gpi([...userPkgs, ...sysPkgs]) || [];
      const sysSet = new Set(sysPkgs);
      for (const it of info) {
        const p = it.packageName;
        if (!p || seen.has(p)) continue;
        seen.add(p);
        items.push({ pkg: p, label: labelForPackage(p, it.appLabel), isSystem: it.isSystem ?? sysSet.has(p), checked: checkedSet.has(p) });
      }
    }
  } catch {
    /* KSU 桥不支持 getPackagesInfo 时走下方 shell 兜底 */
  }

  if (items.length === 0) {
    const r = await runRoot(
      `pm list packages -3 2>/dev/null; echo "${SEP}"; pm list packages -s 2>/dev/null`,
      25000,
    );
    const [u, s] = r.out.split(SEP);
    const add = (txt: string, isSys: boolean) => {
      for (const line of (txt || '').split('\n')) {
        const p = line.trim().replace(/^package:/, '');
        if (!p || seen.has(p)) continue;
        seen.add(p);
        items.push({ pkg: p, label: labelForPackage(p), isSystem: isSys, checked: checkedSet.has(p) });
      }
    };
    add(u, false);
    add(s, true);
  }
  // 标记 packages.list 中已勾选但不在标准包名列表的（例如多用户 10> 前缀或已卸载残留）
  for (const c of checkedSet) {
    if (!seen.has(c) && !c.includes('/')) {
      items.push({ pkg: c, label: labelForPackage(c), isSystem: false, checked: true });
    }
  }
  return items.sort((a, b) => (a.isSystem === b.isSystem ? a.label.localeCompare(b.label, 'zh-CN') : a.isSystem ? 1 : -1));
}

export function parsePackagesText(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
}


/** 真机 KSU 环境通过 root shell 的 curl 请求本地控制器，带 --noproxy 绕开代理与 WebView CORS/PNA 限制 */
export async function shellHttpRequest(opts: {
  method: string;
  url: string;
  secret?: string;
  body?: string;
  timeoutMs?: number;
}): Promise<{ status: number; body: string }> {
  const timeoutSec = Math.max(1, Math.min(120, Math.ceil((opts.timeoutMs || 8000) / 1000)));
  const method = opts.method.toUpperCase();
  const secretLine = opts.secret
    ? `AUTH_ARG="-H Authorization:Bearer=${shQuote(opts.secret)}"`
    : '';
  void secretLine;
  const hdr = opts.secret ? `-H ${shQuote('Authorization: Bearer ' + opts.secret)}` : '';
  const bodyPart = opts.body !== undefined
    ? `-H 'Content-Type: application/json' --data-binary @-`
    : '';
  const b64 = opts.body !== undefined ? utf8ToBase64(opts.body) : '';
  const script = `
C="${DATA_DIR}/bin/curl"
[ -x "$C" ] || C="$(command -v curl 2>/dev/null || echo curl)"
${opts.body !== undefined ? `printf '%s' '${b64}' | base64 -d | ` : ''}$C -sS --noproxy '*' -m ${timeoutSec} -X ${method} -w '\\n__HTTP_CODE__:%{http_code}' ${hdr} ${bodyPart} ${shQuote(opts.url)} 2>&1
`;
  const r = await runRoot(script, opts.timeoutMs ? opts.timeoutMs + 6000 : 16000);
  const out = r.out || '';
  const idx = out.lastIndexOf('\n__HTTP_CODE__:');
  if (idx >= 0) {
    const body = out.slice(0, idx);
    const status = Number(out.slice(idx + '\n__HTTP_CODE__:'.length).trim()) || 0;
    return { status, body };
  }
  // 兼容返回末尾换行差异
  const m = out.match(/__HTTP_CODE__:(\d{3})\s*$/);
  if (m && m.index !== undefined) {
    const body = out.slice(0, m.index).replace(/\n$/, '');
    return { status: Number(m[1]), body };
  }
  throw new Error((r.err || out || '控制器请求无响应').trim().slice(0, 200));
}

export async function isCoreProcessAlive(): Promise<boolean> {
  if (!isRealKsu()) return false;
  const r = await runRoot(`PID=$(busybox pidof mihomo 2>/dev/null || pidof mihomo 2>/dev/null); echo "\${PID:-}"`, 8000);
  return (r.out || '').trim().length > 0;
}

/** 采集控制器连不通时的真实诊断信息：进程 PID、9090 监听、curl 实测输出、脚本与内核日志尾部 */
export async function collectKernelDiagnostics(port: number, secret: string): Promise<{ alive: boolean; text: string }> {
  const hexPort = port.toString(16).toUpperCase().padStart(4, '0');
  const hdr = secret ? `-H ${shQuote('Authorization: Bearer ' + secret)}` : '';
  const script = `
C="${DATA_DIR}/bin/curl"
[ -x "$C" ] || C="$(command -v curl 2>/dev/null || echo curl)"
echo "== 进程状态 =="
P=$(busybox pidof mihomo 2>/dev/null || pidof mihomo 2>/dev/null)
if [ -n "$P" ]; then echo "mihomo 运行中, PID=$P"; else echo "mihomo 进程不存在（未运行）"; fi
echo ""
echo "== 控制器端口 ${port} (HEX ${hexPort}) 监听状态 =="
awk 'NR>1 && $4=="0A" {print $2}' /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk -F: '{print $2}' | grep -i "^${hexPort}$" >/dev/null && echo "端口 ${port} 处于 LISTEN" || echo "端口 ${port} 未检测到 LISTEN"
echo ""
echo "== curl 直连测试 =="
$C -sS --noproxy '*' -m 4 ${hdr} -w '\\nHTTP_CODE:%{http_code}\\n' http://127.0.0.1:${port}/version 2>&1 | head -n 12
echo ""
echo "== 脚本运行日志 run.logs 末尾 =="
tail -n 25 ${DATA_DIR}/run/run.logs 2>/dev/null || echo "(无 run.logs)"
echo ""
echo "== 内核日志 kernel.log 末尾 =="
tail -n 35 ${DATA_DIR}/run/kernel.log 2>/dev/null || echo "(无 kernel.log)"
`;
  const r = await runRoot(script, 15000);
  const text = (r.out || '').trim() || r.err || '无法读取诊断信息';
  const alive = /mihomo 运行中, PID=/.test(text);
  return { alive, text };
}
