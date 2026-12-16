import {collect,route} from './sites.js'
import {cash,order} from './rules.js'
import {analyze,selectRows} from './product.js'
const $=id=>document.getElementById(id)
const node=(tag,t='',c='')=>{const e=document.createElement(tag);e.className=c;e.textContent=t;return e}
const comparison=location.hash==='#compare'
const channel=new BroadcastChannel('local-compare-v1')
let rows=[],platform='',listener=false,pending=[],shown=[]
function send(batch){
  if(listener){channel.postMessage({op:'add',batch});return}
  const start=!pending.length
  pending.push(...batch)
  if(start){
    $('status').textContent='正在新建临时对比页，请稍候…'
    chrome.tabs.create({url:chrome.runtime.getURL('popup.html#compare'),active:false}).catch(()=>{
      pending=[];$('status').textContent='对比页打开失败，请重试。'
    })
  }
}
const options={brand:'品牌',model:'型号',category:'品类',type:'交易类型',condition:'成色',version:'版本',label:'价格类型'}
function refresh(){
  $('list').replaceChildren()
  const f={platform}
  for(const k of ['q','min','max',...Object.keys(options)])f[k]=$(k)?.value||''
  for(const k of ['simple','clear','price'])f[k]=$(k).checked
  const visible=selectRows(rows,f)
  shown=visible
  $('compare').disabled=!shown.length
  $('counts').textContent=rows.length?'显示 '+visible.length+' / '+rows.length+' 条 · '+(rows.length-visible.length)+' 条被筛选隐藏':''
  if(!visible.length&&rows.length)$('list').append(node('p','当前筛选下无商品，取消「只看普通商品」或重置筛选。','empty'))
  for(const r of visible){
    const a=node('article'),head=node('div','','line')
    head.append(node('span',r.platform,'tag'),node('h2',r.name),node('strong',cash(r.amount)))
    a.append(head,node('p',[r.label,r.page==='详情'?'详情报价':'',r.type,r.condition,r.version==='未说明'?'':r.version,...r.specs].filter(Boolean).join(' · '),'muted'))
    if(r.selected.length)a.append(node('p','页面规格 · '+r.selected.join(' / ')))
    if(r.quantity)a.append(node('p','数量 × '+r.quantity))
    a.append(node('p',r.title.slice(0,96)+(r.title.length>96?'…':'')))
    if(r.warning.length)a.append(node('p',r.warning.join('。'),'warn'))
    if(r.gap!==null)a.append(node('p',r.notes.find(n=>n.includes(' − ')),r.gap?'warn':'muted'))
    if(r.offers.length)a.append(node('p',r.offers.join(' · '),'muted'))
    const bar=node('div','','line bottom'),e=node('details')
    e.append(node('summary','优惠与识别依据'),node('p',r.title))
    for(const t of [...r.notes,...r.candidates])e.append(node('p',t))
    if(!r.offers.length)e.append(node('p','未识别到明确优惠条件，个人可用券待确认。'))
    if(r.page!=='结算')e.append(node('p','此处仅展示网页报价，实付待结算。'))
    const b=node('button',comparison?'移除':'加入对比')
    b.onclick=()=>{
      if(comparison){rows=rows.filter(x=>x!==r);updateFilters();compareStatus();return}
      send([r])
    }
    if(!comparison&&!listener)b.title='在后台新建临时对比页并加入'
    bar.append(e,b);a.append(bar);$('list').append(a)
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
$('reset').onclick=()=>{platform='';for(const el of $('filters').querySelectorAll('input,select'))if(el.type==='checkbox')el.checked=false;else el.value='';updateFilters()}
function present(data){
  rows=analyze(data)
  $('site').textContent=data.platform+' / '+data.page
  $('bill').replaceChildren(...order(data).notes.map(l=>node('div',l)))
  $('status').textContent=data.blocked?'页面要求登录或验证，请按网站提示自行完成。':
    rows.length?'已读 '+rows.length+' 条 · '+(data.page==='结算'&&order(data).verified!==null?'结算预览':'实际应付待确认')+(rows.length>=100?' · 仅前 100 条':''):
    $('bill').childElementCount?'只识别到汇总字段':'未读到商品。请检查登录、页面加载或站点布局。'
  if(data.page==='详情')$('simple').checked=false
  updateFilters()
}
async function read(){
  $('again').disabled=true
  $('bill').replaceChildren();rows=[];updateFilters()
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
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
  $('status').textContent=rows.length?'已加入 '+rows.length+' 条 · 刷新或关闭即清空':'返回商品页，点击扩展，再选择「加入对比」或「加入筛选结果」。本页只在内存中保留商品。'
}
channel.onmessage=({data})=>{
  if(comparison){
    if(data.op==='ping')channel.postMessage({op:'ready'})
    if(data.op==='add'&&Array.isArray(data.batch)){
      const before=rows.length
      for(const r of data.batch){
        if(!rows.some(x=>x.platform===r.platform&&x.title===r.title&&x.key===r.key&&x.price===r.price&&x.selected.join()===r.selected.join()&&x.tags.join()===r.tags.join())) rows.push(r)
      }
      updateFilters();compareStatus()
      channel.postMessage({op:'received',count:rows.length-before,total:rows.length})
    }
  }else if(data.op==='ready'){
    listener=true
    if(pending.length)send(pending)
    pending=[]
  }else if(data.op==='received'){
    $('status').textContent='临时对比页新增 '+data.count+' 条，共 '+data.total+' 条。切换到「价目镜」标签页查看。'
  }else if(data.op==='closed'){listener=false}
}
if(comparison){
  channel.postMessage({op:'ready'})
  window.addEventListener('pagehide',()=>channel.postMessage({op:'closed'}))
  document.body.classList.add('wide')
  $('site').textContent='临时对比';$('compare').hidden=true;$('simple').checked=false
  $('again').textContent='清空对比';$('again').onclick=()=>{rows=[];updateFilters();compareStatus()}
  compareStatus()
}else{
  $('again').onclick=read
  $('compare').onclick=()=>{if(shown.length)send(shown)}
  channel.postMessage({op:'ping'})
  read()
}
