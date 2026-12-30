'use client';
import React from 'react';
import { useController } from '../lib/useController';
import { fmtSpeed, fmtSpeedShort } from '../lib/format';
import { Icon } from '../components/Icons';
import { Btn, DelayDot, Group, Row, Segmented, Spinner, Switch } from '../components/ui';
import type { CoreMode } from '../lib/types';

function buildCurvePaths(history: Array<{ down: number }>, w: number, h: number): { line: string; area: string } {
  if (history.length < 2) {
    return { line: `M0,${h * 0.7} L${w},${h * 0.5}`, area: '' };
  }
  const maxV = Math.max(...history.map((p) => p.down), 1024 * 1024) * 1.15;
  const pts = history.map((p, i) => {
    const x = (i / (history.length - 1)) * w;
    const y = h - 4 - (p.down / maxV) * (h - 10);
    return [x, y] as const;
  });
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const cx = (x0 + x1) / 2;
    d += ` C${cx.toFixed(1)},${y0.toFixed(1)} ${cx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  const area = `${d} L${w},${h} L0,${h} Z`;
  return { line: d, area };
}

export const OverviewTab: React.FC<{ goTab: (t: 'proxies' | 'tools') => void }> = ({ goTab }) => {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => { setMounted(true); }, []);
  const c = useController();
  const {
    running, apiOnline, upSpeed, downSpeed, connCount, history, coreMode, groups, snap, delays,
    busyKeys, togglePower, changeCoreMode, restartCore, pendingReboot, openSheet, openPanel,
    setClashVar, isDemo, runSelftest, pushToast, modeValue,
  } = c;

  const downShort = fmtSpeedShort(downSpeed);
  const upShort = fmtSpeedShort(upSpeed);
  const curve = buildCurvePaths(history, 360, 54);

  // 常用组：优先找指定名称，找不到取列表前 4 个
  const wantedNames = ['全局代理', '香港自动', '谷歌服务', 'GitHub 加速'];
  const quickGroups = (() => {
    const picked: typeof groups = [];
    for (const n of wantedNames) {
      const g = groups.find((x) => x.name === n);
      if (g) picked.push(g);
    }
    for (const g of groups) {
      if (picked.length >= 4) break;
      if (!picked.some((p) => p.name === g.name) && g.name !== '直接连接') picked.push(g);
    }
    return picked.slice(0, 4);
  })();

  const globalNow = groups.find((g) => g.name === '全局代理')?.now || '规则分流';

  const doReload = async () => {
    if (busyKeys.has('reload')) return;
    if (isDemo) {
      pushToast('配置已热重载生效');
      return;
    }
    const { runRoot, DATA_DIR } = await import('../lib/bridge');
    // 复用 controller busy 状态不方便跨组件直接 set，用一次性 toast 显示结果
    pushToast('正在预检并热重载配置…');
    const r = await runRoot(`sh ${DATA_DIR}/scripts/clash.tool -s`, 40000);
    pushToast(r.errno === 0 ? '配置热重载成功' : `重载失败：${(r.out + r.err).split('\n').filter(Boolean).slice(-1)[0] || '配置有误'}`.slice(0, 70));
  };

  const handleSelftest = async () => {
    goTab('tools');
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      void runSelftest();
    }, 120);
  };

  const cfgVal = (k: string, def = 'false') => snap?.configValues[k] ?? def;

  return (
    <div className="tab-stack">
      {/* Hero 状态主卡 */}
      <div className={`hero ${running ? 'is-on' : 'is-off'}`}>
        <div className="hero-orb orb-a" />
        <div className="hero-orb orb-b" />
        <div className="hero-head">
          <div>
            <div className={`hero-badge ${running ? 'on' : ''}`}>
              <span className={`hero-dot ${running ? 'breath' : ''}`} />
              {running ? (apiOnline ? '运行中' : '内核运行 · 控制器未连接') : '已停止'}
              {running && apiOnline && <span className="hero-badge-sep">·</span>}
              {running && apiOnline && <span>{cfgVal('mode') === 'whitelist' ? '白名单分流' : cfgVal('mode') === 'blacklist' ? '黑名单分流' : cfgVal('mode') === 'global' ? '全局接管' : '自定义接管'}</span>}
            </div>
            <div className="hero-title">{running ? (coreMode === 'rule' ? globalNow : coreMode === 'global' ? '全局代理中' : '直连模式') : '代理服务未开启'}</div>
            <div className="hero-sub">
              {running
                ? `${snap?.mihomoVersion ? 'Mihomo Meta ' + snap.mihomoVersion : 'Mihomo 内核版本读取中'} · ${coreMode === 'global' ? '全局模式' : coreMode === 'direct' ? '直连模式' : '规则模式'}`
                : '轻触右侧电源按钮启动代理服务'}
            </div>
          </div>
          <button
            type="button"
            className={`power-btn ${running ? 'on' : ''}`}
            onClick={() => void togglePower()}
            aria-label={running ? '停止代理' : '启动代理'}
          >
            {running && <span className="power-halo" />}
            {busyKeys.has('power') ? <Spinner size={28} light /> : <Icon name="power" size={30} stroke={2.2} />}
          </button>
        </div>

        <div className="hero-panel">
          <div className="hero-chart-wrap">
            <div className="hero-live-label">
              <span><span className="mini-down-arrow">↓</span> {downShort.val} <small>{downShort.unit}</small></span>
              <span className="hero-up-inline">↑ {upShort.val} {upShort.unit}</span>
            </div>
            <svg viewBox="0 0 360 54" className="hero-svg" preserveAspectRatio="none">
              <defs>
                <linearGradient id="heroGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.45)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0.02)" />
                </linearGradient>
              </defs>
              {curve.area && <path d={curve.area} fill="url(#heroGrad)" />}
              <path d={curve.line} fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </div>
          <div className="hero-stats">
            <div className="hs-item">
              <span className="hs-num">{connCount}</span>
              <span className="hs-label">活跃连接</span>
            </div>
            <div className="hs-divider" />
            <div className="hs-item">
              <span className="hs-num">{fmtSpeed(upSpeed)}</span>
              <span className="hs-label">上行速率</span>
            </div>
            <div className="hs-divider" />
            <div className="hs-item">
              <span className="hs-num">{groups.length || 0}</span>
              <span className="hs-label">策略组</span>
            </div>
          </div>
        </div>
      </div>

      {pendingReboot && (
        <div className="pending-banner">
          <Icon name="alert" size={17} />
          <span className="pb-text">有配置更改尚未生效</span>
          <button type="button" className="pb-btn" onClick={() => { if (!busyKeys.has('restart')) void restartCore(); }} disabled={busyKeys.has('restart')}>
            {busyKeys.has('restart') ? <Spinner size={13} /> : '重启生效'}
          </button>
        </div>
      )}

      <Group title="内核工作模式" footer="切换工作模式通过内核接口即时生效，无需重启代理（重启内核后恢复配置文件默认模式）。">
        <div className="pad-14">
          <Segmented<CoreMode>
            value={coreMode}
            onChange={(m) => void changeCoreMode(m)}
            options={[
              { value: 'rule', label: '规则模式' },
              { value: 'global', label: '全局代理' },
              { value: 'direct', label: '直连模式' },
            ]}
          />
        </div>
      </Group>

      <Group
        title="常用策略组"
        right={<button type="button" className="text-link" onClick={() => goTab('proxies')}>全部策略</button>}
        footer="点选「香港自动」等地区自动组即可按延迟择优；选择「香港」手动组则固定节点。"
      >
        <div className="quick-grid">
          {quickGroups.map((g) => {
            const isAuto = g.type === 'URLTest';
            return (
              <button key={g.name} type="button" className="quick-card" onClick={() => openSheet({ kind: 'group', groupName: g.name })}>
                <div className="qc-top">
                  <span className="qc-name">{g.name}</span>
                  <Icon name="chevronR" size={14} />
                </div>
                <div className="qc-now">{g.now || '未选择'}</div>
                <div className="qc-foot">
                  {isAuto ? (
                    <span className="qc-auto-tag">自动择优</span>
                  ) : g.type === 'Fallback' ? (
                    <span className="qc-fb-tag">故障转移</span>
                  ) : (
                    <span className="qc-sel-tag">手动选择</span>
                  )}
                  {delays.get(g.name) != null && <DelayDot delay={delays.get(g.name)} text="" />}
                </div>
              </button>
            );
          })}
        </div>
      </Group>

      <Group
        title="分流与接管"
        footer="以上选项写入 clash.config，修改后需重启内核生效。禁用 IPv6 会同时调整系统协议栈（新版停止代理会自动恢复）。proxyGoogle 仅在应用白名单模式下生效。"
      >
        <Row
          icon="wifi" iconColor="blue" title="UDP 流量代理"
          sub="游戏、语音与 QUIC 连接的 UDP 转发"
          right={<Switch label="UDP" checked={cfgVal('udp') === 'true'} onChange={(v) => void setClashVar('udp', String(v), true)} />}
        />
        <Row
          icon="globe" iconColor="teal" title="禁用 IPv6"
          sub="关闭内核外 IPv6 以避免双栈泄漏"
          right={<Switch label="禁用IPv6" checked={cfgVal('disable_ipv6') === 'true'} onChange={(v) => void setClashVar('disable_ipv6', String(v), true)} />}
        />
        <Row
          icon="cloud" iconColor="orange" title="自动代理 Google 系应用"
          sub="白名单模式下将 Google 应用加入代理列表"
          right={<Switch label="Google" checked={cfgVal('proxyGoogle') === 'true'} onChange={(v) => void setClashVar('proxyGoogle', String(v), true)} />}
        />
        <Row
          icon="clock" iconColor="purple" title="开机自启动"
          sub="设备重启完成并联网后自动拉起内核"
          right={<Switch label="自启" checked={cfgVal('self_start') === 'true'} onChange={(v) => void setClashVar('self_start', String(v), false)} />}
        />
        <Row
          icon="layers" iconColor="green" title="自动更新订阅"
          sub="每天 08:00 定时拉取订阅节点"
          right={<Switch label="自动订阅" checked={cfgVal('auto_updateSubcript') === 'true'} onChange={(v) => void setClashVar('auto_updateSubcript', String(v), true)} />}
        />
      </Group>

      <Group title="快捷维护">
        <Row icon="refresh" iconColor="blue" title="重载配置文件" sub="通过预检后热重载，不中断现有连接" arrow onClick={() => void doReload()} />
        <Row icon="power" iconColor="orange" title="重启内核与规则" sub="完整停止并重新应用 iptables / TUN 规则" arrow right={busyKeys.has('restart') ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--accent)', fontSize: 13 }}><Spinner size={15} /> 重启中…</span> : undefined} onClick={() => { if (!busyKeys.has('restart')) void restartCore(); }} />
        <Row icon="panel" iconColor="purple" title="打开网页面板" sub="在内核内置 zashboard 中查看连接与规则" arrow onClick={() => openPanel('zashboard')} />
        <Row icon="shield" iconColor="green" title="一键运行自检" sub="检查配置语法、进程端口、接管规则与出口" arrow onClick={() => void handleSelftest()} />
      </Group>

      <Group title="运行环境" className="mb-10">
        <Row title="设备与系统" sub={`${snap?.model || ''} · ${snap?.osName || 'Android'} ${snap?.android || ''}`} right={<span className="rv-muted">{snap?.kernel?.split('-')[0]}</span>} />
        <Row title="Root 权限框架" sub={snap?.rootFw || 'KernelSU'} right={<span className="rv-muted">{snap?.rootVer}</span>} />
        <Row title="模块与内核版本" sub={`akashaProxy ${snap?.moduleVersion || ''}`} right={<BadgeTone running={running} />} />
        <Row title="应用分流模式" sub={modeValue === 'blacklist' ? '黑名单：列表内应用绕过代理' : modeValue === 'whitelist' ? '白名单：仅列表内应用走代理' : `模式：${modeValue}`} arrow onClick={() => goTab('tools')} />
      </Group>

      <div className="footer-note">
        {mounted && isDemo ? '预览演示模式 · 正在展示完整交互与模拟数据（真机 WebUI 会自动连接真实内核）' : 'akashaProxy · HyperOS 风格 WebUI'}
      </div>
    </div>
  );
};

const BadgeTone: React.FC<{ running: boolean }> = ({ running }) => (
  <span className={`badge ${running ? 'b-green' : 'b-gray'}`}>{running ? '已连接' : '离线'}</span>
);
