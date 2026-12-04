<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../api/client.js'
import AppIcon from './AppIcon.vue'
import { EXTERNAL_BACKEND_PRESETS, EXTERNAL_RULE_PRESETS } from '../constants/presets.js'

const props = defineProps({
  group: { type: Object, default: null },
  subs: { type: Array, default: () => [] },
  nodes: { type: Array, default: () => [] }
})

const emit = defineEmits(['close', 'saved'])

const name = ref('')
const enabled = ref(true)
const converterMode = ref('builtin')
const externalBackend = ref('')
const externalConfig = ref('')
const backendPreset = ref('')
const rulePreset = ref('')
const cacheTtl = ref(1800)
const selected = ref([])
const advancedOpen = ref(false)
const saving = ref(false)
const checking = ref(false)
const checkResult = ref(null)

function onKeydown(event) {
  if (event.key === 'Escape' && !saving.value) emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

const isEdit = computed(() => !!props.group)

watch(
  () => props.group,
  (group) => {
    if (!group) {
      name.value = ''
      enabled.value = true
      converterMode.value = 'builtin'
      externalBackend.value = ''
      externalConfig.value = ''
      cacheTtl.value = 1800
      selected.value = []
    } else {
      name.value = group.name
      enabled.value = Number(group.enabled) === 1
      converterMode.value = group.converter_mode
      externalBackend.value = group.external_backend
      externalConfig.value = group.external_config
      cacheTtl.value = group.cache_ttl
      selected.value = (group.items || []).map((item) => ({
        item_type: item.item_type,
        item_id: item.item_id,
        sort_order: item.sort_order,
        name: item.name
      }))
    }
    advancedOpen.value = !!group && (group.converter_mode === 'external' || !!group.external_backend)
    checkResult.value = null
  },
  { immediate: true }
)

function isSelected(itemType, itemId) {
  return selected.value.some((item) => item.item_type === itemType && item.item_id === itemId)
}

// 快捷预设仅负责一键填值，输入框内容始终可以手动修改。
function applyBackendPreset() {
  if (backendPreset.value) externalBackend.value = backendPreset.value
}

function applyRulePreset() {
  if (rulePreset.value) externalConfig.value = rulePreset.value
}

watch(externalBackend, (value) => {
  const match = EXTERNAL_BACKEND_PRESETS.find((item) => item.value === String(value || '').trim())
  backendPreset.value = match ? match.value : ''
})

watch(externalConfig, (value) => {
  const match = EXTERNAL_RULE_PRESETS.find((item) => item.value === String(value || '').trim())
  rulePreset.value = match ? match.value : ''
})

function addItem(itemType, resource) {
  if (isSelected(itemType, resource.id)) return
  selected.value = [
    ...selected.value,
    {
      item_type: itemType,
      item_id: resource.id,
      sort_order: selected.value.length,
      name: resource.name
    }
  ]
}

function removeItem(index) {
  selected.value = selected.value
    .filter((_, position) => position !== index)
    .map((item, position) => ({ ...item, sort_order: position }))
}

function moveItem(index, delta) {
  const next = index + delta
  if (next < 0 || next >= selected.value.length) return
  const list = [...selected.value]
  const [item] = list.splice(index, 1)
  list.splice(next, 0, item)
  selected.value = list.map((entry, position) => ({ ...entry, sort_order: position }))
}

async function checkBackend() {
  if (checking.value) return
  checking.value = true
  checkResult.value = null
  try {
    const result = await api.checkConverter(externalBackend.value)
    checkResult.value = result.reachable
      ? { ok: true, message: `连通正常，内核版本：${result.version || '未知'}` }
      : { ok: false, message: result.error || '无法连接后端' }
  } catch (error) {
    checkResult.value = { ok: false, message: error.message }
  } finally {
    checking.value = false
  }
}

async function save() {
  if (saving.value) return
  if (!name.value.trim()) return
  saving.value = true
  try {
    const payload = {
      name: name.value.trim(),
      converter_mode: converterMode.value,
      external_backend: externalBackend.value.trim(),
      external_config: externalConfig.value.trim(),
      cache_ttl: Number(cacheTtl.value) || 0,
      enabled: enabled.value,
      items: selected.value.map((item, index) => ({
        item_type: item.item_type,
        item_id: item.item_id,
        sort_order: index
      }))
    }
    if (isEdit.value) {
      await api.updateGroup(props.group.id, payload)
    } else {
      await api.createGroup(payload)
    }
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-end justify-center bg-[#2b2a24]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6" @click.self="emit('close')">
    <div
      class="glass-panel-strong flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[1.375rem] sm:rounded-[1.375rem]"
    >
      <header class="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 class="text-sm font-semibold">{{ isEdit ? '编辑订阅组' : '新建订阅组' }}</h2>
        <button
          type="button"
          class="btn btn-ghost px-2 py-1"
          aria-label="关闭"
          data-test="group-editor-close"
          @click="emit('close')"
        >
          <AppIcon name="close" :size="15" />
        </button>
      </header>

      <div class="scroll-thin flex-1 overflow-y-auto px-5 py-4">
        <div class="space-y-4">
          <label class="block">
            <span class="mb-1.5 block text-xs font-medium text-muted">订阅组名称</span>
            <input v-model="name" class="field" placeholder="例如：主力出口" />
          </label>

          <div class="grid gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1.5 block text-xs font-medium text-muted">缓存时长（秒）</span>
              <input v-model.number="cacheTtl" type="number" min="0" class="field" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-xs font-medium text-muted">启用状态</span>
              <select v-model="enabled" class="field">
                <option :value="true">启用</option>
                <option :value="false">停用</option>
              </select>
            </label>
          </div>

          <details class="rounded-xl border border-line bg-surface-soft px-4 py-3" :open="advancedOpen" @toggle="advancedOpen = $event.target.open">
            <summary class="cursor-pointer text-xs font-medium text-muted">高级选项（转换引擎与外部后端）</summary>
            <div class="mt-4 space-y-4">
              <div>
                <span class="mb-1.5 block text-xs font-medium text-muted">转换引擎</span>
                <div class="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    class="btn"
                    :class="converterMode === 'builtin' ? 'btn-primary' : 'btn-ghost'"
                    @click="converterMode = 'builtin'"
                  >
                    自研内置引擎
                  </button>
                  <button
                    type="button"
                    class="btn"
                    :class="converterMode === 'external' ? 'btn-primary' : 'btn-ghost'"
                    @click="converterMode = 'external'"
                  >
                    第三方转换后端
                  </button>
                </div>
              </div>

              <label class="block">
                <span class="mb-1.5 block text-xs font-medium text-muted">第三方后端地址</span>
                <select v-model="backendPreset" class="field mb-2" data-test="backend-preset" @change="applyBackendPreset">
                  <option value="">自定义地址</option>
                  <option v-for="item in EXTERNAL_BACKEND_PRESETS" :key="item.value" :value="item.value">
                    {{ item.label }}
                  </option>
                </select>
                <div class="flex gap-2">
                  <input v-model="externalBackend" class="field" data-test="backend-input" placeholder="https://sub.example.com" />
                  <button type="button" class="btn btn-ghost" :disabled="checking" @click="checkBackend">
                    {{ checking ? '测活中…' : '测活' }}
                  </button>
                </div>
                <p class="mt-1.5 text-[11px] leading-relaxed text-muted">
                  后端地址支持带或不带尾部 /sub 与 ?，保存时会自动标准化。
                </p>
                <p v-if="checkResult" class="mt-1.5 text-xs" :class="checkResult.ok ? 'text-ok' : 'text-warn'">
                  {{ checkResult.message }}
                </p>
              </label>

              <label class="block">
                <span class="mb-1.5 block text-xs font-medium text-muted">远程规则配置 URL</span>
                <select v-model="rulePreset" class="field mb-2" data-test="rule-preset" @change="applyRulePreset">
                  <option value="">自定义规则地址</option>
                  <option v-for="item in EXTERNAL_RULE_PRESETS" :key="item.value" :value="item.value">
                    {{ item.label }}
                  </option>
                </select>
                <input v-model="externalConfig" class="field" data-test="rule-input" placeholder="https://example.com/remoteconfig" />
                <p class="mt-1.5 text-[11px] leading-relaxed text-muted">
                  .ini 规则需在订阅组「第三方转换」模式中使用。
                </p>
              </label>
            </div>
          </details>

          <div>
            <span class="mb-1.5 block text-xs font-medium text-muted">机场订阅源</span>
            <div class="space-y-1">
              <label
                v-for="item in subs"
                :key="`sub-${item.id}`"
                class="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm transition hover:bg-surface-soft"
              >
                <input
                  type="checkbox"
                  :checked="isSelected('sub', item.id)"
                  @change="isSelected('sub', item.id) ? removeItem(selected.findIndex((entry) => entry.item_type === 'sub' && entry.item_id === item.id)) : addItem('sub', item)"
                />
                <span class="truncate">{{ item.name }}</span>
                <span class="ml-auto shrink-0 text-[11px] text-muted">
                  {{ Number(item.enabled) === 1 ? '已启用' : '已停用' }}
                </span>
              </label>
              <p v-if="!subs.length" class="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
                暂无机场订阅源，请先在「机场源」页添加
              </p>
            </div>
          </div>

          <div>
            <span class="mb-1.5 block text-xs font-medium text-muted">手动单节点</span>
            <div class="space-y-1">
              <label
                v-for="item in nodes"
                :key="`node-${item.id}`"
                class="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm transition hover:bg-surface-soft"
              >
                <input
                  type="checkbox"
                  :checked="isSelected('node', item.id)"
                  @change="isSelected('node', item.id) ? removeItem(selected.findIndex((entry) => entry.item_type === 'node' && entry.item_id === item.id)) : addItem('node', item)"
                />
                <span class="truncate">{{ item.name }}</span>
                <span class="ml-auto shrink-0 rounded-full bg-surface-soft px-2 py-0.5 text-[11px] uppercase text-muted">
                  {{ item.protocol }}
                </span>
              </label>
              <p v-if="!nodes.length" class="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
                暂无单节点，请先在「单节点」页导入
              </p>
            </div>
          </div>

          <div>
            <span class="mb-1.5 block text-xs font-medium text-muted">
              合并顺序（自上而下依次拉取与追加）
            </span>
            <ol class="space-y-1">
              <li
                v-for="(item, index) in selected"
                :key="`${item.item_type}-${item.item_id}`"
                class="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm"
              >
                <span class="w-5 shrink-0 text-center text-xs text-muted">{{ index + 1 }}</span>
                <span class="rounded-full bg-surface-soft px-2 py-0.5 text-[11px] text-muted">
                  {{ item.item_type === 'sub' ? '机场' : '节点' }}
                </span>
                <span class="truncate">{{ item.name }}</span>
                <div class="ml-auto flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    class="btn btn-ghost px-2 py-0.5"
                    :disabled="index === 0"
                    aria-label="上移"
                    @click="moveItem(index, -1)"
                  >
                    <AppIcon name="arrowUp" :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost px-2 py-0.5"
                    :disabled="index === selected.length - 1"
                    aria-label="下移"
                    @click="moveItem(index, 1)"
                  >
                    <AppIcon name="arrowDown" :size="14" />
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger px-2 py-0.5"
                    aria-label="移除"
                    data-test="remove-group-item"
                    @click="removeItem(index)"
                  >
                    <AppIcon name="trash" :size="14" />
                  </button>
                </div>
              </li>
              <li v-if="!selected.length" class="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
                尚未选择任何资源
              </li>
            </ol>
          </div>
        </div>
      </div>

      <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
        <button type="button" class="btn btn-ghost" @click="emit('close')">取消</button>
        <button type="button" class="btn btn-primary" :disabled="saving || !name.trim()" @click="save">
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </footer>
    </div>
  </div>
</template>
