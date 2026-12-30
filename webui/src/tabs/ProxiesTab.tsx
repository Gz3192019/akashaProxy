'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useController } from '../lib/useController';
import { Icon } from '../components/Icons';
import { DelayDot, Segmented, Spinner } from '../components/ui';
import type { CoreMode } from '../lib/types';

const TYPE_BADGE: Record<string, { text: string; cls: string }> = {
  URLTest: { text: '自动测速', cls: 't-blue' },
  Selector: { text: '手动选择', cls: 't-gray' },
  Fallback: { text: '故障转移', cls: 't-orange' },
  LoadBalance: { text: '负载均衡', cls: 't-purple' },
};

export const ProxiesTab: React.FC = () => {
  const { groups, delays, coreMode, changeCoreMode, openSheet, testGroup, busyKeys, refreshProxies, isDemo } = useController();
  useEffect(() => { if (!isDemo) void refreshProxies(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isDemo]);
  const [kw, setKw] = useState('');
  const [filter, setFilter] = useState<'all' | 'auto' | 'hot'>('all');

  const list = useMemo(() => {
    let l = groups;
    if (filter === 'auto') l = l.filter((g) => g.type === 'URLTest' || g.type === 'Fallback');
    if (filter === 'hot') {
      const hot = ['全局代理', '香港', '香港自动', '日本', '日本自动', '新加坡', '美国', '台湾', '谷歌服务', 'AI 服务', 'GitHub 加速', '国际媒体'];
      l = l.filter((g) => hot.includes(g.name));
    }
    if (kw.trim()) {
      const k = kw.trim().toLowerCase();
      l = l.filter((g) => g.name.toLowerCase().includes(k) || g.now.toLowerCase().includes(k));
    }
    return l;
  }, [groups, filter, kw]);

  return (
    <div className="tab-stack">
      <div className="pad-card-soft">
        <Segmented<CoreMode>
          size="sm"
          value={coreMode}
          onChange={(m) => void changeCoreMode(m)}
          options={[
            { value: 'rule', label: '规则' },
            { value: 'global', label: '全局' },
            { value: 'direct', label: '直连' },
          ]}
        />
      </div>

      <div className="search-box big">
        <Icon name="search" size={17} />
        <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="搜索策略组或当前节点…" />
        {kw && <button type="button" className="clear-x" onClick={() => setKw('')}><Icon name="close" size={14} /></button>}
      </div>

      <div className="filter-pills">
        {([
          ['all', `全部 ${groups.length}`],
          ['hot', '常用地区'],
          ['auto', '自动测速'],
        ] as const).map(([v, label]) => (
          <button key={v} type="button" className={`fp ${filter === v ? 'on' : ''}`} onClick={() => setFilter(v)}>{label}</button>
        ))}
      </div>

      <div className="group">
        <div className="g-title">
          <span>{filter === 'auto' ? '自动测速与故障转移组' : '策略组列表'}</span>
          <span className="g-title-right">
            <button type="button" className="text-link" onClick={() => void refreshProxies()} disabled={busyKeys.has('refreshProxies')}>
              {busyKeys.has('refreshProxies') ? '刷新中…' : '刷新列表'}
            </button>
          </span>
        </div>
        <div className="card">
          {list.map((g) => {
            const tb = TYPE_BADGE[g.type] || { text: g.type, cls: 't-gray' };
            const isTesting = busyKeys.has(`delay:${g.name}`);
            return (
              <div key={g.name} className="group-row" onClick={() => openSheet({ kind: 'group', groupName: g.name })}>
                <div className="gr-main">
                  <div className="gr-top">
                    <span className="gr-name">{g.name}</span>
                    <span className={`mini-tag ${tb.cls}`}>{tb.text}</span>
                  </div>
                  <div className="gr-now" title={g.now}>
                    <span className="gr-now-label">当前</span>
                    <span className="gr-now-val">{g.now}</span>
                  </div>
                </div>
                <div className="gr-right">
                  <DelayDot delay={delays.get(g.name) ?? null} />
                  <button
                    type="button"
                    className={`mini-icon-btn ${isTesting ? 'busy' : ''}`}
                    aria-label="测速"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isTesting) void testGroup(g.name);
                    }}
                  >
                    {isTesting ? <Spinner size={15} /> : <Icon name="zap" size={15} />}
                  </button>
                </div>
              </div>
            );
          })}
          {!list.length && <div className="empty-tip">没有匹配的策略组</div>}
        </div>
        <div className="g-footer">
          「自动测速」组由内核按延迟自动选择（容差 20ms，每 2 分钟测速）；想让全局走香港自动，请进入「全局代理」选择「香港自动」，不要滑到底部挑具体节点。
        </div>
      </div>
    </div>
  );
};
