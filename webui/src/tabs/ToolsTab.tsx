'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useController } from '../lib/useController';
import { Icon } from '../components/Icons';
import { BottomSheet } from '../components/Overlays';
import { Btn, Group, Row, Segmented } from '../components/ui';
import type { ThemeMode } from '../lib/types';

export const ToolsTab: React.FC = () => {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const {
    selftest, runSelftest, busyKeys, logText, loadLogs, openPanel, snap,
    doBackup, loadBackups, backups, openSheet, restoreBackup, clearTempCache, resetKernelCache,
    rollbackKernel, themeMode, setThemeMode, accent, setAccent, pushToast, isDemo, askConfirm,
  } = useController();

  const [showRaw, setShowRaw] = useState(false);
  const [logKw, setLogKw] = useState('');
  const [logOnlyErr, setLogOnlyErr] = useState(false);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    return logText
      .split('\n')
      .filter((l) => {
        if (!l.trim()) return false;
        if (logOnlyErr && !/err|warn|fail|error/i.test(l)) return false;
        if (logKw.trim() && !l.toLowerCase().includes(logKw.trim().toLowerCase())) return false;
        return true;
      });
  }, [logText, logKw, logOnlyErr]);

  const copyText = (t: string, label: string) => {
    try {
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(() => pushToast(`已复制${label}`));
      else pushToast('当前 WebView 不支持剪贴板接口');
    } catch {
      pushToast('复制失败');
    }
  };

  return (
    <div className="tab-stack">
      {/* 自检大卡 */}
      <div className="selftest-card">
        <div className="st-head">
          <div className="st-icon"><Icon name="shield" size={24} /></div>
          <div className="st-title-wrap">
            <div className="st-title">一键运行自检</div>
            <div className="st-sub">文件一致性 · 配置语法 · 端口与接管规则 · 出口连通</div>
          </div>
          <Btn variant="primary" size="sm" loading={busyKeys.has('selftest')} onClick={() => void runSelftest()}>
            {selftest ? '重新自检' : '开始自检'}
          </Btn>
        </div>

        {selftest && (
          <div className="st-result">
            <div className="st-pills">
              <span className="st-pill ok"><Icon name="check" size={13} stroke={2.6} />通过 {selftest.pass}</span>
              <span className="st-pill warn">警告 {selftest.warn}</span>
              <span className={`st-pill ${selftest.fail ? 'bad' : 'muted'}`}>失败 {selftest.fail}</span>
            </div>
            <div className="st-list">
              {selftest.items.filter((i) => i.kind !== 'pass').length === 0 && (
                <div className="st-all-ok"><Icon name="check" size={16} />全部检查通过，没有发现失败或警告项</div>
              )}
              {selftest.items.filter((i) => i.kind !== 'pass').map((it, i) => (
                <div key={i} className={`st-line ${it.kind}`}>
                  <span className={`st-dot ${it.kind}`} />
                  <span>{it.text}</span>
                </div>
              ))}
            </div>
            <button type="button" className="st-raw-toggle" onClick={() => setShowRaw((s) => !s)}>
              {showRaw ? '收起完整自检输出' : '展开查看全部通过项与原始输出'}
              <Icon name="chevronD" size={14} />
            </button>
            {showRaw && <pre className="st-raw">{selftest.raw}</pre>}
          </div>
        )}
      </div>

      <Group title="内核与面板">
        <Row
          icon="cpu" iconColor="blue" title="内核版本"
          sub="Mihomo Meta · arm64"
          right={<span className="kv-val">{snap?.mihomoVersion || '读取中…'}</span>}
        />
        <div className="inner-btn-pair">
          <Btn variant="soft" loading={busyKeys.has('rollback')} onClick={() => void rollbackKernel()}>回滚上一版内核</Btn>
          <Btn variant="soft" onClick={() => pushToast('当前内核已是最新稳定版（演示）')}>检查内核更新</Btn>
        </div>
        <Row icon="panel" iconColor="purple" title="zashboard 控制面板" sub="查看连接详情、规则命中与完整策略树" arrow onClick={() => openPanel('zashboard')} />
        <Row
          icon="link" iconColor="teal" title="复制控制面板地址"
          right={<span className="kv-val">127.0.0.1:{snap?.panelPort || 9090}</span>}
          onClick={() => copyText(`http://127.0.0.1:${snap?.panelPort || 9090}/ui/`, '面板地址')}
        />
      </Group>

      <Group
        title="运行日志"
        right={<button type="button" className="text-link" onClick={() => void loadLogs()}>刷新</button>}
        footer="新版脚本在停止代理后不再清空 run.logs，并限制日志体积在 2MB 以内自动滚动截断。"
      >
        <div className="term-card">
          <div className="term-toolbar">
            <input className="term-search" value={logKw} onChange={(e) => setLogKw(e.target.value)} placeholder="过滤日志关键字…" />
            <button type="button" className={`term-chip ${logOnlyErr ? 'on' : ''}`} onClick={() => setLogOnlyErr((v) => !v)}>只看告警/错误</button>
            <button type="button" className="term-chip" onClick={() => copyText(logText, '日志')}>复制</button>
          </div>
          <div className="term-scroll">
            {filteredLogs.length === 0 && <div className="term-empty">没有匹配的日志内容</div>}
            {filteredLogs.map((line, i) => {
              const cls = /err|fail|错误|失败/i.test(line) ? 'l-err' : /warn/i.test(line) ? 'l-warn' : 'l-info';
              return <div key={i} className={`term-line ${cls}`}>{line}</div>;
            })}
          </div>
        </div>
      </Group>

      <Group title="备份与恢复" footer="备份打包 config.yaml、clash.config、packages.list 与 rule.yaml 到内部存储 Download 目录。">
        <Row icon="download" iconColor="blue" title="立即备份当前配置" arrow onClick={() => void doBackup()} />
        <Row
          icon="restore" iconColor="green" title="从备份恢复"
          sub="恢复前自动另存当前配置，选择指定时间点的备份"
          arrow
          onClick={() => {
            void loadBackups();
            openSheet({ kind: 'restore' });
          }}
        />
      </Group>

      <Group title="缓存与存储" footer="「清理临时缓存」只删除临时 IP 与 Google 列表文件；如需清除已记忆的节点选择（store-selected），请使用第二项。">
        <Row icon="trash" iconColor="gray" title="清理临时缓存文件" arrow onClick={() => void clearTempCache()} />
        <Row
          icon="refresh" iconColor="red" title="重置节点选择缓存" sub="删除 cache.db，清空已记忆节点与 fake-ip 记录" danger arrow
          onClick={() =>
            askConfirm({ title: '重置节点选择缓存？', message: '将删除 cache.db 中记忆的节点选择与 fake-ip 映射，重启内核后所有分组恢复配置默认项。', confirmText: '确认重置', danger: true, onConfirm: () => void resetKernelCache() })
          }
        />
      </Group>

      <Group title="外观与主题" footer="支持浅色、深色与跟随系统；主题色会同步应用到开关、按钮、高亮与状态主卡渐变。">
        <div className="pad-14 pb-6">
          <Segmented<ThemeMode>
            value={themeMode}
            onChange={setThemeMode}
            options={[
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
              { value: 'system', label: '跟随系统' },
            ]}
          />
        </div>
        <Row
          icon="palette" iconColor="purple" title="主题强调色"
          right={
            <div className="accent-dots">
              {(['blue', 'green', 'orange', 'purple'] as const).map((k) => (
                <button
                  key={k} type="button" aria-label={k}
                  className={`accent-dot ac-${k} ${accent === k ? 'on' : ''}`}
                  onClick={() => setAccent(k)}
                >
                  {accent === k && <Icon name="check" size={13} stroke={3} />}
                </button>
              ))}
            </div>
          }
        />
      </Group>
      {mounted && !isDemo && <div className="footer-note">长按模块图标可在 KernelSU 管理器中重新进入 WebUI</div>}
    </div>
  );
};

