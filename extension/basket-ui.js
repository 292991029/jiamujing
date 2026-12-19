import {productLink} from './links.js'
import {cash,fen} from './rules.js'
import {billText,calculateBasket,exclusions,maxExtras,rowOffer} from './basket.js'

const yuan=n=>n==null?'':(n/100).toFixed(2)
export function setupBasket($,node,refresh){
  const selected=new Map()
  let manual=false
  const open=()=>!$('basket').hidden
  function invalidate(){
    $('scope').checked=false
    render()
  }
  function render(){
    const output=$('estimate')
    output.replaceChildren()
    const lines=[...selected.values()].map(x=>({...x,basis:fen(x.basis),shipping:fen(x.shipping)}))
    const result=calculateBasket({lines,ruleText:$('rule').value,confirmed:$('scope').checked})
    if(result.reason){
      output.append(node('p','待确认 · '+result.reason,'muted'))
      return
    }
    const {before,best,need,checked,recommend}=result
    output.append(node('h3','预计 · 只买计划商品 '+cash(before.pay)),
      node('p',billText(before)),
      node('p','计入门槛 '+cash(before.basis)+(need?'，距下一档还差 '+cash(need):'，已达单次门槛')+'。已比较 '+checked+' 种加购组合。'))
    if(!best){
      output.append(node('p',!checked?'可在下方继续选凑单品。':'没有组合能增加减免，保留原计划。','muted'))
      return
    }
    const {after,chosen,net,extraCost,extraCut}=best
    const title=recommend?'预计净省 '+cash(net):'不建议凑单 · '+(net===0?'没有省钱':'至少多花 '+cash(-net))
    output.append(node('h3',title,recommend?'positive':'warn'),
      node('p',(recommend?'可加购':'达到更多减免的最低支出组合')+' · '+chosen.map(x=>x.row.title).join('、')),
      node('p','加购后计入 '+cash(after.basis)+' · '+billText(after)),
      node('p','新增减免 '+cash(extraCut)+' − 新增货款及运费 '+cash(extraCost)+' ＝ '+(net<0?'−':'')+cash(Math.abs(net))+'。仅按已确认条件估算。'))
  }
  function amountField(x,key,text,locked){
    const label=node('label',text)
    const input=node('input')
    input.inputMode='decimal'
    input.placeholder='待填写'
    input.value=x[key]
    input.readOnly=locked
    input.oninput=()=>{x[key]=input.value;invalidate()}
    label.append(input)
    return label
  }
  function redraw(){
    const host=$('basketLines')
    host.replaceChildren()
    const rules=new Set()
    for(const x of selected.values()){
      const {row}=x
      const proof=rowOffer(row)
      if(proof)rules.add(proof.name)
      const line=node('div','','basketLine')
      const description=node('div')
      description.append(node('b',(x.role==='planned'?'计划买':'可凑单')+' · '+row.platform+' · '+cash(row.amount)),
        node('div',row.title),productLink(row),node('small',row.tags.find(t=>t.includes('跨店'))||'无明确跨店文案，请在平台核对后手动确认。'))
      const remove=node('button','移出试算')
      remove.onclick=()=>{selected.delete(row);invalidate();refresh()}
      line.append(description,amountField(x,'basis',proof?.basis!=null?'页面计入金额':'计入金额（元）',proof?.basis!=null),
        amountField(x,'shipping',x.role==='planned'?'分摊运费（元）':'新增运费（元）',false),remove)
      host.append(line)
    }
    if(!manual)$('rule').value=rules.size===1?[...rules][0]:''
    $('basketToggle').textContent='收起试算 · '+selected.size
    render()
  }
  function sync(visible){
    if(!open())return
    for(const row of selected.keys()){
      if(!visible.includes(row)||exclusions(row)){
        selected.delete(row)
        $('scope').checked=false
      }
    }
    redraw()
  }
  function decorate(row,article){
    if(!open())return
    const blocked=exclusions(row)
    if(blocked){article.append(node('small','凑单 · '+blocked,'noPlan'));return}
    const label=node('label','跨店试算','line basketPick'),select=node('select')
    select.setAttribute('aria-label','试算角色 · '+row.title)
    for(const [key,text] of [['','不参与'],['planned','计划买'],['extra','可凑单']])select.add(new Option(text,key))
    select.value=selected.get(row)?.role||''
    select.onchange=()=>{
      if(!select.value)selected.delete(row)
      else {
        const previous=selected.get(row)
        const basis=previous?.basis??yuan(rowOffer(row)?.basis)
        selected.set(row,{row,role:select.value,basis,shipping:''})
      }
      $('scope').checked=false
      refresh()
    }
    label.append(select)
    if(selected.has(row)){
      const jump=node('button','核对金额 ↑')
      jump.onclick=()=>$('basket').scrollIntoView({block:'start'})
      label.append(jump)
    }
    article.append(label)
  }
  function clear(){
    manual=false
    selected.clear()
    $('rule').value=''
    $('scope').checked=false
    $('estimate').replaceChildren()
    $('basketLines').replaceChildren()
  }
  $('basketToggle').hidden=false
  $('basketToggle').onclick=()=>{
    const close=open()
    $('basket').hidden=close
    $('basketToggle').setAttribute('aria-expanded',String(!close))
    if(close){clear();$('basketToggle').textContent='跨店凑单'}
    refresh()
  }
  $('rule').oninput=()=>{manual=true;invalidate()}
  $('scope').onchange=render
  $('fillBasis').onclick=()=>{
    for(const x of selected.values())if(!x.basis)x.basis=yuan(x.row.amount)
    $('scope').checked=false
    redraw()
  }
  $('freeShip').onclick=()=>{
    for(const x of selected.values())if(!x.shipping)x.shipping='0'
    $('scope').checked=false
    redraw()
  }
  $('emptyPlan').onclick=()=>{clear();refresh()}
  $('limitHint').textContent='最多选 '+maxExtras+' 件可凑单商品。筛掉的条目自动移出，收起时清空试算。'
  return {sync,decorate,clear}
}
