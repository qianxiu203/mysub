<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'

// 自绘确认弹窗：替代浏览器原生 confirm，与玻璃面板风格保持一致。
const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '确认操作' },
  message: { type: String, default: '' },
  detail: { type: Array, default: () => [] },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '取消' },
  tone: { type: String, default: 'danger' },
  // 传入名称时，用户必须原样输入该名称才能确认，用于删除订阅组这类重操作。
  requireText: { type: String, default: '' }
})

const emit = defineEmits(['confirm', 'cancel'])

const input = ref('')
const inputRef = ref(null)

watch(
  () => props.open,
  async (value) => {
    if (!value) return
    input.value = ''
    await nextTick()
    if (props.requireText) inputRef.value?.focus()
  }
)

function onKeydown(event) {
  if (event.key === 'Escape' && props.open) emit('cancel')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

function confirmDisabled() {
  return Boolean(props.requireText) && input.value.trim() !== props.requireText
}

function submit() {
  if (confirmDisabled()) return
  emit('confirm')
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[60] flex items-end justify-center bg-[#2b2a24]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6"
    @click.self="emit('cancel')"
  >
    <div
      class="glass-panel-strong w-full max-w-sm rounded-t-[1.375rem] p-5 sm:rounded-[1.375rem]"
      role="alertdialog"
      aria-modal="true"
      :aria-label="title"
      data-test="confirm-modal"
    >
      <div class="flex items-start gap-3">
        <span
          class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
          :class="tone === 'danger' ? 'bg-warn-soft text-warn' : 'bg-brand-soft text-brand'"
        >
          <AppIcon :name="tone === 'danger' ? 'alert' : 'check'" :size="16" />
        </span>
        <div class="min-w-0">
          <h2 class="text-sm font-semibold">{{ title }}</h2>
          <p v-if="message" class="mt-1.5 text-xs leading-relaxed text-muted">{{ message }}</p>
        </div>
      </div>

      <ul v-if="detail.length" class="mt-3 space-y-1 rounded-xl border border-line bg-surface-soft px-3 py-2.5">
        <li v-for="item in detail" :key="item" class="text-[11px] leading-relaxed text-muted">
          · {{ item }}
        </li>
      </ul>

      <label v-if="requireText" class="mt-3 block">
        <span class="mb-1.5 block text-xs font-medium text-muted">请输入「{{ requireText }}」以确认</span>
        <input
          ref="inputRef"
          v-model="input"
          class="field"
          :placeholder="requireText"
          autocomplete="off"
          data-test="confirm-modal-input"
          @keydown.enter.prevent="submit"
        />
      </label>

      <div class="mt-5 flex justify-end gap-2">
        <button
          type="button"
          class="btn btn-ghost"
          data-test="confirm-modal-cancel"
          @click="emit('cancel')"
        >
          {{ cancelText }}
        </button>
        <button
          type="button"
          class="btn"
          :class="tone === 'danger' ? 'btn-danger' : 'btn-primary'"
          :disabled="confirmDisabled()"
          data-test="confirm-modal-ok"
          @click="submit"
        >
          {{ confirmText }}
        </button>
      </div>
    </div>
  </div>
</template>
