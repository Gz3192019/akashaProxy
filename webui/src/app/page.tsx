'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ControllerProvider, useController } from '../lib/useController';
import { Icon, IconName } from '../components/Icons';
import { NodePicker } from '../components/NodePicker';
import { BottomSheet, Overlays } from '../components/Overlays';
import { Btn } from '../components/ui';
import { AppsPickerSheet } from '../tabs/AppsTab';
import { SubFormSheet } from '../tabs/SubsTab';
import { RestoreSheet } from '../tabs/ToolsTab';
import { OverviewTab } from '../tabs/OverviewTab';
import { ProxiesTab } from '../tabs/ProxiesTab';
import { SubsTab } from '../tabs/SubsTab';
import { AppsTab } from '../tabs/AppsTab';
import { ToolsTab } from '../tabs/ToolsTab';
import type { TabId } from '../lib/types';

const TABS: Array<{ id: TabId; label: string; icon: IconName; title: string }> = [
  { id: 'overview', label: '概览', icon: 'home' as IconName, title: 'akashaProxy' },
  { id: 'proxies', label: '策略', icon: 'layers', title: '策略与节点' },
  { id: 'subs', label: '订阅', icon: 'cloud', title: '订阅管理' },
  { id: 'apps', label: '应用', icon: 'apps', title: '应用分流' },
  { id: 'tools', label: '工具', icon: 'tools', title: '工具箱' },
];
// 确保 home 图标存在：在 Shell 中映射 home -> shield/grid 更好看
const tabIcon = (id: TabId, icon: IconName): IconName => (id === 'overview' ? 'shield' : icon);


const DiagSheet: React.FC<{ title: string; subtitle?: string; detail: string; onClose: () => void }> = ({ title, subtitle, detail, onClose }) => {
  const { pushToast } = useController();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(detail);
      pushToast('诊断日志已复制，可粘贴发给助手排查');
    } catch {
      pushToast('复制受限，请长按文本全选复制');
    }
  };
  return (
    <BottomSheet
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      tall
      footer={
        <div style={{ display: 'flex', gap: 10, width: '100%' }}>
          <div style={{ flex: 1 }}><Btn variant="soft" onClick={() => void copy()}>复制诊断日志</Btn></div>
          <div style={{ flex: 1 }}><Btn variant="primary" onClick={onClose}>关闭</Btn></div>
        </div>
      }
    >
      <pre className="st-raw" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '52vh', overflowY: 'auto', margin: 0 }}>{detail}</pre>
    </BottomSheet>
  );
};

