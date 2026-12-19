import {route,collect} from './sites.js'

export const markets=[
  {name:'淘宝',host:'s.taobao.com',path:'/search',param:'q'},
  {name:'京东',host:'search.jd.com',path:'/Search',param:'keyword'},
  {name:'闲鱼',host:'www.goofish.com',path:'/search',param:'q'}
]
export const scope=m=>({origins:['https://'+m.host+'/*']})
export function keyword(input){
  const q=input.normalize('NFKC').trim().replace(/\s+/g,' ')
  if(q.length<2||q.length>48||!/^[\p{Script=Han}A-Za-z0-9 .+×-]+$/u.test(q)||
    /(?:\d[ .-]*){11}|地址|收件|收货|电话(?!手表)|手机号|街道|小区|[路街巷弄].{0,6}\d+号|联系|微信|www\.|https?|cookie|token|bearer|sk-/i.test(q))return ''
  return q
}
export function searchURL(m,input){
  const q=keyword(input)
  if(!markets.includes(m)||!q)throw Error('请核对搜索词')
  const u=new URL('https://'+m.host+m.path)
  u.searchParams.set(m.param,q)
  return u.href
}
export function expectedSearch(m,query,url){
  const site=route(url)
  if(site?.page!=='搜索'||site.platform!==m.name)return null
  const u=new URL(url),values=u.searchParams.getAll(m.param)
  if(values.length!==1||values[0]!==query)return null
  return {...site,path:u.origin+u.pathname,param:m.param,query}
}
export const canTarget=r=>['详情','搜索'].includes(r.page)&&r.type==='商品'
export function suggestion(r){
  if(!canTarget(r)||r.ids.length!==1)return ''
  // No seller text, coupon copy, order fields or internal identifiers in the URL.
  return keyword((r.brand==='未识别'?'':r.brand+' ')+r.ids[0])
}

const compact=s=>s.normalize('NFKC').toUpperCase().replace(/[\s-]/g,'')
const title=r=>compact([r.title,...r.selected].join(' '))
const editions=/海外版|国行|港版|日版|美版|官翻|黑色|白色|银色|粉色|蓝色|绿色|红色|铂金银|橄榄绿|暮砂粉|深夜蓝/g
function specs(r){
  return [...new Set([...r.specs,...r.selected,...(title(r).match(editions)||[]),r.version]
    .filter(x=>x!=='未说明').map(compact))].sort().join('|')
}
export function compareWith(a,b){
  const result=(kind,reason)=>({kind,reason})
  if(a===b)return result('base','当前基准')
  if(!canTarget(b)||/适用.{0,30}(?:套|壳|耳垫)|耳罩|头梁|耳套|收纳包|保护壳|配件单卖|鼠标垫/.test(title(b)))
    return result('different','交易类型或配件需分开')
  if(a.conflict||b.conflict)return result('check','有多个型号或容量')
  for(const k of ['brand','category','condition']){
    if(![a[k],b[k]].some(x=>['未识别','其他','未说明'].includes(x))&&a[k]!==b[k])
      return result('different',({brand:'品牌',category:'品类',condition:'成色'})[k]+'不同')
  }
  const id=a.ids[0],other=b.ids[0]
  if(!id||!other||[id,other].some(x=>/^XM\d$/.test(x)))return result('check','完整型号不足')
  if(id!==other)return result('different','型号不同')
  if(specs(a)!==specs(b)||a.condition!==b.condition||[a,b].some(r=>r.condition==='冲突'||r.brand==='未识别'||r.category==='其他'))
    return result('check','型号一致，核对品牌、规格或成色')
  return result('similar','同型号候选，仍需核对 SKU 和价格条件')
}

// A single short-lived job owned by the comparison tab, never a background listener.
export async function readMarket(m,input,signal,api=chrome){
  const query=keyword(input),url=searchURL(m,query)
  const allowed=async()=>await api.permissions.contains(scope(m))&&!signal.aborted
  const stopped={stop:true,message:'已停止，权限不可用或任务已取消'}
  const changed={stop:true,message:'页面变更或需登录验证，已停止。请查看新标签页'}
  if(!await allowed())return stopped
  const {id}=await api.tabs.create({url,active:false})
  const deadline=Date.now()+15000
  while(Date.now()<deadline){
    if(!await allowed())return stopped
    const tab=await api.tabs.get(id)
    if(tab.url&&tab.url!=='about:blank'&&!expectedSearch(m,query,tab.url))return changed
    if(tab.status==='complete'){
      const match=expectedSearch(m,query,tab.url)
      if(!match||tab.pendingUrl)return changed
      if(!await allowed())return stopped
      const [entry]=await api.scripting.executeScript({target:{tabId:id},func:collect,args:[match]})
      const data=entry?.result
      if(!data)return changed
      if(!await allowed())return stopped
      if(data.blocked)return {stop:true,message:'需要'+data.reason+'，已停止。请在新标签页自行处理'}
      if(data.empty)return {message:'没有搜索结果，已忽略推荐内容'}
      if(data.rows.length){
        const current=await api.tabs.get(id)
        if(current.pendingUrl||!expectedSearch(m,query,current.url))return changed
        if(!await allowed())return stopped
        return {data}
      }
    }
    await new Promise(resolve=>setTimeout(resolve,600))
  }
  return {message:'15 秒内未读到商品，请查看搜索页后手动分析',stop:true}
}
