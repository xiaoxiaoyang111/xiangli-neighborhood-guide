<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { dateText, label, lastOrder, message, request, viewer, type Held, type Order } from '../api'
const held = ref<Held[]>([]), orders = ref<Order[]>([]), state = ref('USABLE')
const busy = ref(false), error = ref('')
const displayed = computed(() => held.value.filter(item => item.status === state.value))
const pending = computed(() => orders.value.filter(order => order.status === 'AWAITING_PAYMENT'))
const acceptedId = lastOrder()
async function load() {
  if (viewer.value?.role !== 'CONSUMER') return
  busy.value = true; error.value = ''
  try {
    [held.value, orders.value] = await Promise.all([request<Held[]>('/me/vouchers'), request<Order[]>('/voucher-orders')])
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
onMounted(load)
</script>

<template>
  <section class="narrow">
    <RouterLink to="/me" class="back">← 我的</RouterLink>
    <h1>我的券包</h1>
    <p v-if="error" class="notice error" role="alert">{{ error }} <button class="text-button" @click="load">重试</button></p>
    <RouterLink v-if="viewer?.role !== 'CONSUMER'" :to="{ name:'login', query:{ next:'/wallet' }}" class="primary">登录顾客账号</RouterLink>
    <template v-else>
      <section v-if="pending.length || acceptedId && !orders.some(item => item.id === acceptedId)" class="panel stack">
        <h2>待处理</h2>
        <RouterLink v-for="order in pending" :key="order.id" :to="'/orders/' + order.id">{{ order.title }} · 待付款 →</RouterLink>
        <RouterLink v-if="acceptedId && !orders.some(item => item.id === acceptedId)" :to="'/orders/' + acceptedId">查看最近的抢购结果 →</RouterLink>
      </section>
      <div class="tabs" aria-label="券状态">
        <button v-for="filter in ['USABLE','REDEEMED','EXPIRED','REFUNDED']" :key="filter" :class="{active:state===filter}" :aria-pressed="state===filter" @click="state=filter">{{ label[filter] }}</button>
      </div>
      <p v-if="busy" class="empty" role="status">正在加载券包…</p>
      <p v-else-if="!displayed.length" class="empty">暂无{{ label[state] }}的券。 <RouterLink to="/">去发现门店 →</RouterLink></p>
      <RouterLink v-for="item in displayed" :key="item.id" :to="'/wallet/' + item.id" class="panel wallet-card">
        <div class="split"><h3>{{ item.title }}</h3><span class="badge">{{ label[item.status] }}</span></div>
        <p>{{ item.shopName }}</p><p class="muted">有效至 {{ dateText(item.usableUntil) }}</p>
      </RouterLink>
      <section v-if="orders.some(item => item.status!=='AWAITING_PAYMENT')" class="panel link-list">
        <h2>券订单</h2>
        <RouterLink v-for="order in orders.filter(item=>item.status!=='AWAITING_PAYMENT')" :key="order.id" :to="'/orders/'+order.id">
          <span>{{ order.title }}</span><span>{{ label[order.status] }} →</span>
        </RouterLink>
      </section>
    </template>
  </section>
</template>
