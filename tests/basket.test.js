import {test} from 'node:test'
import assert from 'node:assert/strict'
import {analyze} from '../extension/product.js'
import {groupRows,family} from '../extension/grouping.js'
import {calculateBasket,crossOffer,exclusions} from '../extension/basket.js'
import {products} from '../extension/api.js'

const now=Date.now(),ruleText='跨店满300减50'
const item=(title,price='¥270',tags=[],selected=[])=>analyze({platform:'京东',page:'搜索',rows:[{title,price,tags,selected}]},now)[0]
const line=(amount,role='extra',shipping=0,tag=ruleText)=>({
  row:item('测试商品 '+amount,'¥'+amount,tag?[tag]:[]),basis:amount*100,role,shipping
})
const plan=()=>line(270,'planned')
const calc=(lines,params={})=>calculateBasket({lines,confirmed:true,ruleText,...params},now)
test('品牌别名和英文连写归组，保留每张卡片并区分所选规格、成色、版本与条件价',()=>{
  const plain=item('全新罗技 G304 鼠标','¥100',[],['黑色'])
  const rows=[plain,{...item('全新 LogitechG304 鼠标','¥80',[],['黑色']),platform:'淘宝'},
    item('二手罗技G304鼠标','¥60',[],['黑色']),item('全新罗技G304鼠标','¥110',[],['白色']),
    item('全新罗技G304限定版鼠标','¥100',[],['黑色']),item('全新罗技G304鼠标','¥80',['会员价'],['黑色'])]
  const [first]=groupRows(rows)
  assert.equal(first.count,6)
  assert.equal(first.variants.length,5)
  assert.equal(first.variants[0].rows.length,2)
  assert.deepEqual(first.variants.flatMap(x=>x.rows),rows)
})
test('型号简称、跨型号、未知品牌、配件和租赁不自动认同款',()=>{
  for(const t of ['索尼 XM5 耳机','罗技G304/G304X 鼠标','无线鼠标 G304','罗技G304 接收器','出租大疆 Pocket3','罗技G304 定金'])assert.equal(family(item(t)),null,t)
  assert.notEqual(family(item('罗技G304')).key,family(item('罗技G304X')).key)
  assert.notEqual(family(item('苹果 iPhone 15 128GB')).signature,family(item('苹果 iPhone 15 256GB')).signature)
  assert.notEqual(family(item('大疆 Pocket3 裸机')).signature,family(item('大疆 Pocket3 全能套装')).signature)
})
test('每条优惠保留原文和判断依据，冲突与过期均不认定为可用',()=>{
  const tags=['已减10元','店铺优惠券未达到门槛','可领优惠券','满200减50','满100减20 已过期','已使用优惠券但未生效','两券不可叠加']
  const row=item('测试耳机','¥90¥100',tags)
  assert.deepEqual(row.evidence.map(x=>x.raw),tags)
  assert.deepEqual(row.evidence.map(x=>x.state),['页面标明已扣','未扣或不可用','领取条件待确认','活动文案','已过期','状态冲突','限制叠加'])
  assert.equal(row.gap,0)
  assert.match(row.evidence[0].formula,/100\.00 − ¥10\.00 = ¥90\.00/)
  assert(!row.evidence[1].formula)
  assert.equal(row.amount,9000)
  const scoped=item('测试耳机','¥88',['本商品适用券满100减10，计入门槛金额89元'])
  assert.match(scoped.evidence[0].reason,/还差 ¥11.00/)
  assert.doesNotMatch(row.evidence[3].reason,/还差/)
  assert(!('evidence' in products([row])[0]))
})
test('仅识别明确单档跨店满减，保留同一条文字内的门槛贡献',()=>{
  assert.equal(crossOffer('本商品参与跨店满减 每满300减50，计入门槛金额260.01元').basis,26001)
  for(const t of ['满300减50','店铺券满300减50','跨店满0减2','跨店满100减0','跨店满50减90','跨店每满100减20，最多减30','跨店满100减20 有效期至2020-12-12'])assert.equal(crossOffer(t),null)
})
test('只有明确确认商品范围、资格和运费后核算，页面金额不可覆盖',()=>{
  const base=plan(),extra=line(30)
  for(const bad of [{shipping:null},{shipping:-1},{basis:null},{basis:0},{basis:3001}])
    assert(calc([base,{...extra,...bad}]).reason)
  assert(calc([base,extra],{confirmed:false}).reason)
  assert(calc([base,line(30,'extra',0,'跨店满300减50，计入门槛金额20元')]).reason)
  assert(calc([base,line(30,'extra',0,'跨店每满300减50')]).reason)
  assert(calc([base,base]).reason)
  assert(calc([base,{...extra,row:{...extra.row,platform:'淘宝'}}]).reason)
})
test('已有减免、过期、旧报价、部分款及购物车不能再次减券',()=>{
  const original=plan().row
  for(const r of [{page:'结算'},{page:'购物车'},{platform:'闲鱼'},{readAt:now-7200000},{type:'部分款项'},{quantity:2},{base:32000},{label:'会员价'},
    {tags:['跨店满300减50 已过期']},{tags:['商品已减20元']},{tags:['跨店满300减50','跨店满400减60']}])
    assert(exclusions({...original,...r},now),JSON.stringify(r))
})
test('枚举可选组合，扣除新增运费，比较净支出而非最大折扣',()=>{
  const x=calc([plan(),line(15),line(16,'extra',100),line(35,'extra',500)])
  assert.equal(x.checked,7)
  assert.equal(x.need,3000)
  assert.equal(x.before.pay,27000)
  assert.equal(x.best.after.pay,25200)
  assert.equal(x.best.net,1800)
  assert.equal(x.best.chosen.length,2)
  assert(x.recommend)
})
test('打平、多花钱、未达门槛、已经满足单次优惠均不推荐',()=>{
  assert.equal(calc([plan(),line(30,'extra',2000)]).recommend,false)
  assert.equal(calc([plan(),line(80)]).best.net,-3000)
  assert.equal(calc([plan(),line(29)]).best,null)
  const met=calc([line(310,'planned'),line(10)])
  assert.equal(met.before.pay,26000)
  assert.equal(met.best,null)
  assert.equal(met.need,0)
})
test('每满减只计新增档，门槛金额独立于展示价，最多 1023 种组合',()=>{
  const repeat='跨店每满300减50'
  const base={...line(590,'planned',600,repeat),basis:58000}
  const result=calc([base,line(20,'extra',500,repeat)],{ruleText:repeat})
  assert.equal(result.before.discount,5000)
  assert.equal(result.need,2000)
  assert.equal(result.best.extraCut,5000)
  assert.equal(result.best.net,2500)
  const lines=Array.from({length:10},(_,i)=>line(1+i))
  assert.equal(calc([plan(),...lines]).checked,1023)
  assert(calc([plan(),...lines,line(15)]).reason)
})
test('500 组分位金额对照独立递归，净省与最低可选支出一致',()=>{
  let seed=541
  const rand=n=>((seed=seed*16807%2147483647)%n)
  for(let trial=0;trial<500;trial++){
    const repeat=trial%2===0,threshold=100+rand(30000),cut=1+rand(threshold-1)
    const ruleText='跨店'+(repeat?'每':'')+'满'+(threshold/100).toFixed(2)+'减'+(cut/100).toFixed(2)
    const sample=(role,i)=>{
      const amount=1+rand(60000)
      const row={title:'测试商品',amount,platform:'京东',page:'详情',readAt:now,label:'页面价',type:'商品',key:String(i),tags:[ruleText]}
      return {row,role,basis:1+rand(amount),shipping:rand(500)}
    }
    const start=sample('planned',0)
    const lines=[start,...Array.from({length:1+rand(8)},(_,i)=>sample('extra',i+1))]
    const result=calc(lines,{ruleText})
    const cost=(total,basis)=>total-cut*(repeat?Math.floor(basis/threshold):Number(basis>=threshold))
    const before=cost(start.row.amount+start.shipping,start.basis)
    function walk(i,total,basis){
      if(i===lines.length)return cost(total,basis)
      const x=lines[i]
      return Math.min(walk(i+1,total,basis),walk(i+1,total+x.row.amount+x.shipping,basis+x.basis))
    }
    const min=walk(1,start.row.amount+start.shipping,start.basis)
    assert.equal(result.before.pay,before)
    assert.equal(result.recommend,min<before)
    if(result.recommend)assert.equal(result.best.after.pay,min)
  }
})
