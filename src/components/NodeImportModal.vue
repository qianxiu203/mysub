<script setup>
import { inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import AppIcon from './AppIcon.vue'

const emit = defineEmits(['close', 'imported'])
const notify = inject('notify')

const rawText = ref('')
const submitting = ref(false)

function onKeydown(event) {
  if (event.key === 'Escape' && !submitting.value) emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

async function submit() {
  if (submitting.value) return
  if (!rawText.value.trim()) {
    notify('请粘贴需要导入的节点内容', 'error')
    return
  }
  submitting.value = true
  try {
    const result = await api.importNodes(rawText.value)
    const skipped = result.skipped || 0
    notify(`导入完成：成功 ${result.imported} 条，跳过 ${skipped} 条`, 'success')
    emit('imported')
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-end justify-center bg-[#2b2a24]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6" @click.self="emit('close')">
    <div
      class="glass-panel-strong flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[1.375rem] sm:rounded-[1.375rem]"
    >
      <header class="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 class="text-sm font-semibold">批量粘贴导入</h2>
        <button
          type="button"
          class="btn btn-ghost px-2 py-1"
          aria-label="关闭"
          data-test="node-import-close"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="15" />
        </button>
      </header>

      <div class="scroll-thin flex-1 overflow-y-auto px-5 py-4">
        <p class="mb-3 text-xs leading-relaxed text-muted">
          支持 vless://、vmess://、trojan://、ss://、hysteria2://、hy2://、tuic://、anytls://
          多条分享链接逐行粘贴，也可直接粘贴整段 Base64 订阅文本，系统会自动解码拆分。
        </p>
        <textarea
          v-model="rawText"
          class="field scroll-thin min-h-64 resize-y font-mono text-xs leading-relaxed"
          placeholder="vless://uuid@server:443?...#节点名&#10;ss://..."
          spellcheck="false"
        />
      </div>

      <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
        <button type="button" class="btn btn-ghost" @click="emit('close')">取消</button>
        <button type="button" class="btn btn-primary" :disabled="submitting" @click="submit">
          {{ submitting ? '导入中…' : '开始导入' }}
        </button>
      </footer>
    </div>
  </div>
</template>
