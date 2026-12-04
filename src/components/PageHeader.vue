<script setup>
// 页面标题栏：左侧标题 + 现状摘要，右侧放页面级操作。
defineProps({
  title: { type: String, required: true },
  summary: { type: String, default: '' },
  description: { type: String, default: '' }
})
</script>

<template>
  <header class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
    <div class="min-w-0">
      <h1 class="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{{ title }}</h1>
      <p v-if="summary" class="mt-1.5 text-xs text-muted tabular-nums" data-test="page-summary">
        {{ summary }}
      </p>
      <p v-else-if="description" class="mt-1.5 text-xs leading-relaxed text-muted">{{ description }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </header>
</template>
