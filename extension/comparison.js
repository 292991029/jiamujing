import {quoteAge} from './timing.js'

// One explicit pack only. Never infer free quantities or multiply the cart count.
export function unitPrice(row){
  if(!['详情','搜索'].includes(row.page)||row.type!=='商品'||row.conflict||
    !Number.isSafeInteger(row.amount)||row.amount<0||row.quantity>1||
    row.label==='部分款项'||row.condition==='二手')return null
  const text=[row.title,...new Set(row.selected||[])].join(' ').normalize('NFKC')
  if(/赠|送|加量|组合|任选|随机|多规格|混合装|试用|每份|单价|起售|约\d|[+~至]|(\d)\s*[-–]\s*\d/.test(text))return null
  const measure=/(?<![\d.算每])(\d{1,6}(?:\.\d{1,3})?)\s*(千克|公斤|毫升|kg|ml|克|升|抽|g|l)(?![a-z])(?:\s*[×x*]\s*(\d{1,4})(?![\d.])\s*(?:瓶|袋|盒|包|罐|桶|提|支|件)?)?/ig
  const matches=[...text.matchAll(measure)]
  if(!matches.length||new Set(matches.map(m=>m[0].toLowerCase().replace(/\s/g,''))).size!==1)return null
  if(matches.length>1&&matches[1].index<row.title.normalize('NFKC').length)return null
  const rest=text.replace(measure,' ')
  if(/[×*\/]|(?:\d\s*x|x\s*\d)|\d+\s*(?:瓶|袋|盒|包|罐|桶|提|支|件|装|箱|斤|两|组|份|条|卷|片)/i.test(rest))return null
  const [source,size,raw,multiplier]=matches[0]
  const name=raw.toLowerCase()
  const volume=['ml','毫升','l','升'].includes(name)
  const tissue=name==='抽'
  // Avoid interpreting electronics (5G etc.) or model numbers as net content.
  if(tissue&&(!/纸|抽巾/.test(text)||size.includes('.')))return null
  if(!tissue&&!/净含量|净重|牛奶|乳|酸奶|咖啡|茶|饮料|果汁|矿泉水|纯净水|洗衣|洗发|沐浴|洗洁|洗手|食用油|大米|面粉|坚果|饼干|猫粮|狗粮/.test(text))return null
  const scale=['千克','公斤','kg','l','升'].includes(name)?1000:1
  const quantity=Math.round(Number(size)*1000)*scale*Number(multiplier??1)
  if(!Number.isSafeInteger(quantity)||quantity<=0)return null
  const unit=tissue?'100抽':volume?'升':'千克'
  const numerator=row.amount*(tissue?100000:1000000)
  if(!Number.isSafeInteger(numerator))return null
  const cost=numerator/quantity
  if(!Number.isSafeInteger(Math.round(cost))||cost>0&&cost<1)return null
  return {unit,cost,source:source.trim()}
}

export const maxRows=500
export function sameQuote(r,incoming){
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  return r.platform===incoming.platform&&r.page===incoming.page&&
    r.detailUrl===incoming.detailUrl&&r.title===incoming.title&&r.key===incoming.key&&r.price===incoming.price&&
    r.quantity===incoming.quantity&&same(r.selected,incoming.selected)&&same(r.tags,incoming.tags)
}
export function mergeQuote(rows,incoming,replaced){
  const i=rows.findIndex(r=>sameQuote(r,incoming))
  if(i<0){
    if(rows.length>=maxRows)return 'full'
    rows.push(incoming);return 'added'
  }
  if(incoming.readAt>rows[i].readAt){replaced?.(rows[i],incoming);rows[i]=incoming;return 'renewed'}
  return 'unchanged'
}

export function priceOrder(rows,f,now){
  const result=rows.filter(r=>(!f.fresh||quoteAge(r.readAt,now).level===0)&&
    (!f.unit||r.unitPrice?.unit===f.unit))
  if(!f.price&&!f.unit)return result
  const cost=r=>f.unit?r.unitPrice.cost:r.amount??Infinity
  const old=r=>quoteAge(r.readAt,now).level===2
  return result.sort((a,b)=>Number(old(a))-Number(old(b))||cost(a)-cost(b))
}
