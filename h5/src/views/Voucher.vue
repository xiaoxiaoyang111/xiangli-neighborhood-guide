<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { dateText, label, message, request, type Held } from '../api'
const route = useRoute(), held = ref<Held | null>(null)
const pin = ref<{code: string; expiresAt: string} | null>(null)
const error = ref(''), busy = ref(false)
const path = '/me/vouchers/' + route.params.id
async function load() {
  error.value = ''
  try { held.value = await request(path); if (held.value?.status !== 'USABLE') pin.value = null }
  catch (cause) { error.value = message(cause) }
}
async function showPin() {
  busy.value = true; error.value = ''
  try { pin.value = await request(path + '/pin', 'POST') }
  catch (cause) { error.value = message(cause); pin.value = null } finally { busy.value = false }
}
onMounted(load)
</script>

<template>
  <section class="narrow">
    <RouterLink to="/wallet" class="back">← 我的券包</RouterLink>
    <h1>券详情</h1>
    <p v-if="error" role="alert" class="notice error">{{ error }}</p>
    <article v-if="held" class="panel stack">
      <div class="split"><h2>{{ held.title }}</h2><span class="badge">{{ label[held.status] }}</span></div>
      <p><RouterLink :to="'/shops/' + held.shopId">{{ held.shopName }}</RouterLink></p>
      <p>{{ held.rules }}</p><p class="muted">有效至 {{ dateText(held.usableUntil) }}</p>
      <p v-if="held.redeemedAt" class="muted">核销于 {{ dateText(held.redeemedAt) }}</p>
      <div v-if="pin" class="pin" role="status"><span>出示给店员</span><strong>{{ pin.code }}</strong><small>有效至 {{ dateText(pin.expiresAt) }}</small></div>
      <div class="actions"><button v-if="held.status==='USABLE'" class="primary" :disabled="busy" @click="showPin">{{ pin ? '刷新核销码' : '显示核销码' }}</button><button class="secondary" @click="load">刷新券状态</button></div>
    </article>
    <p v-else-if="!error" class="empty" role="status">正在读取券详情…</p>
  </section>
</template>
