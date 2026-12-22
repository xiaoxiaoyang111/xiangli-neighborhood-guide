<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PrivateCredential from '../PrivateCredential.vue'
import { dateText, label, message, request, viewer, yuan, type MerchantApplication } from '../api'

const items = ref<MerchantApplication[]>([])
const status = ref('PENDING')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const selected = ref<number | null>(null)
const decision = ref<'APPROVE' | 'REJECT'>('APPROVE')
const reason = ref('')
const more = ref(false)

async function load(before?: number) {
  if (viewer.value?.role !== 'PLATFORM') return
  busy.value = true
  error.value = ''
  try {
    const query = new URLSearchParams()
    if (status.value) query.set('status', status.value)
    if (before) query.set('before', String(before))
    const page = await request<MerchantApplication[]>('/platform/merchant-applications?' + query)
    items.value = before ? [...items.value, ...page] : page
    more.value = page.length === 20
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}

async function review(id: number) {
  busy.value = true
  notice.value = ''
  error.value = ''
  try {
    const result = await request<MerchantApplication>('/platform/merchant-applications/' + id + '/decision', 'POST',
      { decision: decision.value, reason: reason.value })
    selected.value = null
    notice.value = result.status === 'APPROVED' ? '已通过入驻申请并开通门店权限' : '已驳回入驻申请'
    await load()
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}

onMounted(() => load())
</script>

<template>
  <section class="narrow onboarding">
    <RouterLink to="/platform" class="back">← 平台审核</RouterLink>
    <h1>商户入驻审核</h1>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <RouterLink v-if="!viewer" class="primary" :to="{ name: 'login', query: { next: '/platform/onboarding' } }">登录平台账号</RouterLink>
    <p v-else-if="viewer.role !== 'PLATFORM'" class="notice">请使用平台账号审核申请。</p>
    <template v-else>
      <div class="section-heading">
        <h2>入驻申请</h2>
        <select v-model="status" aria-label="入驻审核状态" :disabled="busy" @change="selected=null; load()">
          <option value="PENDING">待审核</option><option value="APPROVED">已通过</option>
          <option value="REJECTED">已驳回</option><option value="WITHDRAWN">已撤回</option><option value="">全部</option>
        </select>
      </div>
      <p v-if="!items.length && !busy" class="empty">当前没有符合条件的申请。</p>
      <article v-for="item in items" :key="item.id" class="panel stack">
        <div class="split"><h3>{{ item.shopName }}</h3><span class="badge">{{ item.status === 'PENDING' ? '待审核' : label[item.status] }}</span></div>
        <p class="muted">{{ item.district }} · {{ item.category }} · {{ dateText(item.submittedAt) }}</p>
        <p>{{ item.address }} · 人均 ¥{{ yuan(item.averageCents) }}</p>
        <details class="application-detail">
          <summary>申请资料</summary>
          <dl class="details">
            <dt>经营主体</dt><dd>{{ item.businessName }}</dd><dt>登记编号</dt><dd>{{ item.registrationNumber }}</dd>
            <dt>申请人</dt><dd>{{ item.applicantName }}</dd><dt>联系人</dt><dd>{{ item.contactName }} · {{ item.contactPhone }}</dd>
            <dt>营业时段</dt><dd>{{ item.opensAt.slice(0,5) }}–{{ item.closesAt.slice(0,5) }}</dd>
            <dt>经纬度</dt><dd>{{ item.longitude }}，{{ item.latitude }}</dd>
            <dt>店铺介绍</dt><dd class="prewrap">{{ item.description }}</dd>
          </dl>
          <PrivateCredential :path="'/platform/merchant-applications/' + item.id + '/license'" />
        </details>
        <p v-if="item.decisionReason" class="prewrap">{{ item.decisionReason }}</p>
        <form v-if="selected === item.id" class="stack" @submit.prevent="review(item.id)">
          <label>审核结果<select v-model="decision"><option value="APPROVE">同意入驻</option><option value="REJECT">驳回申请</option></select></label>
          <label>审核理由<textarea v-model="reason" maxlength="400" required rows="2" /></label>
          <div class="actions"><button class="primary" :disabled="busy">提交审核</button><button type="button" class="secondary" @click="selected=null">取消</button></div>
        </form>
        <button v-else-if="item.status === 'PENDING'" class="secondary" :disabled="busy" @click="selected=item.id; decision='APPROVE'; reason=''">审核申请</button>
      </article>
      <button v-if="more" class="secondary" :disabled="busy" @click="load(items.at(-1)?.id)">更多申请</button>
    </template>
  </section>
</template>
