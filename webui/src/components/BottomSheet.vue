<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import Icon from './Icon.vue';
const props = defineProps<{ title: string; subtitle?: string; tall?: boolean }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const closing = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
function close() {
  if (closing.value) return;
  closing.value = true;
  timer = setTimeout(() => emit('close'), 220);
}
function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(); }
onMounted(() => { window.addEventListener('aka:sheet-back', close); window.addEventListener('keydown', onKey); });
onBeforeUnmount(() => { window.removeEventListener('aka:sheet-back', close); window.removeEventListener('keydown', onKey); if (timer) clearTimeout(timer); });
</script>
<template>
  <div :class="['overlay-root', { closing }]">
    <div class="sheet-backdrop" @click="close" />
    <div :class="['bottom-sheet', { 'sheet-tall': tall }]" role="dialog" aria-modal="true">
      <div class="sheet-handle-wrap" @click="close"><div class="sheet-handle" /></div>
      <div class="sheet-head">
        <div class="sheet-head-text">
          <div class="sheet-title">{{ title }}</div>
          <div v-if="subtitle" class="sheet-subtitle">{{ subtitle }}</div>
        </div>
        <slot name="headRight" />
        <button type="button" class="sheet-close" @click="close" aria-label="关闭"><Icon name="close" :size="16" :stroke="2.2" /></button>
      </div>
      <div class="sheet-body"><slot /></div>
      <div v-if="$slots.footer" class="sheet-footer"><slot name="footer" /></div>
    </div>
  </div>
</template>
