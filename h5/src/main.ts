import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import { restore } from './api'
import { standalone } from './prototype/routes'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(_to, _from, saved) { return saved || { top: 0 } },
  routes: [
    { path: '/', name: 'discover', component: () => import('./views/Discover.vue') },
    { path: '/shops/:id', name: 'shop', component: () => import('./views/ShopDetail.vue') },
    { path: '/notes', name: 'notes', component: () => import('./views/Notes.vue') },
    { path: '/notes/:id', name: 'note', component: () => import('./views/NoteDetail.vue') },
    { path: '/me', name: 'me', component: () => import('./views/Profile.vue') },
    { path: '/login', name: 'login', component: () => import('./views/Login.vue') },
    { path: '/wallet', name: 'wallet', component: () => import('./views/Wallet.vue') },
    { path: '/wallet/:id', name: 'voucher', component: () => import('./views/Voucher.vue') },
    { path: '/orders/:id', name: 'order', component: () => import('./views/Order.vue') },
    { path: '/merchant/apply', component: () => import('./views/Onboarding.vue') },
    { path: '/platform/onboarding', component: () => import('./views/OnboardingReview.vue') },
    { path: '/merchant/manage', component: () => import('./views/MerchantManage.vue') },
    { path: '/platform/operations', component: () => import('./views/Operations.vue') },
    { path: '/merchant', name: 'merchant', component: () => import('./views/Merchant.vue') },
    { path: '/platform', name: 'platform', component: () => import('./views/Platform.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
router.beforeEach(to => {
  if (standalone.has(to.path)) return true
  window.location.assign(to.fullPath)
  return false
})
void restore().finally(() => createApp(App).use(router).mount('#app'))
