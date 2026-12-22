<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { label, message, request, viewer, type Report } from '../api'
const reports = ref<Report[]>([]), status = ref('PENDING'), selected = ref<number | null>(null)
const reason = ref(''), remove = ref(false), busy = ref(false), error = ref('')
const typeLabels = { BLOG: '手记', COMMENT: '评论', REVIEW: '评价' }
async function load(before?: number) {
  if (viewer.value?.role !== 'PLATFORM') return
  busy.value = true; error.value = ''
  try {
    const params = new URLSearchParams()
    if (status.value) params.set('status', status.value)
    if (before) params.set('before', String(before))
    const results = await request<Report[]>('/platform/reports?' + params)
    reports.value = before ? [...reports.value, ...results] : results
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
function edit(id: number) { selected.value=id; reason.value=''; remove.value=false }
async function resolve(id: number) {
  busy.value = true; error.value = ''
  try {
    await request('/platform/reports/' + id + '/resolve', 'POST', { remove: remove.value, reason: reason.value })
    selected.value = null
    await load()
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
onMounted(() => load())
</script>

<template>
  <div class="intro"><div><p class="location">平台治理</p><h1>举报审核</h1></div><div class="actions"><RouterLink to="/platform/onboarding" class="secondary">商户入驻审核</RouterLink><RouterLink to="/platform/operations" class="secondary">门店与运行记录</RouterLink></div></div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <RouterLink v-if="viewer?.role !== 'PLATFORM'" :to="{ name:'login', query:{ next:'/platform' }}" class="primary">登录平台账号</RouterLink>
  <template v-else>
    <div class="section-heading"><h2>举报队列</h2><select v-model="status" aria-label="处理状态" @change="load()"><option value="PENDING">待处理</option><option value="REMOVED">已下架</option><option value="DISMISSED">已驳回</option><option value="">全部</option></select></div>
    <p v-if="!reports.length" class="empty" role="status">{{ busy ? '正在查询…' : '暂无此状态的举报。' }}</p>
    <article v-for="report in reports" :key="report.id" class="panel review">
      <div class="split"><h3>{{ typeLabels[report.targetType] }} #{{ report.targetId }}</h3><span class="badge">{{ label[report.status] }}</span></div>
      <p class="prewrap">{{ report.reason }}</p>
      <p v-if="report.decisionNote" class="muted">处理原因 · {{ report.decisionNote }}</p>
      <div v-if="report.status==='PENDING'" class="actions">
        <RouterLink v-if="report.targetType==='BLOG'" :to="'/notes/' + report.targetId" class="secondary">查看原文</RouterLink>
        <button v-if="selected!==report.id" class="primary" @click="edit(report.id)">处理举报</button>
      </div>
      <form v-if="selected===report.id" class="stack" @submit.prevent="resolve(report.id)">
        <label>处理结果<select v-model="remove"><option :value="false">驳回举报</option><option :value="true">下架内容</option></select></label>
        <label>处理原因<textarea v-model="reason" required rows="2" maxlength="500"></textarea></label>
        <div class="actions"><button class="primary" :disabled="busy">提交处理</button><button type="button" class="secondary" @click="selected=null">取消</button></div>
      </form>
    </article>
    <button v-if="reports.length && reports.length % 20 === 0" class="secondary" :disabled="busy" @click="load(reports.at(-1)?.id)">更多举报</button>
  </template>
</template>
