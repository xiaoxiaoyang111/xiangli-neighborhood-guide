<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { dateText, message, request, viewer, type Blog, type Shop } from '../api'
const route = useRoute(), router = useRouter()
const notes = ref<Blog[]>([]), shops = ref<Shop[]>([])
const title = ref(''), content = ref(''), shopId = ref<number | ''>('')
const publish = ref(false), busy = ref(false), more = ref(false), error = ref('')
const imageFiles = ref<File[]>([])
const uploaded = new Map<File,string>()
let generation = 0
async function load(before?: number) {
  const current = ++generation
  const mode = String(route.query.mode || 'all')
  if (mode !== 'all' && viewer.value?.role !== 'CONSUMER') {
    await router.replace({ name: 'login', query: { next: route.fullPath } }); return
  }
  busy.value = true; error.value = ''
  const params = new URLSearchParams({ mode })
  if (route.query.shop) params.set('shop', String(route.query.shop))
  if (before) params.set('before', String(before))
  try {
    const list = await request<Blog[]>('/blogs?' + params)
    if (current !== generation) return
    notes.value = before ? [...notes.value, ...list] : list
    more.value = list.length === 20
  } catch (cause) { if (current === generation) error.value = message(cause) }
  finally { if (current === generation) busy.value = false }
}
async function openPublish() {
  if (viewer.value?.role !== 'CONSUMER') {
    await router.push({ name: 'login', query: { next: route.fullPath } }); return
  }
  publish.value = !publish.value
  if (!publish.value || shops.value.length) return
  try {
    shops.value = (await request<{items: Shop[]}>('/shops')).items
    if (route.query.shop) shopId.value = Number(route.query.shop)
  } catch (cause) { error.value = message(cause) }
}
async function submit() {
  busy.value = true; error.value = ''
  try {
    const imageIds: string[]=[]
    for (const file of imageFiles.value) {
      let id=uploaded.get(file)
      if (!id) {
        const data=new FormData()
        data.set('image',file)
        id=(await request<{id:string}>('/me/note-images','POST',data)).id
        uploaded.set(file,id)
      }
      imageIds.push(id)
    }
    const blog = await request<Blog>('/blogs', 'POST', {
      shopId: shopId.value, title: title.value, content: content.value, imageIds,
    })
    await router.push('/notes/' + blog.id)
  } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
function selectImages(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  if (files.length > 3 || files.some(file => file.size > 2_097_152)) {
    input.value=''; imageFiles.value=[]
    error.value='最多上传三张图片，每张限 2 MB。'
    return
  }
  error.value=''
  imageFiles.value=files
}
onMounted(() => load())
watch(() => route.query, () => load())
</script>

<template>
  <div class="intro"><div><p class="location">杭州 · 街区分享</p><h1>街区手记</h1></div><button class="primary" @click="openPublish">{{ publish ? '收起编辑' : '写手记' }}</button></div>
  <p v-if="error" role="alert" class="notice error">{{ error }}</p>
  <form v-if="publish" class="panel stack note-editor" @submit.prevent="submit">
    <label>关联门店<select v-model="shopId" required><option disabled value="">选择门店</option><option v-for="shop in shops" :key="shop.id" :value="shop.id">{{ shop.name }}</option></select></label>
    <label>标题<input v-model="title" required maxlength="100"></label>
    <label>内容<textarea v-model="content" rows="5" required maxlength="2000"></textarea></label>
    <label>手记图片（可选）<input type="file" accept="image/png,image/jpeg" multiple @change="selectImages"></label>
    <button class="primary" :disabled="busy">发布手记</button>
  </form>
  <div class="tabs" aria-label="手记范围">
    <RouterLink :to="{ name:'notes', query:{ shop:route.query.shop } }" :class="{active:!route.query.mode}">街区手记</RouterLink>
    <RouterLink :to="{ name:'notes', query:{ mode:'following', shop:route.query.shop } }" :class="{active:route.query.mode==='following'}">关注动态</RouterLink>
    <RouterLink v-if="viewer?.role==='CONSUMER'" :to="{ name:'notes', query:{ mode:'mine' } }" :class="{active:route.query.mode==='mine'}">我的手记</RouterLink>
    <RouterLink v-if="route.query.shop" class="text-button" to="/notes">清除门店筛选</RouterLink>
  </div>
  <p v-if="busy && !notes.length" class="empty" role="status">正在加载手记…</p>
  <p v-else-if="!notes.length && !error" class="empty">这里还没有手记。</p>
  <div class="note-grid" :aria-busy="busy"><RouterLink v-for="note in notes" :key="note.id" :to="'/notes/' + note.id" class="panel note-card">
    <span class="offer-mark">{{ note.shopName }}</span><h2>{{ note.title }}</h2><p class="excerpt">{{ note.content }}</p>
    <div class="shop-meta"><span>{{ note.nickname }}</span><span>{{ dateText(note.createdAt) }}</span><span>赞 {{ note.likes }} · 评论 {{ note.replies }}</span></div>
  </RouterLink></div>
  <button v-if="more" class="secondary load-more" :disabled="busy" @click="load(notes.at(-1)?.id)">更多手记</button>
</template>