export const RestoreSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { backups, loadBackups, restoreBackup, askConfirm } = useController();
  useEffect(() => { void loadBackups(); }, [loadBackups]);
  return (
    <BottomSheet title="选择要恢复的备份" subtitle="恢复操作会先备份当前 config.yaml，然后自动重启内核" onClose={onClose}>
      <div className="backup-list">
        {!backups.length && <div className="empty-tip">Download 目录下还没有 akasha-backup 备份文件</div>}
        {backups.map((b) => (
          <div key={b.path} className="backup-row">
            <div className="bk-icon"><Icon name="file" size={20} /></div>
            <div className="row-main">
              <div className="cand-name">{b.name}</div>
              <div className="cand-pkg">{b.mtimeText} · {b.sizeText}</div>
            </div>
            <Btn variant="soft" size="sm" onClick={() => {
              onClose();
              setTimeout(() => askConfirm({
                title: `恢复备份 ${b.name}？`,
                message: '将用该备份覆盖 config.yaml、clash.config 与 packages.list（当前配置会先另存为 config.yaml.before_restore），随后自动重启内核生效。',
                confirmText: '确认恢复',
                onConfirm: () => { void restoreBackup(b.path); },
              }), 260);
            }}>恢复</Btn>
          </div>
        ))}
      </div>
    </BottomSheet>
  );
};
