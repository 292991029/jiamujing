// Temporary Edge profiles only. Never connect to the user's regular profile.
const {chromium}=require('playwright')
const path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../extension')
const mf=require('../extension/manifest.json')
const id=crypto.createHash('sha256').update(Buffer.from(mf.key,'base64')).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
const base='chrome-extension://'+id+'/popup.html'
const launch=(visible=false)=>chromium.launchPersistentContext('',{
 executablePath:process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
 headless:!visible,timeout:25000,args:[...(visible?[]:['--headless=new']),'--disable-extensions-except='+dir,'--load-extension='+dir,'--no-first-run','--disable-background-networking'],
 ignoreDefaultArgs:['--disable-extensions']
})
;(async()=>{
 const ctx=await launch()
 try{
   await ctx.route(/^https?:/,route=>route.fulfill({contentType:'text/html',body:'<title>Local product</title>'}))
   const p=await ctx.newPage()
   p.setDefaultTimeout(5000)
   await p.goto(base+'#search')
   await p.locator('#terms').fill('XM6')
   const other=await ctx.newPage()
   await other.goto(base)
   await other.evaluate(async()=>{
     const {analyze}=await import('./product.js')
     const channel=new BroadcastChannel('local-compare-v1')
     for(const [platform,detailUrl,price] of [
       ['淘宝','https://detail.tmall.com/item.htm?id=123&skuId=88','¥2399'],
       ['京东','https://item.jd.com/555.html','¥2499'],
       ['闲鱼','https://www.goofish.com/item?id=345','¥1890']]){
       const batch=analyze({platform,page:'搜索',rows:[{title:'索尼 WH-1000XM6 头戴式无线降噪耳机 黑色',price,detailUrl,tags:['包邮'],selected:[]}]})
       channel.postMessage({op:'add',batch})
     }
   })
   await p.locator('article a.productLink').nth(2).waitFor()
   for(const width of [390,476,900,1280]){
     await p.setViewportSize({width,height:950})
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
   }
   if(process.argv.includes('--preview'))await p.screenshot({path:'preview.png',fullPage:true})
   for(const [platform,url] of [['京东','https://item.jd.com/555.html'],['淘宝','https://detail.tmall.com/item.htm?id=123&skuId=88'],['闲鱼','https://www.goofish.com/item?id=345']]){
     const link=p.locator('article[data-platform="'+platform+'"] a.productLink')
     assert.equal(await link.getAttribute('rel'),'noopener noreferrer')
     const [tab]=await Promise.all([ctx.waitForEvent('page',{timeout:5000}),link.click()])
     await tab.waitForURL(url,{timeout:5000})
     assert.equal(await tab.evaluate(()=>window.opener===null&&!document.referrer),true)
     await tab.close()
   }
   console.log('Edge: 4 widths and 3 isolated product links passed (intercepted navigation)')
 }finally{await ctx.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
