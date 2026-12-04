<script setup>
import { inject, ref } from 'vue'
import { api } from '../api/client.js'

const emit = defineEmits(['authenticated'])
const notify = inject('notify')

const password = ref('')
const submitting = ref(false)

async function submit() {
  if (submitting.value) return
  if (!password.value) {
    notify('请输入管理密码', 'error')
    return
  }
  submitting.value = true
  try {
    await api.login(password.value)
    password.value = ''
    emit('authenticated')
    notify('登录成功', 'success')
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center px-4">
    <div class="glass-panel w-full max-w-sm rounded-[1.375rem] p-8">
      <div class="mb-7 text-center">
        <span
          class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand text-lg font-semibold text-on-brand"
        >
          聚
        </span>
        <h1 class="text-xl font-semibold tracking-tight sm:text-2xl">订阅聚合控制台</h1>
        <p class="mt-1.5 text-xs text-muted">请输入管理密码以继续</p>
      </div>

      <form class="space-y-4" @submit.prevent="submit">
        <input
          v-model="password"
          type="password"
          class="field"
          placeholder="管理密码"
          autocomplete="current-password"
          autofocus
        />
        <button type="submit" class="btn btn-primary w-full" :disabled="submitting">
          {{ submitting ? '验证中…' : '登 录' }}
        </button>
      </form>
    </div>
  </div>
</template>
