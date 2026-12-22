<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { dateText, label, message, request, yuan, type FlashState, type Order } from '../api'
const route = useRoute(), state = ref<FlashState | null>(null)
const error = ref(''), busy = ref(false)
const path = '/voucher-orders/' + route.params.id
let timer: number | undefined
let alive = true
async function poll() {
  if (timer !== undefined) window.clearTimeout(timer)
  error.value = ''
  try {
    const next = await request<FlashState>(path)
    if (!alive) return
    state.value = next
    if (next.status === 'ACCEPTED') timer = window.setTimeout(poll, 1000)
  } catch (cause) { if (alive) error.value = message(cause) }
}
async function update(action: 'demo-payment' | 'cancel' | 'demo-refund') {
  busy.value = true; error.value = ''
  try {
    const paid = await request<Order>(path + '/' + action, 'POST')
    state.value = { id: paid.id, voucherId: paid.voucherId, status: paid.status, reason: null, order: paid }
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
onMounted(poll)
onUnmounted(() => { alive = false; if (timer !== undefined) window.clearTimeout(timer) })
</script>

<template>
  <section class="narrow">
    <RouterLink to="/wallet" class="back">← 我的券包</RouterLink>
    <h1>抢购结果</h1>
    <p v-if="error" class="notice error" role="alert">{{ error }} <button class="text-button" @click="poll">重新查询</button></p>
    <article v-if="state" class="panel stack" aria-live="polite">
      <div class="split"><h2>{{ state.order?.title || '限时抢购' }}</h2><span class="badge">{{ label[state.status] }}</span></div>
      <p v-if="state.status==='ACCEPTED'">正在生成券订单。离开页面后可从券包继续查询。</p>
      <p v-if="state.status==='FAILED'">{{ state.reason === 'SOLD_OUT' ? '优惠券已抢完。' : '未能生成券订单，请返回门店查看活动。' }}</p>
      <template v-if="state.status==='AWAITING_PAYMENT' && state.order">
        <strong class="offer-price">¥{{ yuan(state.order.priceCents) }}</strong><p class="muted">请在 {{ dateText(state.order.payBy) }} 前付款。</p>
        <div class="actions">
          <button class="primary" :disabled="busy" @click="update('demo-payment')">模拟付款</button>
          <button class="secondary" :disabled="busy" @click="update('cancel')">取消订单</button>
        </div>
      </template>
      <button v-if="state.status==='PAID'" class="secondary" :disabled="busy" @click="update('demo-refund')">模拟退款</button>
      <RouterLink v-if="state.order?.heldId" :to="'/wallet/' + state.order.heldId" class="primary">查看已发放的券</RouterLink>
    </article>
    <p v-else-if="!error" class="empty" role="status">查询订单状态…</p>
  </section>
</template>