function Shell() {
  const [tab, setTab] = useState<TabId>('overview');
  const [scrolled, setScrolled] = useState(false);
  const scrollMem = useRef<Record<string, number>>({});
  const c = useController();
  const {
    sheet, closeSheet, running, groups, themeMode, setThemeMode, togglePower,
    restartCore, pushToast, modeValue,
  } = c;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onRestartEvent = () => { void restartCore(false); };
    window.addEventListener('aka:restart-core', onRestartEvent);
    return () => window.removeEventListener('aka:restart-core', onRestartEvent);
  }, [restartCore]);

  // 支持浏览器 hash 定位 Tab 方便截图与外部深链
  useEffect(() => {
    const applyHash = () => {
      const h = window.location.hash.replace('#', '') as TabId;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, []);

  const switchTab = (next: TabId) => {
    if (next === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    scrollMem.current[tab] = window.scrollY;
    setTab(next);
    try { window.history.replaceState(null, '', `#${next}`); } catch { /* ignore */ }
    requestAnimationFrame(() => {
      window.scrollTo({ top: next === 'overview' ? 0 : (scrollMem.current[next] || 0), behavior: 'instant' as ScrollBehavior });
    });
  };

  const tabIdx = Math.max(0, TABS.findIndex((t) => t.id === tab));
  const curTab = TABS[tabIdx];
  const globalNow = groups.find((g) => g.name === '全局代理')?.now || '';
  const isDark = themeMode === 'dark' || (themeMode === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="app-shell">
      {/* 平板左侧导航 Rail */}
      <aside className="side-rail">
        <div className="rail-brand">
          <div className="brand-logo"><Icon name="shield" size={24} stroke={2.1} /></div>
          <div>
            <div className="brand-name">akashaProxy</div>
            <div className="brand-sub">HyperOS Panel</div>
          </div>
        </div>
        <nav className="rail-nav">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={`rail-item ${tab === t.id ? 'on' : ''}`} onClick={() => switchTab(t.id)}>
              <Icon name={tabIcon(t.id, t.icon)} size={21} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="rail-bottom">
          <div className="rail-mini-card">
            <div className="rmc-top">
              <span className={`status-dot ${running ? 'on' : ''}`} />
              <span className="rmc-status">{running ? '代理运行中' : '代理已停止'}</span>
            </div>
            <div className="rmc-sub">{running ? globalNow || '规则模式' : '点击启动恢复接管'}</div>
            <button type="button" className={`rmc-power ${running ? 'on' : ''}`} onClick={() => void togglePower()}>
              <Icon name={running ? 'stop' : 'play'} size={14} />
              <span>{running ? '停止代理' : '启动代理'}</span>
            </button>
          </div>
          <button type="button" className="rail-theme-btn" onClick={() => setThemeMode(isDark ? 'light' : 'dark')}>
            <Icon name={isDark ? 'sun' : 'moon'} size={18} />
            <span>{isDark ? '切换浅色外观' : '切换深色外观'}</span>
          </button>
        </div>
      </aside>

      {/* 顶栏 */}
      <header className={`top-bar ${scrolled ? 'scrolled' : ''}`}>
        <div className="tb-inner">
          <div className="tb-left">
            <div className="tb-title">{tab === 'overview' ? 'akashaProxy' : curTab.title}</div>
            <div className="tb-sub">
              {tab === 'overview'
                ? `${running ? '运行中' : '已停止'}${running && modeValue ? ` · ${modeValue === 'blacklist' ? '黑名单模式' : modeValue === 'whitelist' ? '白名单模式' : modeValue}` : ''}`
                : curTab.id === 'proxies' ? `${groups.length} 个策略组 · 点击查看实时延迟与切换`
                : curTab.id === 'subs' ? '机场套餐用量 · 节点池管理'
                : curTab.id === 'apps' ? '按应用包名精细控制代理流量'
                : '自检 · 日志 · 内核 · 备份与外观'}
            </div>
          </div>
          <div className="tb-right">
            <button type="button" className="tb-icon-btn mobile-only" onClick={() => setThemeMode(isDark ? 'light' : 'dark')} aria-label="切换深浅色">
              <Icon name={isDark ? 'sun' : 'moon'} size={20} />
            </button>
            <button type="button" className="tb-icon-btn" onClick={() => { void c.openPanel('zashboard'); pushToast('正在打开 zashboard 网页面板'); }} aria-label="网页面板">
              <Icon name="panel" size={20} />
            </button>
          </div>
        </div>
      </header>

      {/* 内容区 */}
      <main className="main-area">
        <div className="content-wrap" key={tab}>
          <div className="page-enter">
            {tab === 'overview' && <OverviewTab goTab={(t) => switchTab(t)} />}
            {tab === 'proxies' && <ProxiesTab />}
            {tab === 'subs' && <SubsTab />}
            {tab === 'apps' && <AppsTab />}
            {tab === 'tools' && <ToolsTab />}
          </div>
        </div>
      </main>

      {/* 手机悬浮毛玻璃 Dock */}
      <div className="dock-wrap">
        <div className="dock">
          <div className="dock-thumb" style={{ width: `calc((100% - 10px) / ${TABS.length})`, transform: `translateX(${tabIdx * 100}%)` }} />
          {TABS.map((t) => (
            <button key={t.id} type="button" className={`dock-item ${tab === t.id ? 'on' : ''}`} onClick={() => switchTab(t.id)}>
              <Icon name={tabIcon(t.id, t.icon)} size={22} stroke={tab === t.id ? 2.15 : 1.85} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 弹窗统一挂载 */}
      {sheet?.kind === 'group' && <NodePicker groupName={sheet.groupName} onClose={closeSheet} />}
      {sheet?.kind === 'addSub' && <SubFormSheet onClose={closeSheet} />}
      {sheet?.kind === 'editSub' && <SubFormSheet edit={sheet.sub} onClose={closeSheet} />}
      {sheet?.kind === 'addApps' && <AppsPickerSheet candidates={sheet.candidates} onClose={closeSheet} />}
      {sheet?.kind === 'restore' && <RestoreSheet onClose={closeSheet} />}
      {sheet?.kind === 'diag' && <DiagSheet title={sheet.title} subtitle={sheet.subtitle} detail={sheet.detail} onClose={closeSheet} />}

      <Overlays />
    </div>
  );
}

export default function Page() {
  return (
    <ControllerProvider>
      <Shell />
    </ControllerProvider>
  );
}
