<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { login, loginByPhone, message, request, viewer } from '../api'

const route = useRoute()
const router = useRouter()
const options = ref<{ demo: boolean; sms: boolean } | null>(null)
const mode = ref<'demo' | 'sms'>('demo')
const account = ref('visitor-c')
const phone = ref('')
const code = ref('')
const testCode = ref<string | null>(null)
const resend = ref(0)
const busy = ref(false)
const sending = ref(false)
const error = ref('')
let clock: ReturnType<typeof setInterval> | undefined

async function load() {
  error.value = ''
  try {
    options.value = await request('/auth/options')
    if (options.value && !options.value.demo && options.value.sms) mode.value = 'sms'
  } catch (cause) { error.value = message(cause) }
}
function setMode(next: 'demo' | 'sms') {
  mode.value = next
  code.value = ''
  error.value = ''
}
async function send() {
  if (!/^1[3-9][0-9]{9}$/.test(phone.value)) {
    error.value = '请输入有效的 11 位手机号'
    return
  }
  sending.value = true
  error.value = ''
  testCode.value = null
  try {
    const result = await request<{ expiresIn: number; resendAfter: number; testCode: string | null }>(
      '/auth/sms/send', 'POST', { phone: phone.value },
    )
    testCode.value = result.testCode
    const until = Date.now() + result.resendAfter * 1000
    resend.value = result.resendAfter
    if (clock !== undefined) clearInterval(clock)
    clock = setInterval(() => {
      resend.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      if (!resend.value && clock !== undefined) { clearInterval(clock); clock = undefined }
    }, 300)
  } catch (cause) { error.value = message(cause) } finally { sending.value = false }
}

async function submit() {
  busy.value = true
  error.value = ''
  try {
    if (mode.value === 'sms') await loginByPhone(phone.value, code.value)
    else await login(account.value, code.value)
    const next = route.query.next
    const target = typeof next === 'string' && /^\/(?![\/\\])/.test(next) ? next
      : viewer.value?.role === 'PLATFORM' ? '/platform' : viewer.value?.canManageShops ? '/merchant' : '/me'
    await router.replace(target)
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
onMounted(load)
onUnmounted(() => { if (clock !== undefined) clearInterval(clock) })
</script>

<template>
  <section class="narrow">
    <h1>{{ mode === 'sms' ? '手机号登录' : '登录演示账号' }}</h1>
    <p v-if="error" role="alert" class="notice error">{{ error }}</p>
    <p v-if="!options" class="muted">正在读取登录方式。</p>
    <p v-else-if="!options.demo && !options.sms" class="muted">当前环境未启用登录。</p>
    <template v-else>
      <div v-if="options.demo && options.sms" class="tabs">
        <button type="button" :class="{ active: mode === 'demo' }" @click="setMode('demo')">演示账号</button>
        <button type="button" :class="{ active: mode === 'sms' }" @click="setMode('sms')">短信验证码</button>
      </div>
      <form class="panel stack" @submit.prevent="submit">
        <template v-if="mode === 'demo'">
          <div class="stack field">
            <label for="demo-account">账号</label>
            <select id="demo-account" v-model="account">
              <option value="visitor-c">顾客 · 街区新客</option><option value="visitor-a">顾客 · 街角阿宁</option>
              <option value="visitor-b">顾客 · 小河漫步</option>
              <option value="merchant-a">商户 · 桥西日咖</option><option value="merchant-b">商户 · 橘灯面包房</option>
              <option value="platform-a">平台 · 街区运营</option>
            </select>
          </div>
          <label>演示口令<input v-model="code" type="password" inputmode="numeric" autocomplete="current-password" required pattern="[0-9]{6}" maxlength="6"></label>
        </template>
        <template v-else>
          <label>手机号<input v-model.trim="phone" type="tel" inputmode="numeric" autocomplete="tel-national" required pattern="1[3-9][0-9]{9}" maxlength="11"></label>
          <div class="actions">
            <button type="button" class="secondary" :disabled="sending || resend > 0" @click="send">
              {{ sending ? '发送中…' : resend ? resend + ' 秒后可重发' : '获取验证码' }}
            </button>
          </div>
          <p v-if="testCode" class="notice" role="status">本地测试验证码 {{ testCode }}</p>
          <p v-else-if="resend" class="notice" role="status">验证码已发送，有效期 5 分钟。</p>
          <label>短信验证码<input v-model="code" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6"></label>
        </template>
        <button class="primary" :disabled="busy">{{ busy ? '登录中…' : '登录' }}</button>
      </form>
    </template>
  </section>
</template>
