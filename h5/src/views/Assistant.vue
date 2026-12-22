<script setup lang="ts">
import { ref } from 'vue'
import { dateText, message, request, yuan, type Option } from '../api'
type Result = {
  status: 'CLARIFY' | 'EMPTY' | 'RESULTS'; source: 'rules' | 'model'; checked_at: string; message: string;
  districts: Option[]; cards: { shop_id: number; name: string; district: string; category: string; average_cents: number;
    meters: number | null; open: boolean; hours: string; rating: number | null; review_count: number; offers: string[]; reason: string }[]
}
const props = defineProps<{ district?: number; category?: number; budget?: number; voucher: boolean; lng?: number; lat?: number }>()
const shown = ref(false), question = ref(''), open = ref(true), busy = ref(false)
const result = ref<Result | null>(null), error = ref('')
async function suggest(district?: number) {
  busy.value = true; error.value = ''; result.value = null
  try {
    result.value = await request('/assistant/recommend','POST', {
      question: question.value, district: district || props.district, category: props.category,
      budget: props.budget, voucher: props.voucher, lng: props.lng, lat: props.lat, open: open.value,
    })
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
</script>

<template>
  <section class="assistant-panel">
    <button class="secondary" :aria-expanded="shown" @click="shown=!shown">帮我挑店</button>
    <div v-if="shown" class="panel stack assistant-body">
      <form class="stack" @submit.prevent="suggest()">
        <label>想找什么店？<input v-model="question" maxlength="240" placeholder="例如：桥西直街，人均 40 元的咖啡店"></label>
        <label class="check-label"><input v-model="open" type="checkbox"> 仅推荐营业中的店</label>
        <button class="primary" :disabled="busy">{{ busy ? '正在查找…' : '查找推荐' }}</button>
      </form>
      <p v-if="error" role="alert" class="notice error">{{ error }}</p>
      <template v-if="result">
        <p v-if="result.message" role="status">{{ result.message }}</p>
        <div v-if="result.status==='CLARIFY'" class="actions">
          <button v-for="area in result.districts" :key="area.id" class="secondary" :disabled="busy" @click="suggest(area.id)">{{ area.name }}</button>
        </div>
        <p v-if="result.cards.length" class="muted">{{ result.source === 'model' ? 'AI 生成理由' : '根据门店数据匹配' }} · {{ dateText(result.checked_at) }}</p>
        <article v-for="card in result.cards" :key="card.shop_id" class="panel stack">
          <div class="split"><h3><RouterLink :to="'/shops/'+card.shop_id">{{ card.name }}</RouterLink></h3><span class="badge">{{ card.category }}</span></div>
          <p>{{ card.reason }}</p>
          <p class="muted">{{ card.district }} · 人均 ¥{{ yuan(card.average_cents) }} · {{ card.hours }}
            <span v-if="card.meters !== null"> · {{ card.meters }} m</span>
            <span v-if="card.rating !== null"> · ★ {{ card.rating.toFixed(1) }}（{{ card.review_count }}）</span>
          </p>
          <p v-for="offer in card.offers" :key="offer">{{ offer }}</p>
        </article>
      </template>
    </div>
  </section>
</template>
