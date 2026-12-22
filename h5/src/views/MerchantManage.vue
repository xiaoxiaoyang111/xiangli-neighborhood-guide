<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { dateText, message, request, viewer, yuan, type Offer, type Shop } from '../api'
type Campaign = Offer['campaign'] & { status: string }
const shops = ref<Shop[]>([]), shop = ref<Shop | null>(null), campaigns = ref<Campaign[]>([])
const error = ref(''), notice = ref(''), busy = ref(false), showCampaign = ref(false)
const chosen = ref<number | ''>('')
const draft = ref({ title:'', rules:'', kind:'FREE', priceCents:0, stock:20, startsAt:'', endsAt:'', usableUntil:'' })
const stopping = ref<number | null>(null), reason = ref(''), stock = ref(10), stocking = ref<number | null>(null)
async function load() {
  if (!viewer.value?.canManageShops) return
  try {
    shops.value = await request('/merchant/shops')
    if (!chosen.value) chosen.value = shops.value[0]?.id || ''
    shop.value = shops.value.find(item => item.id === chosen.value) || null
    campaigns.value = chosen.value ? await request('/merchant/campaigns?shopId='+chosen.value) : []
  } catch (cause) { error.value = message(cause) }
}
async function run(action: () => Promise<void>, success: string) {
  busy.value = true; error.value=''; notice.value=''
  try { await action(); notice.value=success; await load() }
  catch (cause) { error.value=message(cause) } finally { busy.value=false }
}
function save() {
  const data = shop.value
  if (!data) return
  void run(async () => { await request('/merchant/shops/'+data.id,'PATCH',{
    revision: data.revision, address: data.address, description: data.description,
    opensAt: data.opensAt, closesAt: data.closesAt, paused: data.status==='PAUSED',
  }) },'门店资料已更新')
}
function create() {
  void run(async () => {
    const body = draft.value
    const chinaTime = (value: string) => new Date(value + ':00+08:00').toISOString()
    await request('/merchant/campaigns','POST',{ ...body, shopId:chosen.value,
      priceCents:body.kind==='FREE' ? 0 : body.priceCents, startsAt:chinaTime(body.startsAt),
      endsAt:chinaTime(body.endsAt), usableUntil:chinaTime(body.usableUntil),
    })
    showCampaign.value=false
  },'活动已发布')
}
function stop(id: number) {
  void run(async () => { await request('/merchant/campaigns/'+id+'/stop','POST',{reason:reason.value}); stopping.value=null },'活动已停用')
}
function restock(id: number) {
  void run(async () => { await request('/merchant/campaigns/'+id+'/stock','POST',{additional:stock.value}); stocking.value=null },'已补充库存')
}
onMounted(load)
</script>

<template>
  <RouterLink to="/merchant" class="back">← 商户工作台</RouterLink>
  <div class="intro"><h1>门店与活动</h1><RouterLink v-if="viewer?.canManageShops" to="/merchant/apply" class="secondary">申请新店入驻</RouterLink></div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <p v-if="notice" class="notice" role="status">{{ notice }}</p>
  <RouterLink v-if="!viewer?.canManageShops" to="/login" class="primary">登录商户账号</RouterLink>
  <div v-else-if="shop" class="detail-columns">
    <form class="panel stack" @submit.prevent="save">
      <h2>门店资料</h2>
      <label>门店<select v-model="chosen" @change="load"><option v-for="item in shops" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
      <label>门店地址<input v-model="shop.address" required maxlength="160"></label>
      <label>介绍<textarea v-model="shop.description" required maxlength="500" rows="3"></textarea></label>
      <div class="details">
        <label>开门时间<input v-model="shop.opensAt" type="time" required></label>
        <label>打烊时间<input v-model="shop.closesAt" type="time" required></label>
      </div>
      <label>营业设置<select v-model="shop.status" :disabled="shop.status==='HIDDEN'">
        <option value="PUBLISHED">正常营业</option><option value="PAUSED">临时歇业</option><option value="HIDDEN">平台已下架</option>
      </select></label>
      <button class="primary" :disabled="busy || shop.status==='HIDDEN'">保存门店资料</button>
    </form>
    <section class="stack">
      <div class="split"><h2>优惠活动</h2><button class="primary" @click="showCampaign=!showCampaign">{{ showCampaign ? '收起' : '发布活动' }}</button></div>
      <form v-if="showCampaign" class="panel stack" @submit.prevent="create">
        <label>券名称<input v-model="draft.title" maxlength="100" required></label>
        <label>使用规则<textarea v-model="draft.rules" maxlength="500" required rows="3"></textarea></label>
        <label>类型<select v-model="draft.kind"><option value="FREE">普通券</option><option value="FLASH">秒杀券</option></select></label>
        <label v-if="draft.kind==='FLASH'">券价（分）<input v-model.number="draft.priceCents" type="number" min="1" max="500000" required></label>
        <label>库存<input v-model.number="draft.stock" type="number" min="1" max="100000" required></label>
        <label>开始时间（北京时间）<input v-model="draft.startsAt" type="datetime-local" required></label>
        <label>结束时间（北京时间）<input v-model="draft.endsAt" type="datetime-local" required></label>
        <label>到店使用截止（北京时间）<input v-model="draft.usableUntil" type="datetime-local" required></label>
        <button class="primary" :disabled="busy">确认发布</button>
      </form>
      <p v-if="!campaigns.length" class="empty">暂无活动。</p>
      <article v-for="item in campaigns" :key="item.id" class="panel stack">
        <div class="split"><h3>{{ item.title }}</h3><span class="badge">{{ item.status==='STOPPED' ? '已停用' : item.kind==='FREE' ? '普通券' : '秒杀券' }}</span></div>
        <p class="muted">库存 {{ item.stock }} · ¥{{ yuan(item.priceCents) }} · {{ dateText(item.endsAt) }} 截止</p>
        <div v-if="item.status==='ACTIVE'" class="actions">
          <button class="secondary" @click="stopping=item.id; reason=''; stocking=null">停用</button>
          <button v-if="item.kind==='FREE'" class="secondary" @click="stocking=item.id; stopping=null">补充库存</button>
        </div>
        <form v-if="stopping===item.id" class="stack" @submit.prevent="stop(item.id)"><label>停用原因<input v-model="reason" maxlength="400" required></label><button class="primary" :disabled="busy">确认停用</button></form>
        <form v-if="stocking===item.id" class="stack" @submit.prevent="restock(item.id)"><label>增加张数<input v-model.number="stock" type="number" min="1" max="100000" required></label><button class="primary" :disabled="busy">确认补充</button></form>
      </article>
    </section>
  </div>
</template>
