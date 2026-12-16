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
  if (h==='www.goofish.com' && p==='/search') return site('闲鱼','搜索')
  if (h==='www.goofish.com' && p==='/item' && /^\d+$/.test(u.searchParams.get('id'))) return site('闲鱼','详情')
  if (h==='cart.taobao.com' && /^\/(cart\.htm)?$/.test(p)) return site('淘宝','购物车')
  if (h==='cart.jd.com' && /^\/(cart\.action)?$/.test(p)) return site('京东','购物车')
  if (['buy.taobao.com','buy.tmall.com'].includes(h) && /^\/(?:auction\/)?(?:confirm_order|order_confirm)\.htm$/.test(p)) return site('淘宝','结算')
  if (h==='trade.jd.com' && /^\/shopping\/order\/getOrderInfo\.action$/.test(p)) return site('京东','结算')
  return null
}

// Self contained to run in the extension's isolated world. No document-wide text.
export function collect(expected) {
  if (location.origin+location.pathname!==expected.path) return null
  const {platform,page}=expected
  const shown=e=>e && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0 &&
    !e.closest('[hidden],[aria-hidden="true"],[inert]') && getComputedStyle(e).visibility==='visible' &&
    (e.checkVisibility?.({opacityProperty:true,visibilityProperty:true})??true)
  const all=(sel,root=document)=>[...root.querySelectorAll(sel)].filter(shown)
  const first=(s,r)=>all(s,r)[0]
  const safe=s=>String(s||'').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'')
    .split('\n').map(x=>x.trim()).filter(x=>x&&!/(?:地址|收件人|收货人|收货地|配送至|送至|微信|电话|手机号|联系我|街道|小区|路.{0,6}号|[0-9]{3}[- ]?[0-9*]{4}[- ]?[0-9*]{4}|@|https?:)/.test(x)).join('\n').slice(0,560)
  const tx=e=>safe(e?.innerText)
  const get=(sel,r)=>tx(first(sel,r))
  const rows=[]
  let total='',shipping='',discount='',subtotal='',cartTotal='',promo=''
  const result=()=>({platform,page,rows,total,shipping,subtotal,discount,cartTotal,promo})
  if (/登录|验证|访问受限|安全检查/.test(document.title.slice(0,10)) || first('iframe[src*="captcha"],[id="nocaptcha"]')) return {...result(),blocked:true}
  const offer=/^(?:券满|满\d|可领|已减|已抵|已享|领.*补贴|[^¥]{0,12}(?:优惠券|直降|立减|补贴|到手价|领后价|券后价|优惠后|首单价|会员价|已预减|省¥|满减|秒杀价)|包邮$|免运费$|全新$|二手$|广告$|品牌旗舰$|品牌授权$)/
  if (page==='搜索') {
    const selectors={
      '淘宝':'a[class*="doubleCardWrapper"],a[href*="item.taobao.com/item"],a[href*="detail.tmall.com/item"]',
      '闲鱼':'a[href*="/item?"]',
      '京东':'div[class*="_info_"], .gl-item .gl-i-wrap'
    }
    const nodes=all(selectors[platform]),seen=new Set()
    for (const a of nodes) {
      if (rows.length>=100) break
      if (platform==='京东' && (nodes.some(b=>b!==a && a.contains(b)&&b.innerText.includes('¥'))||a.innerText.length>700)) continue
      if (platform==='闲鱼' && new URL(a.href).hostname!=='www.goofish.com') continue
      const lines=tx(a).split('\n'), i=lines.findIndex(l=>/^¥(?:\s*\d|$)/.test(l))
      if (i<1) continue
      const title=lines[0].slice(0,220)
      if (title.length<3) continue
      const p=[lines[i]]
      for(let j=i+1;j<Math.min(i+9,lines.length);j++){
        if (/^(?:国补领后价|补贴领后价|优惠后|补贴后|券后价|到手价|补贴到手价|补贴价|首单价|会员价|预售价|秒杀价|折后价)$/.test(lines[j]) && lines[j+1]?.startsWith('¥')) continue
        if (!/^(?:¥\s*)?(?:\d+\.?\d*|\.\d*|[-~]|¥)$/.test(lines[j])) break
        if (/^\d+$/.test(lines[j]) && /\d$/.test(p.at(-1))) break
        p.push(lines[j])
      }
      const tags=lines.slice(1).filter(l=>l.length<=90&&offer.test(l)&&!/评价|看过|“/.test(l)).slice(0,12)
      const spec=platform==='闲鱼'?lines.slice(1,i).filter(l=>l.length<16&&/成新|全新|几乎全新|轻微使用|使用痕迹/.test(l)): []
      const id=a.href?new URL(a.href).searchParams.get('id'):null
      const sku=a.href?new URL(a.href).searchParams.get('skuId'):null
      const key=id&&/^\d+$/.test(id)?id+'-'+(sku||''):''
      if(key && seen.has(key)) continue
      if(key) seen.add(key)
      rows.push({title,price:p.join('\n'),tags:[...tags,...spec],key,selected:[]})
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
    if(title) rows.push({title,price,selected,quantity,tags:all(o).map(tx).filter(l=>l.length<=90).slice(0,10)})
  } else {
    // Never read the order body, account widgets, address or payment controls.
    const cart=page==='购物车'
    const root=first(cart?'#J_Cart,.cart-main,#cart-list,[class*="cartMain--"]':'.order-confirm,#checkout-floatbar,#order-submit,[class*="orderConfirm--"],#J_Confirm')
    if(!root) return result()
    const fields=cart?['.price-sum .sumPrice,#J_Total,[class*="cartTotal--"]']:['#sumPayPriceId,.realPay-price,[class*="realPayPrice--"],.pay-price']
    const amount=get(fields[0],root)
    const label=get('.realPay-title,.pay-label,.pay-title,[class*="realPayTitle--"]',root)
    if(cart) cartTotal=amount
    else if(/^(?:实付款|实付金额|应付总额|应付金额|合计应付|需付款)\s*:?$/.test(label)) total=amount
    shipping=get('.freight-amount,#freightPriceId,.postage-fee',root)
    subtotal=get('.goods-subtotal,#warePriceId',root)
    discount=get('.discount-total,#couponPriceId',root)
    promo=get('.applied-coupon,.coupon-used',root)
    for(const el of all('.cart-item,.item-item,.order-item,.goods-item,[class*="cartItem--"]',root).slice(0,80)){
      const title=get('.item-title,.p-name,.goods-name,[class*="goodsTitle--"]',el)
      if(!title) continue
      const num=first('input.itxt,input.amount-input',el)?.value||get('.p-num,.goods-count',el)
      rows.push({title,price:get('.p-price,.price-now,.unit-price',el),selected:[get('.p-props,.item-props,.sku-info',el)].filter(Boolean),quantity:/^\d{1,4}$/.test(num)?Number(num):null,tags:all('.coupon-item,.promotion-info,.applied-coupon',el).map(tx)})
    }
  }
  return result()
}
