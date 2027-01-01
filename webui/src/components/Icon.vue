<script setup lang="ts">
import { computed } from 'vue';
import { ICON_PATHS } from '../lib/icons';
const props = withDefaults(defineProps<{ name: string; size?: number; stroke?: number; className?: string }>(), { size: 20, stroke: 1.9 });
const html = computed(() => ICON_PATHS[props.name] || ICON_PATHS.grid);
</script>
<template>
  <svg :class="className" :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="stroke" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="html" />
</template>
