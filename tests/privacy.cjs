// Edge QA for the unpacked build. Default: intercept all remote HTTP(S).
// --public additionally runs the DOM collector on public URLs in a new empty profile.
// Never connect to the user's browser or read credentials, cookies or browser storage.
const {chromium}=require('playwright')
const path=require('node:path'),crypto=require('node:crypto'), assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../extension')
const manifest=require('../extension/manifest.json')
const id=crypto.createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
const base='chrome-extension://'+id+'/popup.html'
const launch=()=>chromium.launchPersistentContext('',{
  executablePath:process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,timeout:25000,
  args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,'--no-first-run','--disable-background-networking'],
  ignoreDefaultArgs:['--disable-extensions']
})
async function test(){
 const {route,collect}=await import('../extension/sites.js')
 const ctx=await launch()
 const out={version:manifest.version,edge:ctx.browser()?.version()}
 try{
  let html='',attempts=0,sockets=0
  const fixtures=new Set()
  const tab=await ctx.newPage()
  ctx.on('page',p=>p.on('websocket',()=>sockets++))
  tab.on('websocket',()=>sockets++)
  await ctx.route(/^https?:/,r=>{
    if(r.request().isNavigationRequest()&&fixtures.delete(r.request().url()))
      return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8">'+html})
    attempts++;return r.abort()
  })
  const read=async(url,data)=>{
    html=data
    fixtures.add(url)
    await tab.goto(url)
    const u=new URL(url),site=route(url)
    return site?tab.evaluate(collect,{...site,path:u.origin+u.pathname}):null
  }
  const guest=await read('https://s.taobao.com/search?q=test','<a href="/login">请登录</a><a class="doubleCardWrapperMock" href="https://item.taobao.com/item.htm?id=55"><div>测试商品</div><div>¥90</div></a>')
  out.guestCard=guest.rows.length===1
  out.loginRouteRejected=route('https://login.taobao.com/member/login.jhtml')===null
  const blocked=await read('https://search.jd.com/Search','<title>京东验证</title><div class="_info_ab">测试商品<br>¥100</div>')
  out.verificationBlocked=!!blocked.blocked&&!blocked.rows.length
  const checkout=await read('https://trade.jd.com/shopping/order/getOrderInfo.action','<div id="checkout-floatbar"><div class="address">ADDRESS_MARK</div><div class="receiver">NAME_MARK</div><input type="password" value="PASS_MARK"><input name="mobile" value="PHONE_MARK"><span class="pay-title">应付总额</span><span id="sumPayPriceId">¥120</span></div>')
  out.excludedOrderFields=!JSON.stringify(checkout).includes('_MARK')&&checkout.total==='¥120'
  const probe=await read('https://www.goofish.com/item?id=55','<span class="desc--test">测试耳机<br>手机号 10000000000</span><div class="price--test">59</div>')
  out.commonPhoneRemoved=!JSON.stringify(probe).includes('10000000000')
  const mixed=await read('https://www.goofish.com/item?id=56','<span class="desc--test">测试耳机 取件找 CONTACT_MARK，寄到 PLACE_MARK</span><div class="price--test">69</div>')
  out.freeTextMarkerSurvived=JSON.stringify(mixed).includes('CONTACT_MARK')
  assert(!JSON.stringify(mixed).includes('_MARK'))
  const sku=await read('https://s.taobao.com/search?q=test','<a class="doubleCardWrapperMock" href="https://item.taobao.com/item.htm?id=88&amp;skuId=EXTRA_MARK&amp;ref=OTHER_MARK"><div>另一个商品</div><div>¥30</div></a>')
  out.nonNumericSkuRetained=JSON.stringify(sku).includes('EXTRA_MARK')
  // Feed only synthetic field sets to the actual packaged popup. Browser-provided
  // activeTab grant is simulated. All profile tabs use the real BroadcastChannel.
  async function add(marker,amount){
    const data=await read('https://search.jd.com/Search','<nav>'+marker+'_USER</nav><div class="_info_ab"><div>测试商品 '+marker+'</div><div>¥'+amount+'</div></div>')
    assert(!JSON.stringify(data).includes('_USER'))
    const p=await ctx.newPage()
    await p.addInitScript(data=>{
      if(!chrome?.scripting)return
      chrome.tabs.query=async()=>[{url:'https://search.jd.com/Search',id:1}]
      chrome.scripting.executeScript=async()=>[{result:data}]
    },data)
    await p.goto(base)
    await p.getByRole('button',{name:'加入对比',exact:true}).click({timeout:5000})
    await p.locator('#status').filter({hasText:'新增 1 条'}).waitFor({timeout:5000})
    await p.close()
  }
  const compare=await ctx.newPage()
  await compare.goto(base+'#compare')
  await compare.locator('#clear').waitFor({state:'attached'})
  await add('ALPHA',70); await add('BETA',80)
  out.sameProfileRows=await compare.locator('article').count()
  const second=await launch()
  try{
    const other=await second.newPage()
    await other.goto(base+'#compare')
    await other.locator('#status').filter({hasText:'返回商品页'}).waitFor({timeout:5000})
    await add('GAMMA',90)
    out.differentProfileRows=await other.locator('article').count()
    out.sourceAfterThird=await compare.locator('article').count()
  } finally {await second.close()}
  await compare.locator('#q').fill('ALPHA')
  await compare.locator('#again').click()
  out.afterClear=await compare.locator('article').count()
  out.filterValueAfterClear=!!await compare.locator('#q').inputValue()
  await compare.locator('#reset').click()
  await add('DELTA',100)
  await compare.reload()
  await compare.locator('#status').filter({hasText:'返回商品页'}).waitFor({timeout:5000})
  out.afterReload=await compare.locator('article').count()
  out.unexpectedHttpRequests=attempts
  out.observedSockets=sockets
  console.log(JSON.stringify(out))
  assert(out.guestCard&&out.loginRouteRejected&&out.excludedOrderFields&&out.verificationBlocked)
  assert(out.commonPhoneRemoved&&!out.nonNumericSkuRetained&&!out.filterValueAfterClear)
  assert.equal(attempts+sockets,0)
  assert.equal(out.sameProfileRows,2)
  assert.equal(out.sourceAfterThird,3)
  assert.equal(out.differentProfileRows+out.afterReload+out.afterClear,0)
 }finally{await ctx.close()}
 if(!process.argv.includes('--public'))return
 const guest=await launch()
 try{
  const query=encodeURIComponent('罗技 G304')
  for (const [site,url] of [['淘宝','https://s.taobao.com/search?q='+query],['京东','https://search.jd.com/Search?keyword='+query],['闲鱼','https://www.goofish.com/search?q='+query]]){
   const p=await guest.newPage()
   try{
    const response=await p.goto(url,{waitUntil:'domcontentloaded',timeout:18000})
    await p.locator('a[class*="doubleCardWrapper"],div[class*="_info_"],a[href*="/item?"],iframe[src*="captcha"]').first().waitFor({state:'visible',timeout:6000}).catch(()=>{})
    const u=new URL(p.url()),place=route(p.url())
    const stat={site,host:u.hostname,http:response?.status(),supported:!!place}
    if(place){
      const data=await p.evaluate(collect,{...place,path:u.origin+u.pathname})
      stat.cards=data?.rows?.length||0
      stat.blocked=!!data?.blocked
      stat.loginOrChallengeTitle=/登录|验证|访问受限|安全检查/.test(await p.title())
    }
    console.log(JSON.stringify(stat))
   }catch(e){console.log(JSON.stringify({site,error:e.name,code:e.message.match(/net::[A-Z_]+/)?.[0]}))}
   finally{await p.close()}
  }
 }finally{await guest.close()}
}
test().catch(e=>{console.error(e.name,e.message.slice(0,160));process.exitCode=1})
