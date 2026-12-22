<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message, request, yuan, type Option, type Shop } from '../api'
import Photo from '../Photo.vue'
import Assistant from './Assistant.vue'

const route = useRoute()
const router = useRouter()
const query = ref(String(route.query.q || ''))
const filters = ref<{ districts: Option[]; categories: Option[] }>({ districts: [], categories: [] })
const shops = ref<Shop[]>([])
const busy = ref(true), more = ref(false), error = ref(''), locationTip = ref('')
const position = ref<{ lng: number; lat: number } | null>(null)
const page = ref(1)
let generation = 0
const district = computed(() => filters.value.districts.find(area => String(area.id) === route.query.district)?.name || '全部街区')
const sort = computed(() => String(route.query.sort || (position.value ? 'distance' : 'rating')))

async function load(append = false) {
  const current = ++generation
  busy.value = true
  error.value = ''
  const params = new URLSearchParams()
  for (const key of ['q','district','category','open','voucher','budget']) {
    if (typeof route.query[key] === 'string') params.set(key, route.query[key] as string)
  }
  params.set('sort', sort.value)
  params.set('page', String(append ? page.value + 1 : 1))
  if (position.value) for (const [key, value] of Object.entries(position.value)) params.set(key, String(value))
  try {
    const result = await request<{ items: Shop[]; hasMore: boolean }>('/shops?' + params)
    if (current !== generation) return
    shops.value = append ? [...shops.value, ...result.items] : result.items
    page.value = append ? page.value + 1 : 1
    more.value = result.hasMore
  } catch (cause) {
    if (current === generation) error.value = message(cause)
  } finally {
    if (current === generation) busy.value = false
  }
}

function setFilter(key: string, value: string | undefined) {
  void router.replace({ query: { ...route.query, [key]: value || undefined } })
}
function toggle(key: string) { setFilter(key, route.query[key] ? undefined : 'true') }
function locate() {
  locationTip.value = '正在获取位置…'
  if (!navigator.geolocation) {
    locationTip.value = '定位不可用，可从街区列表选择'
    return
  }
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    position.value = { lng: coords.longitude, lat: coords.latitude }
    locationTip.value = '已启用定位 · 搜索周边 5 公里'
    void load()
  }, () => { locationTip.value = '暂时无法定位，可从街区列表手动选择' }, { timeout: 8000 })
}
function reset() {
  query.value = ''
  position.value = null
  locationTip.value = ''
  if (Object.keys(route.query).length) void router.replace({ query: {} })
  else void load()
}
watch(() => route.query, () => { query.value = String(route.query.q || ''); void load() })
onMounted(async () => {
  void load()
  try { filters.value = await request('/catalog/filters') } catch (cause) { error.value = message(cause) }
})
</script>

<template>
  <section class="intro">
    <div>
      <p class="location"><span aria-hidden="true">●</span> 杭州 <span class="divider">/</span> {{ district }}</p>
      <h1>逛逛附近的街区</h1>
      <p class="lede">找一家现在值得去的店。</p>
    </div>
    <button type="button" class="secondary locate" @click="locate">◎ 使用我的位置</button>
  </section>
  <p v-if="locationTip" class="notice" role="status">
    {{ locationTip }} <button v-if="position" class="text-button" @click="reset">关闭定位</button>
  </p>

  <section class="search-panel" aria-label="门店筛选">
    <form class="search" @submit.prevent="setFilter('q', query.trim())">
      <label class="sr-only" for="search-shop">搜索店名、街区或品类</label>
      <input id="search-shop" v-model="query" maxlength="80" type="search" placeholder="搜索店名、街区或品类">
      <button class="primary">搜索</button>
    </form>
    <div class="filter-row">
      <label class="sr-only" for="district">街区</label>
      <select id="district" :value="route.query.district || ''" @change="setFilter('district', ($event.target as HTMLSelectElement).value)">
        <option value="">全部街区</option><option v-for="area in filters.districts" :key="area.id" :value="area.id">{{ area.name }}</option>
      </select>
      <label class="sr-only" for="category">品类</label>
      <select id="category" :value="route.query.category || ''" @change="setFilter('category', ($event.target as HTMLSelectElement).value)">
        <option value="">全部品类</option><option v-for="category in filters.categories" :key="category.id" :value="category.id">{{ category.name }}</option>
      </select>
      <button :class="{ active: route.query.open }" class="chip" :aria-pressed="!!route.query.open" @click="toggle('open')">营业中</button>
      <button :class="{ active: route.query.voucher }" class="chip" :aria-pressed="!!route.query.voucher" @click="toggle('voucher')">有优惠</button>
      <label class="sr-only" for="budget">人均预算</label>
      <select id="budget" :value="route.query.budget || ''" @change="setFilter('budget', ($event.target as HTMLSelectElement).value)">
        <option value="">人均预算</option><option value="3000">¥30 内</option><option value="4000">¥40 内</option><option value="6000">¥60 内</option>
      </select>
    </div>
  </section>

  <Assistant :district="Number(route.query.district) || undefined" :category="Number(route.query.category) || undefined"
    :budget="Number(route.query.budget) || undefined" :voucher="!!route.query.voucher" :lng="position?.lng" :lat="position?.lat" />

  <section aria-labelledby="results-heading">
    <div class="section-heading">
      <div><h2 id="results-heading">街区好店</h2><span v-if="!busy && !error" class="muted">已显示 {{ shops.length }} 家</span></div>
      <label class="sort">排序
        <select :value="sort" @change="setFilter('sort', ($event.target as HTMLSelectElement).value)">
          <option value="rating">评分优先</option><option value="price">人均最低</option><option value="distance" :disabled="!position">距离最近</option>
        </select>
      </label>
    </div>
    <p v-if="error" role="alert" class="notice error">{{ error }} <button class="text-button" @click="load()">重试</button></p>
    <p v-else-if="busy && !shops.length" role="status" class="empty">正在查找门店…</p>
    <div v-else-if="!shops.length" class="empty">
      <h3>没有符合条件的门店</h3><button class="secondary" @click="reset">重置筛选</button>
    </div>
    <div v-else class="shop-grid" :aria-busy="busy">
      <RouterLink v-for="shop in shops" :key="shop.id" :to="'/shops/' + shop.id" class="shop-card">
        <Photo :index="shop.photoIndex" />
        <div class="shop-copy">
          <div class="shop-tags"><span>{{ shop.district }} · {{ shop.category }}</span><span :class="shop.open ? 'open' : 'muted'">{{ shop.open ? '营业中' : shop.status === 'PAUSED' ? '临时歇业' : '休息中' }}</span></div>
          <h3>{{ shop.name }}</h3>
          <p class="muted">{{ shop.description }}</p>
          <div class="shop-meta">
            <strong v-if="shop.rating !== null" class="rating">★ {{ shop.rating.toFixed(1) }}</strong><span v-else>暂无评分</span>
            <span>人均 ¥{{ yuan(shop.averageCents) }}</span>
            <span v-if="shop.meters !== null">{{ shop.meters }} m</span>
            <span v-if="shop.hasVoucher" class="offer-mark">有优惠</span>
          </div>
        </div>
      </RouterLink>
    </div>
    <button v-if="more" class="secondary load-more" :disabled="busy" @click="load(true)">加载更多</button>
  </section>
</template>
