<script setup lang="ts">
import { computed, onMounted, onActivated, ref } from 'vue';
import * as S from '../lib/store';
import Icon from '../components/Icon.vue';
import BottomSheet from '../components/BottomSheet.vue';
import Btn from '../components/Btn.vue';
import Group from '../components/Group.vue';
import Row from '../components/Row.vue';
import Seg from '../components/Seg.vue';
import Spinner from '../components/Spinner.vue';
import type { AccentKey, ThemeMode } from '../lib/types';
const mounted = ref(false); onMounted(() => { mounted.value = true; void S.loadLogs(); });
onActivated(() => { if (mounted.value && !S.isDemo) void S.loadLogs(); });
const showRaw = ref(false); const logKw = ref(''); const logOnlyErr = ref(false);
const filteredLogs = computed(() => S.logText.value.split('\n').filter((l) => {
  if (!l.trim()) return false;
  if (logOnlyErr.value && !/err|warn|fail|error/i.test(l)) return false;
  if (logKw.value.trim() && !l.toLowerCase().includes(logKw.value.trim().toLowerCase())) return false;
  return true;
}));
const logCls = (line: string) => /err|fail|错误|失败/i.test(line) ? 'l-err' : /warn/i.test(line) ? 'l-warn' : 'l-info';
function copyText(t: string, label: string) {
  try { if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(() => S.pushToast(`已复制${label}`)); else S.pushToast('当前 WebView 不支持剪贴板接口'); }
  catch { S.pushToast('复制失败'); }
}
const themeOpts = [{ value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }, { value: 'system', label: '跟随系统' }];
const accents: AccentKey[] = ['blue', 'green', 'orange', 'purple'];
function confirmResetCache() {
  S.askConfirm({ title: '重置节点选择缓存？', message: '将删除 cache.db 中记忆的节点选择与 fake-ip 映射，重启内核后所有分组恢复配置默认项。', confirmText: '确认重置', danger: true, onConfirm: () => { void S.resetKernelCache(); } });
}
</script>
<template>
  <div class="tab-stack">
    <div class="selftest-card">
      <div class="st-head">
        <div class="st-icon"><Icon name="shield" :size="24" /></div>
        <div class="st-title-wrap"><div class="st-title">一键运行自检</div><div class="st-sub">文件一致性 · 配置语法 · 端口与接管规则 · 出口连通</div></div>
        <Btn variant="primary" size="sm" :loading="S.busyKeys.value.has('selftest')" @click="S.runSelftest()">{{ S.selftest.value ? '重新自检' : '开始自检' }}</Btn>
      </div>
      <div v-if="S.selftest.value" class="st-result">
        <div class="st-pills">
          <span class="st-pill ok"><Icon name="check" :size="13" :stroke="2.6" />通过 {{ S.selftest.value.pass }}</span>
          <span class="st-pill warn">警告 {{ S.selftest.value.warn }}</span>
          <span :class="['st-pill', S.selftest.value.fail ? 'bad' : 'muted']">失败 {{ S.selftest.value.fail }}</span>
        </div>
        <div class="st-list">
          <div v-if="S.selftest.value.items.filter((i) => i.kind !== 'pass').length === 0" class="st-all-ok"><Icon name="check" :size="16" />全部检查通过，没有发现失败或警告项</div>
          <div v-for="(it, i) in S.selftest.value.items.filter((x) => x.kind !== 'pass')" :key="i" :class="['st-line', it.kind]"><span :class="['st-dot', it.kind]" /><span>{{ it.text }}</span></div>
        </div>
        <button type="button" class="st-raw-toggle" @click="showRaw = !showRaw">{{ showRaw ? '收起完整自检输出' : '展开查看全部通过项与原始输出' }}<Icon name="chevronD" :size="14" /></button>
        <pre v-if="showRaw" class="st-raw">{{ S.selftest.value.raw }}</pre>
      </div>
    </div>
    <Group title="内核与面板">
      <Row icon="cpu" iconColor="blue" title="内核版本" sub="Mihomo Meta · arm64"><template #right><span class="kv-val">{{ S.snap.value?.mihomoVersion || '读取中…' }}</span></template></Row>
      <div class="inner-btn-pair">
        <Btn variant="soft" :loading="S.busyKeys.value.has('rollback')" @click="S.rollbackKernel()">回滚上一版内核</Btn>
        <Btn variant="soft" @click="S.pushToast('当前内核已是最新稳定版（演示）')">检查内核更新</Btn>
      </div>
      <Row icon="panel" iconColor="purple" title="zashboard 控制面板" sub="查看连接详情、规则命中与完整策略树" arrow @click="S.openPanel('zashboard')" />
      <Row icon="link" iconColor="teal" title="复制控制面板地址" clickable @click="copyText(`http://127.0.0.1:${S.snap.value?.panelPort || 9090}/ui/`, '面板地址')">
        <template #right><span class="kv-val">127.0.0.1:{{ S.snap.value?.panelPort || 9090 }}</span></template>
      </Row>
    </Group>
    <Group title="运行日志" footer="新版脚本在停止代理后不再清空 run.logs，并限制日志体积在 2MB 以内自动滚动截断。">
      <template #right><button type="button" class="text-link" @click="S.loadLogs()">刷新</button></template>
      <div class="term-card">
        <div class="term-toolbar">
          <input class="term-search" v-model="logKw" placeholder="过滤日志关键字…" />
          <button type="button" :class="['term-chip', { on: logOnlyErr }]" @click="logOnlyErr = !logOnlyErr">只看告警/错误</button>
          <button type="button" class="term-chip" @click="copyText(S.logText.value, '日志')">复制</button>
        </div>
        <div class="term-scroll">
          <div v-if="filteredLogs.length === 0" class="term-empty">没有匹配的日志内容</div>
          <div v-for="(line, i) in filteredLogs" :key="i" :class="['term-line', logCls(line)]">{{ line }}</div>
        </div>
      </div>
    </Group>
    <Group title="备份与恢复" footer="备份打包 config.yaml、clash.config、packages.list 与 rule.yaml 到内部存储 Download 目录。">
      <Row icon="download" iconColor="blue" title="立即备份当前配置" arrow @click="S.doBackup()" />
      <Row icon="restore" iconColor="green" title="从备份恢复" sub="恢复前自动另存当前配置，选择指定时间点的备份" arrow @click="() => { void S.loadBackups(); S.openSheet({ kind: 'restore' }); }" />
    </Group>
    <Group title="缓存与存储" footer="「清理临时缓存」只删除临时 IP 与 Google 列表文件；如需清除已记忆的节点选择（store-selected），请使用第二项。">
      <Row icon="trash" iconColor="gray" title="清理临时缓存文件" arrow @click="S.clearTempCache()" />
      <Row icon="refresh" iconColor="red" title="重置节点选择缓存" sub="删除 cache.db，清空已记忆节点与 fake-ip 记录" danger arrow @click="confirmResetCache" />
    </Group>
    <Group title="外观与主题" footer="支持浅色、深色与跟随系统；主题色会同步应用到开关、按钮、高亮与状态主卡渐变。">
      <div class="pad-14 pb-6"><Seg :options="themeOpts" :value="S.themeMode.value" @change="(m) => S.setThemeMode(m as ThemeMode)" /></div>
      <Row icon="palette" iconColor="purple" title="主题强调色">
        <template #right>
          <div class="accent-dots">
            <button v-for="k in accents" :key="k" type="button" :aria-label="k" :class="['accent-dot', `ac-${k}`, { on: S.accent.value === k }]" @click="S.setAccent(k)"><Icon v-if="S.accent.value === k" name="check" :size="13" :stroke="3" /></button>
          </div>
        </template>
      </Row>
    </Group>
    <div v-if="mounted && !S.isDemo" class="footer-note">长按模块图标可在 KernelSU 管理器中重新进入 WebUI</div>
  </div>
</template>

