<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, nextTick } from 'vue';
import OverviewTabComp from './tabs/OverviewTab.vue';
import * as S from './lib/store';
import Icon from './components/Icon.vue';
import NodePicker from './components/NodePicker.vue';
import Overlays from './components/Overlays.vue';
import Btn from './components/Btn.vue';
import BottomSheet from './components/BottomSheet.vue';
import AppsPickerSheet from './components/AppsPickerSheet.vue';
import SubFormSheet from './components/SubFormSheet.vue';
import RestoreSheet from './components/RestoreSheet.vue';
import ProxiesTab from './tabs/ProxiesTab.vue';
import SubsTab from './tabs/SubsTab.vue';
import AppsTab from './tabs/AppsTab.vue';
import ToolsTab from './tabs/ToolsTab.vue';
import type { TabId } from './lib/types';

const TABS: Array<{ id: TabId; label: string; icon: string; title: string }> = [
  { id: 'overview', label: '概览', icon: 'shield', title: 'akashaProxy' },
  { id: 'proxies', label: '策略', icon: 'layers', title: '策略与节点' },
  { id: 'subs', label: '订阅', icon: 'cloud', title: '订阅管理' },
  { id: 'apps', label: '应用', icon: 'apps', title: '应用分流' },
  { id: 'tools', label: '工具', icon: 'tools', title: '工具箱' },
];
const tab = ref<TabId>('overview');
const scrolled = ref(false);
const scrollMem: Record<string, number> = {};
const onScroll = () => { scrolled.value = window.scrollY > 16; };
const onRestartEvent = () => { void S.restartCore(false); };
function applyHash() { const h = window.location.hash.replace('#', '') as TabId; if (TABS.some((t) => t.id === h)) tab.value = h; }
onMounted(() => { onScroll(); window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('aka:restart-core', onRestartEvent); applyHash(); window.addEventListener('hashchange', applyHash); });
onBeforeUnmount(() => { window.removeEventListener('scroll', onScroll); window.removeEventListener('aka:restart-core', onRestartEvent); window.removeEventListener('hashchange', applyHash); });
async function switchTab(next: TabId, resetTop = false) {
  if (next === tab.value) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  scrollMem[tab.value] = window.scrollY;
  const targetTop = resetTop ? 0 : (scrollMem[next] || 0);
  tab.value = next;
  try { window.history.replaceState(null, '', `#${next}`); } catch { /* ignore */ }
  await nextTick();
  requestAnimationFrame(() => { window.scrollTo({ top: targetTop, behavior: 'instant' as ScrollBehavior }); });
}
const curTab = computed(() => TABS.find((t) => t.id === tab.value) || TABS[0]);
const TAB_COMPONENTS = { overview: OverviewTabComp, proxies: ProxiesTab, subs: SubsTab, apps: AppsTab, tools: ToolsTab };
const activeComponent = computed(() => TAB_COMPONENTS[tab.value]);
const tabIdx = computed(() => Math.max(0, TABS.findIndex((t) => t.id === tab.value)));
const globalNow = computed(() => S.groups.value.find((g) => g.name === '全局代理')?.now || '');
const isDark = computed(() => S.isDarkResolved.value);
const subTitle = computed(() => tab.value === 'overview' ? (S.running.value === null ? '正在读取运行状态…' : `${S.running.value ? '运行中' : '已停止'}${S.running.value && S.modeValue.value ? ` · ${S.modeValue.value === 'blacklist' ? '黑名单模式' : S.modeValue.value === 'whitelist' ? '白名单模式' : S.modeValue.value}` : ''}`)
  : curTab.value.id === 'proxies' ? `${S.groups.value.length} 个策略组 · 点击查看实时延迟与切换`
  : curTab.value.id === 'subs' ? '机场套餐用量 · 节点池管理'
  : curTab.value.id === 'apps' ? '按应用包名精细控制代理流量' : '自检 · 日志 · 内核 · 备份与外观');
