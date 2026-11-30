<script setup>
defineProps({
  toasts: { type: Array, default: () => [] }
})

const styles = {
  info: 'border-line bg-surface text-ink',
  success: 'border-ok/40 bg-ok-soft text-ok',
  error: 'border-warn/40 bg-warn-soft text-warn'
}
</script>

<template>
  <div class="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[min(22rem,calc(100vw-2.5rem))] flex-col gap-2">
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="pointer-events-auto rounded-xl border px-4 py-3 text-sm shadow-lg card-shadow"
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
