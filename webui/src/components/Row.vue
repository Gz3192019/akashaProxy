<script setup lang="ts">
import Icon from './Icon.vue';
withDefaults(defineProps<{ icon?: string; iconColor?: string; title?: string; sub?: string; arrow?: boolean; danger?: boolean; clickable?: boolean }>(), { iconColor: 'blue' });
const emit = defineEmits<{ (e: 'click'): void }>();
</script>
<template>
  <div :class="['row', { pressable: clickable || $attrs.onClick }]" @click="emit('click')">
    <div v-if="icon" :class="['row-icon', `c-${iconColor}`]"><Icon :name="icon" :size="20" /></div>
    <div class="row-main">
      <div :class="['row-title', { 'text-danger': danger }]">{{ title }}</div>
      <div v-if="sub || $slots.sub" class="row-sub"><slot name="sub">{{ sub }}</slot></div>
    </div>
    <div v-if="$slots.right" class="row-right"><slot name="right" /></div>
    <span v-if="arrow" class="chevron"><Icon name="chevronR" :size="18" :stroke="2" /></span>
  </div>
</template>
