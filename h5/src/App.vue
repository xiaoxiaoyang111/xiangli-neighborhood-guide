<script setup lang="ts">
import { useRoute } from 'vue-router'
import { viewer } from './api'
const route = useRoute()
</script>

<template>
  <a class="skip" href="#main">跳到内容</a>
  <header class="topbar">
    <div class="top-inner">
      <RouterLink to="/" class="brand"><span class="brand-mark" aria-hidden="true">巷</span><span>巷里指南</span></RouterLink>
      <nav aria-label="主导航">
        <RouterLink to="/" :class="{ selected: route.name === 'shop' }">发现</RouterLink>
        <RouterLink to="/notes" :class="{ selected: route.name === 'note' }">手记</RouterLink>
        <RouterLink to="/me" :class="{ selected: ['wallet','voucher','order'].includes(String(route.name)) }">我的</RouterLink>
      </nav>
      <RouterLink v-if="viewer?.canManageShops" class="top-account" to="/merchant">商户工作台</RouterLink>
      <RouterLink v-else-if="viewer?.role === 'PLATFORM'" class="top-account" to="/platform">平台审核</RouterLink>
      <RouterLink v-else class="top-account" :to="viewer ? '/wallet' : '/login'">{{ viewer ? '我的券包' : '登录' }}</RouterLink>
    </div>
  </header>
  <main id="main" class="shell" tabindex="-1"><RouterView :key="route.path" /></main>
  <footer class="footer"><span>巷里指南</span><span>杭州 · 本地演示</span></footer>
</template>
