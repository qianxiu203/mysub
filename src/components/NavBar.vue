<script setup>
import AppIcon from './AppIcon.vue'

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
      class="glass-panel-strong mx-auto flex w-full max-w-6xl items-center gap-2 rounded-2xl px-2.5 py-2 sm:gap-3 sm:rounded-[1.375rem] sm:px-4"
    >
      <div class="flex shrink-0 items-center gap-2">
        <span
          class="flex h-8 w-8 items-center justify-center rounded-xl bg-brand text-sm font-semibold text-on-brand"
          aria-hidden="true"
        >
          聚
        </span>
        <span class="hidden text-sm font-semibold tracking-wide sm:inline">订阅聚合控制台</span>
      </div>

      <!-- 单行导航：移动端横向滑动，桌面端居中展开，避免首屏被两行导航挤占 -->
      <nav class="min-w-0 flex-1">
        <div
          class="scroll-thin mx-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-surface-soft/80 p-1"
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
            :data-test="`nav-tab-${tab.key}`"
            :aria-current="view === tab.key ? 'page' : undefined"
            @click="emit('change-view', tab.key)"
          >
            {{ tab.label }}
          </button>
        </div>
      </nav>

      <div class="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface/70 text-muted transition hover:text-ink"
          :title="dark ? '切换到浅色模式' : '切换到夜间模式'"
          :aria-label="dark ? '切换到浅色模式' : '切换到夜间模式'"
          data-test="theme-toggle"
          @click="emit('toggle-theme')"
        >
          <AppIcon :name="dark ? 'moon' : 'sun'" :size="16" />
        </button>
        <button
          type="button"
          class="btn btn-ghost px-2 sm:px-3"
          title="退出登录"
          aria-label="退出登录"
          data-test="logout-button"
          @click="emit('logout')"
        >
          <AppIcon name="logout" :size="15" />
          <span class="hidden sm:inline">退出</span>
        </button>
      </div>
    </div>
  </header>
</template>
