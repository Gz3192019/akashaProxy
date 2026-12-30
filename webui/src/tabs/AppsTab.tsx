'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useController, loadAppCandidates } from '../lib/useController';
import { parsePackagesText } from '../lib/bridge';
import { labelForPackage, tileChar, tilePalette } from '../lib/appMeta';
import { Icon } from '../components/Icons';
import { BottomSheet } from '../components/Overlays';
import { Btn, Segmented, Switch } from '../components/ui';
import type { AppItem } from '../lib/types';

export const AppsTab: React.FC = () => {
  const { modeValue, changeAppMode, packagesText, savePackages, openSheet, pushToast, pendingReboot, restartCore, busyKeys, isDemo } = useController();
  const selected = useMemo(() => parsePackagesText(packagesText), [packagesText]);
  const [cands, setCands] = useState<AppItem[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);

  useEffect(() => {
    if (!isDemo) {
      // 真机后台预加载中文应用名映射，让首页已勾选磁贴直接显示中文应用名（不阻塞渲染）
      let alive = true;
      loadAppCandidates(new Set()).then((list) => { if (alive && list.length) setCands(list); }).catch(() => { /* 回退推导名 */ });
      return () => { alive = false; };
    }
  }, [isDemo]);

  useEffect(() => {
    if (isDemo) {
      const demoItems = candidatesFallback();
      setCands(demoItems.map((it) => ({ ...it, checked: selected.includes(it.pkg) })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, packagesText]);

  const ensureCands = async (): Promise<AppItem[]> => {
    if (!isDemo) {
      const base = cands.length ? cands : await loadAppCandidates(new Set(selected));
      const baseList = cands.length ? cands : base;
      if (!cands.length) setCands(baseList);
      const list = baseList.map((it) => ({ ...it, checked: selected.includes(it.pkg) }));
      return list;
    }
    return candidatesFallback().map((it) => ({ ...it, checked: selected.includes(it.pkg) }));
  };

  const labelOf = (pkg: string): string => {
    const hit = cands.find((c) => c.pkg === pkg);
    return labelForPackage(pkg, hit?.label);
  };

  const removeOne = (pkg: string) => {
    const next = selected.filter((x) => x !== pkg);
    void savePackages(next);
    pushToast(`已移除「${labelOf(pkg)}」`, '撤销', () => {
      void savePackages([...next, pkg]);
    });
  };

  const isBlack = modeValue !== 'whitelist';
  const openAdd = async () => {
    setLoadingApps(true);
    const list = await ensureCands();
    setLoadingApps(false);
    openSheet({ kind: 'addApps', candidates: list });
  };

  return (
    <div className="tab-stack">
      <div className="group">
        <div className="g-title"><span>应用接管方式</span></div>
        <div className="card pad-14">
          <Segmented
            value={isBlack ? 'blacklist' : 'whitelist'}
            onChange={(v) => void changeAppMode(v)}
            options={[
              { value: 'blacklist', label: '黑名单 · 名单内直连' },
              { value: 'whitelist', label: '白名单 · 仅名单内代理' },
            ]}
          />
        </div>
        <div className="g-footer">
          {isBlack
            ? '黑名单模式：下方列出的应用绕过 TUN / 代理直连（例如微信、抖音与游戏），其余应用正常按规则分流。'
            : '白名单模式：只有下方列出的应用走代理（例如 Google Play 服务与商店），其余应用直连。'}
          修改列表后需重启内核使 iptables 与 TUN 配置同步生效。
        </div>
      </div>

      {pendingReboot && (
        <div className="pending-banner">
          <Icon name="alert" size={17} />
          <span className="pb-text">应用列表已更新，重启内核后生效</span>
          <button type="button" className="pb-btn" onClick={() => { if (!busyKeys.has('restart')) void restartCore(); }}>立即重启</button>
        </div>
      )}

      <div className="group">
        <div className="g-title">
          <span>{isBlack ? '直连绕过的应用' : '走代理的应用'}（{selected.length}）</span>
          <span className="g-title-right">
            <button type="button" className="text-link" onClick={() => void openAdd()} disabled={loadingApps}>
              {loadingApps ? '读取应用…' : '+ 添加应用'}
            </button>
          </span>
        </div>
        <div className="card">
          {selected.length === 0 && <div className="empty-tip">暂无已配置的应用，点右上角「+ 添加应用」选择</div>}
          {selected.map((pkg) => {
            const label = labelOf(pkg);
            const pal = tilePalette(pkg, typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark');
            return (
              <div key={pkg} className="row app-sel-row">
                <div className="app-tile" style={{ background: pal.bg, color: pal.fg }}>{tileChar(label, pkg)}</div>
                <div className="row-main">
                  <div className="row-title">{label}</div>
                  <div className="row-sub mono-sub">{pkg}</div>
                </div>
                <button type="button" className="remove-app-btn" onClick={() => removeOne(pkg)} aria-label={`移除 ${label}`}>
                  <Icon name="close" size={15} />
                </button>
              </div>
            );
          })}
        </div>
        <div className="g-footer">点击右上角 × 直接移除，5 秒内可在底部提示条中点击「撤销」恢复。</div>
      </div>

      <button type="button" className="add-sub-card" onClick={() => void openAdd()}>
        <div className="asc-plus"><Icon name="apps" size={19} /></div>
        <div>
          <div className="asc-title">浏览全部应用并选择</div>
          <div className="asc-sub">支持中文名搜索、按用户/系统应用筛选与多选批量添加</div>
        </div>
      </button>
    </div>
  );
};

function candidatesFallback(): AppItem[] {
  const raw: Array<[string, string, boolean]> = [
    ['com.tencent.mm', '微信', false], ['com.ss.android.ugc.aweme', '抖音', false],
    ['com.tencent.tmgp.cf', '穿越火线', false], ['com.tencent.tmgp.pubgmhd', '和平精英', false],
    ['com.bilibili.nslg', '三国：谋定天下', false], ['com.ss.android.ugc.aweme.lite', '抖音极速版', false],
    ['com.android.vending', 'Google Play 商店', true], ['com.google.android.gms', 'Google Play 服务', true],
    ['com.google.android.gm', 'Gmail', false], ['org.telegram.messenger', 'Telegram', false],
    ['com.re.music', 'Remusic', false], ['tv.danmaku.bili', '哔哩哔哩', false],
  ];
  return raw.map(([pkg, label, isSystem]) => ({ pkg, label, isSystem, checked: false }));
}

export const AppsPickerSheet: React.FC<{ candidates: AppItem[]; onClose: () => void }> = ({ candidates, onClose }) => {
  const { packagesText, savePackages, pushToast } = useController();
  const initialSel = useMemo(() => new Set(parsePackagesText(packagesText)), [packagesText]);
  const [sel, setSel] = useState<Set<string>>(new Set(initialSel));
  const [kw, setKw] = useState('');
  const [scope, setScope] = useState<'all' | 'user' | 'system'>('all');
  const [saving, setSaving] = useState(false);

  const list = useMemo(() => {
    return candidates.filter((c) => {
      if (scope === 'user' && c.isSystem) return false;
      if (scope === 'system' && !c.isSystem) return false;
      if (kw.trim()) {
        const k = kw.trim().toLowerCase();
        return c.label.toLowerCase().includes(k) || c.pkg.toLowerCase().includes(k);
      }
      return true;
    }).sort((a, b) => {
      const ca = sel.has(a.pkg) ? 0 : 1;
      const cb = sel.has(b.pkg) ? 0 : 1;
      if (ca !== cb) return ca - cb;
      return a.isSystem === b.isSystem ? a.label.localeCompare(b.label, 'zh-CN') : a.isSystem ? 1 : -1;
    });
  }, [candidates, kw, scope, sel]);

  const toggle = (pkg: string) => {
    setSel((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      return next;
    });
  };

  const commit = async () => {
    setSaving(true);
    await savePackages([...sel]);
    setSaving(false);
    pushToast('应用列表已写入', '立即重启生效', () => {
      void useRestartHelper();
    });
    onClose();
  };

  return (
    <BottomSheet
      title="选择分流应用"
      subtitle="已选中的应用排在前方；支持搜索中文名称或包名"
      onClose={onClose}
      tall
      footer={
        <button type="button" className="sheet-full-btn" disabled={saving} onClick={() => void commit()}>
          {saving ? '正在写入…' : `完成（已选 ${sel.size} 项）`}
        </button>
      }
    >
      <div className="apps-filter-bar">
        <div className="search-box">
          <Icon name="search" size={16} />
          <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="搜索微信、抖音或包名…" />
          {kw && <Icon name="close" size={14} onClick={() => setKw('')} />}
        </div>
        <Segmented
          size="sm"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: '全部' },
            { value: 'user', label: '用户' },
            { value: 'system', label: '系统' },
          ]}
        />
      </div>
      <div className="apps-cand-list">
        {list.slice(0, 200).map((c) => {
          const on = sel.has(c.pkg);
          const pal = tilePalette(c.pkg, typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark');
          return (
            <button type="button" key={c.pkg} className="cand-row" onClick={() => toggle(c.pkg)}>
              <div className="app-tile sm" style={{ background: pal.bg, color: pal.fg }}>{tileChar(c.label, c.pkg)}</div>
              <div className="row-main">
                <div className="cand-name">{c.label}{c.isSystem && <span className="sys-mini">系统</span>}</div>
                <div className="cand-pkg">{c.pkg}</div>
              </div>
              <span className={`app-check ${on ? 'on' : ''}`}>{on && <Icon name="check" size={13} stroke={3} />}</span>
            </button>
          );
        })}
        {list.length > 200 && <div className="empty-tip">结果较多，仅显示前 200 个，可输入关键字精确查找</div>}
      </div>
    </BottomSheet>
  );
};

async function useRestartHelper() {
  // 底部 toast 按钮中的异步触发：通过全局自定义事件交给主壳调用 restartCore
  window.dispatchEvent(new CustomEvent('aka:restart-core'));
}
