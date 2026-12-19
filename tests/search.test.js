import test from 'node:test'
import assert from 'node:assert/strict'
import {markets,scope,keyword,searchURL,expectedSearch,readMarket,compareWith,suggestion} from '../extension/search.js'
import {analyze} from '../extension/product.js'
import {mergeQuote,maxRows} from '../extension/comparison.js'
import {endpoint} from '../extension/api.js'
const row=title=>analyze({platform:'淘宝',page:'搜索',rows:[{title,selected:[],tags:[],price:'¥99'}]})[0]
const a=row('索尼 WH-1000XM6 头戴式无线耳机')
test('搜索词只用品牌型号，允许修改，不从订单或卖家描述生成',()=>{
  assert.equal(suggestion(a),'索尼 WH-1000XM6')
  assert.equal(suggestion(row('Sony WH1000XM6 耳机 联系我 13800000000')),'索尼 WH-1000XM6')
  assert.equal(suggestion({...a,page:'结算'}),'')
  assert.equal(suggestion(row('索尼 WH-1000XM6 / WF-1000XM6')),'')
  assert.equal(keyword('  ＸＭ６  头戴 '),'XM6 头戴')
  for(const s of ['138-0000-0000','地址','cookie','a@x.cn','xx?q=b','sk-abcd','x'.repeat(49)])assert.equal(keyword(s),'')
})
test('搜索目标固定，不能越站、重定向到详情、换词或重复参数',()=>{
  for(const m of markets){
    const url=searchURL(m,'耳机 A+B')
    assert.deepEqual(scope(m),{origins:['https://'+m.host+'/*']})
    assert.equal(expectedSearch(m,'耳机 A+B',url).platform,m.name)
    for(const u of [url+'&'+m.param+'=X',url.replace(m.host,m.host+'.example.com'),url.replace(m.path,'/item'),url.replace('https:','http:'),url.replace('A%2BB','B')])
      assert.equal(expectedSearch(m,'耳机 A+B',u),null)
    assert.throws(()=>endpoint(url.split('?')[0]))
  }
  assert.throws(()=>searchURL({...markets[0],host:'example.com'},'abc'))
})
test('基准只给候选，隔离 WH/WF、配件、二手和多容量',()=>{
  const kind=title=>compareWith(a,row(title)).kind
  assert.equal(kind('Sony WH1000XM6 头戴式耳机'),'similar')
  assert.equal(kind('索尼 WF1000XM6 入耳耳机'),'different')
  assert.equal(kind('索尼 WH1000XM6 耳机耳罩'),'different')
  assert.equal(kind('索尼 XM6 耳机'),'check')
  assert.equal(kind('索尼 WH1000XM6 耳机 海外版'),'check')
  assert.equal(compareWith(row('全新 索尼 WH1000XM6 耳机'),row('二手 索尼 WH1000XM6 耳机')).kind,'different')
  assert.equal(row('华硕 RTX5060Ti 8G/16G').conflict,true)
  assert.equal(row('华硕 RTX5060Ti 16G 16GB').conflict,false)
})
test('清单达上限时仍能更新已有记录',()=>{
  const rows=Array.from({length:maxRows},(_,key)=>({...a,key}))
  assert.equal(mergeQuote(rows,a),'full')
  assert.equal(mergeQuote(rows,{...a,key:0,readAt:a.readAt+1}),'renewed')
  assert.equal(rows.length,maxRows)
})
const m=markets[1],url=searchURL(m,'XM6')
function harness({allowed=true,href=url,blocked=false}={}){
 const calls=[]
 const api={
   permissions:{contains:async x=>{assert.deepEqual(x,scope(m));return allowed}},
   tabs:{create:async x=>{calls.push('open');assert.deepEqual(x,{url,active:false});return {id:67}},get:async id=>{assert.equal(id,67);return {status:'complete',url:href}}},
   scripting:{executeScript:async x=>{calls.push('read');assert.equal(x.target.tabId,67);assert.equal(x.args[0].query,'XM6');return [{result:{rows:[a],blocked,reason:'验证'}}]}}
 }
 const ctrl=new AbortController()
 return {calls,api,ctrl,run:()=>readMarket(m,'XM6',ctrl.signal,api)}
}
test('未授权不打开，跳转登录、换词、取消都不读取',async()=>{
 for(const opts of [{allowed:false},{href:'https://passport.jd.com/'},{href:searchURL(m,'XM5')}]){
   const h=harness(opts)
   assert.equal((await h.run()).stop,true)
   assert.deepEqual(h.calls,opts.href?['open']:[])
 }
 const h=harness()
 h.ctrl.abort()
 await h.run()
 assert.deepEqual(h.calls,[])
})
test('增强只注入刚创建的标签，验证页拒收，运行中撤权不导入',async()=>{
 const h=harness()
 assert.equal((await h.run()).data.rows.length,1)
 assert.deepEqual(h.calls,['open','read'])
 assert.equal((await harness({blocked:true}).run()).stop,true)
 const lost=harness()
 lost.api.permissions.contains=async()=>!lost.calls.includes('read')
 assert.equal((await lost.run()).data,undefined)
})
