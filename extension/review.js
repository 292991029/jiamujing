import {endpoint,config,eligible,products,limit,request,ReviewError} from './api.js'
import {idleMs,dayKey,requestBudget} from './timing.js'

export function setupReview($,node,refresh){
  const picked=new Set()
  let answers=new WeakMap(),tested=null,preview=null,active=null
  const settings=()=>config($('endpoint').value,$('modelId').value,$('secret').value)
  const say=text=>{$('apiStatus').textContent=text}
  const fields=['endpoint','modelId','secret']
  // Limits apply to one comparison tab. Never persist or broadcast credentials.
  let last=-Infinity,day=dayKey(Date.now()),used=0,idleAt=0,timer
  const budget=()=>requestBudget(Date.now(),last,day,used,Number($('cap').value))
  function expire(){
    if(!idleAt||Date.now()<idleAt)return false
    idleAt=0
    stop()
    discard()
    tested=null
    $('secret').value=''
    say('API 已闲置 30 分钟，密钥和预览已清除。请重新测试连接。')
    return true
  }
  function touch(){
    if(expire()){controls();return false}
    idleAt=Date.now()+idleMs
    return true
  }
  function controls(){
    expire()
    const {count,full,wait}=budget()
    $('usage').textContent='本页今日已发 '+count+' 次'+(full?' · 已达上限':wait?' · '+wait+' 秒后可请求':'')
    clearTimeout(timer)
    const untilExpiry=idleAt?Math.max(1,idleAt-Date.now()):Infinity
    if(!$('api').hidden)timer=setTimeout(controls,Math.min(wait?500:30000,untilExpiry))
    $('picked').textContent='已选 '+picked.size+' / '+limit
    $('preview').disabled=!!active||!tested||!picked.size||full
    $('testApi').disabled=$('submitReview').disabled=!!active||full||wait>0
    $('abort').hidden=!active
    for(const id of fields)$(id).disabled=!!active
    $('mode').textContent=active?'模型请求中':$('api').hidden?'本地分析':'手动 API 复核'
  }
  function discard(){
    preview=null
    $('outgoing').textContent=''
    $('confirmArea').hidden=true
  }
  function stop(){
    active?.abort()
    active=null
  }
  function clear(){
    idleAt=0
    stop()
    discard()
    tested=null
    picked.clear()
    answers=new WeakMap()
    for(const id of fields)$(id).value=''
    $('destination').textContent=''
    $('api').hidden=true
    say('')
    controls()
  }
  function open(){
    controls()
    if($('api').hidden){
      $('api').hidden=false
      say('请先填写地址和模型，测试连接成功后可预览。')
      refresh()
    }
    $('api').scrollIntoView({block:'nearest'})
  }
  function sync(visible){
    for(const r of picked)if(!visible.includes(r)||!eligible(r)){
      picked.delete(r)
      discard()
    }
    controls()
  }
  function decorate(r,article,bar){
    if($('api').hidden)return
    if(eligible(r)){
      const label=node('label','勾选复核','pick'),box=node('input')
      box.type='checkbox'
      box.checked=picked.has(r)
      box.onchange=()=>{
        if(!touch()){box.checked=picked.has(r);return}
        if(box.checked&&picked.size>=limit){
          box.checked=false
          say('每次最多复核 '+limit+' 件，请先取消其他勾选。')
          return
        }
        if(box.checked)picked.add(r)
        else picked.delete(r)
        discard()
        controls()
      }
      label.prepend(box)
      bar.insertBefore(label,bar.lastChild)
    }else{
      article.append(node('p',['搜索','详情'].includes(r.page)?'报价或优惠需更新，暂不参与复核。':'订单和购物车仅作本地分析。','muted'))
      return
    }
    const result=answers.get(r)
    if(!result)return
    const section=node('section','','feedback')
    section.append(node('h3','模型意见 · 仅供参考 · '+result.model))
    for(const [key,name] of [['model','型号'],['specs','规格'],['offers','优惠']]){
      const {status,reason,quote}=result.checks[key]
      const p=node('p',name+' · '+status+'　'+reason,status==='存疑'?'warn':'')
      if(quote)p.append(node('br'),node('q',quote))
      section.append(p)
    }
    article.append(section)
  }
  function report(e){say(e instanceof ReviewError?e.message:'复核失败，请检查配置。本地分析不受影响。')}
  function verified(){
    const current=settings()
    if(!tested||Object.keys(current).some(k=>current[k]!==tested[k]))throw new ReviewError('配置已更改，请重新测试连接。')
    return current
  }
  async function run(batch){
    if(active||!touch())return
    const {wait,full,count}=budget()
    if(wait||full){controls();return}
    const controller=new AbortController()
    try{
      const cfg=batch?verified():settings()
      if(batch&&batch.rows.some(r=>!eligible(r)||!picked.has(r))){
        discard()
        refresh()
        say('报价或优惠状态有变化，请检查后重新预览。')
        return
      }
      if(!batch)tested=null
      else {
        for(const row of batch.rows)answers.delete(row)
        refresh()
      }
      active=controller
      last=Date.now()
      day=dayKey(last)
      used=count+1
      discard()
      controls()
      say(batch?'复核中，本地报价保持不变。':'正在测试模型连接…')
      const output=await request(cfg,batch?.items,controller.signal)
      if(active!==controller)return
      if(batch){
        if(batch.rows.some(r=>!eligible(r))){
          say('复核期间报价或优惠已变化，结果未采用。')
          refresh()
          return
        }
        batch.rows.forEach((row,i)=>answers.set(row,{model:cfg.model,checks:output[i]}))
        say('已复核 '+output.length+' 件，意见显示在对应商品下方。模型不能确认实付或用券资格。')
        refresh()
      }else{
        tested=cfg
        say('连接测试通过。勾选商品后点“预览复核”。')
      }
    }catch(e){if(!controller.signal.aborted)report(e)}
    finally{if(active===controller){active=null;controls()}}
  }
  for(const id of fields)$(id).oninput=()=>{
    if(!touch())return
    if(id==='endpoint')$('secret').value=''
    tested=null
    discard()
    try{$('destination').textContent='请求地址　'+endpoint($('endpoint').value)}
    catch{$('destination').textContent='请输入 HTTPS 地址或本机 HTTP 地址。'}
    say('配置已更改，请测试连接。')
    controls()
  }
  $('testApi').onclick=()=>run()
  $('cap').onchange=controls
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)controls()})
  window.addEventListener('focus',controls)
  $('abort').onclick=()=>{stop();controls();say('已取消。已发出的内容无法撤回。')}
  $('preview').onclick=()=>{
    if(!touch())return
    try{
      const cfg=verified(),rows=[...picked],items=products(rows)
      preview={rows,items}
      $('outgoing').textContent=cfg.url+'\n模型　'+cfg.model+'\n'+JSON.stringify(items,null,2)
      $('confirmArea').hidden=false
      say('')
    }catch(e){discard();report(e)}
  }
  $('back').onclick=discard
  $('submitReview').onclick=()=>{if(preview)run(preview)}
  $('disconnect').onclick=()=>{clear();refresh()}
  window.addEventListener('pagehide',clear)
  return {open,clear,sync,decorate}
}
