'use client';
import React, { useState } from 'react';
import { useController } from '../lib/useController';
import { fmtBytes, fmtExpire } from '../lib/format';
import type { SubscriptionInfo } from '../lib/types';
import { Icon } from '../components/Icons';
import { BottomSheet } from '../components/Overlays';
import { Btn, Group, Row, Switch } from '../components/ui';

const SUB_THEMES = [
  { bg: '#EAF2FF', fg: '#2F80ED', grad: 'linear-gradient(90deg, #3B8CFF, #6BB2FF)' },
  { bg: '#E8F9F0', fg: '#19A566', grad: 'linear-gradient(90deg, #21B573, #5CD39D)' },
  { bg: '#FFF2E3', fg: '#E88B19', grad: 'linear-gradient(90deg, #F39A2B, #FBBF63)' },
  { bg: '#F2EBFF', fg: '#7A52EA', grad: 'linear-gradient(90deg, #8358F5, #B18CFF)' },
  { bg: '#FFECEE', fg: '#E34C5B', grad: 'linear-gradient(90deg, #EB5766, #FF8A96)' },
  { bg: '#E3F7FA', fg: '#1497A8', grad: 'linear-gradient(90deg, #1BA8BA, #5ED2DF)' },
  { bg: '#FCEAF5', fg: '#D44997', grad: 'linear-gradient(90deg, #D957A5, #EF94CC)' },
];

