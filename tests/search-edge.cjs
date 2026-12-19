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
async function open(ctx){
 const p=await ctx.newPage()
 p.setDefaultTimeout(6500)
 p.on('pageerror',err=>console.error('UI error',err.message))
 await p.goto(base+'#search')
 await p.locator('#marketSearch').waitFor()
 await p.locator('#enhanced summary').click()
 return p
}
const market=(p,i)=>p.locator('.marketRow').nth(i)
const grants=p=>p.evaluate(async()=> (await chrome.permissions.getAll()).origins)
async function interactive(){
 const ctx=await launch(true)
 try{
   const p=await open(ctx)
   await p.locator('#terms').fill('WH-1000XM6')
   await p.bringToFront()
   console.log('Ready for manual Edge permissions and search. Edge',ctx.browser().version())
   let last='',finish=0
   const start=Date.now()
   while(!p.isClosed()&&Date.now()-start<600000){
     const state=await p.evaluate(()=>({
       grants:Array.from(document.querySelectorAll('.marketRow')).map(e=>[e.querySelector('label').innerText,e.querySelector('.muted').innerText,e.querySelector('.marketResult').innerText]),
       busy:!document.querySelector('#stop').hidden,rows:document.querySelectorAll('article').length,
       note:document.querySelector('#marketNote').innerText
     })).catch(()=>null)
     if(!state)break
     const report=JSON.stringify(state)
     if(report!==last){console.log(report);last=report;finish=0}
     if(!state.busy&&state.grants.some(x=>x[2])){
       finish=finish||Date.now()+120000
       if(Date.now()>finish)break
     }
     await new Promise(resolve=>setTimeout(resolve,1250))
   }
 }finally{await ctx.close()}
}
async function live(){
 const ctx=await launch()
 try{
   const p=await open(ctx)
   console.log('Edge',ctx.browser().version(),'production origins',await grants(p))
   assert.deepEqual(await grants(p),[])
   await p.locator('#terms').fill('XM6')
   for(const i of [0,1,2]){
     const created=ctx.waitForEvent('page')
     await p.locator('#manual button').nth(i).click()
     const page=await created
     await page.waitForLoadState('domcontentloaded',{timeout:12000}).catch(()=>{})
     console.log('basic',i,new URL(page.url()).hostname,'imports',await p.locator('article').count())
     await page.close()
   }
   assert.equal(await p.locator('article').count(),0)
   assert.deepEqual(await grants(p),[])
 }finally{await ctx.close()}
}
async function basic(){
 const ctx=await launch()
 try{
   const navigations=[]
   await ctx.route(/^https?:/,r=>r.fulfill({contentType:'text/html',body:'<!doctype html>search'}))
   const p=await open(ctx)
   await p.exposeFunction('recordSearch',url=>navigations.push(url))
   await p.evaluate(()=>{chrome.tabs.create=async({url})=>window.recordSearch(url)})
   console.log('production',ctx.browser().version(),await grants(p))
   assert.deepEqual(await grants(p),[])
   assert(await p.locator('#run').isDisabled())
   assert.equal(await p.locator('#markets input:disabled').count(),3)
   await p.locator('#terms').fill('138-0000-0000')
   await p.locator('#manual button').first().click()
   assert.equal(navigations.length,0)
   const popup=await ctx.newPage()
   await popup.addInitScript(()=>{
     chrome.tabs.query=async()=>[{url:'https://item.jd.com/123.html',id:5}]
     chrome.scripting.executeScript=async()=>[{result:{platform:'京东',page:'详情',rows:[
       {title:'索尼 WH1000XM6 耳机 自用',selected:['蓝色'],price:'¥1999',tags:[]}
     ]}}]
   })
   await popup.goto(base)
   await popup.locator('.pin').click({timeout:4000})
   await p.locator('#unset').waitFor()
   assert.equal(await p.locator('#terms').inputValue(),'索尼 WH-1000XM6')
   assert.equal(navigations.length,0)
   await p.locator('#manual button').first().click()
   assert.equal(new URL(navigations[0]).searchParams.get('q'),'索尼 WH-1000XM6')
   assert.equal(await p.locator('article').count(),1)
   assert.deepEqual(await grants(p),[])
   await popup.close()
   console.log('baseline, URL, no automatic read or grant OK')
   // Only emulate the browser permission decisions, with no host or network access.
   await p.evaluate(()=>{
     const granted=new Set()
     chrome.permissions.request=async({origins})=>{
       if(origins.length!==1||origins[0]!=='https://search.jd.com/*')return false
       granted.add(origins[0]);return true
     }
     chrome.permissions.contains=async({origins})=>granted.has(origins[0])
     chrome.permissions.remove=async({origins})=>granted.delete(origins[0])
   })
   await p.getByRole('button',{name:'授权闲鱼'}).click()
   await p.locator('#marketNote').filter({hasText:'权限未变更'}).waitFor()
   await p.getByRole('button',{name:'授权京东'}).click()
   await market(p,1).getByText('已授权',{exact:true}).waitFor()
   assert.equal(await p.locator('#markets input:enabled').count(),1)
   assert(await p.locator('#run').isDisabled())
   await market(p,1).locator('input').check()
   assert(await p.locator('#run').isEnabled())
   await p.evaluate(()=>{
     let current
     chrome.tabs.create=async({url})=>{
       if(new URL(url).hostname!=='search.jd.com')throw Error('unexpected host')
       current={url,id:101,status:'complete'}
       return current
     }
     chrome.tabs.get=async()=>current
     chrome.scripting.executeScript=async()=>[{result:{platform:'京东',page:'搜索',rows:[
       {title:'索尼 WH-1000XM6 耳机',selected:['蓝色'],price:'¥1800',tags:[]},
       {title:'索尼 WF-1000XM6 耳机',selected:[],price:'¥1200',tags:[]}
     ]}}]
   })
   await p.getByRole('button',{name:'只搜京东'}).click()
   await market(p,1).getByText(/新增 2/).waitFor()
   assert.equal(await p.locator('article').count(),3)
   await p.locator('#match').selectOption('similar')
   assert.equal(await p.locator('.match.similar').count(),1)
   assert.equal(await p.locator('.match.different').count(),0)
   await p.locator('#match').selectOption('different')
   assert.equal(await p.locator('.match.different').count(),1)
   await p.evaluate(()=>{chrome.tabs.get=async()=>({status:'loading'})})
   await p.locator('#run').click()
   await p.locator('#stop').click()
   assert.match(await p.locator('#marketNote').innerText(),/已停止/)
   await p.getByRole('button',{name:'撤销授权京东'}).click()
   await market(p,1).getByText('未授权',{exact:true}).waitFor()
   assert(await p.locator('#run').isDisabled())
   assert.equal(navigations.length,1)
   await p.locator('#again').click()
   assert.equal(await p.locator('#terms').inputValue(),'')
   assert.equal(await p.locator('article').count(),0)
   const {collect}=await import('../extension/sites.js')
   const mock=await ctx.newPage()
   const url='https://www.goofish.com/search?q=XM6'
   await mock.goto(url)
   const check={path:url.split('?')[0],platform:'闲鱼',page:'搜索',param:'q',query:'XM6'}
   const card='<a href="/item?id=12">无关商品<br>¥9</a>'
   await mock.setContent('<p>小闲鱼没有找到你想要的宝贝~</p>'+card)
   assert.equal((await mock.evaluate(collect,check)).empty,true)
   await mock.setContent('<div class="login-modal">登录</div>'+card)
   assert.equal((await mock.evaluate(collect,check)).blocked,true)
   assert.equal(await mock.evaluate(collect,{...check,query:'XM5'}),null)
   console.log('simulated deny, allow, opt-in, revoke without opening a site OK')
 }finally{await ctx.close()}
}
async function main(){
 if(process.argv.includes('--interactive'))return interactive()
 if(process.argv.includes('--live'))return live()
 await basic()
}
main().catch(e=>{console.error(e.stack);process.exitCode=1})
