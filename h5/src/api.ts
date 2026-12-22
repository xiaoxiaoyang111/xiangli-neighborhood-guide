import { ref } from 'vue'

export type Role = 'CONSUMER' | 'MERCHANT' | 'PLATFORM'
export type Viewer = { id: number; nickname: string; account: string; role: Role; canManageShops: boolean }
export type MerchantApplication = {
  id: number; applicantId: number; applicantName: string; shopName: string; districtId: number; district: string;
  categoryId: number; category: string; address: string; description: string; averageCents: number;
  longitude: number; latitude: number; opensAt: string; closesAt: string; businessName: string;
  registrationNumber: string; contactName: string; contactPhone: string; shopId: number | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'; decisionReason: string | null; submittedAt: string;
}
export type Option = { id: number; name: string }
export type Shop = {
  id: number; name: string; district: string; districtId: number; category: string; photoIndex: number;
  address: string; description: string; averageCents: number; rating: number | null; reviewCount: number;
  open: boolean; status: string; revision: number; hasVoucher: boolean; meters: number | null; opensAt: string; closesAt: string;
}
export type Offer = { availability: string; campaign: {
  id: number; shopId: number; title: string; rules: string; kind: 'FREE' | 'FLASH';
  stock: number; priceCents: number; startsAt: string; endsAt: string; usableUntil: string;
} }
export type Held = {
  id: string; voucherId: number; shopId: number; shopName: string; title: string; rules: string;
  usableUntil: string; redeemedAt: string | null; status: 'USABLE' | 'REDEEMED' | 'EXPIRED' | 'REFUNDED';
}
export type Order = {
  id: string; voucherId: number; priceCents: number; title: string; shopId: number;
  status: string; acceptedAt: string; payBy: string; heldId: string | null;
}
export type FlashState = { id: string; voucherId: number; status: string; order: Order | null; reason: string | null }
export type Blog = {
  id: number; shopId: number; shopName: string; userId: number; nickname: string; title: string;
  content: string; likes: number; replies: number; liked: boolean; following: boolean; createdAt: string;
}
export type Comment = { id: number; userId: number; nickname: string; content: string; createdAt: string }
export type Review = Comment & { rating: number; verified: boolean }
export type Report = {
  id: number; targetType: 'BLOG' | 'COMMENT' | 'REVIEW'; targetId: number; reason: string;
  status: 'PENDING' | 'DISMISSED' | 'REMOVED'; decisionNote: string | null; resolverId: number | null;
}
export type Notification = { eventId: string; eventType: string; entityId: string; occurredAt: string }
export type Sign = { date: string; signed: boolean; streak: number }
export type Author = { id: number; nickname: string }
export const viewer = ref<Viewer | null>(null)
export const portfolioMode = ref(false)
const sessionKey = 'xiangli-session'

export class RequestError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

async function responseFor(path: string, method: string, body?: unknown, accept = 'application/json, application/problem+json') {
  const token = portfolioMode.value ? null : localStorage.getItem(sessionKey)
  const headers = new Headers({ Accept: accept })
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (body !== undefined && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch('/api' + path, { method, headers, body: body === undefined || body instanceof FormData ? body : JSON.stringify(body) })
  } catch {
    throw new RequestError(0, 'OFFLINE', '暂时无法连接服务，请检查网络后重试')
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { code?: string; detail?: string }
    if (response.status === 401 && path !== '/auth/demo-login' && path !== '/auth/sms/login') clearSession()
    throw new RequestError(response.status, data.code || '', data.detail || '操作失败，请稍后重试')
  }
  return response
}

export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await responseFor(path, method, body)
  return response.status === 204 ? undefined as T : response.json()
}

export async function readImage(path: string): Promise<Blob> {
  return (await responseFor(path, 'GET', undefined, 'image/jpeg, image/png, application/problem+json')).blob()
}

export async function refreshViewer() {
  viewer.value = await request<Viewer>('/auth/me')
}

export async function login(account: string, code: string) {
  await signIn('/auth/demo-login', { account, code })
}

export async function loginByPhone(phone: string, code: string) {
  await signIn('/auth/sms/login', { phone, code })
}

async function signIn(path: string, credentials: Record<string, string>) {
  const data = await request<{ token: string; viewer: Viewer }>(path, 'POST', credentials)
  localStorage.setItem(sessionKey, data.token)
  viewer.value = data.viewer
}
export async function configureSite() {
  try {
    const options = await request<{ portfolio?: boolean }>('/auth/options')
    portfolioMode.value = options.portfolio === true
  } catch {
    // The API can still be starting when the static page first loads.
  }
}

export async function restore() {
  if (portfolioMode.value) return
  if (!localStorage.getItem(sessionKey)) return
  try { await refreshViewer() } catch { viewer.value = null }
}
export function clearSession() {
  localStorage.removeItem(sessionKey)
  viewer.value = null
}
export const message = (error: unknown) => error instanceof Error ? error.message : '操作失败，请稍后重试'
export const yuan = (cents: number) => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(cents / 100)
export const dateText = (value: string) => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(value.includes('Z') || /[+-]\d\d:\d\d$/.test(value) ? value : value + 'Z'))
export const label: Record<string, string> = {
  AVAILABLE: '可领取', UPCOMING: '未开始', SOLD_OUT: '售罄', ENDED: '活动已结束', STOPPED: '已停用',
  ACCEPTED: '排队中', AWAITING_PAYMENT: '待付款', PAID: '已付款', EXPIRED: '已过期', FAILED: '抢购失败',
  CANCELLED: '已取消', REFUNDED: '已退款', APPROVED: '已通过', REJECTED: '已驳回', WITHDRAWN: '已撤回',
  USABLE: '可使用', REDEEMED: '已核销', PENDING: '待处理', DISMISSED: '已驳回', REMOVED: '已下架',
}
export function rememberOrder(id: string) {
  if (viewer.value) localStorage.setItem('xiangli-order:' + viewer.value.id, id)
}
export function lastOrder() {
  return viewer.value && localStorage.getItem('xiangli-order:' + viewer.value.id)
}
