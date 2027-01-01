<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue';
import * as S from '../lib/store';
import { labelForPackage, tileChar, tilePalette } from '../lib/appMeta';
import Icon from '../components/Icon.vue';
import BottomSheet from '../components/BottomSheet.vue';
import Seg from '../components/Seg.vue';
import type { AppItem } from '../lib/types';
const cands = ref<AppItem[]>([]);
const loadingApps = ref(false);
const isDark = () => document.documentElement.dataset.theme === 'dark';
const selected = computed(() => S.parsePackagesText(S.packagesText.value));
const isBlack = computed(() => S.modeValue.value !== 'whitelist');
onMounted(() => {
  if (!S.isDemo) {
    S.loadAppCandidates(new Set()).then((list) => { if (list.length) cands.value = list; }).catch(() => {});
  }
});
function fallback(): AppItem[] {
  const raw: Array<[string, string, boolean]> = [
    ['com.tencent.mm', '微信', false], ['com.ss.android.ugc.aweme', '抖音', false], ['com.tencent.tmgp.cf', '穿越火线', false],
    ['com.tencent.tmgp.pubgmhd', '和平精英', false], ['com.bilibili.nslg', '三国：谋定天下', false], ['com.ss.android.ugc.aweme.lite', '抖音极速版', false],
    ['com.android.vending', 'Google Play 商店', true], ['com.google.android.gms', 'Google Play 服务', true], ['com.google.android.gm', 'Gmail', false],
    ['org.telegram.messenger', 'Telegram', false], ['com.re.music', 'Remusic', false], ['tv.danmaku.bili', '哔哩哔哩', false],
  ];
  return raw.map(([pkg, label, isSystem]) => ({ pkg, label, isSystem, checked: false }));
}
watch(() => [S.isDemo, S.packagesText.value], () => { if (S.isDemo) cands.value = fallback().map((it) => ({ ...it, checked: selected.value.includes(it.pkg) })); });
async function ensureCands(): Promise<AppItem[]> {
  if (!S.isDemo) {
    if (!cands.value.length) cands.value = await S.loadAppCandidates(new Set(selected.value));
    return cands.value.map((it) => ({ ...it, checked: selected.value.includes(it.pkg) }));
  }
  return fallback().map((it) => ({ ...it, checked: selected.value.includes(it.pkg) }));
}
const labelOf = (pkg: string) => labelForPackage(pkg, cands.value.find((c) => c.pkg === pkg)?.label);
function removeOne(pkg: string) {
  const next = selected.value.filter((x) => x !== pkg);
  void S.savePackages(next);
  S.pushToast(`已移除「${labelOf(pkg)}」`, '撤销', () => { void S.savePackages([...next, pkg]); });
}
async function openAdd() { loadingApps.value = true; const list = await ensureCands(); loadingApps.value = false; S.openSheet({ kind: 'addApps', candidates: list }); }
const modeOpts = [{ value: 'blacklist', label: '黑名单 · 名单内直连' }, { value: 'whitelist', label: '白名单 · 仅名单内代理' }];
</script>
<template>
  <div class="tab-stack">
    <div class="group">
      <div class="g-title"><span>应用接管方式</span></div>
      <div class="card pad-14"><Seg :options="modeOpts" :value="isBlack ? 'blacklist' : 'whitelist'" @change="(v) => S.changeAppMode(v as 'blacklist' | 'whitelist')" /></div>
      <div class="g-footer">{{ isBlack ? '黑名单模式：下方列出的应用绕过 TUN / 代理直连（例如微信、抖音与游戏），其余应用正常按规则分流。' : '白名单模式：只有下方列出的应用走代理（例如 Google Play 服务与商店），其余应用直连。' }}修改列表后需重启内核使 iptables 与 TUN 配置同步生效。</div>
    </div>
    <div v-if="S.pendingReboot.value" class="pending-banner">
      <Icon name="alert" :size="17" /><span class="pb-text">应用列表已更新，重启内核后生效</span>
      <button type="button" class="pb-btn" @click="() => { if (!S.busyKeys.value.has('restart')) S.restartCore(); }">立即重启</button>
    </div>
    <div class="group">
      <div class="g-title">
        <span>{{ isBlack ? '直连绕过的应用' : '走代理的应用' }}（{{ selected.length }}）</span>
        <span class="g-title-right"><button type="button" class="text-link" :disabled="loadingApps" @click="openAdd">{{ loadingApps ? '读取应用…' : '+ 添加应用' }}</button></span>
      </div>
      <div class="card">
        <div v-if="selected.length === 0" class="empty-tip">暂无已配置的应用，点右上角「+ 添加应用」选择</div>
        <div v-for="pkg in selected" :key="pkg" class="row app-sel-row">
          <div class="app-tile" :style="{ background: tilePalette(pkg, isDark()).bg, color: tilePalette(pkg, isDark()).fg }">{{ tileChar(labelOf(pkg), pkg) }}</div>
          <div class="row-main"><div class="row-title">{{ labelOf(pkg) }}</div><div class="row-sub mono-sub">{{ pkg }}</div></div>
          <button type="button" class="remove-app-btn" :aria-label="`移除 ${labelOf(pkg)}`" @click="removeOne(pkg)"><Icon name="close" :size="15" /></button>
        </div>
      </div>
      <div class="g-footer">点击右上角 × 直接移除，5 秒内可在底部提示条中点击「撤销」恢复。</div>
    </div>
    <button type="button" class="add-sub-card" @click="openAdd">
      <div class="asc-plus"><Icon name="apps" :size="19" /></div>
      <div><div class="asc-title">浏览全部应用并选择</div><div class="asc-sub">支持中文名搜索、按用户/系统应用筛选与多选批量添加</div></div>
    </button>
  </div>
</template>

