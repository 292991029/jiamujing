import {markets,scope,keyword,searchURL,suggestion,compareWith,readMarket} from './search.js'
import {analyze} from './product.js'

export function setupSearch($,node,add,refresh){
  let target=null,job=null
  const box=$('marketSearch'),input=$('terms'),note=$('marketNote')
  const controls=[]
  function open(show=true){
    box.hidden=!show
    $('searchToggle').setAttribute('aria-expanded',String(show))
    if(show){sync();box.scrollIntoView({block:'nearest'})}
  }
  $('searchToggle').onclick=()=>open(box.hidden)
  function stop(){
    if(!job)return
    job.abort()
    job=null
    note.textContent='读取已停止。已打开的网页和已加入的报价保留。'
    for(const c of controls)if(c.result.textContent==='读取中…')c.result.textContent='已停止'
    update()
  }
  $('stop').onclick=stop
  function setTarget(row){
    stop()
    target=row
    input.value=row?suggestion(row):''
    $('anchor').textContent=row?'基准 · '+row.platform+' · '+row.title.slice(0,100)+
      (row.selected.length?' ｜ '+row.selected.join(' / '):''):'可在商品卡片点“以此比价”，也可以直接输入关键词搜索。'
    $('unset').hidden=!row
    $('matchBar').hidden=!row
    $('match').value=''
    note.textContent=row&&!input.value?'没有唯一可用的型号，请自行填写搜索词。':''
    controls.forEach(c=>{c.result.textContent=''})
    if(row){open();input.focus({preventScroll:true});box.scrollIntoView({block:'start'})}
    refresh()
  }
  $('unset').onclick=()=>setTarget(null)
  function update(){
    input.disabled=!!job
    $('run').disabled=!!job||!controls.some(c=>c.check.checked&&c.granted)
    $('stop').hidden=!job
    for(const c of controls){
      c.check.disabled=!c.granted||!!job
      c.single.disabled=!c.granted||!!job
      c.manual.disabled=!!job
      c.grant.disabled=c.busy||!!job&&!c.granted
    }
  }
  let revision=0
  async function sync(){
    const now=++revision
    const values=await Promise.all(controls.map(c=>chrome.permissions.contains(scope(c.m)).catch(()=>false)))
    if(now!==revision)return
    controls.forEach((c,i)=>{
      c.granted=values[i]
      if(!c.granted)c.check.checked=false
      c.grant.textContent=c.granted?'撤销授权':'授权'
      c.grant.setAttribute('aria-label',c.grant.textContent+c.m.name)
      c.state.textContent=c.granted?'已授权':'未授权'
    })
    update()
  }
  function validate(){
    const q=keyword(input.value)
    note.textContent=q?'':'请填写 2–48 字的商品关键词，去掉链接、联系方式和特殊符号。'
    if(!q)input.focus()
    else input.value=q
    return q
  }
  for(const m of markets){
    const manual=node('button','去'+m.name+'搜索')
    manual.onclick=async()=>{
      const q=validate()
      if(!q||job)return
      try{await chrome.tabs.create({url:searchURL(m,q),active:true})}
      catch{note.textContent='打开搜索页失败，请重试。'}
    }
    $('manual').append(manual)
    const row=node('div','','marketRow'),label=node('label'),check=node('input')
    check.type='checkbox'
    check.disabled=true
    check.onchange=update
    label.append(check,m.name)
    const grant=node('button','授权'),state=node('span','检查中','muted'),result=node('span','','marketResult')
    const single=node('button','只搜本站')
    single.setAttribute('aria-label','只搜'+m.name)
    single.disabled=true
    const c={m,manual,check,grant,state,result,single,busy:false,granted:false}
    single.onclick=()=>{if(c.granted)runSearch([c])}
    controls.push(c)
    grant.onclick=async()=>{
      const revoke=c.granted
      if(revoke)stop()
      c.busy=true
      update()
      try{
        const ok=await (revoke?chrome.permissions.remove(scope(m)):chrome.permissions.request(scope(m)))
        note.textContent=m.name+(ok?(revoke?'授权已撤销。':'已授权。可点“只搜本站”，或勾选后批量搜索。'):'权限未变更，仍可使用基础模式。')
      }catch{note.textContent=m.name+'授权操作未完成，请检查 Edge 权限。'}
      finally{c.busy=false;await sync()}
    }
    row.append(label,node('small',m.host),state,grant,single,result)
    $('markets').append(row)
  }
  chrome.permissions.onAdded.addListener(sync)
  chrome.permissions.onRemoved.addListener(()=>{stop();sync()})
  $('enhanced').ontoggle=()=>{if($('enhanced').open)sync()}
  $('run').onclick=()=>runSearch(controls.filter(c=>c.granted&&c.check.checked))
  async function runSearch(list){
    const q=validate()
    if(job||!list.length||!q)return
    const run=job=new AbortController()
    for(const c of controls){
      if(list.includes(c)||c.lastQuery!==q)c.result.textContent=''
      c.lastQuery=q
    }
    update()
    try{
      for(const c of list){
        if(run.signal.aborted)break
        c.result.textContent='读取中…'
        let res
        try{res=await readMarket(c.m,q,run.signal)}
        catch{res={stop:true,message:'读取失败，请检查授权或新标签页'}}
        if(run.signal.aborted)break
        if(res.data){
          const {count,full,renewed}=add(analyze(res.data))
          c.result.textContent='读取 '+res.data.rows.length+' 条 · 新增 '+count+' · 更新 '+renewed+(full?' · 已满，跳过 '+full+' 条':'')
          if(full){note.textContent='已达 500 条上限，请移除部分报价。';break}
        }else c.result.textContent=res.message
        if(res.stop){note.textContent='已停止后续搜索。可在其他行点“只搜本站”，或在搜索页点击图标手动加入对比。';break}
      }
    }finally{if(job===run){job=null;update();sync()}}
  }
  $('anchor').textContent='可在商品卡片点“以此比价”，也可以直接输入关键词搜索。'
  function filter(rows){
    if(!target)return rows
    const counts={similar:0,check:0,different:0,base:0}
    const result=rows.filter(r=>{
      const {kind}=compareWith(target,r)
      counts[kind]++
      return !$('match').value||kind==='base'||kind===$('match').value
    })
    $('matchCounts').textContent='同型号 '+counts.similar+' · 待核对 '+counts.check+' · 分开比较 '+counts.different+'。型号相同不保证 SKU 一致。'
    return result
  }
  return {open,filter,setTarget,
    removed:r=>{if(r===target)setTarget(null)},
    replaced:(r,next)=>{if(r===target)target=next},
    clear(){setTarget(null);controls.forEach(c=>{c.check.checked=false});update();open(false)},
    decorate(r,article){
      if(!target)return
      const {kind,reason}=compareWith(target,r)
      const prefix={base:'',similar:'',different:'分开比较 · ',check:'待核对 · '}
      article.prepend(node('p',prefix[kind]+reason,'match '+kind))
    }}
}
