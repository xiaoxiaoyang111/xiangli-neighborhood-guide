import { expect, test } from '@playwright/test'

function phoneNumber() {
  return '199' + Math.floor(Math.random() * 100_000_000).toString().padStart(8, '0')
}

test('本地短信验证码创建会话，发送冷却且验证码不可重用', async ({ page, request }) => {
  const options = await (await request.get('/api/auth/options')).json()
  test.skip(!options.sms || process.env.XIANGLI_SMS_MODE !== 'test', '需要绑定回环地址的短信测试模式')
  const phone = phoneNumber()
  await page.goto('/login')
  if (options.demo) await page.getByRole('button', { name: '短信验证码', exact: true }).click()
  await page.getByLabel('手机号').fill(phone)
  await page.getByRole('button', { name: '获取验证码' }).click()
  const status = page.getByRole('status')
  await expect(status).toContainText('本地测试验证码')
  const code = (await status.textContent())!.match(/\d{6}/)![0]

  expect((await request.post('/api/auth/sms/send', { data: { phone } })).status()).toBe(429)
  await page.getByLabel('短信验证码', { exact: true }).fill(code)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/me$/)
  await expect(page.getByRole('heading', { name: /^巷友/ })).toBeVisible()
  expect((await request.post('/api/auth/sms/login', { data: { phone, code } })).status()).toBe(401)
})

test('五次错误后使本轮短信验证码失效', async ({ request }) => {
  const options = await (await request.get('/api/auth/options')).json()
  test.skip(!options.sms || process.env.XIANGLI_SMS_MODE !== 'test', '需要绑定回环地址的短信测试模式')
  const phone = phoneNumber()
  const issued = await request.post('/api/auth/sms/send', { data: { phone } })
  expect(issued.ok()).toBe(true)
  const { testCode } = await issued.json()
  const wrong = testCode === '000000' ? '000001' : '000000'
  for (let attempt = 0; attempt < 5; attempt++) {
    expect((await request.post('/api/auth/sms/login', { data: { phone, code: wrong } })).status()).toBe(401)
  }
  expect((await request.post('/api/auth/sms/login', { data: { phone, code: testCode } })).status()).toBe(401)
})
