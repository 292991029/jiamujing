import {audit,fen,cash} from './rules.js'
import {priceOrder,unitPrice} from './comparison.js'
const brands=[['大疆',/大疆|\bDJI\b/i],['罗技',/罗技|logitech/i],['索尼',/索尼|sony/i],['华硕',/华硕|ROG\b/i],['维达',/维达|vinda/i],['心相印',/心相印/],['苹果',/苹果|iphone/i],['小米',/小米|xiaomi/i],['华为',/华为|huawei/i],['蒙牛',/蒙牛/],['伊利',/伊利/],['立白',/立白/],['蓝月亮',/蓝月亮/]]
function models(s){
  const text=s.toUpperCase().replace(/POCKET\s*(4P?|3|2)\s*\/\s*(3|2)/g,'POCKET $1 POCKET $2')
    .replace(/(W[HF])[- ]?1000X/g,'$1-1000X').replace(/(?:1000)?XM\d\s*升级/g,'升级')
  const ids=new Set(Array.from(text.matchAll(/(?<![\dA-Z])(?:POCKET\s*[234](?:\s*PRO|P(?!OCKET))?|G\s*\d{3,4}(?:\s*X)?|GPW\s*[123]|W[HF]-1000X(?:M\d)?|XM\d|MC\dS|IPHONE\s*\d{2}(?:\s*PRO(?:\s*MAX)?)?|RTX\s*\d{4}(?:\s*TI)?|K\d{2,4}[A-Z]?|[A-Z]{1,4}[-]?\d{3,5}[A-Z]{0,2})(?![\dA-Z])/g),m=>m[0].replace(/\s+/g,'')).filter(x=>!/^(?:PD\d+W|QC\d+|HDR\d+|ISO\d+|DPI\d+|AC\d+V|DC\d+V|FHD\d+P?|UHD\d+P?)$/.test(x)))
  for(const id of ids)if(/^W[HF]-1000XM\d$/.test(id))ids.delete(id.slice(-3))
  return [...ids]
}
export function identify(row){
  const selected=(row.selected||[]).join(' · ')
  // Separate known names only where the following text starts a supported series.
  const text=(row.title+' '+selected).normalize('NFKC')
    .replace(/(?<![a-z0-9])DJI(?=(?:OSMO\s*)?POCKET\s*[234])/ig,'DJI ')
    .replace(/(?<![a-z0-9])OSMO(?=POCKET\s*[234])/ig,'OSMO ')
    .replace(/(?<![a-z0-9])SONY(?=W[HF][- ]?1000X|XM\d)/ig,'SONY ')
    .replace(/(?<![a-z0-9])LOGITECH(?=G\s*\d|GPW\s*\d|K\d)/ig,'LOGITECH ')
  const tags=(row.tags||[]).join(' ')
  const warning=[]
  const accessory=/(?:适用|兼容|专用|替换).{0,34}(?:手柄|保护|壳|膜|收纳包|卡套|电池|脚架|鼠标垫|接收器)|(?:手机壳|钢化膜|替换装配件|防滑贴|保护套|配件单卖|镜头膜|收纳包|鼠标脚贴)$/.test(text.trim())&&!/赠|鼠标\+|另送/.test(text)
  const words=text.replace(/(?:不(?:是|做|支持)?|非)(?:出租|租赁|租用|租机|二手|盲盒|翻新)/g,'')
  const type=/补拍|补差价|定金|订金|尾款|占位/.test(words)?'部分款项':/盲盒|福袋|随机发货/.test(words)?'随机商品':
    /出租|租赁|免押|租金|归还|日租|出\/租|租用|起租/.test(words)?'租赁相关':
    /维修服务|寄修|更换服务|摇杆更换/.test(words)?'服务':accessory?'配件':/键盘.{0,66}\+G\d|键鼠套装/.test(text)?'组合装':'商品'
  const category=accessory?'配件':type==='组合装'?'键鼠套装':/鼠标|G304|GPW/i.test(text)?'鼠标':/相机|pocket\s*\d/i.test(text)?'相机':/耳机|WH-1000/i.test(text)?'耳机':/纸巾|抽纸|面巾纸|手帕纸/.test(text)?'纸品':/牛奶|酸奶/.test(text)?'乳品':/洗衣液|洗衣粉/.test(text)?'洗护':/手机|iphone/i.test(text)?'手机':'其他'
  const brand=accessory?'未识别':text.includes('倍思')?'倍思':brands.find(([,r])=>r.test(text))?.[0]||'未识别'
  const ids=models(text)
  const conflict=ids.length>1
  if(conflict)warning.push('出现多个型号 '+ids.join(' / ')+'，不能直接当同一款')
  if(type!=='商品')warning.push('单独列为'+type+'，不和单品混排')
  const quality=(words+' '+tags).replace(/(?:耳套|耳垫|配件|电池|外壳)(?:已换|更换|为|是)?全新|(?:换|赠|送)全新(?:耳套|耳垫|配件|电池|外壳)/g,'')
  const used=/二手|(?<!\d)[1-9]\d?成?新(?!款|品|低|升级)|几乎全新|(?<!未|没|未使|没使|没有|没有使)用过|使用痕迹|拆封品|翻新|成色很新|明显划痕|有.{0,2}破损|仅试戴|试用过/.test(quality)
  const fresh=/全新|未拆封|未使用/.test(quality.replace(/几乎全新/g,''))
  const condition=used&&fresh?'冲突':used?'二手':fresh?'标称全新':'未说明'
  if(ids.some(x=>/^XM\d$/.test(x)))warning.push('仅有型号简称，无法确认完整产品系列')
  if(/划痕|破损|磕碰/.test(quality.replace(/(?:无|没|没有)(?:磕碰|划痕|破损)/g,'')))warning.push('有外观状况描述，需核对成色')
  if(condition==='冲突')warning.push('新旧描述有冲突')
  if(/海外版|海外出口版|跨境版|跨境产品|无驱动/.test(text))warning.push('海外、跨境或驱动说明，需另核版本')
  if(/广告/.test(tags))warning.push('含推广标记')
  const versions=[...new Set(text.match(/裸机|单机|全能套装|标准套装|标准版|全能版|续航版|官方标配|限定版/g)||[])]
  const version=versions.length?versions.join(' / '):'未说明'
  if(/裸机/.test(text)&&/套装|全套|标准版/.test(text))warning.push('同时提到裸机和套装，核对标价对应内容')
  if(/(?:不含|不带|无卡|另购|不包邮|到付)/.test(text))warning.push('有不包含或运费限制，请核对原文')
  const specs=[...new Set(text.match(/\d+(?:\.\d+)?\s*(?:ml|kg|gb|tb|mah|mm|g(?![A-Z])|毫升|千克|克|层|抽|包|盒|瓶|片)/ig)||[])]
  const name=[brand==='未识别'?'':brand,ids.join(' / '),category==='其他'?'':category].filter(Boolean).join(' ')
  const capacities=new Set(specs.filter(x=>/^\d+(?:\.\d+)?\s*(?:g|gb|tb)$/i.test(x)).map(x=>x.toUpperCase().replace(/\s/g,'').replace(/GB$/,'G')))
  const multi=capacities.size>1
  if(multi)warning.push('标题或规格含多个容量或重量，不能确定标价对应哪一款')
  return {name:name||row.title.slice(0,40),ids,conflict:conflict||multi,type,brand,category,condition,version,specs,warning}
}
export function analyze(data,now=Date.now()){
  return data.rows.map((r,i)=>{
    const row={...r,platform:data.platform,page:data.page,index:i+1,readAt:r.readAt??now,...identify(r),...audit(r,now)}
    row.unitPrice=unitPrice(row)
    const quote=row.title.match(/(?:裸机(?:的话)?\s*(\d{1,5}(?:\.\d{1,2})?)(?:元|块|！|!|$)|[，, ]\s*(\d{1,5}(?:\.\d{1,2})?)\s*元)/)
    const qVal=quote&&(quote[1]||quote[2])
    if(qVal&&row.amount!=null&&fen(qVal)!==row.amount)row.warning.push('文中另有 '+cash(fen(qVal))+'，与价格栏不同')
    if(/裸机(?:的话)?\s*\d/.test(row.title))row.warning.push('卖家另报裸机价，不当成套装报价')
    if(row.platform==='闲鱼')row.notes.push('卖家描述和成色仅作参考')
    if(row.page==='详情'&&row.quantity==null)row.notes.push('购买数量待确认')
    return row
  })
}
export function priceBounds(f){
  const limits={min:null,max:null}
  for(const field of ['min','max']){
    const raw=String(f[field]??'').normalize('NFKC').trim()
    if(!raw)continue
    const value=fen(raw)
    if(value===null)return {field,error:(field==='min'?'最低价':'最高价')+'请输入非负金额，最多两位小数。'}
    limits[field]=value
  }
  if(limits.min!==null&&limits.max!==null&&limits.min>limits.max)
    return {field:'max',error:'最高价不能低于最低价。'}
  return limits
}
export function selectRows(rows,f,bounds=priceBounds(f),now=Date.now()){
  if(bounds.error)return []
  const {min,max}=bounds
  const filtered=rows.filter(r=>
    ['platform','brand','type','condition','category','version','label'].every(k=>!f[k]||f[k]===r[k])&&
    (!f.simple||r.type==='商品')&&(!f.clear||!r.conflict)&&(!f.model||r.ids.includes(f.model))&&
    (!f.q||f.q.toLowerCase().trim().split(/\s+/).every(w=>[r.title,r.name,r.selected.join(' ')].join(' ').toLowerCase().includes(w)))&&
    (min===null||r.amount!=null&&r.amount>=min)&&(max===null||r.amount!=null&&r.amount<=max))
  return priceOrder(filtered,f,now)
}
