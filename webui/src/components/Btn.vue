<script setup lang="ts">
import Icon from './Icon.vue';
import Spinner from './Spinner.vue';
withDefaults(defineProps<{ variant?: string; size?: string; loading?: boolean; icon?: string; disabled?: boolean }>(), { variant: 'soft', size: 'md' });
</script>
<template>
  <button type="button" :class="['btn', `btn-${variant}`, `btn-${size}`]" :disabled="disabled || loading" @click="$emit('click')">
    <Spinner v-if="loading" :size="size === 'sm' ? 13 : 15" :light="variant === 'primary' || variant === 'danger'" />
    <Icon v-else-if="icon" :name="icon" :size="size === 'sm' ? 15 : 17" />
    <span><slot /></span>
  </button>
</template>
