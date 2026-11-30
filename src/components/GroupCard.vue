<script setup>
import { computed, ref } from 'vue'
import ToggleSwitch from './ToggleSwitch.vue'

const props = defineProps({
  group: { type: Object, required: true }
})

const emit = defineEmits(['toggle', 'edit', 'reset-token', 'delete', 'qr', 'copied'])

const target = ref('auto')
const menuOpen = ref(false)

const formats = [
  { value: 'auto', label: '自动' },
  { value: 'clash', label: 'Clash' },
  { value: 'singbox', label: 'Sing-Box' },
  { value: 'base64', label: 'Base64' },
  { value: 'surge', label: 'Surge' },
  { value: 'loon', label: 'Loon' }
]

const link = computed(() => {
  const base = `${window.location.origin}/sub/${props.group.token}`
  return target.value === 'auto' ? base : `${base}?target=${target.value}`
})

const engineLabel = computed(() => (props.group.converter_mode === 'external' ? '第三方' : '自研'))

async function copyLink() {
  const value = link.value
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value)
    } else {
      const area = document.createElement('textarea')
      area.value = value
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      document.body.removeChild(area)
    }
    emit('copied', value)
  } catch {
    emit('copied', value)
  }
}

function importClash() {
  const url = `clash://install-config?url=${encodeURIComponent(link.value)}`
  window.location.href = url
}
</script>

<template>
  <article
    class="group relative flex flex-col rounded-2xl border border-line bg-surface p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lg card-shadow"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="truncate text-base font-semibold" :title="group.name">{{ group.name }}</h3>
        <p class="mt-1 text-xs text-muted">
          含 {{ group.stats.sub_count }} 个机场 · {{ group.stats.node_count }} 个单节点
        </p>
      </div>

      <div class="flex items-center gap-2">
        <span
          class="rounded-full px-2 py-0.5 text-[11px] font-medium"
          :class="
            engineLabel === '第三方'
              ? 'bg-violet-soft text-violet-600 dark:text-violet-300'
              : 'bg-brand-soft text-brand'
          "
        >
          {{ engineLabel }}
        </span>
        <ToggleSwitch
          :model-value="Number(group.enabled) === 1"
          :label="`启用订阅组 ${group.name}`"
          @update:model-value="emit('toggle', $event)"
        />
      </div>
    </div>

    <div class="mt-4 flex items-center justify-end gap-1">
      <button type="button" class="btn btn-ghost px-2 py-1 text-xs" @click="menuOpen = !menuOpen">
        ⋯
      </button>
      <div
        v-if="menuOpen"
        class="absolute right-5 top-14 z-20 w-36 overflow-hidden rounded-xl border border-line bg-surface py-1 text-xs shadow-lg card-shadow"
      >
        <button
          type="button"
          class="block w-full px-3 py-2 text-left text-muted transition hover:bg-surface-soft hover:text-ink"
          @click="menuOpen = false; emit('edit', group)"
        >
          编辑订阅组
        </button>
        <button
          type="button"
          class="block w-full px-3 py-2 text-left text-muted transition hover:bg-surface-soft hover:text-ink"
          @click="menuOpen = false; emit('reset-token', group)"
        >
          重置 Token
        </button>
        <button
          type="button"
          class="block w-full px-3 py-2 text-left text-warn transition hover:bg-warn-soft"
          @click="menuOpen = false; emit('delete', group)"
        >
          删除订阅组
        </button>
      </div>
    </div>

    <div class="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-4">
      <select v-model="target" class="field w-auto py-1.5 text-xs">
        <option v-for="item in formats" :key="item.value" :value="item.value">
          {{ item.label }}
        </option>
      </select>
      <button type="button" class="btn btn-ghost" @click="copyLink">复制链接</button>
      <button type="button" class="btn btn-ghost" @click="emit('qr', { group, link: link })">
        二维码
      </button>
      <button type="button" class="btn btn-primary" @click="importClash">导入 Clash</button>
    </div>
  </article>
</template>
