<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ToggleSwitch from './ToggleSwitch.vue'

const props = defineProps({
  group: { type: Object, required: true }
})

const emit = defineEmits(['toggle', 'edit', 'reset-token', 'delete', 'qr', 'copied'])

const target = ref('auto')
const menuOpen = ref(false)
const menuRoot = ref(null)

function closeMenu() {
  menuOpen.value = false
}

// 点击菜单外部或按 Esc 都能直接收起菜单，不必再点「编辑订阅组」绕一圈。
function onDocumentClick(event) {
  if (!menuOpen.value) return
  if (menuRoot.value && !menuRoot.value.contains(event.target)) closeMenu()
}

function onKeydown(event) {
  if (event.key === 'Escape' && menuOpen.value) closeMenu()
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onKeydown)
})

const formats = [
  { value: 'auto', label: '自动' },
  { value: 'clash', label: 'Clash' },
  { value: 'singbox', label: 'Sing-Box' },
  { value: 'quanx', label: 'Quantumult X' },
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
    class="glass-panel group relative flex flex-col rounded-[1.375rem] p-5 transition duration-200 hover:-translate-y-0.5"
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
              ? 'bg-sand-soft text-sand'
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

    <div ref="menuRoot" class="mt-4 flex items-center justify-end gap-1">
      <button
        type="button"
        class="btn btn-ghost px-2 py-1 text-xs"
        data-test="group-menu-trigger"
        :aria-expanded="menuOpen"
        aria-haspopup="menu"
        title="更多操作"
        @click="menuOpen = !menuOpen"
      >
        ⋯
      </button>
      <div
        v-if="menuOpen"
        role="menu"
        class="glass-panel-strong absolute right-5 top-14 z-20 w-36 overflow-hidden rounded-xl py-1 text-xs"
      >
        <button
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left text-muted transition hover:bg-surface-soft hover:text-ink"
          @click="menuOpen = false; emit('edit', group)"
        >
          编辑订阅组
        </button>
        <button
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left text-muted transition hover:bg-surface-soft hover:text-ink"
          @click="menuOpen = false; emit('reset-token', group)"
        >
          重置 Token
        </button>
        <button
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left text-warn transition hover:bg-warn-soft"
          @click="menuOpen = false; emit('delete', group)"
        >
          删除订阅组
        </button>
        <button
          type="button"
          role="menuitem"
          class="block w-full border-t border-line px-3 py-2 text-left text-muted transition hover:bg-surface-soft hover:text-ink"
          data-test="close-group-menu"
          @click="closeMenu"
        >
          关闭菜单
        </button>
      </div>
    </div>

    <div class="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-4">
      <select v-model="target" class="field w-auto py-1.5 text-xs" data-test="format-select">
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
