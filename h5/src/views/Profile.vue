<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { clearSession, label, message, request, viewer, dateText, type Author, type Notification, type Report, type Sign } from '../api'
const router = useRouter()
const sign = ref<Sign | null>(null), reports = ref<Report[]>([]), following = ref<Author[]>([])
const error = ref(''), busy = ref(false), notifications = ref<Notification[]>([])
const eventLabels: Record<string,string>={VOUCHER_ISSUED:'优惠券已到账',VOUCHER_REDEEMED:'优惠券已核销',REPORT_RESOLVED:'举报已有处理结果',VOUCHER_REFUNDED:'优惠券已退款'}
onMounted(async () => {
  if (viewer.value?.role !== 'CONSUMER') return
  try {
    [sign.value, reports.value, following.value, notifications.value] = await Promise.all([
      request<Sign>('/me/sign'), request<Report[]>('/me/reports'), request<Author[]>('/me/following'), request<Notification[]>('/me/notifications'),
    ])
  } catch (cause) { error.value = message(cause) }
})
async function checkIn() {
  busy.value = true; error.value = ''
  try { sign.value = await request('/me/sign', 'POST') }
  catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
async function unfollow(author: number) {
  try {
    await request('/follows/' + author + '?enabled=false', 'PUT')
    following.value = following.value.filter(item => item.id !== author)
  } catch (cause) { error.value = message(cause) }
}
async function logout() {
  busy.value = true; error.value = ''
  try { await request('/auth/logout', 'POST'); clearSession(); await router.push('/') }
  catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
</script>

<template>
  <section class="narrow">
    <h1>{{ viewer ? viewer.nickname : '我的' }}</h1>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <div v-if="!viewer" class="empty"><p>登录后查看券包、签到和关注。</p><RouterLink class="primary" to="/login">登录</RouterLink></div>
    <template v-else>
      <div v-if="viewer.role === 'CONSUMER'" class="stack">
        <div class="panel link-list"><RouterLink to="/wallet">我的券包 <span>→</span></RouterLink><RouterLink :to="{ name: 'notes', query: { mode: 'mine' } }">我的手记 <span>→</span></RouterLink></div>
        <div class="panel link-list">
          <RouterLink to="/merchant/apply">商户入驻 <span>→</span></RouterLink>
          <RouterLink v-if="viewer.canManageShops" to="/merchant">商户工作台 <span>→</span></RouterLink>
        </div>
        <div class="panel split"><div><h2>街区签到</h2><p class="muted">连续 {{ sign?.streak || 0 }} 天</p></div><button class="primary" :disabled="busy || sign?.signed" @click="checkIn">{{ sign?.signed ? '今日已签到' : '签到' }}</button></div>
        <div class="panel"><h2>我的关注</h2><p v-if="!following.length" class="muted">还没有关注的作者。</p><div v-for="author in following" :key="author.id" class="split"><span>{{ author.nickname }}</span><button class="text-button" @click="unfollow(author.id)">取消关注</button></div></div>
        <div class="panel"><h2>站内通知</h2><p v-if="!notifications.length" class="muted">暂无新通知。</p>
          <div v-for="item in notifications" :key="item.eventId" class="report-line split">
            <RouterLink :to="item.eventType==='REPORT_RESOLVED' ? '/me' : '/wallet/'+item.entityId">{{ eventLabels[item.eventType] }}</RouterLink>
            <time class="muted">{{ dateText(item.occurredAt) }}</time>
          </div>
        </div>
        <div class="panel"><h2>举报进度</h2><p v-if="!reports.length" class="muted">暂无举报记录。</p>
          <div v-for="report in reports" :key="report.id" class="report-line">
            <div class="split"><strong>{{ report.reason }}</strong><span class="badge">{{ label[report.status] }}</span></div>
            <p v-if="report.decisionNote" class="muted">{{ report.decisionNote }}</p>
          </div>
        </div>
      </div>
      <RouterLink v-else :to="viewer.role === 'MERCHANT' ? '/merchant' : '/platform'" class="primary">{{ viewer.role === 'MERCHANT' ? '商户工作台' : '平台审核' }}</RouterLink>
      <button class="secondary logout" :disabled="busy" @click="logout">退出账号</button>
    </template>
  </section>
</template>
