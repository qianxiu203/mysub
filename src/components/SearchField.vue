<script setup>
import AppIcon from './AppIcon.vue'

defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '搜索' }
})

const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <label class="relative block w-full sm:w-64">
    <AppIcon
      name="search"
      :size="15"
      class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
    />
    <input
      :value="modelValue"
      type="search"
      class="field field-icon"
      :placeholder="placeholder"
      data-test="search-input"
      @input="emit('update:modelValue', $event.target.value)"
    />
  </label>
</template>
