<script setup lang="ts">
import { computed, onMounted, onActivated, ref } from 'vue';
import * as S from '../lib/store';
import Icon from '../components/Icon.vue';
import DelayDot from '../components/DelayDot.vue';
import Seg from '../components/Seg.vue';
import Spinner from '../components/Spinner.vue';
import type { CoreMode } from '../lib/types';
const TYPE_BADGE: Record<string, { text: string; cls: string }> = {
  URLTest: { text: '自动测速', cls: 't-blue' }, Selector: { text: '手动选择', cls: 't-gray' },
  Fallback: { text: '故障转移', cls: 't-orange' }, LoadBalance: { text: '负载均衡', cls: 't-purple' },
};
const kw = ref(''); const filter = ref<'all' | 'auto' | 'hot'>('all');
let lastRefresh = 0;
onMounted(() => { if (!S.isDemo) { lastRefresh = Date.now(); void S.refreshProxies(); } });
onActivated(() => { if (!S.isDemo && Date.now() - lastRefresh > 8000) { lastRefresh = Date.now(); void S.refreshProxies(); } });
const list = computed(() => {
  let l = S.groups.value;
  if (filter.value === 'auto') l = l.filter((g) => g.type === 'URLTest' || g.type === 'Fallback');
  if (filter.value === 'hot') { const hot = ['全局代理', '香港', '香港自动', '日本', '日本自动', '新加坡', '美国', '台湾', '谷歌服务', 'AI 服务', 'GitHub 加速', '国际媒体']; l = l.filter((g) => hot.includes(g.name)); }
  if (kw.value.trim()) { const k = kw.value.trim().toLowerCase(); l = l.filter((g) => g.name.toLowerCase().includes(k) || g.now.toLowerCase().includes(k)); }
  return l;
});
const modeOpts = [{ value: 'rule', label: '规则' }, { value: 'global', label: '全局' }, { value: 'direct', label: '直连' }];
</script>
<template>
  <div class="tab-stack">
    <div class="pad-card-soft"><Seg size="sm" :options="modeOpts" :value="S.coreMode.value" @change="(m) => S.changeCoreMode(m as CoreMode)" /></div>
    <div class="search-box big">
      <Icon name="search" :size="17" /><input v-model="kw" placeholder="搜索策略组或当前节点…" />
      <button v-if="kw" type="button" class="clear-x" @click="kw = ''"><Icon name="close" :size="14" /></button>
    </div>
    <div class="filter-pills">
      <button type="button" :class="['fp', { on: filter === 'all' }]" @click="filter = 'all'">全部 {{ S.groups.value.length }}</button>
      <button type="button" :class="['fp', { on: filter === 'hot' }]" @click="filter = 'hot'">常用地区</button>
      <button type="button" :class="['fp', { on: filter === 'auto' }]" @click="filter = 'auto'">自动测速</button>
    </div>
    <div class="group">
      <div class="g-title">
        <span>{{ filter === 'auto' ? '自动测速与故障转移组' : '策略组列表' }}</span>
        <span class="g-title-right"><button type="button" class="text-link" :disabled="S.busyKeys.value.has('refreshProxies')" @click="S.refreshProxies()">{{ S.busyKeys.value.has('refreshProxies') ? '刷新中…' : '刷新列表' }}</button></span>
      </div>
      <div class="card">
        <div v-for="g in list" :key="g.name" class="group-row" @click="S.openSheet({ kind: 'group', groupName: g.name })">
          <div class="gr-main">
            <div class="gr-top"><span class="gr-name">{{ g.name }}</span><span :class="['mini-tag', (TYPE_BADGE[g.type] || { cls: 't-gray' }).cls]">{{ (TYPE_BADGE[g.type] || { text: g.type }).text }}</span></div>
            <div class="gr-now" :title="g.now"><span class="gr-now-label">当前</span><span class="gr-now-val">{{ g.now }}</span></div>
          </div>
          <div class="gr-right">
            <DelayDot :delay="S.delays.value.get(g.name) ?? null" />
            <button type="button" :class="['mini-icon-btn', { busy: S.busyKeys.value.has(`delay:${g.name}`) }]" aria-label="测速" @click.stop="() => { if (!S.busyKeys.value.has(`delay:${g.name}`)) S.testGroup(g.name); }">
              <Spinner v-if="S.busyKeys.value.has(`delay:${g.name}`)" :size="15" /><Icon v-else name="zap" :size="15" />
            </button>
          </div>
        </div>
        <div v-if="!list.length" class="empty-tip">没有匹配的策略组</div>
      </div>
      <div class="g-footer">「自动测速」组由内核按延迟自动选择（容差 20ms，每 2 分钟测速）；想让全局走香港自动，请进入「全局代理」选择「香港自动」，不要滑到底部挑具体节点。</div>
    </div>
  </div>
</template>
