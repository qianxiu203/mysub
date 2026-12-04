<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import QRCode from 'qrcode'
import AppIcon from './AppIcon.vue'

const props = defineProps({
  link: { type: String, required: true },
  title: { type: String, default: '订阅二维码' }
})

const emit = defineEmits(['close'])

const dataUrl = ref('')
const failed = ref(false)

function onKeydown(event) {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

async function render() {
  failed.value = false
  try {
    dataUrl.value = await QRCode.toDataURL(props.link, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    })
  } catch {
    failed.value = true
  }
}

onMounted(render)
watch(() => props.link, render)
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-[#2b2a24]/45 p-4 backdrop-blur-sm"
    @click.self="emit('close')"
  >
    <div class="glass-panel-strong w-full max-w-sm rounded-[1.375rem] p-5 text-center">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-semibold">{{ title }}</h2>
        <button
          type="button"
          class="btn btn-ghost px-2 py-1"
          aria-label="关闭"
          data-test="qr-close"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="15" />
        </button>
      </div>

      <div class="mt-4 flex justify-center">
        <img
          v-if="dataUrl"
          :src="dataUrl"
          alt="订阅链接二维码"
          class="h-64 w-64 rounded-xl border border-line bg-white p-2"
        />
        <p v-else-if="failed" class="rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-xs text-warn">
          二维码生成失败，请复制链接后手动分享
        </p>
        <p v-else class="text-xs text-muted">正在生成二维码…</p>
      </div>

      <p class="mt-4 break-all rounded-lg border border-line bg-surface-soft px-3 py-2 text-[11px] text-muted">
        {{ link }}
      </p>
    </div>
  </div>
</template>