function copyDiag(detail: string) { navigator.clipboard?.writeText(detail).then(() => S.pushToast('诊断日志已复制，可粘贴发给助手排查')).catch(() => S.pushToast('复制受限，请长按文本全选复制')); }
</script>
<template>
  <div class="app-shell">
    <aside class="side-rail">
      <div class="rail-brand"><div class="brand-logo"><Icon name="shield" :size="24" :stroke="2.1" /></div><div><div class="brand-name">akashaProxy</div><div class="brand-sub">HyperOS Panel</div></div></div>
      <nav class="rail-nav">
        <button v-for="t in TABS" :key="t.id" type="button" :class="['rail-item', { on: tab === t.id }]" @click="switchTab(t.id)"><Icon :name="t.icon" :size="21" /><span>{{ t.label }}</span></button>
      </nav>
      <div class="rail-bottom">
        <div class="rail-mini-card">
          <div class="rmc-top"><span :class="['status-dot', { on: S.running.value }]" /><span class="rmc-status">{{ S.running.value === null ? '读取状态中…' : S.running.value ? '代理运行中' : '代理已停止' }}</span></div>
          <div class="rmc-sub">{{ S.running.value ? globalNow || '规则模式' : '点击启动恢复接管' }}</div>
          <button type="button" :class="['rmc-power', { on: S.running.value }]" :disabled="S.running.value === null || S.busyKeys.value.has('power')" @click="S.togglePower()"><Icon :name="S.running.value ? 'power' : 'play'" :size="14" /><span>{{ S.running.value ? '停止代理' : '启动代理' }}</span></button>
        </div>
        <button type="button" class="rail-theme-btn" @click="S.setThemeMode(isDark ? 'light' : 'dark')"><Icon :name="isDark ? 'sun' : 'moon'" :size="18" /><span>{{ isDark ? '切换浅色外观' : '切换深色外观' }}</span></button>
      </div>
    </aside>
    <header :class="['top-bar', { scrolled }]">
      <div class="tb-inner">
        <div class="tb-left"><div class="tb-title">{{ tab === 'overview' ? 'akashaProxy' : curTab.title }}</div><div class="tb-sub">{{ subTitle }}</div></div>
        <div class="tb-right">
          <button type="button" class="tb-icon-btn mobile-only" :aria-label="isDark ? '切换浅色' : '切换深色'" @click="S.setThemeMode(isDark ? 'light' : 'dark')"><Icon :name="isDark ? 'sun' : 'moon'" :size="20" /></button>
          <button type="button" class="tb-icon-btn" aria-label="网页面板" @click="() => { S.openPanel('zashboard'); S.pushToast('正在打开 zashboard 网页面板'); }"><Icon name="panel" :size="20" /></button>
        </div>
      </div>
    </header>
    <main class="main-area">
      <div class="content-wrap">
        <KeepAlive>
          <component :is="activeComponent" :key="tab" class="page-enter" v-bind="tab === 'overview' ? { goTab: (t: TabId) => switchTab(t, t !== 'overview') } : {}" />
        </KeepAlive>
      </div>
    </main>
    <div class="dock-wrap">
      <div class="dock">
        <div class="dock-thumb" :style="{ width: `calc((100% - 10px) / ${TABS.length})`, transform: `translateX(${tabIdx * 100}%)` }" />
        <button v-for="t in TABS" :key="t.id" type="button" :class="['dock-item', { on: tab === t.id }]" @click="switchTab(t.id)"><Icon :name="t.icon" :size="22" :stroke="tab === t.id ? 2.15 : 1.85" /><span>{{ t.label }}</span></button>
      </div>
    </div>
    <NodePicker v-if="S.sheet.value?.kind === 'group'" :group-name="S.sheet.value.groupName" @close="S.closeSheet()" />
    <SubFormSheet v-if="S.sheet.value?.kind === 'addSub'" @close="S.closeSheet()" />
    <SubFormSheet v-if="S.sheet.value?.kind === 'editSub'" :edit="S.sheet.value.sub" @close="S.closeSheet()" />
    <AppsPickerSheet v-if="S.sheet.value?.kind === 'addApps'" :candidates="S.sheet.value.candidates" @close="S.closeSheet()" />
    <RestoreSheet v-if="S.sheet.value?.kind === 'restore'" @close="S.closeSheet()" />
    <BottomSheet v-if="S.sheet.value?.kind === 'diag'" :title="S.sheet.value.title" :subtitle="S.sheet.value.subtitle" tall @close="S.closeSheet()">
      <pre class="st-raw" style="white-space: pre-wrap; word-break: break-word; max-height: 52vh; overflow-y: auto; margin: 0">{{ S.sheet.value.detail }}</pre>
      <template #footer><div style="display:flex;gap:10px;width:100%"><div style="flex:1"><Btn variant="soft" @click="copyDiag(S.sheet.value.detail)">复制诊断日志</Btn></div><div style="flex:1"><Btn variant="primary" @click="S.closeSheet()">关闭</Btn></div></div></template>
    </BottomSheet>
    <Overlays />
  </div>
</template>
