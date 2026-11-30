<script setup>
defineProps({
  view: { type: String, required: true },
  dark: { type: Boolean, required: true }
})

const emit = defineEmits(['change-view', 'toggle-theme', 'logout'])

const tabs = [
  { key: 'groups', label: '订阅组' },
  { key: 'subs', label: '机场源' },
  { key: 'nodes', label: '单节点' },
  { key: 'settings', label: '设置' }
]
</script>

<template>
  <header
    class="fixed inset-x-0 top-0 z-40 border-b border-line bg-surface/70 backdrop-blur-xl"
  >
    <div class="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
      <div class="flex items-center gap-2 pr-1">
        <span
          class="flex h-8 w-8 items-center justify-center rounded-xl bg-brand text-sm font-semibold text-white"
        >
          聚
        </span>
        <span class="hidden text-sm font-semibold tracking-wide sm:inline">订阅聚合控制台</span>
      </div>

      <nav class="flex flex-1 justify-center">
        <div
          class="scroll-thin flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-surface-soft p-1"
        >
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="rounded-full px-3 py-1.5 text-xs font-medium transition sm:px-4 sm:text-sm"
            :class="
              view === tab.key
                ? 'bg-brand text-white shadow-sm'
                : 'text-muted hover:bg-surface hover:text-ink'
            "
            @click="emit('change-view', tab.key)"
          >
            {{ tab.label }}
          </button>
        </div>
      </nav>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-muted transition hover:text-ink"
          :title="dark ? '切换到浅色模式' : '切换到夜间模式'"
          :aria-label="dark ? '切换到浅色模式' : '切换到夜间模式'"
          @click="emit('toggle-theme')"
        >
          <span v-if="dark" aria-hidden="true">☾</span>
          <span v-else aria-hidden="true">☀</span>
        </button>
        <button type="button" class="btn btn-ghost" @click="emit('logout')">退出</button>
      </div>
    </div>
  </header>
</template>
