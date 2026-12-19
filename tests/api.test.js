import {test} from 'node:test'
import assert from 'node:assert/strict'
import {endpoint,config,products,parseReview,request,payload} from '../extension/api.js'
const row={platform:'京东',page:'搜索',title:'罗技 G304 黑色',ids:['G304'],selected:['黑色'],amount:9900,readAt:Date.now(),
  label:'页面价',specs:[],offers:['满100减10'],key:'HIDDEN_SKU',phone:'PRIVATE',tags:['PRIVATE'],notes:['PRIVATE']}
const items=products([row])
const ok={status:'一致',quote:'G304',reason:'型号匹配'}
const entry={id:1,model:ok,specs:{...ok,quote:'黑色'},offers:{status:'待确认',reason:'资格未知',quote:'满100减10'}}
const reply=items=>JSON.stringify({items})
const cfg=config('https://example.org/v1','my-model','test-only-secret')
test('基础路径、完整地址与本机接口，拒绝明文外站、混入凭据和查询参数',()=>{
  for(const addr of ['https://example.org','https://example.org/v1/','https://example.org/v1/chat/completions/'])
    assert.equal(endpoint(addr),'https://example.org/v1/chat/completions')
  assert.equal(endpoint('https://example.org/prefix/api'),'https://example.org/prefix/api/chat/completions')
  assert.equal(endpoint('http://127.0.0.1:1234/v1'),'http://127.0.0.1:1234/v1/chat/completions')
  for(const addr of ['http://example.org','http://localhost.example.org','https://name:pwd@example.org','https://example.org/?key=secret','file:///foo','data:,abc','https://example.org/#pwd'])
    assert.throws(()=>endpoint(addr))
  assert.throws(()=>config(cfg.url,'','secret'))
  assert.throws(()=>config(cfg.url,'model','abc\ndef'))
})
test('固定测试不带商品，复核仅发送白名单字段，拒绝订单与疑似联系方式',()=>{
  assert.doesNotMatch(JSON.stringify(payload(cfg.model)),/罗技|G304|secret/)
  assert.doesNotMatch(JSON.stringify(payload(cfg.model,items)),/HIDDEN|PRIVATE|secret/)
  assert.deepEqual(products([{...row,offers:['满100减10','微信abc','https://example.org']}])[0].优惠文案,['满100减10'])
  for(const input of [[],Array(6).fill(row),[{...row,page:'结算'}],[{...row,page:'购物车'}],[{...row,title:'音箱 138 00000000'}]])
    assert.throws(()=>products(input))
})
test('逐条绑定证据，拒绝缺项、重复编号、模型冒认实付或 HTML',()=>{
  assert.deepEqual(parseReview(reply([entry]),items)[0].model,ok)
  const two=products([row,{...row,title:'鼠标 A123',ids:['A123','G304']}])
  const swapped=parseReview(reply([{...entry,id:2},entry]),two)
  assert.equal(swapped[0].model.status,'一致')
  assert.equal(swapped[1].model.status,'待确认')
  assert.throws(()=>parseReview(reply([entry,entry]),two))
  for(const value of ['x',reply([]),reply([{id:1}]),...['已核实 1 元','<script>'].map(reason=>reply([{...entry,model:{...ok,reason}}]))])
    assert.throws(()=>parseReview(value,items))
})
test('POST 使用 Bearer 且禁用 Cookie、重定向、缓存和来源页，兼容无密钥本机服务',async t=>{
  let count=0
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    count++
    assert.equal(url,cfg.url)
    assert.equal(init.headers.Authorization,count===1?'Bearer test-only-secret':undefined)
    assert.deepEqual([init.method,init.credentials,init.redirect,init.cache,init.referrerPolicy],['POST','omit','error','no-store','no-referrer'])
    assert.deepEqual(JSON.parse(init.body),payload(cfg.model,count===1?null:items))
    return Response.json({choices:[{message:{content:count===1?'OK':reply([entry])}}]})
  })
  assert.equal(await request(cfg),true)
  assert.deepEqual((await request({...cfg,key:''},items))[0].model,ok)
  assert.equal(count,2)
})
test('异常不回显密钥或原始服务错误，不重试，支持取消和限制响应大小',async t=>{
  const stub=t.mock.method(globalThis,'fetch',async()=>new Response(cfg.key,{status:401}))
  await assert.rejects(request(cfg),e=>e.message.includes('401')&&!e.message.includes(cfg.key))
  stub.mock.mockImplementation(async()=>new Response('x'.repeat(140000)))
  await assert.rejects(request(cfg),/过大/)
  stub.mock.mockImplementation(async()=>{throw Error(cfg.key)})
  await assert.rejects(request(cfg),/连接失败/)
  await assert.rejects(request(cfg,null,AbortSignal.abort()),/取消/)
  assert.equal(stub.mock.callCount(),4)
})
