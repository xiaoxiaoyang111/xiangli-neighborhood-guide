import { expect, test } from '@playwright/test'

const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1kAAAAASUVORK5CYII=', 'base64')
const consumerCode = process.env.XIANGLI_DEMO_CONSUMER_CODE || '246810'
const platformCode = process.env.XIANGLI_DEMO_PLATFORM_CODE || '904682'

test('申请、驳回重提、证照权限、并行审批和门店授权', async ({ page, browser }) => {
  test.setTimeout(60_000)
  const title = '入驻验收咖啡 ' + Date.now()
  const platform = await browser.newPage()
  try {
    async function loginAs(account: string, code: string, screen: typeof page, next: string) {
      await screen.goto('/login?next=' + encodeURIComponent(next))
      await screen.getByLabel('账号', { exact: true }).selectOption(account)
      await screen.getByLabel('演示口令').fill(code)
      await screen.getByRole('button', { name: '登录', exact: true }).click()
      await expect(screen).not.toHaveURL(/\/login/)
      return { Authorization: 'Bearer ' + await screen.evaluate(() => localStorage.getItem('xiangli-session')) }
    }

    const owner = await loginAs('visitor-c', consumerCode, page, '/merchant/apply')
    await page.getByRole('button', { name: '新建入驻申请' }).click()
    await page.getByLabel('店名').fill(title)
    await page.locator('#apply-district').selectOption('1')
    await page.locator('#apply-category').selectOption('1')
    await page.getByLabel('门店地址').fill('验收街 5 号')
    await page.getByLabel('店铺介绍').fill('用于测试商户审核和授权。')
    await page.getByLabel('门店经度').fill('120.137181')
    await page.getByLabel('门店纬度').fill('30.319830')
    await page.getByLabel('开门时间').fill('09:00')
    await page.getByLabel('打烊时间').fill('19:00')
    await page.getByLabel('人均消费（元）').fill('35')
    await page.getByLabel('经营主体').fill('巷里联调商户')
    await page.getByLabel('营业登记编号').fill('TEST-42001')
    await page.getByLabel('联系人', { exact: true }).fill('测试联系人')
    await page.getByLabel('联系电话').fill('13900001111')
    await page.getByLabel('营业证照').setInputFiles({name:'qa.png',mimeType:'image/png',buffer:sample})
    await page.getByRole('button', { name: '提交入驻申请' }).click()
    await expect(page.getByRole('status')).toContainText('已提交')
    const list = await page.request.get('/api/me/merchant-applications',{headers:owner})
    const [pending] = await list.json()
    expect(pending.status).toBe('PENDING')
    const submitDirect = (shopName: string) => page.request.post('/api/me/merchant-applications', {
      headers: owner, multipart: {
        application: {name:'application.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify({
          shopName, districtId:1, categoryId:1, address:'验收街 5 号', description:'复验入驻状态',
          averageCents:3500, longitude:120.137181, latitude:30.319830, opensAt:'09:00', closesAt:'19:00',
          businessName:'巷里联调商户', registrationNumber:'TEST-42001', contactName:'测试联系人', contactPhone:'13900001111',
        }))},
        license: {name:'qa.png',mimeType:'image/png',buffer:sample},
      },
    })
    expect((await submitDirect(title + '重复申请')).status()).toBe(409)
    const ownerPermission = await page.request.get('/api/merchant/shops',{headers:owner})
    if (ownerPermission.ok()) {
      expect((await ownerPermission.json()).some((shop: {name:string}) => shop.name === title)).toBe(false)
    } else { expect(ownerPermission.status()).toBe(403) }
    const outsider = await page.request.post('/api/auth/demo-login',{data:{account:'visitor-a',code:consumerCode}})
    const other = { Authorization: 'Bearer ' + (await outsider.json()).token }
    expect((await page.request.get('/api/me/merchant-applications/' + pending.id + '/license',{headers:other})).status()).toBe(404)
    expect((await page.request.get('/api/me/merchant-applications/' + pending.id + '/license')).status()).toBe(401)

    const admin = await loginAs('platform-a', platformCode, platform, '/platform/onboarding')
    const card = platform.locator('article').filter({hasText:title})
    await card.getByText('申请资料', { exact: true }).click()
    await card.getByRole('button', { name: '查看营业证照' }).click()
    await expect(card.getByRole('img', { name: '营业证照预览' })).toBeVisible()
    await card.getByRole('button', { name: '审核申请' }).click()
    await card.getByLabel('审核结果').selectOption('REJECT')
    await card.getByLabel('审核理由').fill('请补充主体和门店对应关系')
    await card.getByRole('button', { name: '提交审核' }).click()
    await expect(platform.getByRole('status')).toContainText('已驳回')
    await page.getByRole('button', { name: '刷新进度' }).click()
    await expect(page.locator('article').filter({hasText:title}).getByText('请补充主体和门店对应关系')).toBeVisible()
    await page.locator('article').filter({hasText:title}).getByRole('button', { name: '修改后重提' }).click()
    await page.getByLabel('营业证照').setInputFiles({name:'qa.png',mimeType:'image/png',buffer:sample})
    await page.getByRole('button', { name: '提交入驻申请' }).click()
    await expect(page.getByRole('status')).toContainText('已提交')
    const [retry] = await (await page.request.get('/api/me/merchant-applications',{headers:owner})).json()
    expect(retry.id).not.toBe(pending.id)
    const decide = () => platform.request.post('/api/platform/merchant-applications/' + retry.id + '/decision',
      {headers:admin,data:{decision:'APPROVE',reason:'现场和证照已核对'}})
    const decided = await Promise.all([decide(), decide()])
    expect(decided.map(response=>response.status()).sort()).toEqual([200,409])
    const approved = await decided.find(response=>response.ok())!.json()
    await page.getByRole('button', { name: '刷新进度' }).click()
    await page.getByRole('link', { name: '进入商户工作台' }).click()
    await expect(page.getByRole('heading',{name:'商户工作台'})).toBeVisible()
    await expect(page.getByRole('option',{name:title})).toBeAttached()
    expect((await page.request.get('/api/merchant/stats?shopId=1',{headers:owner})).status()).toBe(403)
    expect((await page.request.get('/api/me/vouchers',{headers:owner})).status()).toBe(200)
    await expect.poll(async () => {
      const search = await page.request.get('/api/shops/nearby?lng=120.137181&lat=30.31983&q=' + encodeURIComponent(title))
      return (await search.json()).items.map((entry: {id:number}) => entry.id)
    }).toContain(approved.shopId)

    const withdrawal = await submitDirect(title + '撤回')
    expect(withdrawal.status()).toBe(201)
    const withdrawalId = (await withdrawal.json()).id
    const withdrawn = await page.request.post('/api/me/merchant-applications/' + withdrawalId + '/withdraw', {headers:owner})
    expect((await withdrawn.json()).status).toBe('WITHDRAWN')
    expect((await platform.request.post('/api/platform/merchant-applications/' + withdrawalId + '/decision',
      {headers:admin,data:{decision:'APPROVE',reason:'回归检查已撤回申请'}})).status()).toBe(409)
  } finally { await platform.close() }
})
