<script setup lang="ts">
import { MiuixSwitch } from 'miuix-vue';
defineProps<{ checked: boolean; label?: string; disabled?: boolean }>();
const emit = defineEmits<{ (e: 'change', v: boolean): void }>();
</script>
<template>
  <MiuixSwitch :model-value="checked" :disabled="disabled" @change="(v: boolean) => emit('change', v)" />
</template>
