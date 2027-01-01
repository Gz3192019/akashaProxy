<script setup lang="ts">
withDefaults(defineProps<{ size?: number; light?: boolean }>(), { size: 16 });
</script>
<template><span class="spin" :class="{ 'spin-light': light }" :style="{ width: size + 'px', height: size + 'px' }" /></template>
