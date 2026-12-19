// Time since a manual read is independent of the merchant's offer window.
export const minute=60000
export function quoteAge(readAt,now=Date.now()){
  if(!Number.isFinite(readAt)||readAt>now)return {level:2,text:'读取时间待确认'}
  const age=Math.floor((now-readAt)/minute)
  const level=age>=120?2:age>=30?1:0
  const elapsed=age===0?'刚刚':age<60?age+' 分钟前':age<1440?Math.floor(age/60)+' 小时前':Math.floor(age/1440)+' 天前'
  return {level,text:elapsed+'读取'+['',' · 建议复查',' · 旧报价，请重新分析'][level]}
}

const offset=8*60*minute
export const dayKey=now=>Math.floor((now+offset)/86400000)
const datePart=String.raw`20\d{2}(?:[-./]\d{1,2}[-./]\d{1,2}|年\d{1,2}月\d{1,2}日)(?:(?:\s+|T|(?<=日))\d{1,2}:\d{2}(?::\d{2})?)?`
const period=new RegExp('^(?:北京时间\\s*)?('+datePart+')(?:\\s*(?:至|到|~|—|-)\\s*('+datePart+'))?(?:\\s*止)?$')
function timestamp(value,end){
  const [year,month,day,hour=0,min=0,sec=0]=value.match(/\d+/g).map(Number)
  const wall=Date.UTC(year,month-1,day,hour,min,sec)
  const d=new Date(wall)
  if(d.getUTCFullYear()!==year||d.getUTCMonth()!==month-1||d.getUTCDate()!==day||
    hour>23||min>59||sec>59)return null
  return wall-offset+(end&&!value.includes(':')?86400000:0)
}

// Read only a time expression in the same offer. Never borrow a date from another card.
export function offerTime(text,now=Date.now()){
  const normal=text.normalize('NFKC').trim()
  if(/已过期|已失效/.test(normal))return {state:'已过期'}
  if(/未开始|尚未生效/.test(normal))return {state:'未开始'}
  const marker=/(?:使用有效期|优惠券有效期|有效期|使用时间|使用期限|使用截止|活动时间|截止时间|截至|截止)\s*[: ]*\s*(?:至|到)?\s*/.exec(normal)
  if(!marker)return {state:'',rule:normal}
  const unknown={state:'期限待确认'}
  if(/领取|领券/.test(normal.slice(0,marker.index)))return unknown
  const match=period.exec(normal.slice(marker.index+marker[0].length))
  if(!match||(!match[2]&&!/至|到|截|止/.test(marker[0]+match[0])))return unknown
  const start=match[2]?timestamp(match[1],false):null
  const end=timestamp(match[2]||match[1],true)
  if(end===null||(match[2]&&(start===null||start>=end)))return unknown
  const rule=normal.slice(0,marker.index).replace(/[\s,;·]+$/,'')
  if(now>=end)return {state:'已过期'}
  if(start!==null&&now<start)return {state:'未开始',next:start}
  return {state:match[2]?'页面标注的时间范围内':'尚未到截止时间',rule,next:end}
}

export const idleMs=30*minute
export function requestBudget(now,last,day,used,max){
  const count=day===dayKey(now)?used:0
  const wait=Math.min(3,Math.max(0,Math.ceil((last+3000-now)/1000)))
  return {count,wait,full:max>0&&count>=max}
}
