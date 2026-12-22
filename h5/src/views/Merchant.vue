<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { dateText, label, message, request, viewer, yuan, type Held, type Order, type Shop } from '../api'
const shops = ref<Shop[]>([]), shopId = ref<number | ''>(''), code = ref('')
const check = ref<Held | null>(null), history = ref<Held[]>([]), orders = ref<Order[]>([])
const busy = ref(false), error = ref(''), stats = ref(0)
async function records() {
  if (!shopId.value) return
  try { [history.value, orders.value] = await Promise.all([
    request<Held[]>('/merchant/redemptions?shopId=' + shopId.value), request<Order[]>('/merchant/orders?shopId=' + shopId.value),
  ]); stats.value = (await request<{redeemed:number}>('/merchant/stats?shopId=' + shopId.value)).redeemed } catch (cause) { error.value = message(cause) }
}
onMounted(async () => {
  if (!viewer.value?.canManageShops) return
  try { shops.value = await request('/merchant/shops'); shopId.value = shops.value[0]?.id || ''; await records() }
  catch (cause) { error.value = message(cause) }
})
async function submit(confirm: boolean) {
  busy.value = true; error.value = ''
  try {
    check.value = await request('/merchant/redemptions' + (confirm ? '' : '/check'), 'POST', { shopId: shopId.value, code: code.value })
    if (confirm) await records()
  } catch (cause) { check.value = null; error.value = message(cause) } finally { busy.value = false }
}
</script>

<template>
  <div class="intro"><div><p class="location">商户经营</p><h1>商户工作台</h1></div><RouterLink to="/merchant/manage" class="secondary">管理门店与活动</RouterLink></div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <RouterLink v-if="viewer && !viewer.canManageShops && viewer.role !== 'PLATFORM'" to="/merchant/apply" class="primary">申请商户入驻</RouterLink>
  <RouterLink v-else-if="!viewer?.canManageShops" :to="{ name:'login', query:{ next:'/merchant' }}" class="primary">登录商户账号</RouterLink>
  <div v-else class="detail-columns">
    <section class="panel stack">
      <h2>到店核销</h2>
      <form class="stack" @submit.prevent="submit(false)">
        <label>授权门店<select v-model="shopId" @change="check=null; records()"><option v-if="!shops.length" value="">暂无门店</option><option v-for="shop in shops" :key="shop.id" :value="shop.id">{{ shop.name }}</option></select></label>
        <label>顾客核销码<input v-model.trim="code" @input="check=null" inputmode="numeric" pattern="[0-9]{12}" maxlength="12" required autocomplete="off"></label>
        <button class="primary" :disabled="!shopId || busy">校验核销码</button>
      </form>
      <div v-if="check" class="notice stack" role="status">
        <div class="split"><strong>{{ check.title }}</strong><span class="badge">{{ label[check.status] }}</span></div>
        <p>{{ check.shopName }} · 有效至 {{ dateText(check.usableUntil) }}</p>
        <button v-if="check.status==='USABLE'" class="primary" :disabled="busy" @click="submit(true)">确认核销</button>
        <p v-if="check.redeemedAt">核销于 {{ dateText(check.redeemedAt) }}</p>
      </div>
    </section>
    <section class="stack">
      <div class="panel">
        <div class="split"><h2>核销记录</h2><button class="text-button" @click="records">刷新</button></div>
        <p class="muted">累计核销 {{ stats }} 张</p>
        <p v-if="!history.length" class="muted">暂无核销记录。</p>
        <div v-for="item in history" :key="item.id" class="report-line split"><span>{{ item.title }}</span><time v-if="item.redeemedAt" class="muted">{{ dateText(item.redeemedAt) }}</time></div>
      </div>
      <div class="panel"><h2>券订单</h2><p v-if="!orders.length" class="muted">暂无抢购订单。</p>
        <div v-for="order in orders" :key="order.id" class="report-line"><div class="split"><span>{{ order.title }} · ¥{{ yuan(order.priceCents) }}</span><span class="badge">{{ label[order.status] }}</span></div><time class="muted">{{ dateText(order.acceptedAt) }}</time></div>
      </div>
    </section>
  </div>
</template>
