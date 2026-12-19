import {test} from 'node:test'
import assert from 'node:assert/strict'
import {offerTime,quoteAge,minute,requestBudget,dayKey} from '../extension/timing.js'
import {audit,plans} from '../extension/rules.js'
import {mergeQuote} from '../extension/comparison.js'
import {analyze,selectRows} from '../extension/product.js'
import {products} from '../extension/api.js'

const now=Date.parse('2026-12-17T12:00:00+08:00')
const dayEnd=Date.parse('2026-12-18T00:00:00+08:00')
const item=(title='牛奶 250ml×12盒',price='¥36',extra={},page='搜索')=>analyze({
  page,platform:'京东',rows:[{title,price,selected:[],tags:[],...extra}]
},now)[0]

test('读取时间与优惠时间独立，半小时提醒，两小时标旧，时间异常保守处理',()=>{
  assert.deepEqual([0,29,30,119,120].map(m=>quoteAge(now-m*minute,now).level),[0,0,1,1,2])
  assert.equal(quoteAge(now+1,now).level,2)
  assert.equal(quoteAge(undefined,now).level,2)
  const old=item('测试耳机','¥10',{readAt:now-120*minute}),recent=item(),warn=item('测试鼠标','¥20',{readAt:now-30*minute})
  assert.deepEqual(selectRows([old,warn,recent],{fresh:true},undefined,now),[recent])
  assert.deepEqual(selectRows([old,warn,recent],{price:true},undefined,now),[warn,recent,old])
  assert.throws(()=>products([{...old,readAt:Date.now()-120*minute}]))
})
test('重新读到同一张报价才更新时间，迟到消息、变价和不同数量分开处理',()=>{
  const rows=[],r=item()
  assert.equal(mergeQuote(rows,r),'added')
  assert.equal(mergeQuote(rows,{...r,readAt:now+100}),'renewed')
  assert.equal(mergeQuote(rows,r),'unchanged')
  assert.equal(rows[0].readAt,now+100)
  assert.equal(mergeQuote(rows,{...r,price:'¥39'}),'added')
  assert.equal(mergeQuote(rows,{...r,quantity:2}),'added')
  assert.equal(rows.length,3)
})
test('北京时间日期包含截止当天，指定时刻到达即停止，支持中文和数字时间范围',()=>{
  const date='平台券满100减10 有效期至2026年12月17日'
  assert.equal(offerTime(date,now).next,dayEnd)
  assert.equal(offerTime(date,dayEnd).state,'已过期')
  const range='满100减10 有效期：2026.12.17 12:00 至 2026/12/17 18:00'
  assert.equal(offerTime(range,now-1).state,'未开始')
  assert.equal(offerTime(range,now).rule,'满100减10')
  assert.equal(offerTime(range,now+360*minute).state,'已过期')
  assert.equal(offerTime('满100减10 使用时间 2026-12-16至2026-12-17',now).next,dayEnd)
})
test('无年份、非法日期、领取期限、含糊的使用时间不猜测',()=>{
  for(const d of ['有效期至12月18日','有效期至2026-02-29','截至今天','领取截止2026-12-18','有效期至2026-12-17 24:00','活动时间2026/12/17','有效期2026-12-19至2026-12-17']){
    assert.equal(offerTime('满100减10 '+d,now).state,'期限待确认',d)
  }
  assert.equal(offerTime('满100减10',now).state,'')
})
test('失效优惠不进入差额、凑单候选或模型输入，不把其他券的日期套过来',()=>{
  const r={price:'¥90¥100',selected:[],tags:['满100减10 有效期至2026-12-17','立减20元 已过期','店铺券满100减5 截至明天']}
  const before=audit(r,now),after=audit(r,dayEnd)
  assert.equal(before.gap,0)
  assert.equal(before.nextChange,dayEnd)
  assert.equal(before.excluded.length,2)
  assert.equal(after.gap,null)
  assert.deepEqual(after.offers,[])
  assert.equal(after.amount,9000)
  const expired=item('罗技鼠标','¥50',{tags:['本商品适用券满100减10，计入门槛金额50元 截止2020-01-01','满50减2']})
  assert.doesNotMatch(expired.candidates.join(''),/还差/)
  assert.deepEqual(products([{...expired,readAt:Date.now()}])[0].优惠文案,['满50减2'])
  assert.throws(()=>products([{...expired,readAt:Date.now(),nextChange:Date.now()-1}]))
})
test('组合求解排除明确过期、尚未开始和非法的期限',()=>{
  const c={id:'a',scope:true,basisConfirmed:true,basis:10000,threshold:10000,off:500,available:true}
  const compute=extra=>plans({base:10000,freight:0,coupons:[{...c,...extra}]},now)
  assert.equal(compute({validFrom:now,validUntil:dayEnd}).options[0].pay,9500)
  for(const extra of [{validUntil:now},{validFrom:now+1},{validUntil:null}])assert.deepEqual(compute(extra).options,[])
  assert.deepEqual(compute({threshold:20000,validUntil:now}).gaps,[])
})
test('每升、每千克、每百抽按展示价折算，只在同一单位内排序',()=>{
  const a=item(),b=item('纯牛奶 1.5L','¥15'),c=item('大米 500g*2袋','¥8'),d=item('抽纸 100抽×6包','¥12')
  assert.deepEqual([a,b,c,d].map(r=>r.unitPrice.cost),[1200,1000,800,200])
  assert.deepEqual(selectRows([a,c,d,b],{unit:'升'},undefined,now),[b,a])
  assert.deepEqual(selectRows([a,c,d,b],{min:'16',unit:'升'},undefined,now),[a])
  assert.equal(item('净含量 2.5千克','¥20').unitPrice.cost,800)
  assert.equal(item('牛奶','¥12',{selected:['250毫升×4盒']},'详情').unitPrice.cost,1200)
})
test('不推断赠品、含糊数量、规格冲突、部分款项或购物车的单位价格',()=>{
  for(const title of ['牛奶 250ml×12盒 送2盒','牛奶 250ml/500ml','牛奶 250ml 12盒','牛奶 250ml×0盒','大米 5kg×2袋×3','手机 5G','定金 牛奶 250ml','抽纸 100抽×6包+2包','牛奶 1-2L'])
    assert.equal(item(title).unitPrice,null,title)
  assert.equal(item(undefined,undefined,{quantity:2},'详情').unitPrice,null)
  assert.equal(item(undefined,undefined,{},'购物车').unitPrice,null)
  assert.equal(item('牛奶 250ml','¥12~36').unitPrice,null)
})
test('请求冷却三秒跨日保留，用量按北京时间午夜重计，默认不限',()=>{
  const last=dayEnd-1000,day=dayKey(last)
  assert.deepEqual(requestBudget(last,last,day,5,5),{count:5,wait:3,full:true})
  assert.deepEqual(requestBudget(dayEnd,last,day,5,5),{count:0,wait:2,full:false})
  assert.equal(requestBudget(last+3000,last,day,5,5).wait,0)
  assert.equal(requestBudget(last,last,day,500,0).full,false)
})
