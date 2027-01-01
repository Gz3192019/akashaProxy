<script setup lang="ts">
import { computed } from 'vue';
const props = withDefaults(defineProps<{ options: Array<{ value: string; label: string }>; value: string; size?: string }>(), { size: 'md' });
const emit = defineEmits<{ (e: 'change', v: string): void }>();
const idx = computed(() => Math.max(0, props.options.findIndex((o) => o.value === props.value)));
</script>
<template>
  <div :class="['seg', `seg-${size}`]">
    <div class="seg-thumb" :style="{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${idx * 100}%)` }" />
    <button v-for="o in options" :key="o.value" type="button" :class="['seg-item', { on: o.value === value }]" @click="emit('change', o.value)">
      <span>{{ o.label }}</span>
    </button>
  </div>
</template>
