// Exact route allowlist. The very same function runs before and inside injection.
export function route(url) {
  let u
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null
  const h=u.hostname, p=u.pathname
  const site = (platform,page)=>({platform,page})
  if (h==='s.taobao.com' && /^\/search\/?$/.test(p)) return site('淘宝','搜索')
  if (['item.taobao.com','detail.tmall.com'].includes(h) && p==='/item.htm' && /^\d+$/.test(u.searchParams.get('id'))) return site('淘宝','详情')
  if (h==='search.jd.com' && /^\/search\/?$/i.test(p)) return site('京东','搜索')
  if (h==='item.jd.com' && /^\/(?:\d+|product\/[\w-]+)\.html$/.test(p)) return site('京东','详情')
  if (h==='www.goofish.com' && /^\/search\/?$/.test(p)) return site('闲鱼','搜索')
  if (h==='www.goofish.com' && p==='/item' && /^\d+$/.test(u.searchParams.get('id'))) return site('闲鱼','详情')
  if (h==='cart.taobao.com' && /^\/(cart\.htm)?$/.test(p)) return site('淘宝','购物车')
  if (h==='cart.jd.com' && /^\/(cart\.action)?$/.test(p)) return site('京东','购物车')
  if (['buy.taobao.com','buy.tmall.com'].includes(h) && /^\/(?:auction\/(?:order\/)?)?(?:confirm_order|order_confirm)\.htm$/.test(p)) return site('淘宝','结算')
  if (h==='trade.jd.com' && /^\/shopping\/order\/getOrderInfo\.action$/.test(p)) return site('京东','结算')
  return null
}

