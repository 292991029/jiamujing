// Smoke test our own unpacked MV3 build in a fresh headless Edge, never a user's profile.
const {chromium}=require('playwright')
const path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../extension')
const mf=require('../extension/manifest.json')
const id=crypto.createHash('sha256').update(Buffer.from(mf.key,'base64')).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
;(async()=>{
 const ctx=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,executablePath:process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,'--no-first-run','--disable-background-networking'],ignoreDefaultArgs:['--disable-extensions']})
 try{
  const p=await ctx.newPage()
  p.setDefaultTimeout(5000)
  const base='chrome-extension://'+id+'/popup.html'
  await p.goto(base+'#compare')
  const info=await p.evaluate(()=>[chrome.runtime.getManifest().version,chrome.runtime.id,chrome.runtime.getManifest().permissions])
  assert.equal(info[1],id)
  console.log('Edge',ctx.browser()?.version(),info)
  await p.getByText('临时对比',{exact:true}).waitFor()
  const other=await ctx.newPage()
  await other.goto(base)
  await other.locator('#status').filter({hasText:'请在'}).waitFor()
  console.log('unsupported page rejected')
  const report=await other.evaluate(async()=>{
    const {analyze}=await import('./product.js')
    const rc=new BroadcastChannel('local-compare-v1')
    for(const platform of ['淘宝','京东','闲鱼']){
      const r=analyze({platform,page:'搜索',rows:[{title:'罗技 G304 无线鼠标 <img src=x>',price:'¥138.96¥154.4',tags:['焕新补贴 已减¥15.44','补贴到手价'],selected:[]}]})[0]
      rc.postMessage({op:'add',batch:[r]})
    }
    return '3 local messages'
  })
  await p.locator('article').nth(2).waitFor()
  await p.getByRole('button',{name:'京东',exact:true}).click()
  assert.equal(await p.locator('article').count(),1)
  assert.equal(await p.locator('article img').count(),0)
  assert.equal(await p.locator('article strong').innerText(),'¥138.96')
  console.log(report,'filter, literal text, price display OK')
  await p.close()
  await other.close()
  // Stub browser click grant and one script response only. Real packaged UI, tabs and messaging.
  const popup=await ctx.newPage()
  await popup.addInitScript(()=>{
    if(!chrome?.scripting)return
    chrome.tabs.query=async()=>[{url:'https://search.jd.com/Search',id:1}]
    chrome.scripting.executeScript=async()=>[{result:{platform:'京东',page:'搜索',rows:[
      {title:'自用 罗技G304',tags:['焕新补贴 已减¥15.44','补贴到手价'],price:'¥138.96¥154.4',selected:[]},
      {title:'罗技G304X',tags:[],price:'¥150',selected:[]}
    ]}}]
  })
  await popup.goto(base)
  await popup.locator('#model').selectOption('G304')
  assert.equal(await popup.locator('article').count(),1)
  const arriving=ctx.waitForEvent('page')
  await popup.getByText('加入对比',{exact:true}).click()
  const compare=await arriving
  await popup.locator('#status').filter({hasText:'新增 1 条'}).waitFor()
  await popup.locator('#reset').click()
  await popup.locator('#compare').click()
  await popup.locator('#status').filter({hasText:'共 2 条'}).waitFor()
  await popup.close()
  assert.equal(await compare.locator('article').count(),2)
  await compare.locator('#again').click()
  assert.equal(await compare.locator('article').count(),0)
  console.log('simulated action input, new tab, add, dedup, close popup, clear OK')
  if(process.argv.includes('--fixtures'))await require('./replay.cjs')(ctx)
 }finally{await ctx.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
