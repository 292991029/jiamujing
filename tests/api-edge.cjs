// Local mock only. No provider account, live product, or genuine key is used.
const {chromium}=require('playwright')
const {createServer}=require('node:http')
const {createHash}=require('node:crypto')
const path=require('node:path'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../extension')
const {key}=require('../extension/manifest.json')
const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32).replace(/./g,x=>String.fromCharCode(97+parseInt(x,16)))
const origin='chrome-extension://'+id,base=origin+'/popup.html'
const calls=[]
let mode='ok'
const server=createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin',origin)
  res.setHeader('Access-Control-Allow-Headers','content-type, authorization')
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Private-Network','true')
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
  let text=''
  for await(const chunk of req)text+=chunk
  calls.push({text,url:req.url,headers:req.headers})
  if(mode==='deny'){res.writeHead(401);res.end('DO_NOT_SHOW');return}
  if(mode==='wait')return
  if(mode==='redirect'){res.writeHead(307,{Location:'/unexpected'});res.end();return}
  const check={status:'一致',reason:'可见型号相同',quote:'G304'}
  const item={id:1,model:check,specs:{...check,quote:'黑色',reason:'选中黑色'},offers:{status:'存疑',reason:'需要核对门槛',quote:'满100减10'}}
  const content=mode==='bad'?'not json':text.includes('G304')?JSON.stringify({items:[item]}):'OK'
  res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}))
})
async function test(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const address='http://127.0.0.1:'+server.address().port+'/v1'
  const ctx=await chromium.launchPersistentContext('',{
    executablePath:process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless:true,timeout:25000,ignoreDefaultArgs:['--disable-extensions'],
    args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir,'--no-first-run','--disable-background-networking']
  })
  try{
    ctx.setDefaultTimeout(6000)
    const source=await ctx.newPage()
    await source.clock.install({time:new Date('2026-12-17T12:00:00+08:00')})
    await source.goto(base)
    const arriving=ctx.waitForEvent('page')
    await source.locator('#openApi').click()
    const p=await arriving
    const field=id=>p.locator('#'+id)
    const status=text=>field('apiStatus').filter({hasText:text}).waitFor()
    await field('endpoint').waitFor()
    await source.evaluate(async()=>{
      const {analyze}=await import('./product.js')
      const bc=new BroadcastChannel('local-compare-v1')
      const product={title:'测试鼠标 G304',price:'¥99',selected:['黑色'],tags:['满100减10'],key:'PRIVATE_SKU'}
      const batch=analyze({platform:'京东',page:'搜索',rows:[product,{...product,title:'UNSELECTED'}]})
      bc.postMessage({op:'add',batch:[...batch,{...batch[0],page:'结算',title:'ORDER_SECRET'}]})
      bc.close()
    })
    await p.locator('article').nth(2).waitFor()
    assert.equal(await p.locator('.pick').count(),2)
    await p.locator('.pick input').first().check()
    await field('endpoint').fill(address)
    await field('modelId').fill('unit-test')
    await field('secret').fill('fake-key-only')
    assert.equal(calls.length,0)
    await field('testApi').click()
    await status('测试通过')
    assert(await field('testApi').isDisabled())
    await p.clock.fastForward(3100)
    assert(await field('testApi').isEnabled())
    assert.equal(calls.length,1)
    assert.equal(calls[0].url,'/v1/chat/completions')
    assert.equal(calls[0].headers.authorization,'Bearer fake-key-only')
    assert.equal(calls[0].headers.cookie,undefined)
    assert.equal(calls[0].headers.referer,undefined)
    assert.doesNotMatch(calls[0].text,/G304|UNSELECTED|SECRET|fake-key-only/)
    await field('preview').click()
    assert.match(await field('outgoing').innerText(),/G304/)
    await field('back').click()
    assert.equal(calls.length,1)
    await field('preview').click()
    await field('q').fill('UNSELECTED')
    assert(await field('confirmArea').isHidden())
    await field('reset').click()
    await p.locator('.pick input').first().check()
    await field('preview').click()
    await field('submitReview').click()
    await status('已复核')
    assert.equal(calls.length,2)
    assert.match(calls[1].text,/G304/)
    assert.doesNotMatch(calls[1].text,/UNSELECTED|ORDER_SECRET|PRIVATE_SKU|fake-key-only/)
    assert.equal(await p.locator('.feedback').count(),1)
    assert.match(await p.locator('.feedback').innerText(),/需要核对门槛/)
    assert.equal(await p.locator('article strong').first().innerText(),'¥99.00')
    mode='bad'
    await p.clock.fastForward(3100)
    await field('preview').click()
    await field('submitReview').click()
    await status('未采用')
    assert.equal(await p.locator('.feedback').count(),0)
    mode='deny'
    await p.clock.fastForward(3100)
    await field('testApi').click()
    await status('401')
    assert.doesNotMatch(await p.locator('body').innerText(),/DO_NOT_SHOW|fake-key-only/)
    mode='redirect'
    await p.clock.fastForward(3100)
    await field('testApi').click()
    await status('连接失败')
    assert(!calls.some(x=>x.url==='/unexpected'))
    await field('cap').selectOption('5')
    await p.clock.fastForward(3100)
    assert(await field('testApi').isDisabled())
    assert.match(await field('usage').innerText(),/已达上限/)
    await field('cap').selectOption('0')
    mode='wait'
    await field('testApi').click()
    await field('abort').click()
    await status('已取消')
    await p.clock.fastForward(30*60000+1000)
    assert.equal(await field('secret').inputValue(),'','idle deadline')
    assert(await field('preview').isDisabled())
    await status('已闲置')
    await field('secret').fill('fake-key-only')
    await field('endpoint').fill(address+'/other')
    assert.equal(await field('secret').inputValue(),'','endpoint change')
    await field('secret').fill('another-fake-key')
    await field('again').click()
    assert.equal(await field('secret').inputValue(),'')
    assert(await field('api').isHidden())
    assert.equal(await p.locator('.feedback').count(),0)
    console.log('Edge mock OK: gated POST, key, selection, preview, evidence, price isolation, invalid JSON, auth, redirects, cancellation, cooldown, cap, idle expiry, clear')
  }finally{await ctx.close()}
}
test().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{server.close();server.closeAllConnections()})
