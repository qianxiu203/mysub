<script setup>
defineProps({
  toasts: { type: Array, default: () => [] },
  // 底部保存条出现时抬高提示位置，避免两者叠在一起。
  raised: { type: Boolean, default: false }
})

const styles = {
  info: 'glass-panel-strong text-ink',
  success: 'glass-ok glass-blur text-ok',
  error: 'glass-warn glass-blur text-warn'
}
</script>

<template>
  <div
    class="pointer-events-none fixed right-3 z-50 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2 sm:right-5"
    :class="raised ? 'bottom-24' : 'bottom-5'"
  >
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto rounded-xl border px-4 py-3 text-sm"
        :class="styles[toast.type] || styles.info"
        role="status"
      >
        {{ toast.message }}
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
