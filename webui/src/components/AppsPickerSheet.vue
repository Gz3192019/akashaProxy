<script setup lang="ts">
import { ref, computed } from 'vue';
import * as S from '../lib/store';
import { tileChar, tilePalette } from '../lib/appMeta';
import Icon from './Icon.vue';
import BottomSheet from './BottomSheet.vue';
import Seg from './Seg.vue';
import type { AppItem } from '../lib/types';
const props = defineProps<{ candidates: AppItem[] }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const sel = ref(new Set<string>(S.parsePackagesText(S.packagesText.value)));
const kw = ref(''); const scope = ref<'all' | 'user' | 'system'>('all'); const saving = ref(false);
const list = computed(() => props.candidates.filter((c) => {
  if (scope.value === 'user' && c.isSystem) return false;
  if (scope.value === 'system' && !c.isSystem) return false;
  if (kw.value.trim()) { const k = kw.value.trim().toLowerCase(); return c.label.toLowerCase().includes(k) || c.pkg.toLowerCase().includes(k); }
  return true;
}).sort((a, b) => {
  const ca = sel.value.has(a.pkg) ? 0 : 1; const cb = sel.value.has(b.pkg) ? 0 : 1;
  if (ca !== cb) return ca - cb;
  return a.isSystem === b.isSystem ? a.label.localeCompare(b.label, 'zh-CN') : a.isSystem ? 1 : -1;
}));
function toggle(pkg: string) { const n = new Set(sel.value); if (n.has(pkg)) n.delete(pkg); else n.add(pkg); sel.value = n; }
async function commit() {
  saving.value = true; await S.savePackages([...sel.value]); saving.value = false;
  S.pushToast('应用列表已写入', '立即重启生效', () => { window.dispatchEvent(new CustomEvent('aka:restart-core')); });
  emit('close');
}
const pal = (pkg: string) => tilePalette(pkg, document.documentElement.dataset.theme === 'dark');
const scopeOpts = [{ value: 'all', label: '全部' }, { value: 'user', label: '用户' }, { value: 'system', label: '系统' }];
</script>
<template>
  <BottomSheet title="选择分流应用" subtitle="已选中的应用排在前方；支持搜索中文名称或包名" tall @close="emit('close')">
    <div class="apps-filter-bar">
      <div class="search-box"><Icon name="search" :size="16" /><input v-model="kw" placeholder="搜索微信、抖音或包名…" /><Icon v-if="kw" name="close" :size="14" @click="kw = ''" /></div>
      <Seg size="sm" :value="scope" :options="scopeOpts" @change="(v) => (scope = v as 'all' | 'user' | 'system')" />
    </div>
    <div class="apps-cand-list">
      <button v-for="c in list.slice(0, 200)" :key="c.pkg" type="button" class="cand-row" @click="toggle(c.pkg)">
        <div class="app-tile sm" :style="{ background: pal(c.pkg).bg, color: pal(c.pkg).fg }">{{ tileChar(c.label, c.pkg) }}</div>
        <div class="row-main"><div class="cand-name">{{ c.label }}<span v-if="c.isSystem" class="sys-mini">系统</span></div><div class="cand-pkg">{{ c.pkg }}</div></div>
        <span :class="['app-check', { on: sel.has(c.pkg) }]"><Icon v-if="sel.has(c.pkg)" name="check" :size="13" :stroke="3" /></span>
      </button>
      <div v-if="list.length > 200" class="empty-tip">结果较多，仅显示前 200 个，可输入关键字精确查找</div>
    </div>
    <template #footer><button type="button" class="sheet-full-btn" :disabled="saving" @click="commit">{{ saving ? '正在写入…' : `完成（已选 ${sel.size} 项）` }}</button></template>
  </BottomSheet>
</template>
