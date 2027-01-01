<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import * as S from '../lib/store';
import { fmtSpeed, fmtSpeedShort } from '../lib/format';
import { runRoot, DATA_DIR } from '../lib/bridge';
import Icon from '../components/Icon.vue';
import Btn from '../components/Btn.vue';
import DelayDot from '../components/DelayDot.vue';
import Group from '../components/Group.vue';
import Row from '../components/Row.vue';
import Seg from '../components/Seg.vue';
import Spinner from '../components/Spinner.vue';
import Switch from '../components/Switch.vue';
import type { CoreMode } from '../lib/types';
const props = defineProps<{ goTab: (t: 'proxies' | 'tools') => void }>();
const mounted = ref(false);
onMounted(() => { mounted.value = true; });
const curve = computed(() => {
  const history = S.history.value; const w = 360; const h = 54;
  if (history.length < 2) return { line: `M0,${h * 0.7} L${w},${h * 0.5}`, area: '' };
  const maxV = Math.max(...history.map((p) => p.down), 1024 * 1024) * 1.15;
  const pts = history.map((p, i) => [(i / (history.length - 1)) * w, h - 4 - (p.down / maxV) * (h - 10)] as const);
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i]; const cx = (x0 + x1) / 2;
    d += ` C${cx.toFixed(1)},${y0.toFixed(1)} ${cx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return { line: d, area: `${d} L${w},${h} L0,${h} Z` };
});
const downShort = computed(() => fmtSpeedShort(S.downSpeed.value));
const upShort = computed(() => fmtSpeedShort(S.upSpeed.value));
const quickGroups = computed(() => {
  const picked = [] as typeof S.groups.value;
  for (const n of ['全局代理', '香港自动', '谷歌服务', 'GitHub 加速']) { const g = S.groups.value.find((x) => x.name === n); if (g) picked.push(g); }
  for (const g of S.groups.value) { if (picked.length >= 4) break; if (!picked.some((p) => p.name === g.name) && g.name !== '直接连接') picked.push(g); }
  return picked.slice(0, 4);
});
const globalNow = computed(() => S.groups.value.find((g) => g.name === '全局代理')?.now || '规则分流');
const cfgVal = (k: string, def = 'false') => S.snap.value?.configValues[k] ?? def;
const cfgBusy = (k: string) => S.busyKeys.value.has(`cfg:${k}`);
function toggleCfg(k: string, needReboot = true) {
  if (cfgBusy(k)) return;
  void S.setClashVar(k, String(cfgVal(k) !== 'true'), needReboot);
}
async function doReload() {
  if (S.busyKeys.value.has('reload')) return;
  if (S.isDemo) { S.pushToast('配置已热重载生效'); return; }
  S.pushToast('正在预检并热重载配置…');
  const r = await runRoot(`sh ${DATA_DIR}/scripts/clash.tool -s`, 40000);
  S.pushToast(r.errno === 0 ? '配置热重载成功' : `重载失败：${(r.out + r.err).split('\n').filter(Boolean).slice(-1)[0] || '配置有误'}`.slice(0, 70));
}
function handleSelftest() { props.goTab('tools'); setTimeout(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); void S.runSelftest(); }, 120); }
const modes: Array<{ value: CoreMode; label: string }> = [{ value: 'rule', label: '规则模式' }, { value: 'global', label: '全局代理' }, { value: 'direct', label: '直连模式' }];
</script>
<template>
  <div class="tab-stack">
    <div :class="['hero', S.running.value === null ? 'is-loading' : S.running.value ? 'is-on' : 'is-off']">
      <div class="hero-orb orb-a" /><div class="hero-orb orb-b" />
      <div class="hero-head">
        <div>
          <div :class="['hero-badge', { on: S.running.value }]">
            <span :class="['hero-dot', { breath: S.running.value }]" />
            {{ S.running.value === null ? '正在读取状态' : S.running.value ? (S.apiOnline.value ? '运行中' : '内核运行 · 控制器未连接') : '已停止' }}
            <template v-if="S.running.value && S.apiOnline.value"><span class="hero-badge-sep">·</span><span>{{ cfgVal('mode') === 'whitelist' ? '白名单分流' : cfgVal('mode') === 'blacklist' ? '黑名单分流' : cfgVal('mode') === 'global' ? '全局接管' : '自定义接管' }}</span></template>
          </div>
          <div class="hero-title">{{ S.running.value === null ? '正在连接模块服务' : S.running.value ? (S.coreMode.value === 'rule' ? globalNow : S.coreMode.value === 'global' ? '全局代理中' : '直连模式') : '代理服务未开启' }}</div>
          <div class="hero-sub">{{ S.running.value === null ? '正在读取内核进程与配置文件状态…' : S.running.value ? `${S.snap.value?.mihomoVersion ? 'Mihomo Meta ' + S.snap.value.mihomoVersion : 'Mihomo 内核版本读取中'} · ${S.coreMode.value === 'global' ? '全局模式' : S.coreMode.value === 'direct' ? '直连模式' : '规则模式'}` : '轻触右侧电源按钮启动代理服务' }}</div>
        </div>
        <button type="button" :class="['power-btn', { on: S.running.value }]" :disabled="S.busyKeys.value.has('power') || S.running.value === null" @click="S.togglePower()" :aria-label="S.running.value ? '停止代理' : '启动代理'">
          <span v-if="S.running.value && !S.busyKeys.value.has('power')" class="power-halo" />
          <Spinner v-if="S.busyKeys.value.has('power') || S.running.value === null" :size="28" light />
          <Icon v-else name="power" :size="30" :stroke="2.2" />
        </button>
      </div>
      <div class="hero-panel">
        <div class="hero-chart-wrap">
          <div class="hero-live-label">
            <span><span class="mini-down-arrow">↓</span> {{ downShort.val }} <small>{{ downShort.unit }}</small></span>
            <span class="hero-up-inline">↑ {{ upShort.val }} {{ upShort.unit }}</span>
          </div>
          <svg viewBox="0 0 360 54" class="hero-svg" preserveAspectRatio="none">
            <defs><linearGradient id="heroGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(255,255,255,0.45)" /><stop offset="100%" stop-color="rgba(255,255,255,0.02)" /></linearGradient></defs>
            <path v-if="curve.area" :d="curve.area" fill="url(#heroGrad)" />
            <path :d="curve.line" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="2.4" stroke-linecap="round" />
          </svg>
        </div>
        <div class="hero-stats">
          <div class="hs-item"><span class="hs-num">{{ S.running.value === null ? '--' : S.connCount.value }}</span><span class="hs-label">活跃连接</span></div>
          <div class="hs-divider" />
          <div class="hs-item"><span class="hs-num">{{ fmtSpeed(S.upSpeed.value) }}</span><span class="hs-label">上行速率</span></div>
          <div class="hs-divider" />
          <div class="hs-item"><span class="hs-num">{{ S.groups.value.length || 0 }}</span><span class="hs-label">策略组</span></div>
        </div>
      </div>
    </div>
    <div v-if="S.pendingReboot.value" class="pending-banner">
      <Icon name="alert" :size="17" /><span class="pb-text">有配置更改尚未生效</span>
      <button type="button" class="pb-btn" @click="S.restartCore()" :disabled="S.busyKeys.value.has('restart')"><Spinner v-if="S.busyKeys.value.has('restart')" :size="13" /><template v-else>重启生效</template></button>
    </div>
    <Group title="内核工作模式" footer="切换工作模式通过内核接口即时生效，无需重启代理（重启内核后恢复配置文件默认模式）。">
      <div class="pad-14"><Seg :options="modes" :value="S.coreMode.value" @change="(v) => S.changeCoreMode(v as CoreMode)" /></div>
    </Group>
    <Group title="常用策略组" footer="点选「香港自动」等地区自动组即可按延迟择优；选择「香港」手动组则固定节点。">
      <template #right><button type="button" class="text-link" @click="props.goTab('proxies')">全部策略</button></template>
      <div class="quick-grid">
        <button v-for="g in quickGroups" :key="g.name" type="button" class="quick-card" @click="S.openSheet({ kind: 'group', groupName: g.name })">
          <div class="qc-top"><span class="qc-name">{{ g.name }}</span><Icon name="chevronR" :size="14" /></div>
          <div class="qc-now">{{ g.now || '未选择' }}</div>
          <div class="qc-foot">
            <span v-if="g.type === 'URLTest'" class="qc-auto-tag">自动择优</span>
            <span v-else-if="g.type === 'Fallback'" class="qc-fb-tag">故障转移</span>
            <span v-else class="qc-sel-tag">手动选择</span>
            <DelayDot v-if="S.delays.value.get(g.name) != null" :delay="S.delays.value.get(g.name)" text="" />
          </div>
        </button>
      </div>
    </Group>
    <Group title="分流与接管" footer="以上选项写入 clash.config，修改后需重启内核生效。禁用 IPv6 会同时调整系统协议栈（新版停止代理会自动恢复）。proxyGoogle 仅在应用白名单模式下生效。">
      <Row icon="wifi" iconColor="blue" title="UDP 流量代理" sub="游戏、语音与 QUIC 连接的 UDP 转发" clickable @click="toggleCfg('udp', true)">
        <template #right><Switch :checked="cfgVal('udp') === 'true'" :disabled="cfgBusy('udp')" @change="(v) => S.setClashVar('udp', String(v), true)" /></template>
      </Row>
      <Row icon="globe" iconColor="teal" title="禁用 IPv6" sub="关闭内核外 IPv6 以避免双栈泄漏" clickable @click="toggleCfg('disable_ipv6', true)">
        <template #right><Switch :checked="cfgVal('disable_ipv6') === 'true'" :disabled="cfgBusy('disable_ipv6')" @change="(v) => S.setClashVar('disable_ipv6', String(v), true)" /></template>
      </Row>
      <Row icon="cloud" iconColor="orange" title="自动代理 Google 系应用" sub="白名单模式下将 Google 应用加入代理列表" clickable @click="toggleCfg('proxyGoogle', true)">
        <template #right><Switch :checked="cfgVal('proxyGoogle') === 'true'" :disabled="cfgBusy('proxyGoogle')" @change="(v) => S.setClashVar('proxyGoogle', String(v), true)" /></template>
      </Row>
      <Row icon="clock" iconColor="purple" title="开机自启动" sub="设备重启完成并联网后自动拉起内核" clickable @click="toggleCfg('self_start', false)">
        <template #right><Switch :checked="cfgVal('self_start') === 'true'" :disabled="cfgBusy('self_start')" @change="(v) => S.setClashVar('self_start', String(v), false)" /></template>
      </Row>
      <Row icon="layers" iconColor="green" title="自动更新订阅" sub="每天 08:00 定时拉取订阅节点" clickable @click="toggleCfg('auto_updateSubcript', true)">
        <template #right><Switch :checked="cfgVal('auto_updateSubcript') === 'true'" :disabled="cfgBusy('auto_updateSubcript')" @change="(v) => S.setClashVar('auto_updateSubcript', String(v), true)" /></template>
      </Row>
    </Group>
    <Group title="快捷维护">
      <Row icon="refresh" iconColor="blue" title="重载配置文件" sub="通过预检后热重载，不中断现有连接" arrow @click="doReload" />
      <Row icon="power" iconColor="orange" title="重启内核与规则" sub="完整停止并重新应用 iptables / TUN 规则" arrow @click="() => { if (!S.busyKeys.value.has('restart')) S.restartCore(); }">
        <template #right><span v-if="S.busyKeys.value.has('restart')" style="display:inline-flex;align-items:center;gap:6px;color:var(--accent);font-size:13px"><Spinner :size="15" /> 重启中…</span></template>
      </Row>
      <Row icon="panel" iconColor="purple" title="打开网页面板" sub="在内核内置 zashboard 中查看连接与规则" arrow @click="S.openPanel('zashboard')" />
      <Row icon="shield" iconColor="green" title="一键运行自检" sub="检查配置语法、进程端口、接管规则与出口" arrow @click="handleSelftest" />
    </Group>
    <Group title="运行环境" className="mb-10">
      <Row title="设备与系统" :sub="`${S.snap.value?.model || ''} · ${S.snap.value?.osName || 'Android'} ${S.snap.value?.android || ''}`"><template #right><span class="rv-muted">{{ S.snap.value?.kernel?.split('-')[0] }}</span></template></Row>
      <Row title="Root 权限框架" :sub="S.snap.value?.rootFw || 'KernelSU'"><template #right><span class="rv-muted">{{ S.snap.value?.rootVer }}</span></template></Row>
      <Row title="模块与内核版本" :sub="`akashaProxy ${S.snap.value?.moduleVersion || ''}`"><template #right><span :class="['badge', S.running.value ? 'b-green' : 'b-gray']">{{ S.running.value ? '已连接' : '离线' }}</span></template></Row>
      <Row title="应用分流模式" :sub="S.modeValue.value === 'blacklist' ? '黑名单：列表内应用绕过代理' : S.modeValue.value === 'whitelist' ? '白名单：仅列表内应用走代理' : `模式：${S.modeValue.value}`" arrow @click="props.goTab('tools')" />
    </Group>
    <div class="footer-note">{{ mounted && S.isDemo ? '预览演示模式 · 正在展示完整交互与模拟数据（真机 WebUI 会自动连接真实内核）' : 'akashaProxy · HyperOS 风格 WebUI' }}</div>
  </div>
</template>
