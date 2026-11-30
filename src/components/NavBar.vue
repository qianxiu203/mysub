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
  <header class="fixed inset-x-0 top-0 z-40 px-3 pt-3 sm:px-6 sm:pt-4">
    <div
      class="glass-panel-strong mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-3 py-2.5 sm:flex-nowrap sm:rounded-[1.375rem] sm:px-4"
    >
      <div class="flex shrink-0 items-center gap-2 pr-1">
        <span
          class="flex h-8 w-8 items-center justify-center rounded-xl bg-brand text-sm font-semibold text-on-brand"
        >
          聚
        </span>
        <span class="hidden text-sm font-semibold tracking-wide sm:inline">订阅聚合控制台</span>
      </div>

      <nav class="order-last flex w-full min-w-0 justify-center sm:order-none sm:w-auto sm:flex-1">
        <div
          class="scroll-thin flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-surface-soft/80 p-1"
        >
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition sm:px-4 sm:text-sm"
            :class="
              view === tab.key
                ? 'bg-brand text-on-brand shadow-sm'
                : 'text-muted hover:bg-surface-soft hover:text-ink'
            "
            @click="emit('change-view', tab.key)"
          >
            {{ tab.label }}
          </button>
        </div>
      </nav>

      <div class="ml-auto flex shrink-0 items-center gap-2 sm:ml-0">
        <button
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface/70 text-muted transition hover:text-ink"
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
