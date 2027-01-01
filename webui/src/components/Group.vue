<script setup lang="ts">
withDefaults(defineProps<{ title?: string; footer?: string; className?: string }>(), { className: '' });
</script>
<template>
  <div :class="['group', className]">
    <div v-if="title || $slots.title" class="g-title">
      <span><slot name="title">{{ title }}</slot></span>
      <span v-if="$slots.right" class="g-title-right"><slot name="right" /></span>
    </div>
    <div class="card"><slot /></div>
    <div v-if="footer || $slots.footer" class="g-footer"><slot name="footer">{{ footer }}</slot></div>
  </div>
</template>
