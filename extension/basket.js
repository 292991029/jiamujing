import {fen,cash,coupon,saving} from './rules.js'
import {offerTime,quoteAge} from './timing.js'

export const maxExtras=10
// Keep the rule, scope and threshold basis bound to the same offer text.
export function crossOffer(text,now=Date.now()){
  const timed=offerTime(text,now)
  if(timed.rule===undefined)return null
  const match=timed.rule.replace(/\s/g,'').match(/^(?:本商品|当前商品)?(?:参加|参与|适用)?跨店(?:满减)?[:，,]?(每?满¥?\d+(?:\.\d{1,2})?元?减¥?\d+(?:\.\d{1,2})?元?)(?:[,;](?:本商品)?计入门槛金额[:为]?¥?(\d+(?:\.\d{1,2})?)元?)?$/)
  if(!match)return null
  const rule=coupon(match[1]),basis=match[2]?fen(match[2]):null
  if(!rule||!(rule.off>0&&rule.threshold>rule.off)||match[2]&&basis===null)return null
  const name='跨店'+(rule.repeat?'每':'')+'满'+rule.threshold/100+'减'+rule.off/100
  return {name,rule,basis,end:timed.next}
}

export function exclusions(row,now=Date.now()){
  if(!['京东','淘宝'].includes(row.platform)||!['搜索','详情'].includes(row.page))return '仅支持淘宝、京东的搜索和详情报价。'
  if(quoteAge(row.readAt,now).level===2||row.nextChange!=null&&row.nextChange<=now)return '报价或活动需更新。'
  if(row.type!=='商品'||row.conflict||['二手','冲突'].includes(row.condition)||row.quantity!=null&&row.quantity!==1)
    return '需要明确的单件普通商品。'
  if(!Number.isSafeInteger(row.amount)||row.amount<=0||row.label!=='页面价')return '需有明确的活动前价格，条件价和部分款项不参与。'
  if(row.base!=null&&row.base!==row.amount||/预减|已减|已抵|已使用|已扣|已享|已用券|已含|已优惠|到手价|券后|折后|补贴后|定金|尾款|不参加跨店|不参与跨店|不可叠加|互斥|不可同享/.test([row.title,...row.tags].join(' ')))
    return '价格可能已含优惠或不参加活动，暂停试算以防重复抵扣。'
  const cross=row.tags.filter(t=>t.includes('跨店'))
  if(cross.length>1||cross.length===1&&!crossOffer(cross[0],now))return '跨店条件不唯一、期限不清或活动不可用。'
  return ''
}

export function rowOffer(row,now=Date.now()){
  const raw=row.tags.find(t=>t.includes('跨店'))
  return raw?crossOffer(raw,now):null
}

const pending=reason=>({reason})
const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999999
// Prices, threshold contributions and freight are independent integer-fen inputs.
// No other coupon is applied. Each optional line adds one item and its incremental freight.
export function calculateBasket({lines,ruleText,confirmed},now=Date.now()){
  const planned=lines.filter(x=>x.role==='planned'),extras=lines.filter(x=>x.role==='extra')
  if(!planned.length)return pending('请至少选择一件原计划购买的商品。')
  if(lines.length!==planned.length+extras.length||planned.length>50||extras.length>maxExtras)
    return pending('每次最多 50 件计划商品和 '+maxExtras+' 件可选商品。')
  if(new Set(lines.map(x=>x.row.platform)).size!==1)return pending('跨店活动不能跨平台，请只选择同一平台的商品。')
  const offer=crossOffer(ruleText,now)
  if(!offer||offer.basis!==null||offer.end!=null)return pending('只支持单档“跨店满300减50”或无封顶的“跨店每满300减50”格式。')
  const keys=new Set(),seen=new Set()
  for(const {row,basis,shipping} of lines){
    const problem=exclusions(row,now)
    if(problem)return pending(problem)
    if(seen.has(row)||row.key&&keys.has(row.key))return pending('存在重复商品标识，请保留一条报价。')
    seen.add(row)
    if(row.key)keys.add(row.key)
    const proof=rowOffer(row,now)
    if(proof&&offer.name!==proof.name)return pending('选中的商品标注了不同的跨店规则。')
    if(proof?.basis!=null&&proof.basis!==basis)return pending('填写的计入金额与页面明示的基数不同。')
    if(!valid(basis)||basis===0||basis>row.amount)return pending('逐件填写正数计入金额。本版仅支持计入金额不超过展示价的活动。')
    if(!valid(shipping))return pending('请逐件填写运费，免邮填 0。')
  }
  if(confirmed!==true)return pending('请先核对活动范围、价格口径和运费，再确认试算。')
  const {rule}=offer
  function bill(list){
    const goods=list.reduce((sum,x)=>sum+x.row.amount,0)
    const basis=list.reduce((sum,x)=>sum+x.basis,0)
    const freight=list.reduce((sum,x)=>sum+x.shipping,0)
    const discount=saving(rule,basis)
    return {goods,basis,freight,discount,pay:goods+freight-discount}
  }
  const before=bill(planned)
  const need=rule.repeat?rule.threshold-before.basis%rule.threshold:Math.max(0,rule.threshold-before.basis)
  let best=null,checked=0
  for(let mask=1;mask<2**extras.length;mask++){
    const chosen=extras.filter((_,i)=>mask&(1<<i))
    const after=bill([...planned,...chosen])
    checked++
    if(after.discount<=before.discount)continue
    if(!best||after.pay<best.after.pay||after.pay===best.after.pay&&chosen.length<best.chosen.length)
      best={after,chosen,net:before.pay-after.pay,extraCost:after.goods-before.goods+after.freight-before.freight,extraCut:after.discount-before.discount}
  }
  return {before,need,best,checked,recommend:!!best&&best.net>0}
}

export function billText(b){
  return '商品 '+cash(b.goods)+' ＋ 运费 '+cash(b.freight)+' − 跨店减免 '+cash(b.discount)+' ＝ '+cash(b.pay)
}
