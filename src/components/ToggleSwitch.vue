<script setup>
defineProps({
  modelValue: { type: Boolean, default: false },
  label: { type: String, default: '' }
})

const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label || '开关'"
    class="relative h-6 w-11 shrink-0 rounded-full transition-colors"
    :class="modelValue ? 'bg-ok' : 'bg-line-strong'"
    @click="emit('update:modelValue', !modelValue)"
  >
    <span
      class="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
      :class="modelValue ? 'left-[1.375rem]' : 'left-0.5'"
    />
  </button>
</template>
