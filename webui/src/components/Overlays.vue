<script setup lang="ts">
import { watch } from 'vue';
import { toasts, confirmSpec, closeConfirm, sheet } from '../lib/store';
watch(() => !!sheet.value || !!confirmSpec.value, (open) => { document.body.style.overflow = open ? 'hidden' : ''; }, { immediate: true });
function triggerAction(t: { id: number; onAction?: () => void }) {
  toasts.value = toasts.value.filter((x) => x.id !== t.id);
  t.onAction?.();
}
</script>
<template>
  <div class="toast-wrap" aria-live="polite">
    <div v-for="t in toasts.slice(-2)" :key="t.id" class="toast-item">
      <span class="toast-text">{{ t.text }}</span>
      <button v-if="t.actionLabel" type="button" class="toast-act" @click="triggerAction(t)">{{ t.actionLabel }}</button>
    </div>
  </div>
  <div v-if="confirmSpec" class="overlay-root">
    <div class="sheet-backdrop" @click="closeConfirm" />
    <div class="bottom-sheet action-card" role="dialog" aria-modal="true">
      <div class="sheet-handle-wrap"><div class="sheet-handle" /></div>
      <div class="as-body">
        <div class="as-title">{{ confirmSpec.title }}</div>
        <div class="as-msg">{{ confirmSpec.message }}</div>
      </div>
      <div class="as-btns">
        <button type="button" :class="['as-primary', { danger: confirmSpec.danger }]" @click="confirmSpec.onConfirm(); closeConfirm()">{{ confirmSpec.confirmText }}</button>
        <button type="button" class="as-cancel" @click="closeConfirm">取消</button>
      </div>
    </div>
  </div>
</template>
