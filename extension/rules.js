// Integers in fen. Do not infer a spend basis from a displayed net price.
export function fen(value) {
  const s=String(value??'').normalize('NFKC').trim().replace(/^¥\s*/,'').replace(/元$/,'')
  if(!/^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(s))return null
  const [whole,frac='']=s.replaceAll(',','').split('.')
  return Number(whole)*100+Number(frac.padEnd(2,'0'))
}
export const cash=n=>Number.isSafeInteger(n)?'¥'+(n/100).toFixed(2):'待确认'
export function prices(s){
  const str=String(s||'').normalize('NFKC').replace(/\s+/g,'')
  const arr=str.split('¥').filter(Boolean)
  if(!arr.length||arr.length>2||/[-~至起]/.test(str)) return [null,null]
  return [fen(arr[0]),fen(arr[1])]
}
export function coupon(t){
  const s=t.normalize('NFKC').replace(/\s+/g,'')
  const m=s.match(/^(?:券|店铺券|平台券|优惠券)?(每)?满¥?(\d+(?:\.\d{1,2})?)元?(?:减¥?(\d+(?:\.\d{1,2})?)元?|享(\d(?:\.\d)?)折)$/)
  if(!m||+m[2]===0||m[4]&&(+m[4]<=0||m[1]))return null
  return {threshold:fen(m[2]),off:m[3]?fen(m[3]):null,rate:m[4]?Math.round(+m[4]*10):null,repeat:!!m[1]}
}
export function saving(c,basis) {
  if(!c||!Number.isSafeInteger(basis)||basis<0||!(c.threshold>0))return null
  if(basis<c.threshold)return 0
  if(c.rate!=null)return basis-Math.round(basis*c.rate/100)
  if(!Number.isSafeInteger(c.off))return null
  return Math.min(basis,c.off*(c.repeat?Math.floor(basis/c.threshold):1))
}
// A proof must bind the eligible items AND the threshold basis. A complete
// combination must be whitelisted; pairwise compatibility is not transitive.
export function plans({base,freight,coupons=[],combinations=[],included=[],extraCost=0,extraSaving=0}){
  const valid=n=>Number.isSafeInteger(n)&&n>=0
  const confirmed=coupons.filter(c=>c.scope===true&&c.basisConfirmed===true&&valid(c.basis)&&!included.includes(c.id)&&c.available===true)
  const gaps=confirmed.filter(c=>c.threshold>c.basis).map(c=>({id:c.id,need:c.threshold-c.basis}))
  const options=[]
  if(valid(base)&&valid(freight)){
    for(const ids of [...confirmed.map(c=>[c.id]),...combinations]){
      if(!ids.length||new Set(ids).size!==ids.length) continue
      const parts=ids.map(id=>confirmed.find(c=>c.id===id))
      const groups=parts.map(c=>c?.exclusive).filter(Boolean)
      if(new Set(groups).size<groups.length||parts.some(c=>!c||c.basis>base||!(saving(c,c.basis)>0)))continue
      const discount=parts.reduce((n,c)=>n+saving(c,c.basis),0)
      if(discount<=base)options.push({ids,pay:base-discount+freight})
    }
  }
  return {gaps,options:options.sort((a,b)=>a.pay-b.pay),worthAdding:valid(extraCost)&&valid(extraSaving)&&extraSaving>extraCost}
}
export function order(data){
  const verified=data.page==='结算'?fen(data.total):null
  const shipping=/^(?:快递[:：]\s*)?(包邮|免运费)$/.test(data.shipping)?0:fen(data.shipping)
  const goods=fen(data.subtotal), cut=fen(data.discount?.replace(/^-/,''))
  const calc=[shipping,goods,cut].every(Number.isSafeInteger)&&goods>=cut?goods-cut+shipping:null
  const notes=[]
  if(verified!==null)notes.push('已核实 · 整单应付 '+cash(verified)+'，不分摊到单件')
  if(data.page==='购物车'&&fen(data.cartTotal)!=null)notes.push('购物车合计 '+cash(fen(data.cartTotal))+' · 待结算')
  if(goods!=null)notes.push('商品小计 '+cash(goods))
  if(cut!=null)notes.push('页面列明已扣 '+cash(cut))
  if(data.promo)notes.push('已用优惠 · '+data.promo)
  if(shipping!==null)notes.push('页面运费 '+cash(shipping))
  if(calc!==null&&verified!==null&&calc!==verified)notes.push('小计、优惠和运费仍有 '+cash(Math.abs(calc-verified))+' 差额，需查看其他费用')
  return {verified,shipping,calc,notes}
}
export function audit(row){
  const [amount,base]=prices(row.price), tags=row.tags||[], notes=[],candidates=[]
  let label=tags.find(t=>/^(?:国补领后价|补贴领后价|优惠后|补贴后|券后价|到手价|补贴到手价|补贴价|首单价|会员价|预售价|秒杀价|折后价)$/.test(t))||'页面价'
  const offers=tags.filter(t=>t!==label&&/券|满|优惠|补贴|直降|立减|已减|已抵|已预减|折扣|已省/.test(t))
  if(/国家补贴|政府补贴/.test(row.title)&&!offers.some(t=>/补贴/.test(t)))notes.push('标题提到补贴，未见资格或抵扣明细')
  if(!row.selected.length&&/定金|订金|尾款|补拍|补差价/.test(row.title))label='部分款项'
  if(label==='首单价'||label==='会员价')notes.push('需核对'+label.slice(0,-1)+'资格，不等于实付')
  if(tags.some(t=>/包邮|免运费/.test(t)))notes.push('页面标注包邮，运费以结算为准')
  const observed=[]
  if(base!=null)notes.push('对照价 '+cash(base))
  for(const text of [...new Set(offers)]){
    const c=coupon(text)
    const fixed=text.replace(/\s/g,'').match(/^(?:焕新补贴|京东支付|领国家补贴|领政府补贴|官方|超级)?(?:已预减|已减|已抵|立减|直降|减)¥?(\d+(?:\.\d{1,2})?)元?$/)
    if(fixed)observed.push(fen(fixed[1]))
    if(c&&base!=null&&base>=c.threshold) observed.push(saving(c,base))
    const state=/已预减/.test(text)?'页面已预减':/已减|已抵|已使用|已享受/.test(text)?'页面标明已扣':
      /不可用|未达到|不满足|未使用|未生效/.test(text)?'未扣':/可领|^领/.test(text)?'领取条件待确认':'活动文案 · 预计'
    notes.push(state+' · '+text)
    if(c)candidates.push('适用商品和门槛基数待确认，不推算凑单差额')
    // One self-contained, explicit scope. Do not join facts across cards.
    const scoped=text.normalize('NFKC').replace(/\s/g,'').match(/^(?:本商品|当前商品)(?:可用|适用)(?:店铺券|优惠券|券)?[,，:]?(满\d+(?:\.\d{1,2})?减\d+(?:\.\d{1,2})?)[,，;](?:本商品)?(?:计入门槛|符合条件|可用券商品)金额[:为]?¥?(\d+(?:\.\d{1,2})?)元?$/)
    if(scoped){
      const rule=coupon(scoped[1]),basis=fen(scoped[2])
      if(rule&&basis!=null){
        const proof={...rule,id:'single',basis,scope:true,basisConfirmed:true,available:true}
        const {gaps}=plans({coupons:[proof]})
        candidates.push(gaps.length?'本商品计入 '+cash(basis)+'，还差 '+cash(gaps[0].need)+'。未计算凑单收益。':'页面所示基数已达门槛，单券预计减 '+cash(saving(rule,basis))+'，是否已含待确认')
      }
    }
    if(/不可叠加|不可同享|互斥|仅可使用一张/.test(text))candidates.push('页面限制叠加，仅作单独候选')
  }
  let gap=null,reconciled=false
  if(amount!==null&&base!==null&&base>=amount&&observed.length===1&&observed[0]!=null){
    gap=base-amount-observed[0]
    reconciled=gap===0
    notes.push(cash(base)+' − '+cash(observed[0])+' = '+cash(base-observed[0])+
      (reconciled?' · 与展示价一致，不能证明已获资格':' · 和页面差 '+cash(Math.abs(gap))+'，来源待确认'))
  }
  if(observed.length>1)candidates.push('有多个优惠，缺少叠加顺序或适用范围，无法核对合计')
  if(offers.length||label!=='页面价')candidates.push('保留'+label+'，不再减券。未证实可叠加的优惠不合算')
  if(amount===null)notes.push('没有读到唯一金额，可能是区间价或缺少规格')
  return {amount,base,label,notes,candidates:[...new Set(candidates)],gap,reconciled,offers}
}
