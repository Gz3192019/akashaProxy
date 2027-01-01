<script setup lang="ts">
import { computed, ref } from 'vue';
import * as S from '../lib/store';
import { delayText } from '../lib/format';
import Icon from './Icon.vue';
import BottomSheet from './BottomSheet.vue';
import Spinner from './Spinner.vue';
const props = defineProps<{ groupName: string }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const kw = ref(''); const sortByDelay = ref(true); const testing = ref(false);
const group = computed(() => S.groups.value.find((g) => g.name === props.groupName));
const isTesting = computed(() => testing.value || S.busyKeys.value.has(`delay:${props.groupName}`));
function typeLabel(t: string) { return ({ URLTest: '自动测速', Selector: '手动选择', Fallback: '故障转移', LoadBalance: '负载均衡' } as Record<string, string>)[t] || t || '策略组'; }
const options = computed(() => {
  const g = group.value; if (!g) return [];
  const getD = (n: string) => (n === 'DIRECT' || n === '直接连接') ? 2 : (S.delays.value.get(n) ?? null);
  const uniqueNames = Array.from(new Set(g.all)); // 防御重复成员导致 v-for :key 冲突
  let list = uniqueNames.map((name, idx) => ({ name, d: getD(name), origIdx: idx }));
  if (kw.value.trim()) list = list.filter((x) => x.name.toLowerCase().includes(kw.value.trim().toLowerCase()));
  if (sortByDelay.value) list.sort((a, b) => a.d === null ? 1 : b.d === null ? -1 : (a.d - b.d || a.origIdx - b.origIdx));
  return list;
});
async function handleTest() { testing.value = true; await S.testGroup(props.groupName); testing.value = false; }
function pick(opt: { name: string }) {
  const g = group.value; if (!g) return;
  if (g.type === 'URLTest') { S.pushToast('自动测速组由内核自动切换，如需固定请选择下方「手动选择组」或在「全局代理」指定'); return; }
  void S.selectNode(props.groupName, opt.name);
}
</script>
<template>
  <BottomSheet v-if="group" :title="groupName" :subtitle="`${typeLabel(group.type)} · 共 ${group.all.length} 个可选项`" tall @close="emit('close')">
    <div :class="['node-banner', { auto: group.type === 'URLTest' }]">
      <div class="nb-icon"><Icon :name="group.type === 'URLTest' ? 'sparkle' : group.type === 'Fallback' ? 'shield' : 'list'" :size="20" /></div>
      <div class="nb-text">
        <div class="nb-title">{{ group.type === 'URLTest' ? '自动测速组 · 内核按时延自动选节点' : group.type === 'Fallback' ? '故障转移组 · 优先用排前面的可用节点' : '手动选择组 · 点击即锁定指定项' }}</div>
        <div class="nb-sub">{{ group.type === 'URLTest' ? '此组无需手动挑选地区节点，内核每 120 秒测速并在低延迟节点间自动择优。想让全局流量用香港自动，请在「全局代理」中选中「香港自动」。' : group.type === 'Fallback' ? '只在当前节点故障不可用时才切换到下一个节点，不单纯按延迟最低切换。' : '选择「xx自动」子组可委托给自动测速；直接选具体节点则长期固定到该节点（store-selected 已记忆）。' }}</div>
      </div>
    </div>
    <div class="node-sticky-bar">
      <div class="node-toolbar">
        <div class="search-box"><Icon name="search" :size="16" /><input v-model="kw" placeholder="搜索节点名称" /><Icon v-if="kw" name="close" :size="14" @click="kw = ''" /></div>
        <button type="button" :class="['tool-pill', { busy: isTesting }]" :disabled="isTesting" @click="handleTest"><Spinner v-if="isTesting" :size="14" /><Icon v-else name="zap" :size="14" /><span>{{ isTesting ? '测速中' : '测速' }}</span></button>
      </div>
      <div class="node-sort-row">
        <span class="ns-label">按延迟从低到高排序</span>
        <button type="button" :class="['mini-seg', { on: sortByDelay }]" @click="sortByDelay = !sortByDelay">{{ sortByDelay ? '已开启' : '按列表顺序' }}</button>
        <span v-if="(S.delays.value.get(group.name) ?? 0) > 0" class="ns-current">组延迟 {{ delayText(S.delays.value.get(group.name)) }}</span>
      </div>
    </div>
    <div class="node-list">
      <button v-for="opt in options" :key="opt.name" type="button" :class="['node-opt', { on: group.now === opt.name, readonly: group.type === 'URLTest' }]" @click="pick(opt)">
        <span :class="['node-check', { on: group.now === opt.name }]"><Icon v-if="group.now === opt.name" name="check" :size="13" :stroke="3" /></span>
        <span class="node-opt-name">{{ opt.name }}</span>
        <span v-if="/自动|均衡|fallback|url-test/i.test(opt.name) && opt.name !== 'DIRECT'" class="mini-tag">组</span>
        <span :class="['node-lat', `d-txt-${opt.d === null ? 'bad' : opt.d < 120 ? 'fast' : opt.d < 260 ? 'ok' : 'slow'}`]">{{ opt.d === null ? '未测' : `${opt.d} ms` }}</span>
      </button>
      <div v-if="!options.length" class="empty-tip">没有匹配「{{ kw }}」的节点</div>
    </div>
  </BottomSheet>
</template>
