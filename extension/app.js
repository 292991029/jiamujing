import {productLink} from './links.js'
import {collect,route} from './sites.js'
import {cash,order} from './rules.js'
import {analyze,priceBounds,selectRows} from './product.js'
import {setupReview} from './review.js'
import {mergeQuote,sameQuote} from './comparison.js'
import {setupSearch} from './search-ui.js'
import {canTarget} from './search.js'
import {quoteAge} from './timing.js'
import {groupRows} from './grouping.js'
import {setupBasket} from './basket-ui.js'
const $=id=>document.getElementById(id)
const node=(tag,t='',c='')=>{const e=document.createElement(tag);e.className=c;e.textContent=t;return e}
const comparison=['#compare','#review','#search'].includes(location.hash)
const review=comparison?setupReview($,node,refresh):null
const basket=comparison?setupBasket($,node,refresh):null
const channel=new BroadcastChannel('local-compare-v1')
let rows=[],platform='',creating=false,pending=[],shown=[]
const listeners=new Set(),selfId=Math.random().toString(36).slice(2)
const stamps=new Map()
const search=comparison?setupSearch($,node,addRows,refresh):null
let pendingTarget=null
function addRows(batch){
  const before=rows.length
  let renewed=0,full=0
  for(const r of batch){
    const result=mergeQuote(rows,r,(old,next)=>search.replaced(old,next))
    if(result==='renewed')renewed++
    if(result==='full')full++
  }
  updateFilters();compareStatus()
  return {count:rows.length-before,total:rows.length,renewed,full}
}
function stamp(el,r,now){
  const age=quoteAge(r.readAt,now)
  el.className='stamp age'+age.level
  if(Number.isFinite(r.readAt)){
    el.dateTime=new Date(r.readAt).toISOString()
    el.title='本机读取时间 '+new Date(r.readAt).toLocaleString('zh-CN')
  }
  el.textContent=age.text
  return age.level
}
function updateTime(){
  const now=Date.now()
  let redraw=false
  for(const r of rows){
    if(r.nextChange!=null&&r.nextChange<=now){redraw=true;break}
    const entry=stamps.get(r)
    if(entry&&entry.level!==stamp(entry.el,r,now))redraw=true
  }
  if(redraw)refresh()
}
setInterval(updateTime,15000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateTime()})
function send(batch,target=null){
  if(listeners.size){
    channel.postMessage({op:'add',batch,target,id:target?[...listeners][0]:null})
    return
  }
  if(target)pendingTarget=target
  const start=!creating
  pending.push(...batch)
  if(start){
    creating=true
    $('status').textContent='正在新建临时对比页，请稍候…'
    chrome.tabs.create({url:chrome.runtime.getURL('popup.html#compare'),active:false}).catch(()=>{
      creating=false;pending=[];pendingTarget=null;$('status').textContent='对比页打开失败，请重试。'
    })
  }
}
const options={brand:'品牌',model:'型号',category:'品类',type:'交易类型',condition:'成色',version:'版本',label:'价格类型'}
function evidencePanel(row,details){
  const origin=row.platform+' · '+row.page
  const price=node('div','','proof')
  price.append(node('b',origin+' · '+row.label),node('p','价格原文　'+(row.price?.replace(/\s+/g,' ')||'未读到')))
  details.append(price)
  for(const fact of row.evidence||[]){
    const block=node('div','','proof')
    const head=node('div','','line')
    head.append(node('b',fact.state),node('span',fact.confidence,'tag'))
    block.append(head,node('q',fact.raw),node('p',fact.reason))
    if(fact.formula)block.append(node('p','单项复算 · '+fact.formula,'formula'))
    if(fact.period)block.append(node('small',fact.period+' · 北京时间'))
    details.append(block)
  }
  for(const text of [...row.notes,...row.candidates]){
    if(row.evidence?.some(x=>text===x.state+' · '+x.raw||text===x.reason||text===x.formula))continue
    details.append(node('p',text,text.includes(' − ')?'formula':''))
  }
}
function layout(visible,grouped){
  if(!grouped)return visible.map(row=>({row}))
  const cards=[]
  for(const section of groupRows(visible)){
    const header=node('div','','family line')
    header.append(node('h2',section.name),node('span',section.count+' 条报价','tag'))
    cards.push({header})
    for(const variant of section.variants){
      if(variant.title)cards.push({header:node('div',variant.title,'variant')})
      for(const row of variant.rows)cards.push({row})
    }
  }
  return cards
}
function refresh(){
  const now=Date.now()
  for(const [i,r] of rows.entries()){
    if(r.nextChange!=null&&r.nextChange<=now){
      rows[i]=analyze({platform:r.platform,page:r.page,rows:[r]},now)[0]
      search?.replaced(r,rows[i])
    }
  }
  const expanded=new Set([...stamps].filter(([,entry])=>entry.details.open).map(([r])=>r))
  stamps.clear()
  $('list').replaceChildren()
  const f={platform}
  for(const k of ['q','min','max',...Object.keys(options)])f[k]=$(k)?.value||''
  for(const k of ['simple','clear','price','fresh'])f[k]=$(k).checked
  f.unit=$('unit').value
  $('price').disabled=!!f.unit
  $('unitHint').hidden=!f.unit
  $('group').disabled=!!f.unit||f.price
  const grouped=$('group').checked&&!$('group').disabled
  $('groupHint').hidden=!grouped
  const bounds=priceBounds(f)
  $('priceError').hidden=!bounds.error
  $('priceError').textContent=bounds.error||''
  for(const k of ['min','max'])$(k).setAttribute('aria-invalid',String(bounds.field===k))
  const subset=selectRows(rows,f,bounds,now)
  const visible=search?search.filter(subset):subset
  shown=visible
  review?.sync(visible)
  basket?.sync(visible)
  $('compare').disabled=!shown.length
  if(bounds.error){$('counts').textContent='';return}
  $('counts').textContent=rows.length?'显示 '+visible.length+' / '+rows.length+' 条 · '+(rows.length-visible.length)+' 条被筛选隐藏':''
  if(!visible.length&&rows.length)$('list').append(node('p',f.unit?'没有符合条件且包装明确的商品。试试“全部包装”。':'当前筛选下无商品，请调整或重置筛选。','empty'))
  for(const {row:r,header} of layout(visible,grouped)){
    if(header){$('list').append(header);continue}
    const a=node('article'),head=node('div','','line headline')
    a.dataset.platform=r.platform
    head.append(node('span',r.platform,'tag'),node('h2',r.name),node('strong',cash(r.amount)))
    a.append(head,node('p',[r.label,r.page==='详情'?'详情报价':'',r.type,r.condition,r.version==='未说明'?'':r.version,...r.specs].filter(Boolean).join(' · '),'muted'))
    const time=node('time'),info=node('div','','line quote')
    info.append(time)
    if(r.unitPrice){
      const {unit,cost,source}=r.unitPrice
      info.append(node('span',source+' · 约 '+cash(Math.round(cost))+' / '+unit,'perUnit'))
    }
    a.append(info)
    if(r.selected.length)a.append(node('p','页面规格 · '+r.selected.join(' / ')))
    if(r.quantity)a.append(node('p','数量 × '+r.quantity))
    a.append(node('p',r.title.slice(0,96)+(r.title.length>96?'…':''),'description'))
    info.append(productLink(r))
    if(r.warning.length)a.append(node('p',r.warning.join('。'),'warn'))
    if(r.gap!==null)a.append(node('p',r.evidence?.find(fact=>fact.formula)?.formula||r.notes.find(n=>n.includes(' − ')),r.gap?'warn':'muted'))
    if(r.offers.length)a.append(node('p',r.offers.join(' · '),'muted'))
    for(const t of r.excluded||[])a.append(node('p',t,'warn'))
    const bar=node('div','','line bottom'),e=node('details')
    e.append(node('summary','优惠与识别依据'),node('p',r.title))
    e.open=expanded.has(r)
    stamps.set(r,{el:time,level:stamp(time,r,now),details:e})
    evidencePanel(r,e)
    if(!r.offers.length&&!r.excluded?.length)e.append(node('p','未识别到明确优惠条件，个人可用券待确认。'))
    if(r.page!=='结算')e.append(node('p','此处仅展示网页报价，实付待结算。'))
    const b=node('button',comparison?'移除':'加入对比')
    b.onclick=()=>{
      if(comparison){rows=rows.filter(x=>x!==r);search.removed(r);updateFilters();compareStatus();return}
      send([r])
    }
    if(!comparison&&!listeners.size)b.title='在后台新建临时对比页并加入'
    bar.append(e,b)
    if(canTarget(r)){
      const pin=node('button','以此比价','pin')
      pin.onclick=()=>comparison?search.setTarget(r):send([r],r)
      bar.append(pin)
    }
    a.append(bar)
    search?.decorate(r,a)
    review?.decorate(r,a,bar)
    basket?.decorate(r,a)
    $('list').append(a)
  }
}
function updateFilters(){
  $('filters').hidden=!rows.length
  $('platforms').replaceChildren()
  for(const p of ['', '淘宝','京东','闲鱼']){
    const b=node('button',p||'全部平台')
    b.setAttribute('aria-pressed',String(platform===p))
    b.onclick=()=>{platform=p;updateFilters()}
    $('platforms').append(b)
  }
  const old=Object.fromEntries(Object.keys(options).map(k=>[k,$(k)?.value]))
  $('selects').replaceChildren()
  for(const [k,name] of Object.entries(options)){
    const s=node('select');s.id=k;s.setAttribute('aria-label',name)
    s.add(new Option(name,''))
    for(const val of new Set(rows.flatMap(r=>k==='model'?r.ids:[r[k]])))s.add(new Option(val,val,false,val===old[k]))
    $('selects').append(s)
  }
  refresh()
}
$('filters').oninput=refresh
function resetFilters(){
  platform=''
  for(const el of $('filters').querySelectorAll('input,select')){
    if(el.type==='checkbox')el.checked=false
    else el.value=''
  }
  updateFilters()
}
$('reset').onclick=resetFilters
function present(data){
  rows=analyze(data)
  $('site').textContent=data.platform+' / '+data.page
  $('bill').replaceChildren(...order(data).notes.map(l=>node('div',l)))
  $('status').textContent=data.blocked?'页面要求'+(data.reason||'登录或验证')+'，请按网站提示自行完成后重新分析。':
    data.empty?'没有搜索结果，已忽略推荐内容。':
    rows.length?'已读 '+rows.length+' 条 · '+(data.page==='结算'&&order(data).verified!==null?'结算预览':'实际应付待确认')+(rows.length>=100?' · 仅前 100 条':''):
    data.page==='结算'?'未读到单件明细，请核对下方整单信息。':
    $('bill').childElementCount?'只识别到汇总字段':'未读到商品。请确认页面已有商品，加载完成后重新分析。'
  if(data.page==='详情')$('simple').checked=false
  updateFilters()
}
async function read(){
  $('again').disabled=true
  $('bill').replaceChildren();rows=[];updateFilters()
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
    if(/^https:\/\/(?:passport\.jd\.com|login\.taobao\.com|login\.tmall\.com)\//i.test(tab?.url)){
      $('status').textContent='当前是登录页，未读取内容。请自行登录后回到商品页，再点击扩展。'
      return
    }
    const site=route(tab?.url)
    if(!site){$('status').textContent='请在淘宝、天猫、京东或闲鱼的受支持搜索、详情或订单预览页面点击图标。首页、登录页和验证页不分析。';return}
    const u=new URL(tab.url)
    const [res]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:collect,args:[{...site,path:u.origin+u.pathname}]})
    if(!res.result)throw Error()
    present(res.result)
  }catch{$('status').textContent='读取失败或页面已切换，请在商品页面重新点击图标。'}
  finally{$('again').disabled=false}
}
function compareStatus(){
  $('status').textContent=rows.length?'已加入 '+rows.length+' 条 · 刷新或关闭即清空':'搜索商品，或从商品页加入对比。刷新或关闭本页会清空报价。'
}
channel.onmessage=({data})=>{
  if(comparison){
    if(data.op==='ping')channel.postMessage({op:'ready',id:selfId})
    if(data.op==='openReview'&&data.id===selfId){
      review.open()
      chrome.tabs.getCurrent().then(tab=>chrome.tabs.update(tab.id,{active:true}))
    }
    if(data.op==='openSearch'&&data.id===selfId){
      search.open()
      chrome.tabs.getCurrent().then(tab=>chrome.tabs.update(tab.id,{active:true}))
    }
    if(data.op==='add'&&Array.isArray(data.batch)&&(!data.id||data.id===selfId)){
      const stats=addRows(data.batch)
      channel.postMessage({op:'received',...stats})
      if(data.target&&canTarget(data.target)){
        const row=rows.find(r=>sameQuote(r,data.target))
        if(row)search.setTarget(row)
        else $('status').textContent='已达 500 条上限，未切换基准。请移除部分报价后重试。'
        chrome.tabs.getCurrent().then(tab=>chrome.tabs.update(tab.id,{active:true}))
      }
    }
  }else if(data.op==='ready'){
    listeners.add(data.id||'default');creating=false
    if(pending.length){const batch=pending;pending=[];send(batch,pendingTarget);pendingTarget=null}
  }else if(data.op==='received'){
    $('status').textContent='临时对比页新增 '+data.count+' 条，'+(data.renewed?'更新 '+data.renewed+' 条，':'')+'共 '+data.total+' 条。切换到「价目镜」标签页查看。'
    if(data.full)$('status').textContent+='已达 500 条上限，跳过 '+data.full+' 条。'
  }else if(data.op==='closed'){listeners.delete(data.id||'default')}
}
if(comparison){
  channel.postMessage({op:'ready',id:selfId})
  window.addEventListener('pagehide',()=>channel.postMessage({op:'closed',id:selfId}))
  document.body.classList.add('wide')
  $('site').textContent='临时对比';$('compare').hidden=true;$('simple').checked=false
  $('group').checked=true
  $('again').textContent='清空对比';$('again').onclick=()=>{rows=[];search.clear();review.clear();basket.clear();resetFilters();compareStatus()}
  if(location.hash==='#search')search.open()
  $('openApi').onclick=review.open
  if(location.hash==='#review')review.open()
  document.querySelector('footer').prepend(node('p','同一 Edge 配置会共享对比数据。换账号前请关闭所有对比页。','warn'))
  compareStatus()
}else{
  $('searchToggle').onclick=()=>{
    const [id]=listeners
    if(id)channel.postMessage({op:'openSearch',id})
    else chrome.tabs.create({url:chrome.runtime.getURL('popup.html#search')})
  }
  $('platforms').hidden=true
  $('openApi').onclick=()=>{
    const [id]=listeners
    if(id)channel.postMessage({op:'openReview',id})
    else chrome.tabs.create({url:chrome.runtime.getURL('popup.html#review')})
  }
  $('again').onclick=read
  $('compare').onclick=()=>{if(shown.length)send(shown)}
  channel.postMessage({op:'ping'})
  read()
}
