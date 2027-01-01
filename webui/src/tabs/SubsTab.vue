<script setup lang="ts">
import { computed, ref } from 'vue';
import * as S from '../lib/store';
import { fmtBytes, fmtExpire } from '../lib/format';
import Icon from '../components/Icon.vue';
import BottomSheet from '../components/BottomSheet.vue';
import Btn from '../components/Btn.vue';
import Group from '../components/Group.vue';
import Row from '../components/Row.vue';
import Switch from '../components/Switch.vue';
import { MiuixProgressIndicator } from 'miuix-vue';
import type { SubscriptionInfo } from '../lib/types';
const SUB_THEMES = [
  { bg: '#EAF2FF', fg: '#2F80ED', grad: 'linear-gradient(90deg, #3B8CFF, #6BB2FF)' },
  { bg: '#E8F9F0', fg: '#19A566', grad: 'linear-gradient(90deg, #21B573, #5CD39D)' },
  { bg: '#FFF2E3', fg: '#E88B19', grad: 'linear-gradient(90deg, #F39A2B, #FBBF63)' },
  { bg: '#F2EBFF', fg: '#7A52EA', grad: 'linear-gradient(90deg, #8358F5, #B18CFF)' },
  { bg: '#FFECEE', fg: '#E34C5B', grad: 'linear-gradient(90deg, #EB5766, #FF8A96)' },
  { bg: '#E3F7FA', fg: '#1497A8', grad: 'linear-gradient(90deg, #1BA8BA, #5ED2DF)' },
  { bg: '#FCEAF5', fg: '#D44997', grad: 'linear-gradient(90deg, #D957A5, #EF94CC)' },
];
const autoSub = computed(() => (S.snap.value?.configValues.auto_updateSubcript ?? 'false') === 'true');
const themeOf = (i: number) => SUB_THEMES[i % SUB_THEMES.length];
const used = (s: SubscriptionInfo) => s.upload + s.download;
const pct = (s: SubscriptionInfo) => s.total > 0 ? Math.min(100, (used(s) / s.total) * 100) : 0;
const barColor = (s: SubscriptionInfo) => {
  const p = pct(s);
  return p > 90 ? '#e5484d' : p > 78 ? '#eb8a1a' : 'var(--accent)';
};
function toggleAutoSub() {
  if (S.busyKeys.value.has('cfg:auto_updateSubcript')) return;
  void S.setClashVar('auto_updateSubcript', String(!autoSub.value), true);
}
function confirmDelete(s: SubscriptionInfo) {
  S.askConfirm({ title: `删除订阅「${s.name}」？`, message: '将从 config.yaml 的 proxy-providers 中移除该机场配置并热重载，引用它的分组如果依赖节点池需留意。', confirmText: '删除', danger: true, onConfirm: () => { void S.removeSub(s.name); } });
}
</script>
<template>
  <div class="tab-stack">
    <Group title="订阅总览" footer="用量查询优先直连拉取响应头，失败后自动改走代理端口兜底；强制拉取节点通过内核 provider 接口立即重新下载订阅。">
      <template #right><button type="button" class="text-link" :disabled="S.usageBusyAll.value" @click="S.queryUsage()">{{ S.usageBusyAll.value ? '查询中…' : '刷新全部用量' }}</button></template>
      <Row icon="clock" iconColor="blue" title="定时自动更新订阅" sub="内置 crond 每天 08:00 自动拉取" clickable @click="toggleAutoSub">
        <template #right><Switch :checked="autoSub" :disabled="S.busyKeys.value.has('cfg:auto_updateSubcript')" @change="(v) => S.setClashVar('auto_updateSubcript', String(v), true)" /></template>
      </Row>
    </Group>
    <div class="sub-grid">
      <div v-for="(s, idx) in S.subs.value" :key="s.name" class="sub-card">
        <div class="sub-card-top">
          <div class="sub-logo" :style="{ background: themeOf(idx).bg, color: themeOf(idx).fg }">{{ s.name.replace(/[[\]]/g, '').slice(0, 2) }}</div>
          <div class="sub-head-text">
            <div class="sub-card-name">{{ s.name }}</div>
            <div class="sub-card-exp">{{ s.expire ? fmtExpire(s.expire) : '点击「用量」查询套餐到期时间' }}</div>
          </div>
          <div class="sub-top-btns">
            <button type="button" class="mini-icon-btn" title="编辑订阅链接" @click="S.openSheet({ kind: 'editSub', sub: s })"><Icon name="edit" :size="16" /></button>
            <button type="button" class="mini-icon-btn danger-ic" title="删除订阅" @click="confirmDelete(s)"><Icon name="trash" :size="16" /></button>
          </div>
        </div>
        <div class="sub-traffic-box">
          <div class="sub-nums">
            <span class="sn-used">{{ s.total > 0 ? fmtBytes(used(s)) : '尚未查询流量' }}</span>
            <span v-if="s.total > 0" class="sn-total"> / {{ fmtBytes(s.total) }}</span>
            <span v-if="s.total > 0" class="sn-pct">剩余 {{ Math.max(0, 100 - pct(s)).toFixed(1) }}%</span>
          </div>
          <MiuixProgressIndicator v-if="s.total > 0" type="linear" :size="8" :progress="pct(s) / 100" class="sub-progress" :style="{ '--m-color-primary': barColor(s) }" />
          <div v-else class="progress sub-progress-track" />
        </div>
        <div class="sub-bottom-bar">
          <button type="button" class="sub-act-pill" :disabled="S.usageBusyName.value === s.name || (S.usageBusyAll.value && S.usageBusyName.value === null)" @click="S.queryUsage(s.name)">
            <Icon name="refresh" :size="13" /><span>{{ S.usageBusyName.value === s.name ? '查询中' : '用量' }}</span>
          </button>
          <button type="button" class="sub-act-pill primary-soft" :disabled="S.busyKeys.value.has(`subNode:${s.name}`)" @click="S.updateSubNodes(s.name)">
            <Icon name="download" :size="13" /><span>{{ S.busyKeys.value.has(`subNode:${s.name}`) ? '拉取中…' : '更新节点' }}</span>
          </button>
        </div>
      </div>
    </div>
    <button type="button" class="add-sub-card" @click="S.openSheet({ kind: 'addSub' })">
      <div class="asc-plus"><Icon name="plus" :size="20" /></div>
      <div><div class="asc-title">新增订阅</div><div class="asc-sub">添加到 proxy-providers，保留原有 YAML 注释与锚点结构</div></div>
    </button>
  </div>
</template>

