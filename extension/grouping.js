// Group for inspection only. Even identical attributes do not prove SKU identity.
const normalize=value=>value.normalize('NFKC').toUpperCase().replace(/\s+/g,'')
const unique=values=>[...new Set(values.map(normalize).filter(Boolean))].sort()

export function family(row){
  if(row.type!=='商品'||row.brand==='未识别'||row.conflict||row.ids.length!==1||
    /^XM\d$/.test(row.ids[0])||row.condition==='冲突')return null
  const title=normalize(row.title)
  if(/适用|兼容|同款|替换|收纳包|保护壳|接收器|配件|平替|耳套|鼠标垫/.test(title))return null
  const colors=title.match(/黑色|白色|红色|蓝色|绿色|粉色|紫色|灰色|银色|金色|黄色|橙色|深空灰|午夜色|星光色|原色钛金属/g)||[]
  const editions=title.match(/国行|海外版|港版|日版|美版|官翻|套装|全套|标配|单机|裸机|PRO(?:MAX)?|PLUS|ULTRA|MAX|迷你版|LIMITED|限定版|有线版|无线版/g)||[]
  const grade=title.match(/(?<!\d)[1-9]\d?成?新(?!品|款|低|升级)/g)||[]
  const features=unique([...row.specs,...row.selected,...colors,...editions,...grade])
  const version=row.version==='未说明'?'版本未明':row.version
  const condition=row.condition==='未说明'?'成色未明':row.condition
  const variant=[version,condition,features.join(' / ')||'规格未明',row.label]
  return {key:JSON.stringify([row.brand,row.ids[0],row.category]),name:row.brand+' '+row.ids[0]+' · '+row.category,
    variant:variant.join(' · '),signature:JSON.stringify(variant)}
}

export function groupRows(rows){
  const families=new Map(),unmatched=[]
  for(const row of rows){
    const info=family(row)
    if(!info){unmatched.push(row);continue}
    if(!families.has(info.key))families.set(info.key,{name:info.name,variants:new Map(),count:0})
    const group=families.get(info.key)
    group.count++
    if(!group.variants.has(info.signature))group.variants.set(info.signature,{title:info.variant,rows:[]})
    group.variants.get(info.signature).rows.push(row)
  }
  const sections=[]
  for(const group of families.values()){
    const variants=[...group.variants.values()]
    if(group.count<2){unmatched.push(...variants[0].rows);continue}
    sections.push({name:group.name,count:group.count,variants})
  }
  if(unmatched.length)sections.push({name:'单条或待辨认',count:unmatched.length,variants:[{title:'',rows:unmatched}]})
  return sections
}
