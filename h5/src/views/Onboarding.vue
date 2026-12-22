<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { dateText, label, message, request, refreshViewer, viewer, type MerchantApplication, type Option } from '../api'

const applications = ref<MerchantApplication[]>([])
const options = ref<{ districts: Option[]; categories: Option[] }>({ districts: [], categories: [] })
const draft = ref({
  shopName: '', districtId: '', categoryId: '', address: '', description: '',
  average: '', longitude: '', latitude: '', opensAt: '', closesAt: '',
  businessName: '', registrationNumber: '', contactName: '', contactPhone: '',
})
const credential = ref<File | null>(null)
const error = ref('')
const notice = ref('')
const busy = ref(false)
const loaded = ref(false)
const editing = ref(false)
const pending = computed(() => applications.value.some(item => item.status === 'PENDING'))

async function load() {
  if (!viewer.value || viewer.value.role === 'PLATFORM') return
  busy.value = true
  error.value = ''
  try {
    const [history, filters] = await Promise.all([
      request<MerchantApplication[]>('/me/merchant-applications'),
      request<typeof options.value>('/catalog/filters'),
    ])
    applications.value = history
    options.value = filters
    await refreshViewer()
    loaded.value = true
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}

function files(event: Event) {
  const input = event.target as HTMLInputElement
  credential.value = input.files?.[0] || null
  if (credential.value && credential.value.size > 2_097_152) {
    credential.value = null
    input.value = ''
    error.value = '营业证照须小于或等于 2 MB'
  } else { error.value = '' }
}

async function submit() {
  if (!credential.value) { error.value = '请选择营业证照'; return }
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const { average, ...fields } = draft.value
    const payload = {
      ...fields, districtId: Number(fields.districtId), categoryId: Number(fields.categoryId),
      longitude: Number(fields.longitude), latitude: Number(fields.latitude),
      averageCents: Math.round(Number(average) * 100),
      registrationNumber: fields.registrationNumber.trim(),
      contactPhone: fields.contactPhone.trim(),
    }
    const form = new FormData()
    form.set('application', new Blob([JSON.stringify(payload)], { type: 'application/json' }))
    form.set('license', credential.value)
    const saved = await request<MerchantApplication>('/me/merchant-applications', 'POST', form)
    applications.value = [saved, ...applications.value]
    editing.value = false
    credential.value = null
    notice.value = '入驻申请已提交'
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}

async function withdraw(id: number) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await request<MerchantApplication>('/me/merchant-applications/' + id + '/withdraw', 'POST')
    applications.value = applications.value.map(item => item.id === id ? result : item)
    notice.value = '已撤回申请'
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}

function reuse(item: MerchantApplication) {
  draft.value = {
    shopName: item.shopName, districtId: String(item.districtId), categoryId: String(item.categoryId),
    address: item.address, description: item.description, average: String(item.averageCents / 100),
    longitude: String(item.longitude), latitude: String(item.latitude), opensAt: item.opensAt.slice(0, 5),
    closesAt: item.closesAt.slice(0, 5), businessName: item.businessName, registrationNumber: item.registrationNumber,
    contactName: item.contactName, contactPhone: item.contactPhone,
  }
  editing.value = true
}

onMounted(load)
</script>

<template>
  <section class="narrow onboarding">
    <RouterLink to="/me" class="back">← 我的</RouterLink>
    <h1>商户入驻</h1>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <RouterLink v-if="!viewer" class="primary" :to="{ name: 'login', query: { next: '/merchant/apply' } }">登录后申请</RouterLink>
    <p v-else-if="viewer.role === 'PLATFORM'" class="notice">请通过平台的入驻审核查看申请。</p>
    <template v-else>
      <div class="actions">
        <button v-if="loaded && !pending && !editing" class="primary" type="button" @click="editing=true">新建入驻申请</button>
        <button class="secondary" type="button" :disabled="busy" @click="load">刷新进度</button>
        <RouterLink v-if="viewer.canManageShops" class="secondary" to="/merchant">进入商户工作台</RouterLink>
      </div>
      <form v-if="editing" class="panel stack" @submit.prevent="submit">
        <fieldset class="stack">
          <legend>门店信息</legend>
          <label>店名<input v-model="draft.shopName" required maxlength="80"></label>
          <div class="onboarding-grid">
            <label for="apply-district">街区<select id="apply-district" v-model="draft.districtId" required>
              <option value="">请选择</option><option v-for="item in options.districts" :key="item.id" :value="String(item.id)">{{ item.name }}</option>
            </select></label>
            <label for="apply-category">门店分类<select id="apply-category" v-model="draft.categoryId" required>
              <option value="">请选择</option><option v-for="item in options.categories" :key="item.id" :value="String(item.id)">{{ item.name }}</option>
            </select></label>
          </div>
          <label>门店地址<input v-model="draft.address" required maxlength="160"></label>
          <label>店铺介绍<textarea v-model="draft.description" required maxlength="500" rows="3" /></label>
          <div class="onboarding-grid">
            <label>门店经度<input v-model="draft.longitude" type="number" step="0.000001" min="-180" max="180" required></label>
            <label>门店纬度<input v-model="draft.latitude" type="number" step="0.000001" min="-85.051128" max="85.051128" required></label>
            <label>开门时间<input v-model="draft.opensAt" type="time" required></label>
            <label>打烊时间<input v-model="draft.closesAt" type="time" required></label>
          </div>
          <label>人均消费（元）<input v-model="draft.average" type="number" min="0" max="1000" step="0.01" required></label>
        </fieldset>
        <fieldset class="stack">
          <legend>经营资料</legend>
          <label>经营主体<input v-model="draft.businessName" required maxlength="100"></label>
          <label>营业登记编号<input v-model="draft.registrationNumber" required maxlength="40" pattern="[A-Za-z0-9\-]{5,40}"></label>
          <div class="onboarding-grid">
            <label>联系人<input v-model="draft.contactName" required maxlength="40"></label>
            <label>联系电话<input v-model="draft.contactPhone" type="tel" required maxlength="24"></label>
          </div>
          <label>营业证照<input type="file" accept="image/jpeg,image/png" required @change="files"></label>
          <p class="muted">支持 JPEG 或 PNG，最大 2 MB。联系方式和证照仅供入驻审核使用。</p>
        </fieldset>
        <div class="actions">
          <button class="primary" :disabled="busy">提交入驻申请</button>
          <button class="secondary" type="button" :disabled="busy" @click="editing=false; credential=null">取消填写</button>
        </div>
      </form>
      <h2>申请记录</h2>
      <p v-if="loaded && !applications.length" class="empty">暂无入驻申请。</p>
      <article v-for="item in applications" :key="item.id" class="panel stack">
        <div class="split"><h3>{{ item.shopName }}</h3><span class="badge">{{ item.status === 'PENDING' ? '待审核' : label[item.status] }}</span></div>
        <p class="muted">{{ dateText(item.submittedAt) }} · {{ item.address }}</p>
        <p v-if="item.decisionReason" class="prewrap">{{ item.decisionReason }}</p>
        <div class="actions">
          <RouterLink v-if="item.shopId" :to="'/shops/' + item.shopId" class="secondary">查看入驻门店</RouterLink>
          <button v-if="item.status === 'PENDING'" class="secondary" :disabled="busy" @click="withdraw(item.id)">撤回申请</button>
          <button v-if="(item.status === 'REJECTED' || item.status === 'WITHDRAWN') && !pending && !editing" class="secondary" @click="reuse(item)">修改后重提</button>
        </div>
      </article>
    </template>
  </section>
</template>
