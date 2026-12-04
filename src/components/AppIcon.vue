<script setup>
import { computed } from 'vue'

// 统一图标集：16px 网格、1.5 描边、圆角端点，随文字颜色变化。
const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 16 }
})

const ICONS = {
  more: '<circle cx="3.5" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r="1.15" fill="currentColor" stroke="none"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  sun: '<circle cx="8" cy="8" r="3"/><path d="M8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M12.8 3.2l-1.1 1.1M4.3 11.7l-1.1 1.1"/>',
  moon: '<path d="M13.4 9.7A5.8 5.8 0 0 1 6.3 2.6a5.8 5.8 0 1 0 7.1 7.1z"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L14 14"/>',
  refresh: '<path d="M13.4 8a5.4 5.4 0 1 1-1.7-3.9"/><path d="M13.6 2.3v3.3h-3.3"/>',
  copy: '<rect x="5.6" y="5.6" width="8" height="8" rx="2"/><path d="M10.4 5.6v-.8a2 2 0 0 0-2-2H4.2a2 2 0 0 0-2 2v6.2a2 2 0 0 0 2 2h.8"/>',
  qrcode: '<rect x="2.2" y="2.2" width="4.4" height="4.4" rx="1"/><rect x="9.4" y="2.2" width="4.4" height="4.4" rx="1"/><rect x="2.2" y="9.4" width="4.4" height="4.4" rx="1"/><path d="M9.4 9.4h1.6v1.6H9.4zM12.6 12.6h1.2v1.2h-1.2zM9.4 13.4h1.2v.6H9.4z"/>',
  external: '<path d="M9.2 2.8h4v4M13.2 2.8L7.6 8.4"/><path d="M12.4 9.6v2.9a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V4.6a1 1 0 0 1 1-1h2.9"/>',
  plus: '<path d="M8 3.4v9.2M3.4 8h9.2"/>',
  trash: '<path d="M2.8 4.4h10.4M6.4 4.4V2.9h3.2v1.5M4.4 4.4l.6 8.3a1 1 0 0 0 1 .8h4a1 1 0 0 0 1-.8l.6-8.3"/>',
  edit: '<path d="M11.1 2.6l2.3 2.3-7.7 7.7-3 .7.7-3z"/><path d="M9.8 3.9l2.3 2.3"/>',
  check: '<path d="M3 8.4l3.2 3.2L13 4.8"/>',
  arrowUp: '<path d="M8 13.2V3M4.2 6.8L8 3l3.8 3.8"/>',
  arrowDown: '<path d="M8 2.8v10.2M4.2 9.2L8 13l3.8-3.8"/>',
  chevronDown: '<path d="M4 6.4l4 4 4-4"/>',
  alert: '<circle cx="8" cy="8" r="6.1"/><path d="M8 4.8v3.6M8 11.2h.01"/>',
  upload: '<path d="M8 10.6V2.8M5 5.8l3-3 3 3"/><path d="M2.8 11.4v1.3a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-1.3"/>',
  link: '<path d="M6.4 9.6l3.2-3.2"/><path d="M7 4.4l1.2-1.1a2.9 2.9 0 0 1 4 4L11 8.5"/><path d="M9 11.6l-1.2 1.1a2.9 2.9 0 0 1-4-4L5 7.5"/>',
  logout: '<path d="M9.4 3.2H4.2a1 1 0 0 0-1 1v7.6a1 1 0 0 0 1 1h5.2"/><path d="M11.4 5.6L13.8 8l-2.4 2.4"/><path d="M13.8 8H7.4"/>'
}

const markup = computed(() => ICONS[props.name] || '')
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    v-html="markup"
  />
</template>