// Self contained to run in the extension's isolated world. No document-wide text.
export function collect(expected) {
  if (location.origin+location.pathname!==expected.path) return null
  if(expected.param){
    const values=new URL(location.href).searchParams.getAll(expected.param)
    if(values.length!==1||values[0]!==expected.query)return null
  }
  const {platform,page}=expected
  const shown=e=>e && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0 &&
    !e.closest('[hidden],[aria-hidden="true"],[inert]') && getComputedStyle(e).visibility==='visible' &&
    (e.checkVisibility?.({opacityProperty:true,visibilityProperty:true})??true)
  const all=(sel,root=document)=>[...root.querySelectorAll(sel)].filter(shown)
  const first=(s,r)=>all(s,r)[0]
  // Keep this inside collect: Edge serializes the function into the isolated world.
  const contact=/(?:地址|收件人|收货人|收货地|配送至|送至|寄到|寄至|取件找|自提点|手机号|联系我|联系电话|加微信|微信|电话(?!手表|机|卡|线)|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:)/i
  const mobile=/(?<!\d)(?:\+?86[-\s]*)?(?:1\d{2}[\d*]{8}|1[3-9]\d[-\s]*[\d*]{4}[-\s]*[\d*]{4})(?!\d)/
  const numericId=value=>/^\d{1,24}$/.test(value)&&!mobile.test(value)
  const address=/街道|小区|(?:路|街|大道|巷|弄)[^，,。]{0,6}\d+号/
  function cleanLine(line){
    // Drop the address token including the street name. Keep a separate product prefix.
    const at=line.search(address)
    if(at>=0)line=line.slice(0,at).replace(/[^\s,，。]*$/,'')
    for(const pattern of [contact,mobile]){
      const start=line.search(pattern)
      if(start>=0)line=line.slice(0,start)
    }
    return line.trim()
  }
  const safe=s=>String(s||'').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'')
    .split('\n').map(cleanLine).filter(Boolean).join('\n').slice(0,560)
  const parseUrl=h=>{try{return h?new URL(h):null}catch{return null}}
  // Discard tracking parameters before leaving the page.
  function detail(href){
    const u=parseUrl(href)
    if(!u||u.protocol!=='https:'||u.port||u.username||u.password)return ''
    if(platform==='京东'){
      const id=u.pathname.match(/^\/(\d+)\.html$/)?.[1]
      return u.hostname==='item.jd.com'&&numericId(id)?u.origin+u.pathname:''
    }
    const fish=platform==='闲鱼'
    if(fish?u.hostname!=='www.goofish.com'||u.pathname!=='/item':
      !['item.taobao.com','detail.tmall.com'].includes(u.hostname)||u.pathname!=='/item.htm')return ''
    const ids=u.searchParams.getAll('id'),sku=u.searchParams.getAll('skuId')
    if(ids.length!==1||!numericId(ids[0])||sku.length>1||sku.length&&!numericId(sku[0]))return ''
    return u.origin+u.pathname+'?id='+ids[0]+(!fish&&sku.length?'&skuId='+sku[0]:'')
  }
  function cardLink(el){
    const links=new Set()
    const add=h=>{const value=detail(h);if(value)links.add(value)}
    add(el.href)
    add(el.closest?.('a[href]')?.href)
    for(const a of el.querySelectorAll?.('a[href]')||[])add(a.href)
    if(platform==='京东'){
      const sku=el.closest?.('[data-sku]')?.getAttribute?.('data-sku')
      if(numericId(sku))add('https://item.jd.com/'+sku+'.html')
      if(!links.size)add(el.querySelector?.('a[href*="item.jd.com/"]')?.href)
    }
    return links.size===1?[...links][0]:''
  }
  const tx=e=>safe(e?.innerText)
  const get=(sel,r)=>tx(first(sel,r))
  const rows=[]
  let total='',totalLabel='',shipping='',discount='',subtotal='',cartTotal='',promo=''
  const result=()=>({platform,page,rows,total,totalLabel,shipping,subtotal,discount,cartTotal,promo})
  const heading=document.title.slice(0,10)
  if (/验证|访问受限|安全检查/.test(heading) || first('iframe[src*="captcha"],[id="nocaptcha"]')) return {...result(),blocked:true,reason:'验证'}
  if (/登录/.test(heading)) return {...result(),blocked:true,reason:'登录'}
  const offer=/^(?:(?:店铺券|平台券|优惠券|券)?(?:每)?满\s*¥?\d|(?:本商品|当前商品)(?:参加|参与|适用|可用)|跨店|不可叠加|不可同享|已用券|可领|已减|已抵|已享|领.*补贴|[^¥]{0,12}(?:跨店满减|跨店每?满|店铺券|平台券|优惠券|直降|立减|补贴|到手价|领后价|券后价|优惠后|首单价|会员价|已预减|省¥|满减|秒杀价)|包邮$|免运费$|全新$|二手$|广告$|品牌旗舰$|品牌授权$)/
  if (page==='搜索') {
    if(first('iframe[src*="login.taobao.com"],iframe[src*="passport.jd.com"],[role="dialog"][class*="login"],[class*="login-dialog"],[class*="login-modal"]'))
      return {...result(),blocked:true,reason:'登录'}
    // Empty search pages can still contain a full grid of unrelated recommendations.
    const notices=all('[class*="empty" i],[class*="no-result" i],[class*="noResult" i],[role="status"],[class*="no-data" i],[class*="noData" i]')
    if(notices.some(e=>/没有找到|未找到|暂无相关|暂无商品|无相关商品|没有相关|搜索结果为空/.test(e.innerText.slice(0,120))))
      return {...result(),empty:true}
    if(platform==='闲鱼'&&document.evaluate&&shown(document.evaluate(
      '//*[text()[contains(.,"小闲鱼没有找到你想要的宝贝")]]',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue))
      return {...result(),empty:true}
    const selectors={
      '淘宝':'a[class*="doubleCardWrapper"],a[href*="item.taobao.com/item"],a[href*="detail.tmall.com/item"]',
      '闲鱼':'a[href*="/item?"]',
      '京东':'div[class*="_info_"], .gl-item .gl-i-wrap'
    }
    const nodes=all(selectors[platform]),seen=new Set()
    for (const a of nodes) {
      if (rows.length>=100) break
      if (platform==='京东' && (nodes.some(b=>b!==a && a.contains(b)&&(b.textContent||'').includes('¥'))||a.innerText.length>700)) continue
      const u=parseUrl(a.href)
      if (platform==='闲鱼' && u?.hostname!=='www.goofish.com') continue
      const lines=tx(a).split('\n'), i=lines.findIndex(l=>/^¥(?:\s*\d|$)/.test(l))
      if (i<1) continue
      const title=lines[0].slice(0,220)
      if (title.length<3&&!/^\p{Script=Han}{2}$/u.test(title)) continue
      const p=[lines[i]]
      for(let j=i+1;j<Math.min(i+9,lines.length);j++){
        if (/^(?:国补领后价|补贴领后价|优惠后|补贴后|券后价|到手价|补贴到手价|补贴价|首单价|会员价|预售价|秒杀价|折后价)$/.test(lines[j]) && lines[j+1]?.startsWith('¥')) continue
        if (!/^(?:¥\s*)?(?:\d{1,3}(?:,\d{3})*(?:\.\d*)?|\d+\.?\d*|\.\d*|[-~]|¥)$/.test(lines[j])) break
        // A new integer (including grouped numbers) cannot extend a completed price.
        if (/^\d/.test(lines[j]) && /\d$/.test(p.at(-1))) break
        p.push(lines[j])
      }
      const tags=lines.slice(1).filter(l=>l.length<=90&&offer.test(l)&&!/评价|看过|“/.test(l)).slice(0,12)
      const spec=platform==='闲鱼'?lines.slice(1,i).filter(l=>l.length<16&&/成新|全新|几乎全新|轻微使用|使用痕迹/.test(l)): []
      let id=u?.searchParams.get('id')||null
      if(!id && platform==='京东'){
        const link=a.matches?.('a[href]')?a:a.querySelector?.('a[href*="item.jd.com/"]')
        const lu=parseUrl(link?.href)
        id=lu?.pathname.match(/^\/(\d+)\.html$/)?.[1]||null
      }
      const rawSku=u?.searchParams.get('skuId')
      const sku=numericId(rawSku)?rawSku:''
      const ambiguous=(rawSku!=null&&!sku)||(id!=null&&!numericId(id))
      // Untrusted SKU strings never leave the page. Preserve distinct cards even
      // when both have the same visible text, including on the comparison page.
      const key=ambiguous?crypto.randomUUID():numericId(id)?id+'-'+sku:''
      const row={detailUrl:cardLink(a),title,price:p.join('\n'),tags:[...tags,...spec],key,selected:[]}
      if(key){
        const signature=JSON.stringify(row)
        if(seen.has(signature))continue
        seen.add(signature)
      }
      rows.push(row)
    }
  } else if(page==='详情'){
    const defs={
      '淘宝':['[class*="mainTitle--"],[class*="MainTitle--"],#J_Title h3','[class*="highlightPrice--"],#J_PromoPriceNum,#J_StrPrice','[class*="valueItem--"][class*="isSelected"] [class*="valueItemText"],li.tb-selected a','[class*="freight--"]','[class*="promotionInfo--"],[class*="couponItem--"],[class*="promotionItem--"]'],
      '京东':['.sku-name,h1[class*="title"],[class*="skuName"]','.summary-price .p-price,#jd-price,.p-price .price,[class*="mainPrice"]','#choose-attrs .selected,.choose-attrs .selected,[class*="skuItem"][class*="selected"]','#summary-service .freight,.freight','#summary-promotions .hl_red,#summary-quan .quan-item,.summary-promotions .hl_red'],
      '闲鱼':['span[class^="desc--"]','div[class^="price--"]','div[class^="item--"] > div[class^="value--"]','[class^="postage--"],[class^="freight--"]','[class^="discount--"]']
    }
    const [t,p,s,f,o]=defs[platform], title=get(t).split('\n')[0].slice(0,220)
    const price=get(p), selected=all(s).map(e=>tx(e).split('\n')[0]).filter(l=>l&&l.length<65).slice(0,8)
    const q=first('input[aria-label="购买数量"],#buy-num,input.tb-text[name="quantity"]')
    const quantity=q&&/^\d{1,4}$/.test(q.value)?Number(q.value):null
    shipping=get(f)
    if(title) rows.push({detailUrl:detail(location.href),title,price,selected,quantity,tags:all(o).map(tx).filter(l=>l.length<=90).slice(0,10)})
  } else {
    // Never read the order body, account widgets, address or payment controls.
    const cart=page==='购物车'
    const root=first(cart?'#J_Cart,.cart-main,#cart-list,[class*="cartMain--"]':'.order-confirm,#checkout-floatbar,#order-submit,[class*="orderConfirm--"],#J_Confirm')
    if(!root) return result()
    const itemSelector='.cart-item,.item-item,.order-item,.goods-item,[class*="cartItem--"]'
    if(cart) cartTotal=get('.price-sum .sumPrice,#J_Total,[class*="cartTotal--"]',root)
    else {
      // Never pair an order label with a price from a product or another section.
      const outsideItem=e=>!e.closest(itemSelector)
      const amounts=all('#sumPayPriceId,.realPay-price,[class*="realPayPrice--"],.pay-price',root).filter(outsideItem)
      const labels=all('.realPay-title,.pay-label,.pay-title,[class*="realPayTitle--"]',root).filter(outsideItem)
      if(labels.length===1&&amounts.length===1&&labels[0].nextElementSibling===amounts[0]){
        const label=labels[0].innerText.normalize('NFKC').trim()
        const amount=amounts[0].innerText.normalize('NFKC').trim()
        if(/^(?:实付款|实付金额|应付总额|应付金额|合计应付|需付款)\s*:?$/.test(label)
          && /^¥?\s*[\d,.]+元?$/.test(amount)&&!mobile.test(amount)){
          totalLabel=label
          total=amount
        }
      }
    }
    shipping=get('.freight-amount,#freightPriceId,.postage-fee',root)
    subtotal=get('.goods-subtotal,#warePriceId',root)
    discount=get('.discount-total,#couponPriceId',root)
    promo=get('.applied-coupon,.coupon-used',root)
    for(const el of all(itemSelector,root).slice(0,80)){
      const title=get('.item-title,.p-name,.goods-name,[class*="goodsTitle--"]',el)
      if(!title) continue
      const num=first('input.itxt,input.amount-input',el)?.value||get('.p-num,.goods-count',el)
      rows.push({detailUrl:cardLink(el),title,price:get('.p-price,.price-now,.unit-price',el),selected:[get('.p-props,.item-props,.sku-info',el)].filter(Boolean),quantity:/^\d{1,4}$/.test(num)?Number(num):null,tags:all('.coupon-item,.promotion-info,.applied-coupon',el).map(tx)})
    }
  }
  return result()
}
