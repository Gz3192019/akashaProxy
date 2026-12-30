'use client';
import React, { useMemo, useState } from 'react';
import { useController } from '../lib/useController';
import { delayText } from '../lib/format';
import { Icon } from './Icons';
import { BottomSheet } from './Overlays';
import { Spinner } from './ui';

function typeLabel(t: string): string {
  switch (t) {
    case 'URLTest': return '自动测速';
    case 'Selector': return '手动选择';
    case 'Fallback': return '故障转移';
    case 'LoadBalance': return '负载均衡';
    default: return t || '策略组';
  }
}

export const NodePicker: React.FC<{ groupName: string; onClose: () => void }> = ({ groupName, onClose }) => {
  const { groups, delays, delays: dm, selectNode, testGroup, busyKeys, pushToast } = useController();
  void delays;
  const group = groups.find((g) => g.name === groupName);
  const [kw, setKw] = useState('');
  const [sortByDelay, setSortByDelay] = useState(true);
  const [testing, setTesting] = useState(false);
  const isTesting = testing || busyKeys.has(`delay:${groupName}`);

  const options = useMemo(() => {
    if (!group) return [];
    const getD = (n: string) => {
      if (n === 'DIRECT' || n === '直接连接') return 2;
      // 子策略组延迟：优先取成员 history，若子组本身在延迟 map 则用 map
      return dm.get(n) ?? null;
    };
    let list = group.all.map((name, idx) => ({ name, d: getD(name), origIdx: idx }));
    if (kw.trim()) list = list.filter((x) => x.name.toLowerCase().includes(kw.trim().toLowerCase()));
    if (sortByDelay) {
      list.sort((a, b) => {
        if (a.d === null) return 1;
        if (b.d === null) return -1;
        return a.d - b.d || a.origIdx - b.origIdx;
      });
    }
    return list;
  }, [group, dm, kw, sortByDelay]);

  if (!group) return null;
  const isAuto = group.type === 'URLTest';
  const groupDelay = dm.get(group.name) ?? null;

  const handleTest = async () => {
    setTesting(true);
    await testGroup(groupName);
    setTesting(false);
  };

  return (
    <BottomSheet
      title={groupName}
      subtitle={`${typeLabel(group.type)} · 共 ${group.all.length} 个可选项`}
      onClose={onClose}
      tall
    >
      <div className={`node-banner ${isAuto ? 'auto' : ''}`}>
        <div className="nb-icon">
          <Icon name={isAuto ? 'sparkle' : group.type === 'Fallback' ? 'shield' : 'list'} size={20} />
        </div>
        <div className="nb-text">
          <div className="nb-title">
            {isAuto ? '自动测速组 · 内核按时延自动选节点' : group.type === 'Fallback' ? '故障转移组 · 优先用排前面的可用节点' : '手动选择组 · 点击即锁定指定项'}
          </div>
          <div className="nb-sub">
            {isAuto
              ? '此组无需手动挑选地区节点，内核每 120 秒测速并在低延迟节点间自动择优。想让全局流量用香港自动，请在「全局代理」中选中「香港自动」。'
              : group.type === 'Fallback'
                ? '只在当前节点故障不可用时才切换到下一个节点，不单纯按延迟最低切换。'
                : '选择「xx自动」子组可委托给自动测速；直接选具体节点则长期固定到该节点（store-selected 已记忆）。'}
          </div>
        </div>
      </div>

      <div className="node-toolbar">
        <div className="search-box">
          <Icon name="search" size={16} />
          <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="搜索节点名称" />
          {kw && <Icon name="close" size={14} onClick={() => setKw('')} />}
        </div>
        <button
          type="button"
          className={`tool-pill ${isTesting ? 'busy' : ''}`}
          onClick={handleTest}
          disabled={isTesting}
        >
          {isTesting ? <Spinner size={14} /> : <Icon name="zap" size={14} />}
          <span>{isTesting ? '测速中' : '测速'}</span>
        </button>
      </div>

      <div className="node-sort-row">
        <span className="ns-label">按延迟从低到高排序</span>
        <button
          type="button"
          className={`mini-seg ${sortByDelay ? 'on' : ''}`}
          onClick={() => setSortByDelay((s) => !s)}
        >
          {sortByDelay ? '已开启' : '按列表顺序'}
        </button>
        {groupDelay !== null && groupDelay > 0 && (
          <span className="ns-current">组延迟 {delayText(groupDelay)}</span>
        )}
      </div>

      <div className="node-list">
        {options.map((opt) => {
          const selected = group.now === opt.name;
          return (
            <button
              type="button"
              key={opt.name}
              className={`node-opt ${selected ? 'on' : ''} ${isAuto ? 'readonly' : ''}`}
              onClick={() => {
                if (isAuto) {
                  pushToast('自动测速组由内核自动切换，如需固定请选择下方「手动选择组」或在「全局代理」指定');
                  return;
                }
                void selectNode(groupName, opt.name);
              }}
            >
              <span className={`node-check ${selected ? 'on' : ''}`}>
                {selected && <Icon name="check" size={13} stroke={3} />}
              </span>
              <span className="node-opt-name">{opt.name}</span>
              {/自动|均衡|fallback|url-test/i.test(opt.name) && opt.name !== 'DIRECT' && (
                <span className="mini-tag">组</span>
              )}
              <span className={`node-lat d-txt-${opt.d === null ? 'bad' : opt.d < 120 ? 'fast' : opt.d < 260 ? 'ok' : 'slow'}`}>
                {opt.d === null ? '未测' : `${opt.d} ms`}
              </span>
            </button>
          );
        })}
        {!options.length && <div className="empty-tip">没有匹配「{kw}」的节点</div>}
      </div>
    </BottomSheet>
  );
};