export const SubsTab: React.FC = () => {
  const {
    subs, queryUsage, usageBusyAll, usageBusyName, updateSubNodes, busyKeys,
    openSheet, askConfirm, removeSub, snap, setClashVar,
  } = c0();
  const autoSub = (snap?.configValues.auto_updateSubcript ?? 'false') === 'true';

  return (
    <div className="tab-stack">
      <Group
        title="订阅总览"
        footer="用量查询优先直连拉取响应头，失败后自动改走代理端口兜底；强制拉取节点通过内核 provider 接口立即重新下载订阅。"
        right={
          <button type="button" className="text-link" disabled={usageBusyAll} onClick={() => void queryUsage()}>
            {usageBusyAll ? '查询中…' : '刷新全部用量'}
          </button>
        }
      >
        <Row
          icon="clock" iconColor="blue" title="定时自动更新订阅"
          sub="内置 crond 每天 08:00 自动拉取"
          right={<Switch label="自动更新订阅" checked={autoSub} onChange={(v) => void setClashVar('auto_updateSubcript', String(v), true)} />}
        />
      </Group>

      <div className="sub-grid">
        {subs.map((s, idx) => {
          const theme = SUB_THEMES[idx % SUB_THEMES.length];
          const used = s.upload + s.download;
          const pct = s.total > 0 ? Math.min(100, (used / s.total) * 100) : 0;
          const remain = s.total > 0 ? Math.max(0, 100 - pct).toFixed(1) : null;
          const singleBusy = usageBusyName === s.name || (usageBusyAll && usageBusyName === null);
          const nodeBusy = busyKeys.has(`subNode:${s.name}`);
          return (
            <div key={s.name} className="sub-card">
              <div className="sub-card-top">
                <div className="sub-logo" style={{ background: theme.bg, color: theme.fg }}>
                  {s.name.replace(/[[\]]/g, '').slice(0, 2)}
                </div>
                <div className="sub-head-text">
                  <div className="sub-card-name">{s.name}</div>
                  <div className="sub-card-exp">
                    {s.expire ? fmtExpire(s.expire) : '点击「用量」查询套餐到期时间'}
                  </div>
                </div>
                <div className="sub-top-btns">
                  <button type="button" className="mini-icon-btn" title="编辑订阅链接" onClick={() => openSheet({ kind: 'editSub', sub: s })}>
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    type="button" className="mini-icon-btn danger-ic" title="删除订阅"
                    onClick={() =>
                      askConfirm({
                        title: `删除订阅「${s.name}」？`,
                        message: '将从 config.yaml 的 proxy-providers 中移除该机场配置并热重载，引用它的分组如果依赖节点池需留意。',
                        confirmText: '删除',
                        danger: true,
                        onConfirm: () => { void removeSub(s.name); },
                      })
                    }
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>

              <div className="sub-traffic-box">
                <div className="sub-nums">
                  <span className="sn-used">{s.total > 0 ? `${fmtBytes(used)}` : '尚未查询流量'}</span>
                  {s.total > 0 && <span className="sn-total"> / {fmtBytes(s.total)}</span>}
                  {remain !== null && <span className="sn-pct">剩余 {remain}%</span>}
                </div>
                <div className="progress">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${s.total > 0 ? Math.max(2, pct) : 0}%`,
                      background: pct > 90 ? 'linear-gradient(90deg, #E34C5B, #F07B7B)' : pct > 78 ? 'linear-gradient(90deg, #EB8A1A, #F5B84D)' : theme.grad,
                    }}
                  />
                </div>
              </div>

              <div className="sub-bottom-bar">
                <button type="button" className="sub-act-pill" disabled={singleBusy} onClick={() => void queryUsage(s.name)}>
                  <Icon name="refresh" size={13} />
                  <span>{usageBusyName === s.name ? '查询中' : '用量'}</span>
                </button>
                <button type="button" className="sub-act-pill primary-soft" disabled={nodeBusy} onClick={() => void updateSubNodes(s.name)}>
                  <Icon name="download" size={13} />
                  <span>{nodeBusy ? '拉取中…' : '更新节点'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <button type="button" className="add-sub-card" onClick={() => openSheet({ kind: 'addSub' })}>
        <div className="asc-plus"><Icon name="plus" size={20} /></div>
        <div>
          <div className="asc-title">新增订阅</div>
          <div className="asc-sub">添加到 proxy-providers，保留原有 YAML 注释与锚点结构</div>
        </div>
      </button>
    </div>
  );
};

function c0() {
  // 避免多行解构嵌套导致 ESLint 报未用变量的小包装
  return useController();
}

export const SubFormSheet: React.FC<{ edit?: SubscriptionInfo; onClose: () => void }> = ({ edit, onClose }) => {
  const { saveSubUrl, createSub } = useController();
  const [name, setName] = useState(edit?.name || '');
  const [url, setUrl] = useState(edit?.url || '');
  const [tag, setTag] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr('');
    if (!isValidHttp(url)) { setErr('请输入以 http:// 或 https:// 开头的有效订阅链接'); return; }
    if (!name.trim()) { setErr('请填写订阅名称'); return; }
    if (!edit && /[:#\n\r]/.test(name.trim())) { setErr('名称不能包含冒号、# 或换行'); return; }
    setBusy(true);
    const ok = edit
      ? await saveSubUrl(edit.name, url.trim())
      : await createSub(name.trim(), url.trim(), tag.trim() || name.trim().slice(0, 2));
    setBusy(false);
    if (ok) onClose();
    else setErr('保存失败，请检查链接格式或查看上方提示');
  };

  return (
    <BottomSheet
      title={edit ? `编辑「${edit.name}」` : '新增订阅'}
      subtitle="修改订阅地址只替换顶层 url 字段，不会误改 health-check 测速链接"
      onClose={onClose}
      footer={
        <div className="sheet-footer-btns">
          <Btn variant="soft" size="lg" onClick={onClose}>取消</Btn>
          <Btn variant="primary" size="lg" loading={busy} onClick={() => void submit()}>{edit ? '保存并热重载' : '添加订阅'}</Btn>
        </div>
      }
    >
      <div className="form-group">
        <label className="form-label">订阅名称</label>
        <input className="form-input" value={name} disabled={!!edit} onChange={(e) => setName(e.target.value)} placeholder="例如：机场A" />
        {edit && <div className="form-hint">名称作为 YAML 键名不可直接改，避免破坏分组引用；如需改名请新增后删除旧项。</div>}
      </div>
      <div className="form-group">
        <label className="form-label">订阅链接</label>
        <input className="form-input mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/api/v1/subscribe?token=…" autoCapitalize="off" autoCorrect="off" />
      </div>
      {!edit && (
        <div className="form-group">
          <label className="form-label">节点前缀标签（可选）</label>
          <input className="form-input" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="默认取名称前两字，例如：速" maxLength={4} />
          <div className="form-hint">将写入 override.additional-prefix，方便在节点列表里一眼认出机场来源。</div>
        </div>
      )}
      {err && <div className="form-error">{err}</div>}
      <div className="form-tip-card">
        <Icon name="info" size={16} />
        <span>保存时会先用 mihomo -t 对覆写后的完整配置做预检，通过后才原子替换并热重载；若预检失败会自动保留原配置。</span>
      </div>
    </BottomSheet>
  );
};

function isValidHttp(u: string): boolean {
  try {
    const x = new URL(u.trim());
    return x.protocol === 'http:' || x.protocol === 'https:';
  } catch {
    return false;
  }
}
