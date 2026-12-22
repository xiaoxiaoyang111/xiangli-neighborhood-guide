<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Photo from '../Photo.vue'
import { dateText, label, message, rememberOrder, request, viewer, yuan, type FlashState, type Held, type Offer, type Review, type Shop } from '../api'

const route = useRoute(), router = useRouter()
const shop = ref<Shop | null>(null)
const offers = ref<Offer[]>([])
const reviews = ref<Review[]>([])
const pending = ref(false), loadError = ref(''), actionError = ref('')
const content = ref(''), rating = ref(5), reviewFilter = ref<number | ''>('')
const selectedReport = ref<number | null>(null), reason = ref(''), reported = ref<number[]>([])
const id = String(route.params.id)

onMounted(async () => {
  try {
    const [data, campaigns, list] = await Promise.all([
      request<Shop>('/shops/' + id), request<Offer[]>('/shops/' + id + '/vouchers'), request<Review[]>('/shops/' + id + '/reviews'),
    ])
    shop.value = data
    offers.value = campaigns
    reviews.value = list
  } catch (cause) { loadError.value = message(cause) }
})
function canAct() {
  if (viewer.value?.role === 'CONSUMER') return true
  void router.push({ name: 'login', query: { next: route.fullPath } })
  return false
}
async function act(action: () => Promise<void>) {
  if (!canAct() || pending.value) return
  pending.value = true
  actionError.value = ''
  try { await action() } catch (cause) { actionError.value = message(cause) } finally { pending.value = false }
}
function take(offer: Offer) {
  void act(async () => {
    if (offer.campaign.kind === 'FREE') {
      const held = await request<Held>('/vouchers/' + offer.campaign.id + '/claim', 'POST')
      await router.push('/wallet/' + held.id)
    } else {
      const order = await request<FlashState>('/voucher-order/seckill/' + offer.campaign.id, 'POST')
      rememberOrder(order.id)
      await router.push('/orders/' + order.id)
    }
  })
}
async function loadReviews(before?: number) {
  try {
    const parameters = new URLSearchParams()
    if (reviewFilter.value) parameters.set('rating', String(reviewFilter.value))
    if (before) parameters.set('before', String(before))
    const list = await request<Review[]>('/shops/' + id + '/reviews?' + parameters)
    reviews.value = before ? [...reviews.value, ...list] : list
  } catch (cause) { actionError.value = message(cause) }
}
function writeReview() {
  void act(async () => {
    await request('/shops/' + id + '/reviews', 'POST', { rating: rating.value, content: content.value })
    content.value = ''
    await loadReviews()
    shop.value = await request('/shops/' + id)
  })
}
function submitReport(targetId: number) {
  void act(async () => {
    await request('/reports', 'POST', { targetType: 'REVIEW', targetId, reason: reason.value })
    reported.value.push(targetId); reason.value = ''; selectedReport.value = null
  })
}
</script>

<template>
  <RouterLink class="back" to="/" @click.prevent="router.options.history.state.back?.toString().startsWith('/?') ? router.back() : router.push('/')">← 返回发现</RouterLink>
  <p v-if="loadError" role="alert" class="notice error">{{ loadError }}</p>
  <p v-else-if="!shop" role="status" class="empty">正在加载门店…</p>
  <template v-else>
    <section class="detail-hero">
      <Photo :index="shop.photoIndex" :name="shop.name + '店面'" />
      <div class="detail-copy">
        <p class="location">{{ shop.district }} · {{ shop.category }}</p>
        <h1>{{ shop.name }}</h1>
        <p>{{ shop.description }}</p>
        <div class="shop-meta">
          <span :class="shop.open ? 'open' : 'muted'">{{ shop.open ? '营业中' : shop.status === 'PAUSED' ? '临时歇业' : '休息中' }}</span>
          <strong v-if="shop.rating" class="rating">★ {{ shop.rating.toFixed(1) }}（{{ shop.reviewCount }}）</strong>
          <span>人均 ¥{{ yuan(shop.averageCents) }}</span>
        </div>
        <dl class="details"><dt>地址</dt><dd>{{ shop.address }}</dd><dt>营业时间</dt><dd>{{ shop.opensAt.slice(0,5) }}–{{ shop.closesAt.slice(0,5) }}</dd></dl>
      </div>
    </section>
    <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
    <div class="detail-columns">
      <section>
        <div class="section-heading"><h2>到店优惠</h2></div>
        <p v-if="!offers.length" class="empty">这家店暂无优惠。</p>
        <article v-for="offer in offers" :key="offer.campaign.id" class="panel offer">
          <div><span class="offer-mark">{{ offer.campaign.kind === 'FREE' ? '免费券' : '限时抢购' }}</span><h3>{{ offer.campaign.title }}</h3></div>
          <strong class="offer-price">{{ offer.campaign.kind === 'FREE' ? '免费' : '¥' + yuan(offer.campaign.priceCents) }}</strong>
          <p>{{ offer.campaign.rules }}</p>
          <p class="muted">领取截止 {{ dateText(offer.campaign.endsAt) }}<br>到店使用至 {{ dateText(offer.campaign.usableUntil) }}</p>
          <button class="primary" :disabled="offer.availability !== 'AVAILABLE' || pending" @click="take(offer)">
            {{ offer.availability === 'AVAILABLE' ? offer.campaign.kind === 'FREE' ? '免费领券' : '立即抢购' : label[offer.availability] }}
          </button>
        </article>
      </section>
      <section>
        <div class="section-heading"><h2>门店实评</h2>
          <select v-model="reviewFilter" aria-label="筛选评价星级" @change="loadReviews()"><option value="">全部星级</option><option v-for="n in 5" :key="n" :value="n">{{ n }} 星</option></select>
        </div>
        <div v-if="!reviews.length" class="empty">暂时没有符合条件的评价。</div>
        <article v-for="review in reviews" :key="review.id" class="panel review">
          <p><strong>{{ review.nickname }}</strong> <span class="rating">★ {{ review.rating }}</span><span v-if="review.verified" class="open"> 已消费</span></p>
          <p class="prewrap">{{ review.content }}</p>
          <button class="text-button" v-if="review.userId !== viewer?.id && !reported.includes(review.id)" @click="canAct() && (selectedReport = review.id)">举报评价</button>
          <span v-if="reported.includes(review.id)" class="muted">已提交举报</span>
          <form v-if="selectedReport === review.id" class="stack" @submit.prevent="submitReport(review.id)">
            <label>举报原因<input v-model="reason" required maxlength="500"></label><button class="secondary" :disabled="pending">提交举报</button>
          </form>
        </article>
        <button v-if="reviews.length && reviews.length % 20 === 0" class="secondary" @click="loadReviews(reviews.at(-1)?.id)">更多评价</button>
        <form v-if="viewer?.role === 'CONSUMER'" class="panel stack" @submit.prevent="writeReview">
          <h3>写评价</h3>
          <label>星级<select v-model="rating"><option v-for="n in 5" :key="n" :value="n">{{ n }} 星</option></select></label>
          <label>到店感受<textarea v-model="content" required maxlength="1000" rows="3"></textarea></label>
          <button class="primary" :disabled="pending">发布评价</button>
        </form>
        <RouterLink v-else :to="{ name: 'login', query: { next: route.fullPath } }" class="secondary">登录后评价</RouterLink>
        <RouterLink :to="{ name: 'notes', query: { shop: shop.id } }" class="related">查看此店的街区手记 →</RouterLink>
      </section>
    </div>
  </template>
</template>
