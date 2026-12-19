// Playwright intercepts every navigation and supplies a synthetic local DOM.
// No merchant connection or new extension grants. The price reference is never rendered.
const assert=require('node:assert/strict')
const html=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
module.exports=async ctx=>{
 const {collect,route}=await import('../extension/sites.js')
 const {analyze}=await import('../extension/product.js')
 const {order}=await import('../extension/rules.js')
 const p=await ctx.newPage()
 let body=''
 await p.route('**/*',r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset=utf-8><title>本地离线样例</title>'+body}))
 async function read(url,markup){
  body=markup
  const u=new URL(url)
  await p.goto(url)
  return p.evaluate(collect,{...route(url),path:u.origin+u.pathname})
 }
 // Synthetic cards only. Pipe characters separate individual text nodes.
 const list=[
   ['淘宝','G304','商品','标称全新',12999,null,'全新罗技G304鼠标|¥|129|.99|首单价|满300减50'],
   ['淘宝','G304,G304X','商品','未说明',15000,null,'罗技 G304/G304X 鼠标|¥|150|优惠后'],
   ['京东','WH-1000XM5','商品','未说明',18000,0,'索尼 WH-1000XM5 头戴耳机|焕新补贴 已减￥20|¥|180|补贴到手价|¥200'],
   ['京东','POCKET3','商品','未说明',17000,1000,'大疆 Pocket 3 相机|领国家补贴减￥20|¥|170|.|00|国补领后价|¥200'],
   ['闲鱼','POCKET3','租赁相关','未说明',2500,null,'出租 Pocket 3 相机|¥|25'],
   ['闲鱼','G304','商品','二手',3050,null,'二手无线鼠标 G304|¥|30|.50']
 ]
 for(const [site,url] of [['淘宝','https://s.taobao.com/search'],['京东','https://search.jd.com/Search'],['闲鱼','https://www.goofish.com/search']]){
   const rows=list.filter(r=>r[0]===site)
   const markup=rows.map((r,i)=>{
     const parts=r[6].split('|').map(x=>'<div>'+html(x)+'</div>').join('')
     const card=site==='京东'?'<div class="_info_wrap"><div class="_info_ow1zn_17">'+parts+'</div></div>':
        site==='淘宝'?'<a class="doubleCardWrapperAdapt--otherhash" href="https://detail.tmall.com/item.htm?id='+i+'">'+parts+'</a>':
        '<a href="/item?id='+i+'">'+parts+'</a>'
     return card+'<aside hidden>'+card+'</aside>'
   }).join('')
   const data=await read(url,markup), res=analyze(data)
   assert.equal(res.length,rows.length,site+' count '+res.length)
   res.forEach((r,i)=>{
     assert.equal(r.amount,rows[i][4],site+' price '+i)
     assert.equal(r.gap,rows[i][5],site+' arithmetic '+i)
     assert.equal(r.ids.sort().join(','),rows[i][1])
     assert.equal(r.type,rows[i][2])
     assert.equal(r.condition,rows[i][3])
   })
   console.log('fixture replay',site,res.length,'OK')
 }
 const detail=await read('https://detail.tmall.com/item.htm?id=100','<span class="mainTitle--abc">大疆 Pocket 3</span><span class="highlightPrice--abc">￥2399</span><div class="valueItem--a isSelected--x"><span class="valueItemText--y">标准套装</span></div><div class="valueItem--z"><span class="valueItemText--s">全能套装</span></div><span class="freight--y">快递: 免运费</span><aside>推荐商品 ¥19</aside>')
 assert.deepEqual(detail.rows[0].selected,['标准套装'])
 assert.equal(order(detail).shipping,0)
 const fish=await read('https://www.goofish.com/item?id=222','<span class="desc--test">大疆 Pocket 3 裸机</span><div class="price--test">1200</div><div class="row3-wrap-price--test">¥2</div>')
 assert.equal(analyze(fish)[0].amount,120000)
 const jd=await read('https://item.jd.com/111.html','<div class="sku-name">罗技G304</div><div class="summary-price"><b class="p-price">¥150</b></div><div id="choose-attrs"><div class="selected">黑色</div></div>')
 assert.equal(analyze(jd)[0].amount,15000)
 const cart=await read('https://cart.jd.com/cart.action','<div id="cart-list"><div class="price-sum"><b class="sumPrice">¥130</b></div><div class="item-item"><div class="p-name">测试商品</div><div class="p-price">¥65</div><input class="itxt" value="2"></div></div>')
 assert.equal(order(cart).verified,null);assert.equal(cart.rows[0].quantity,2)
 const checkout=await read('https://trade.jd.com/shopping/order/getOrderInfo.action','<div id="checkout-floatbar"><div class="address">PRIVATE FIELD</div><span class="pay-title">应付总额：</span><span id="sumPayPriceId">¥130</span><span id="warePriceId">¥150</span><span id="couponPriceId">-¥30</span><span id="freightPriceId">¥10</span></div>')
 assert.equal(order(checkout).verified,13000);assert.equal(order(checkout).calc,13000)
 assert.match(order(checkout).notes.join(' '),/结算页原文 · 应付总额: ¥130/)
 assert(!JSON.stringify(checkout).includes('PRIVATE FIELD'))
 const noLabel=await read('https://buy.taobao.com/auction/confirm_order.htm','<div id="J_Confirm"><div class="pay-title">商品原价</div><div class="pay-price">¥999</div></div>')
 assert.equal(order(noLabel).verified,null)
 const label='<span class="pay-title">应付金额</span>'
 const amount='<span class="pay-price">¥130</span>'
 const preview=markup=>read('https://buy.tmall.com/auction/order/confirm_order.htm','<div id="J_Confirm">'+markup+'</div>')
 const line='<div class="order-item">'+label+'<span class="pay-price">¥65</span></div>'
 for(const body of [line,label+line,'<div>'+label+'</div><div>'+amount+'</div>',label+amount+amount,label+amount+label+amount]){
   assert.equal(order(await preview(body)).verified,null)
 }
 assert.equal(order(await preview(line+label+amount)).verified,13000)
 console.log('checkout: isolated line item, ambiguous and unrelated totals rejected OK')
 const timed=await read('https://s.taobao.com/search','<a class="doubleCardWrapper" href="https://item.taobao.com/item.htm?id=7">纯牛奶 250ml×12盒<br>¥36<br>¥40<br>店铺券满40减4 有效期至2026年12月17日<br>满40减8 已过期</a>')
 const at=t=>analyze(timed,Date.parse(t+'+08:00'))[0]
 assert.equal(at('2026-12-17T23:59:59').gap,0)
 assert.equal(at('2026-12-18T00:00:00').excluded.length,2)
 assert.equal(at('2026-12-18T00:00:00').unitPrice.cost,1200)
 console.log('search DOM: dated store coupon and per-litre price OK')
 console.log('detail x3, cart, checkout, missing label, sensitive-field exclusion OK')
}
