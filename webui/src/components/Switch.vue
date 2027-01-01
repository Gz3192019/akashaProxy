<script setup lang="ts">
import { computed } from 'vue';
import { MiuixSwitch } from 'miuix-vue';
import * as S from '../lib/store';
const props = defineProps<{ checked: boolean; label?: string; disabled?: boolean }>();
const emit = defineEmits<{ (e: 'change', v: boolean): void }>();
// 切换明暗/强调色时重建开关，让 motion-v 重新解析 CSS 变量颜色（避免轨道颜色停留在旧值）
const renderKey = computed(() => `${S.themeMode.value}-${S.isDarkResolved.value}-${S.accent.value}`);
function onOuterTap() {
  if (!props.disabled) emit('change', !props.checked);
}
</script>
<template>
  <span :class="['switch-slot', { 'switch-disabled': disabled }]" :aria-label="label" @click="onOuterTap">
    <span class="switch-inner" @click.stop>
      <MiuixSwitch :key="renderKey" :model-value="checked" :disabled="disabled" @change="(v: boolean) => emit('change', v)" />
    </span>
  </span>
</template>
