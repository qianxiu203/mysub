<script setup>
import { computed } from 'vue'

const props = defineProps({
  total: { type: Number, required: true },
  selected: { type: Number, required: true },
  busy: { type: Boolean, default: false }
})

const emit = defineEmits(['toggle-all', 'clear', 'batch-delete'])

const allSelected = computed(() => props.total > 0 && props.selected === props.total)
</script>

<template>
  <div class="glass-panel flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[1.375rem] px-4 py-3">
    <label class="flex cursor-pointer items-center gap-2 text-xs text-muted">
      <input
        type="checkbox"
        data-test="select-all"
        :checked="allSelected"
        :disabled="!total || busy"
        @change="emit('toggle-all', $event.target.checked)"
      />
      全选
    </label>
    <span class="text-xs text-muted" data-test="selection-count">已选 {{ selected }} / {{ total }} 项</span>
    <div class="ml-auto flex items-center gap-2">
      <button
        v-if="selected > 0"
        type="button"
        class="btn btn-ghost text-xs"
        data-test="clear-selection"
        :disabled="busy"
        @click="emit('clear')"
      >
        取消选择
      </button>
      <button
        type="button"
        class="btn btn-danger text-xs"
        data-test="batch-delete"
        :disabled="selected === 0 || busy"
        @click="emit('batch-delete')"
      >
        {{ busy ? '删除中…' : selected ? `批量删除（${selected}）` : '批量删除' }}
      </button>
    </div>
  </div>
</template>
