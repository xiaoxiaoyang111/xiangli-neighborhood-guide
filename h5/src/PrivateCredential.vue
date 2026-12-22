<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { message, readImage } from './api'

const props = defineProps<{ path: string }>()
const preview = ref('')
const error = ref('')
const loading = ref(false)
let active = true

function close() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
}
async function open() {
  loading.value = true
  error.value = ''
  try {
    const file = await readImage(props.path)
    if (active) preview.value = URL.createObjectURL(file)
  } catch (cause) {
    if (active) error.value = message(cause)
  } finally { loading.value = false }
}
onUnmounted(() => { active = false; close() })
</script>

<template>
  <div class="stack">
    <button v-if="preview" type="button" class="secondary" @click="close">关闭证照预览</button>
    <button v-else type="button" class="secondary" :disabled="loading" @click="open">查看营业证照</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <img v-if="preview" :src="preview" alt="营业证照预览" class="credential-image">
  </div>
</template>
