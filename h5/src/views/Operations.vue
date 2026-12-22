<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { dateText, message, request, viewer, type Shop } from '../api'
type Audit = { id:number; operatorId:number; action:string; resourceId:number; detail:string; operatedAt:string }
type EventRow = { id:string; eventType:string; status:string; attempts:number; lastError:string | null }
const shops=ref<Shop[]>([]), audit=ref<Audit[]>([]), events=ref<EventRow[]>([])
const summary=ref<{pending:number;failed:number;deadLetters:number} | null>(null)
const selected=ref<number | null>(null), replaying=ref<string | null>(null), status=ref('PUBLISHED')
const reason=ref(''), error=ref(''), notice=ref(''), busy=ref(false)
async function load() {
  if (viewer.value?.role !== 'PLATFORM') return
  try {
    [shops.value,audit.value,events.value,summary.value]=await Promise.all([
      request<Shop[]>('/platform/shops'),request<Audit[]>('/platform/audit'),request<EventRow[]>('/platform/events'),
      request<{pending:number;failed:number;deadLetters:number}>('/platform/events/summary'),
    ])
  } catch (cause) { error.value=message(cause) }
}
async function run(action:()=>Promise<void>, success:string) {
  busy.value=true; error.value=''; notice.value=''
  try { await action(); selected.value=null; replaying.value=null; notice.value=success; await load() }
  catch(cause) { error.value=message(cause) } finally { busy.value=false }
}
function save(shop:Shop) { void run(async () => { await request('/platform/shops/'+shop.id,'PATCH',{revision:shop.revision,status:status.value,reason:reason.value}) },'门店审核已保存') }
function replay(id:string) { void run(async () => { await request('/platform/events/'+id+'/replay','POST',{reason:reason.value}) },'已登记重放') }
onMounted(load)
</script>

<template>
  <RouterLink to="/platform" class="back">← 举报审核</RouterLink>
  <div class="intro"><h1>门店审核与运行记录</h1></div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p><p v-if="notice" class="notice" role="status">{{ notice }}</p>
  <RouterLink v-if="viewer?.role!=='PLATFORM'" to="/login" class="primary">登录平台账号</RouterLink>
  <div v-else class="detail-columns">
    <section class="stack"><h2>门店审核</h2>
      <article v-for="shop in shops" :key="shop.id" class="panel stack">
        <div class="split"><h3>{{ shop.name }}</h3><span class="badge">{{ shop.status==='HIDDEN' ? '已下架' : shop.status==='PAUSED' ? '临时歇业' : '已上架' }}</span></div>
        <button v-if="selected!==shop.id" class="secondary" @click="selected=shop.id; status=shop.status; reason=''; replaying=null">审核门店</button>
        <form v-else class="stack" @submit.prevent="save(shop)">
          <label>门店状态<select v-model="status"><option value="PUBLISHED">上架</option><option value="PAUSED">临时歇业</option><option value="HIDDEN">下架</option></select></label>
          <label>审核原因<input v-model="reason" required maxlength="400"></label><button class="primary" :disabled="busy">保存审核结果</button>
        </form>
      </article>
    </section>
    <section class="stack">
      <div class="panel stack">
        <div class="split"><h2>事件投递</h2><button class="text-button" @click="load">刷新</button></div>
        <p v-if="summary">待发 {{ summary.pending }} · 投递失败 {{ summary.failed }} · 死信登记 {{ summary.deadLetters }}</p>
        <p v-if="!events.length" class="muted">没有待处理的失败事件。</p>
        <article v-for="item in events" :key="item.id" class="report-line stack">
          <strong>{{ item.eventType }}</strong><p class="muted">{{ item.id }} · 尝试 {{ item.attempts }} 次</p>
          <button v-if="replaying!==item.id" class="secondary" @click="replaying=item.id; selected=null; reason=''">重放事件</button>
          <form v-else class="stack" @submit.prevent="replay(item.id)"><label>重放原因<input v-model="reason" required maxlength="300"></label><button class="primary" :disabled="busy">确认重放</button></form>
        </article>
      </div>
      <div class="panel"><h2>操作记录</h2><p v-if="!audit.length" class="muted">暂无门店或活动操作。</p>
        <div v-for="item in audit" :key="item.id" class="report-line"><strong>{{ item.action }} #{{ item.resourceId }}</strong><p>{{ item.detail }}</p><time class="muted">{{ dateText(item.operatedAt) }}</time></div>
      </div>
    </section>
  </div>
</template>
