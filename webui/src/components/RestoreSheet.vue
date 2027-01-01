<script setup lang="ts">
import { onMounted } from 'vue';
import * as S from '../lib/store';
import Icon from './Icon.vue';
import BottomSheet from './BottomSheet.vue';
import Btn from './Btn.vue';
const emit = defineEmits<{ (e: 'close'): void }>();
onMounted(() => { void S.loadBackups(); });
function restore(b: { path: string; name: string }) {
  emit('close');
  setTimeout(() => S.askConfirm({
    title: `恢复备份 ${b.name}？`,
    message: '将用该备份覆盖 config.yaml、clash.config 与 packages.list（当前配置会先另存为 config.yaml.before_restore），随后自动重启内核生效。',
    confirmText: '确认恢复',
    onConfirm: () => { void S.restoreBackup(b.path); },
  }), 260);
}
</script>
<template>
  <BottomSheet title="选择要恢复的备份" subtitle="恢复操作会先备份当前 config.yaml，然后自动重启内核" @close="emit('close')">
    <div class="backup-list">
      <div v-if="!S.backups.value.length" class="empty-tip">Download 目录下还没有 akasha-backup 备份文件</div>
      <div v-for="b in S.backups.value" :key="b.path" class="backup-row">
        <div class="bk-icon"><Icon name="file" :size="20" /></div>
        <div class="row-main"><div class="cand-name">{{ b.name }}</div><div class="cand-pkg">{{ b.mtimeText }} · {{ b.sizeText }}</div></div>
        <Btn variant="soft" size="sm" @click="restore(b)">恢复</Btn>
      </div>
    </div>
  </BottomSheet>
</template>
