<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { dateText, message, request, viewer, type Author, type Blog, type Comment } from '../api'
const route = useRoute(), router = useRouter()
const note = ref<Blog | null>(null), comments = ref<Comment[]>([]), images = ref<string[]>([])
const error = ref(''), busy = ref(false), content = ref(''), confirmation = ref('')
const reportType = ref<'BLOG' | 'COMMENT'>('BLOG'), reportId = ref<number | null>(null), reason = ref('')
const common = ref<Author[] | null>(null)
const id = String(route.params.id)
const path = '/blogs/' + id
async function load() {
  try {
    [note.value, comments.value, images.value]=await Promise.all([request<Blog>(path),
      request<Comment[]>(path+'/comments'),request<string[]>(path+'/images')])
  }
  catch (cause) { error.value = message(cause) }
}
function canAct() {
  if (viewer.value?.role === 'CONSUMER') return true
  void router.push({ name: 'login', query: { next: route.fullPath } }); return false
}
async function act(action: () => Promise<void>) {
  if (!canAct() || busy.value) return
  busy.value = true; error.value = ''; confirmation.value = ''
  try { await action() } catch (cause) { error.value = message(cause) } finally { busy.value = false }
}
function like() {
  if (note.value) void act(async () => { note.value = await request(path + '/like?enabled=' + !note.value?.liked, 'PUT') })
}
function follow() {
  const author = note.value
  if (author) void act(async () => {
    await request('/follows/' + author.userId + '?enabled=' + !author.following, 'PUT')
    note.value = await request(path)
  })
}
function commonFollows() {
  const author = note.value
  if (author) void act(async () => { common.value = await request('/follows/' + author.userId + '/common') })
}
function addComment() {
  void act(async () => { await request(path + '/comments', 'POST', { content: content.value }); content.value = ''; await load() })
}
function openReport(type: 'BLOG' | 'COMMENT', target: number) {
  if (!canAct()) return
  reportType.value = type; reportId.value = target; reason.value = ''
}
function report() {
  void act(async () => {
    await request('/reports', 'POST', { targetType: reportType.value, targetId: reportId.value, reason: reason.value })
    confirmation.value = '举报已提交，可从「我的」查看处理进度。'
    reportId.value = null
  })
}
function remove(type: 'BLOG' | 'COMMENT', target: number) {
  if (!window.confirm(type === 'BLOG' ? '删除这篇手记？' : '删除这条评论？')) return
  void act(async () => {
    await request('/me/content/' + type + '/' + target, 'DELETE')
    if (type === 'BLOG') await router.replace('/notes')
    else await load()
  })
}
async function moreComments() {
  try { comments.value.push(...await request<Comment[]>(path + '/comments?before=' + comments.value.at(-1)?.id)) }
  catch (cause) { error.value = message(cause) }
}
onMounted(load)
</script>

<template>
  <section class="narrow">
    <RouterLink to="/notes" class="back">← 街区手记</RouterLink>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <p v-if="confirmation" class="notice" role="status">{{ confirmation }}</p>
    <template v-if="note">
      <article class="panel stack">
        <RouterLink :to="'/shops/' + note.shopId" class="offer-mark">{{ note.shopName }}</RouterLink>
        <h1>{{ note.title }}</h1><p class="muted">{{ note.nickname }} · {{ dateText(note.createdAt) }}</p>
        <p class="note-body">{{ note.content }}</p>
        <div v-if="images.length" class="note-photos">
          <img v-for="(image,index) in images" :key="image" :src="'/api/note-images/'+image"
               :alt="'手记配图 '+(index+1)" loading="lazy">
        </div>
        <div class="actions">
          <button class="secondary" :disabled="busy" :aria-pressed="note.liked" @click="like">{{ note.liked ? '已点赞' : '点赞' }} {{ note.likes }}</button>
          <button v-if="viewer?.id !== note.userId" class="secondary" :disabled="busy" @click="follow">{{ note.following ? '取消关注' : '关注作者' }}</button>
          <button v-if="viewer?.id !== note.userId" class="text-button" @click="commonFollows">共同关注</button>
          <button v-if="viewer?.id !== note.userId" class="text-button" @click="openReport('BLOG', note.id)">举报手记</button>
          <button v-else class="text-button" @click="remove('BLOG', note.id)">删除手记</button>
        </div>
        <p v-if="common" class="muted">{{ common.length ? common.map(author => author.nickname).join('、') : '暂无共同关注。' }}</p>
      </article>
      <form v-if="reportId !== null" class="panel stack" @submit.prevent="report">
        <label>举报原因<textarea v-model="reason" required rows="2" maxlength="500"></textarea></label>
        <div class="actions"><button class="primary" :disabled="busy">提交举报</button><button type="button" class="secondary" @click="reportId=null">取消</button></div>
      </form>
      <section>
        <div class="section-heading"><h2>评论 {{ note.replies }}</h2></div>
        <p v-if="!comments.length" class="empty">还没有评论。</p>
        <article v-for="comment in comments" :key="comment.id" class="panel review">
          <p class="split"><strong>{{ comment.nickname }}</strong><time class="muted">{{ dateText(comment.createdAt) }}</time></p>
          <p class="prewrap">{{ comment.content }}</p>
          <button v-if="comment.userId===viewer?.id" class="text-button" @click="remove('COMMENT', comment.id)">删除</button>
          <button v-else class="text-button" @click="openReport('COMMENT', comment.id)">举报评论</button>
        </article>
        <button v-if="comments.length && comments.length % 20 === 0" class="secondary" @click="moreComments">更多评论</button>
        <form class="panel stack" @submit.prevent="addComment">
          <label>写评论<textarea v-model="content" required maxlength="500" rows="3"></textarea></label>
          <button class="primary" :disabled="busy">发表评论</button>
        </form>
      </section>
    </template>
    <p v-else-if="!error" class="empty" role="status">正在加载手记…</p>
  </section>
</template>
