<script setup lang="ts">
import { computed } from 'vue';
const props = defineProps<{ delay?: number | null; text?: string }>();
const cls = computed(() => { const d = props.delay ?? null; return d === null || d <= 0 ? 'bad' : d < 120 ? 'fast' : d < 260 ? 'ok' : 'slow'; });
const label = computed(() => props.text ?? ((props.delay ?? 0) > 0 ? `${props.delay}ms` : '未测'));
</script>
<template>
  <span class="delay-wrap"><span :class="['dot', `d-${cls}`]" /><span :class="['delay-num', `d-txt-${cls}`]">{{ label }}</span></span>
</template>
