import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

const root = new URL('../', import.meta.url)
const environment = process.env
const project = environment.XIANGLI_QA_PROJECT
assert.match(project || '', /^xiangli-(qa|ci)(-[a-z0-9]+)?$/, 'Set XIANGLI_QA_PROJECT to an isolated Compose project')
const base = environment.XIANGLI_QA_URL || 'http://127.0.0.1:18084'
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/, 'QA must use a local service')
const compose = ['compose', '--env-file', 'deploy/.env.example', '-f', 'deploy/compose.yml']
if (environment.XIANGLI_QA_COMPOSE_OVERRIDE) compose.push('-f', environment.XIANGLI_QA_COMPOSE_OVERRIDE)
compose.push('-p', project)
const suffix = randomUUID().slice(0, 8)
const code = {
  consumer: environment.XIANGLI_DEMO_CONSUMER_CODE || '246810',
  merchant: environment.XIANGLI_DEMO_MERCHANT_CODE || '681024',
  platform: environment.XIANGLI_DEMO_PLATFORM_CODE || '904682',
}
function docker(args, input) {
  return execFileSync('docker', [...compose, ...args], {cwd: root, encoding: 'utf8', input, timeout: 45_000}).trim()
}
function sql(query) {
  return docker(['exec','-T','-e','MYSQL_PWD=' + (environment.XIANGLI_DB_PASSWORD || 'local-xiangli-db'),
    'mysql','mysql','--batch','--skip-column-names','-u','xiangli','xiangli'], query)
}
function redis(...command) {
  return docker(['exec','-T','redis','redis-cli','--raw', ...command])
}
async function call(path, { token, method='GET', body, expected=200 } = {}) {
  const response = await fetch(base + '/api' + path, {
    method, headers: { ...(token ? { authorization:'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'content-type':'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  const data = await response.json().catch(() => null)
  assert.ok([expected].flat().includes(response.status),
    `${method} ${path}: HTTP ${response.status} ${JSON.stringify(data)}`)
  return data
}
async function poll(action, ready, description, ms=20_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await action()
    if (ready(value)) return value
    await wait(300)
  }
  assert.fail(description)
}
const signIn = async (account, password) => (await call('/auth/demo-login',{
  method:'POST',body:{account,code:password},
})).token
const [merchant, wrongShop, consumer, other, platform] = await Promise.all([
  signIn('merchant-a',code.merchant), signIn('merchant-b',code.merchant), signIn('visitor-a',code.consumer),
  signIn('visitor-b',code.consumer), signIn('platform-a',code.platform),
])
async function campaign(kind, stock) {
  return call('/merchant/campaigns',{token:merchant,method:'POST',expected:201,body:{
    shopId:1,title:`QA ${kind} ${suffix}`,rules:'隔离环境验收活动',kind,stock,priceCents:kind==='FREE' ? 0 : 900,
    startsAt:new Date(Date.now()-60_000).toISOString(), endsAt:new Date(Date.now()+3600_000).toISOString(),
    usableUntil:new Date(Date.now()+7200_000).toISOString(),
  }})
}

const free = await campaign('FREE',3)
const managed = await call('/merchant/shops',{token:merchant})
assert.deepEqual(managed.map(shop=>shop.id),[1])
await call('/merchant/shops/1',{token:wrongShop,method:'PATCH',expected:403,body:{
  revision:managed[0].revision,address:managed[0].address,description:managed[0].description,
  opensAt:managed[0].opensAt,closesAt:managed[0].closesAt,paused:false,
}})
let held
if (environment.XIANGLI_QA_BROKER_OUTAGE === 'true') docker(['stop','rabbitmq'])
try {
  const results = await Promise.all(Array.from({length:8}, () =>
    call('/vouchers/'+free.id+'/claim',{token:consumer,method:'POST'})))
  held = results[0]
  assert.equal(new Set(results.map(item=>item.id)).size,1)
  assert.equal(sql(`SELECT stock FROM tb_voucher WHERE id=${free.id}`),'2')
  if (environment.XIANGLI_QA_BROKER_OUTAGE === 'true') {
    assert.equal(sql(`SELECT status FROM domain_outbox WHERE entity_id='${held.id}' AND event_type='VOUCHER_ISSUED'`),'PENDING')
  }
} finally {
  if (environment.XIANGLI_QA_BROKER_OUTAGE === 'true') docker(['start','rabbitmq'])
}
await call('/me/vouchers/'+held.id,{token:other,expected:404})
await poll(() => call('/me/notifications',{token:consumer}), items =>
  items.some(item => item.entityId === held.id && item.eventType === 'VOUCHER_ISSUED'), '券通知未投递',45000)

const pin = await call('/me/vouchers/'+held.id+'/pin',{token:consumer,method:'POST'})
const redeemBody={shopId:1,code:pin.code}
await call('/merchant/redemptions',{token:wrongShop,method:'POST',expected:403,body:redeemBody})
const redemptions=await Promise.all(Array.from({length:8},() =>
  call('/merchant/redemptions',{token:merchant,method:'POST',body:redeemBody})))
assert.equal(new Set(redemptions.map(item=>item.redeemedAt)).size,1)
assert.equal(redemptions[0].status,'REDEEMED')
assert.equal(sql(`SELECT COUNT(*) FROM redemption WHERE held_id='${held.id}'`),'1')
await poll(() => call('/me/notifications',{token:consumer}), items =>
  items.some(item => item.entityId === held.id && item.eventType === 'VOUCHER_REDEEMED'), '核销通知未投递')
assert.equal(sql(`SELECT COUNT(*) FROM event_receipt WHERE event_id=(SELECT id FROM domain_outbox
 WHERE entity_id='${held.id}' AND event_type='VOUCHER_REDEEMED')`),'2')

const flash = await campaign('FLASH',50)
const names = Array.from({length:60},(_,i)=>`test-${suffix}-${i}`)
sql(`INSERT INTO tb_user(account,nickname,role) VALUES ${names.map(name=>`('${name}','QA','CONSUMER')`).join(',')}`)
const users = await Promise.all(names.map(name=>signIn(name,code.consumer)))
await poll(async()=>redis('GET','xiangli:flash:stock:'+flash.id), value=>value==='50','秒杀库存未就绪')
const latencies = []
const start = performance.now()
const outcomes = await Promise.all(Array.from({length:200}, async (_,i) => {
  const time = performance.now()
  const index=i % users.length
  const result=await call('/voucher-order/seckill/'+flash.id,{token:users[index],method:'POST',expected:[202,409]})
  latencies.push(performance.now()-time)
  return {index,result}
}))
const acceptanceElapsed = Math.round(performance.now()-start)
const accepted = outcomes.filter(item=>item.result?.id)
const ids = new Set(accepted.map(item=>item.result.id))
assert.equal(ids.size,50)
assert.equal(new Set(accepted.map(item=>item.index)).size,50)
const state={}
for (const item of accepted) {
  const previous=state[item.index]
  if (previous) assert.equal(item.result.id,previous)
  state[item.index]=item.result.id
}
const last = accepted[0]
await poll(() => call('/voucher-orders/'+last.result.id,{token:users[last.index]}), value=>value.status==='AWAITING_PAYMENT','券订单未落单')
await poll(async()=>sql(`SELECT COUNT(*) FROM tb_voucher_order WHERE voucher_id=${flash.id}`), count=>count==='50','秒杀订单未齐')
assert.equal(sql(`SELECT stock FROM tb_voucher WHERE id=${flash.id}`),'0')
assert.equal(redis('GET','xiangli:flash:stock:'+flash.id),'0')
await call('/voucher-orders/'+last.result.id,{token:other,expected:404})

const owner=sql(`SELECT user_id FROM tb_voucher_order WHERE id='${last.result.id}'`)
const replay=redis('EVAL',`
  local id=redis.call('XADD',KEYS[1],'*','orderId',ARGV[1],'voucherId',ARGV[2],'userId',ARGV[3],'acceptedAt',ARGV[4])
  redis.call('XCLAIM',KEYS[1],'orders','qa-stopped-consumer',0,id,'FORCE','IDLE',20000,'JUSTID')
  return id
`,'1','xiangli:flash:orders',last.result.id,String(flash.id),owner,String(Date.now()))
assert.match(replay,/^\d+-\d+$/)
await poll(async()=>redis('XRANGE','xiangli:flash:orders',replay,replay), value=>value==='','未接管旧消费者的待确认消息')
assert.equal(sql(`SELECT COUNT(*) FROM tb_voucher_order WHERE voucher_id=${flash.id}`),'50')

const payments=await Promise.all(Array.from({length:6},() =>
  call('/voucher-orders/'+last.result.id+'/demo-payment',{token:users[last.index],method:'POST'})))
assert.equal(new Set(payments.map(item=>item.heldId)).size,1)
assert.ok(payments[0].heldId)
assert.equal(sql(`SELECT COUNT(*) FROM held_voucher WHERE order_id='${last.result.id}'`),'1')

const refunds=await Promise.all(Array.from({length:4},() =>
  call('/voucher-orders/'+last.result.id+'/demo-refund',{token:users[last.index],method:'POST'})))
assert.equal(new Set(refunds.map(item=>item.heldId)).size,1)
assert.equal(refunds[0].status,'REFUNDED')
await poll(async()=>redis('GET','xiangli:flash:stock:'+flash.id),value=>value==='1','退款库存未返还')
const refundedVoucher=await call('/me/vouchers/'+refunds[0].heldId,{token:users[last.index]})
assert.equal(refundedVoucher.status,'REFUNDED')

const unpaid=[...ids].find(id=>id!==last.result.id)
sql(`UPDATE tb_voucher_order SET pay_by=CURRENT_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id='${unpaid}'`)
await poll(async()=>redis('GET','xiangli:flash:stock:'+flash.id),value=>value==='2','过期订单库存未返还')
assert.equal(sql(`SELECT stock FROM tb_voucher WHERE id=${flash.id}`),'2')
const expiredIndex = Number(Object.entries(state).find(([,id])=>id===unpaid)[0])
const repeated = await call('/voucher-order/seckill/'+flash.id,{method:'POST',token:users[expiredIndex],expected:202})
assert.equal(repeated.status,'EXPIRED')
const cancellable=[...ids].find(id=>id!==last.result.id && id!==unpaid)
const cancellingIndex=Number(Object.entries(state).find(([,id])=>id===cancellable)[0])
const canceled=await call('/voucher-orders/'+cancellable+'/cancel',{token:users[cancellingIndex],method:'POST'})
assert.equal(canceled.status,'CANCELLED')
await call('/voucher-orders/'+cancellable+'/demo-payment',{token:users[cancellingIndex],method:'POST',expected:409})
await poll(async()=>redis('GET','xiangli:flash:stock:'+flash.id),value=>value==='3','取消库存未返还')

if (environment.XIANGLI_QA_DEAD_LETTER === 'true') {
  const event=sql(`SELECT id FROM domain_outbox WHERE event_type='VOUCHER_REDEEMED' AND entity_id='${held.id}'`)
  const port=Number(environment.XIANGLI_RABBIT_UI_PORT || 15676)
  const credentials=Buffer.from('xiangli:'+(environment.XIANGLI_RABBIT_PASSWORD || 'local-xiangli-rabbit')).toString('base64')
  const delivered=await fetch(`http://127.0.0.1:${port}/api/exchanges/%2F/xiangli.events/publish`, {
    method:'POST', headers:{authorization:'Basic '+credentials, 'content-type':'application/json'},
    body:JSON.stringify({properties:{message_id:event},routing_key:'voucher.redeemed.v1',payload:'invalid-test-payload',payload_encoding:'string'})
  })
  assert.equal((await delivered.json()).routed,true)
  await poll(() => call('/platform/events',{token:platform}), items=>items.some(item=>item.id===event), '死信没有登记')
  await call('/platform/events/'+event+'/replay',{token:platform,method:'POST',expected:204,body:{reason:'隔离环境验证死信重放'}})
  await poll(async()=>sql(`SELECT status FROM domain_outbox WHERE id='${event}'`),value=>value==='PUBLISHED','重放消息没有重新投递')
  assert.equal(sql(`SELECT COUNT(*) FROM event_replay_audit WHERE event_id='${event}'`),'1')
  assert.equal(sql(`SELECT COUNT(*) FROM event_receipt WHERE event_id='${event}'`),'2')
  assert.equal(sql(`SELECT COUNT(*) FROM user_notification WHERE event_id='${event}'`),'1')
}
const system = await call('/platform/events/summary',{token:platform})
assert.equal(system.failed,0)
latencies.sort((a,b)=>a-b)
console.log(JSON.stringify({requests:200,accounts:60,stock:50,persisted:50,
  sameAccountRetries:200-60,duplicateClaimRequests:8,duplicateRedemptionRequests:8,duplicatePaymentRequests:6,
  claimedPending:true, stockReturnAfterExpiry:true, refundReturn:true, cancelReturn:true,
  deadLetterReplay:environment.XIANGLI_QA_DEAD_LETTER==='true', brokerOutage:environment.XIANGLI_QA_BROKER_OUTAGE==='true',
  acceptanceBatchMs:acceptanceElapsed, requestP95Ms:Math.round(latencies[189])}))
