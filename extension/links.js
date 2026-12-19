import {route} from './sites.js'
import {markets,searchURL,suggestion} from './search.js'

export function destination(row){
  const url=row.detailUrl, site=typeof url==='string'&&route(url)
  if(site?.page==='详情'&&site.platform===row.platform&&
    /^https:\/\/(?:(?:item\.taobao\.com|detail\.tmall\.com)\/item\.htm\?id=\d{1,24}(?:&skuId=\d{1,24})?|item\.jd\.com\/\d{1,24}\.html|www\.goofish\.com\/item\?id=\d{1,24})$/.test(url)&&
    !/(?<!\d)1\d{10}(?!\d)/.test(url))return {url,direct:true}
  const market=markets.find(m=>m.name===row.platform)
  const query=market&&suggestion(row)
  return query?{url:searchURL(market,query),direct:false}:null
}

export function productLink(row){
  const target=destination(row)
  const el=document.createElement(target?'a':'span')
  el.className='productLink'
  if(!target){
    el.textContent='暂无商品链接'
    return el
  }
  el.href=target.url
  el.target='_blank'
  el.rel='noopener noreferrer'
  el.referrerPolicy='no-referrer'
  el.textContent=target.direct?'查看商品':'搜同型号'
  el.title=target.direct?'在新标签页打开商品，规格和价格请以原页为准':'未找到详情链接，点击在原平台搜索型号'
  el.setAttribute('aria-label',el.textContent+' · '+row.platform+' · '+row.name+'（新标签页）')
  return el
}
