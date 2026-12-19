import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {audit,coupon,fen,order,plans,prices,saving} from '../extension/rules.js'
import {analyze,identify,selectRows} from '../extension/product.js'
import {collect,route} from '../extension/sites.js'
const proof=(id,off)=>({id,scope:true,available:true,basisConfirmed:true,basis:30000,threshold:30000,off})
const c1=proof('a',2000),c2=proof('b',1000),c3=proof('c',500)
const comb={base:30000,freight:800,coupons:[c1,c2,c3]}
test('互斥券只择一，即使输入组合相冲突',()=>{
 const r=plans({...comb,coupons:[{...c1,exclusive:'shop'},{...c2,exclusive:'shop'}],combinations:[['a','b']]})
 assert.deepEqual(r.options.map(x=>x.pay),[28800,29800])
})
test('明确可叠加才合算，不从两两推断三券',()=>{
 const r=plans({...comb,combinations:[['a','b'],['b','c'],['a','c']]})
 assert.equal(r.options[0].pay,27800);assert.equal(r.options.length,6)
})
test('未证实叠加、已含折扣、运费未知',()=>{
 assert.equal(plans(comb).options[0].pay,28800)
 assert.equal(plans({...comb,included:['a']}).options[0].pay,29800)
 assert.equal(plans({...comb,freight:null}).options.length,0)
})
test('适用范围与口径都确认才算差额',()=>{
 const c={...c1,basis:27765}
 assert.equal(plans({...comb,coupons:[c]}).gaps[0].need,2235)
 for(const flag of ['scope','basisConfirmed','available'])assert.equal(plans({coupons:[{...c,[flag]:false}]}).gaps.length,0)
 assert.equal(plans({...comb,coupons:[c]}).options.length,0)
})
test('明确门槛文案可解释，普通满减不推断',()=>{
 const probe=t=>audit({price:'¥259',tags:[t],selected:[]}).candidates.join(' ')
 assert.match(probe('本商品可用券满300减50，计入门槛金额259元'),/还差 ¥41.00/)
 assert.doesNotMatch(probe('满300减50'),/还差/)
})
test('凑单增加支出不推荐',()=>{
 assert.equal(plans({...comb,extraCost:4000,extraSaving:2000}).worthAdding,false)
 assert.equal(plans({...comb,extraCost:2000,extraSaving:2000}).worthAdding,false)
})
test('金额整数分和异常输入',()=>{
 assert.equal(fen('￥1,234.5'),123450)
 for(const s of [null,'','¥','3-55','8.999','电话','1e4','-10','2.2.3'])assert.equal(fen(s),null)
 assert.deepEqual(prices('¥\n138\n.\n96\n¥154.4'),[13896,15440])
 assert.deepEqual(prices('¥59-99'),[null,null])
})
test('折扣、每满和边界',()=>{
 assert.equal(saving(coupon('券满1享8.6折'),19186),2686)
 assert.equal(saving(coupon('每满300减50'),60000),10000)
 assert.equal(saving(coupon('满300减50'),29999),0)
 assert.equal(saving(coupon('满300减50'),30000),5000)
 assert.equal(coupon('满300减50限会员'),null)
})
test('差额只用于解释，不修改展示价',()=>{
 let a=audit({price:'¥2464.15¥3199',tags:['国补领后价','领国家补贴减¥434.85'],selected:[]})
 assert.equal(a.gap,30000);assert.equal(a.amount,246415)
 a=audit({price:'¥1389¥1419',tags:['到手价','券满300减30'],selected:[]})
 assert.equal(a.amount,138900);assert(a.reconciled)
})
test('双文案不冒认已叠加',()=>{
 assert.equal(audit({price:'¥150¥200',tags:['立减10元','满100减40'],selected:[]}).gap,null)
})
test('整单和单件、缺失字段、运费',()=>{
 const data={total:'¥130',subtotal:'150',discount:'-30',shipping:'10'}
 for(const page of ['详情','搜索','购物车'])assert.equal(order({...data,page}).verified,null)
 assert.equal(order({...data,page:'结算'}).verified,13000)
 assert.equal(order({...data,page:'结算'}).calc,13000)
 assert.equal(order({page:'结算',subtotal:'120'}).verified,null)
 assert.equal(order({...data,page:'结算',shipping:''}).calc,null)
 assert.equal(order({shipping:'快递: 免运费'}).shipping,0)
})
test('域名白名单与拒绝登录、跳转、支付、伪域名',()=>{
 for(const u of ['https://item.taobao.com.evil.test/item.htm?id=5','https://login.taobao.com/','http://search.jd.com/Search','https://www.goofish.com/item','https://re.m.jd.com','https://pay.jd.com/','https://s.taobao.com:8080/search','chrome://extensions/'])assert.equal(route(u),null)
 assert.equal(route('https://detail.tmall.com/item.htm?id=7').platform,'淘宝')
 assert.equal(route('https://item.jd.com/product/AB_7.html').page,'详情')
 assert.equal(route('https://www.goofish.com/search/?q=G304')?.page,'搜索')
 assert.equal(route('https://buy.tmall.com/auction/order/confirm_order.htm')?.page,'结算')
})
test('多型号、配件、否定、赠品',()=>{
 const item=title=>identify({title})
 assert(item('罗技 G304/G304X').conflict)
 assert.equal(item('适用大疆 Pocket 3 续航手柄').type,'配件')
 assert.equal(item('不是出租 大疆 Pocket3 赠收纳包').type,'商品')
 assert.equal(item('免押金 出租相机').type,'租赁相关')
 assert.equal(item('摇杆更换服务').type,'服务')
 assert.equal(item('只付定金').type,'部分款项')
})
test('平台与型号过滤独立，排除多型号',()=>{
 const rows=analyze({platform:'京东',page:'搜索',rows:['G304X','G304','G304/G304X'].map(title=>({title,price:'¥60',selected:[],tags:[]}))})
 assert.equal(selectRows(rows,{platform:'淘宝'}).length,0)
 assert.equal(selectRows(rows,{model:'G304',clear:true}).length,1)
 assert.equal(selectRows(rows,{min:'70'}).length,0)
})
test('两个必需权限，三项逐站可选权限，无截图或页面写入，网络调用只在独立 API 客户端',()=>{
 const mf=JSON.parse(readFileSync('extension/manifest.json','utf8'))
 assert.equal(mf.manifest_version,3);assert.deepEqual(mf.permissions,['activeTab','scripting'])
 assert.deepEqual(mf.optional_host_permissions,['https://s.taobao.com/*','https://search.jd.com/*','https://www.goofish.com/*'])
 for(const key of ['host_permissions','optional_permissions','content_scripts','background','externally_connectable'])assert(!(key in mf))
 for(const f of readdirSync('extension').filter(x=>x.endsWith('.js'))){
   const src=readFileSync('extension/'+f,'utf8')
   assert.doesNotMatch(src,/captureVisibleTab|getDisplayMedia|desktopCapture|\.cookies|document\.cookie|localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|eval\s*\(|new Function|chrome\.debugger|chrome\.storage/)
   assert.equal((src.match(/\bfetch\s*\(/g)||[]).length,f==='api.js'?1:0)
   if(f==='sites.js')assert.doesNotMatch(src,/\.click\(|\.submit\(|dispatchEvent|document\.body|\.outerHTML/)
 }
})
test('回归：型号左边界、成色否定、二次报价与价格筛选小数容错',()=>{
  assert.deepEqual(identify({title:'大疆 Pocket 3 4K60帧'}).ids,['POCKET3'])
  assert.deepEqual(identify({title:'罗技 G304 无线鼠标 2.4G 1000回报率'}).ids,['G304'])
  assert.deepEqual(identify({title:'小米 K98M 键盘 PD100W 充电'}).ids,['K98M'])
  assert.equal(identify({title:'全新未使用过 罗技G304'}).condition,'标称全新')
  assert.equal(identify({title:'没有用过 罗技G304'}).condition,'未说明')
  assert.equal(identify({title:'双11新品 2合1新品 罗技G304'}).condition,'未说明')
  assert.equal(identify({title:'99新 罗技G304 用过两天'}).condition,'二手')
  assert.equal(analyze({platform:'淘宝',page:'详情',rows:[{title:'大疆 Pocket 3',price:'¥2399',selected:[],tags:[]}]} )[0].warning.length,0)
  assert.match(analyze({platform:'闲鱼',page:'搜索',rows:[{title:'Pocket3 标准套，只要裸机的话1330！',price:'¥1800',selected:[],tags:[]}]} )[0].warning.join(' '),/1330/)
  assert.match(analyze({platform:'闲鱼',page:'搜索',rows:[{title:'罗技G304，89元',price:'¥79',selected:[],tags:[]}]} )[0].warning.join(' '),/89\.00/)
  const list=[{title:'A',name:'A',selected:[],amount:5000,ids:[],type:'商品',platform:'京东'}]
  assert.equal(selectRows(list,{max:'100.123'}).length,0)
  assert.equal(selectRows(list,{min:'70'}).length,0)
})
test('回归：结算负号与免邮、无效减0不干扰差额',()=>{
  const o=order({page:'结算',total:'¥120',subtotal:'¥150',discount:'−¥30',shipping:'免邮'})
  assert.equal(o.shipping,0);assert.equal(o.calc,12000)
  assert.equal(order({page:'结算',total:'¥130',subtotal:'¥150',discount:'-30',shipping:'运费：¥10'}).calc,13000)
  const a=audit({price:'¥150¥200',tags:['立减0元','立减50元'],selected:[]})
  assert.equal(a.gap,0);assert(a.reconciled)
})
test('回归：脱敏不误删正常商品名、坏链容错、京东key与千分位价',()=>{
  const prevDoc=globalThis.document,prevLoc=globalThis.location,prevStyle=globalThis.getComputedStyle
  try{
    const mk=(innerText,href='',extra={})=>({innerText,textContent:innerText,href,getBoundingClientRect:()=>({width:100,height:20}),closest:()=>null,...extra})
    globalThis.location={origin:'https://s.taobao.com',pathname:'/search'}
    globalThis.getComputedStyle=()=>({visibility:'visible'})
    let cards=[
      mk('显示器 4K@144Hz 电竞屏\n¥1999','https://item.taobao.com/item.htm?id=11&skuId=BAD_SKU'),
      mk('小天才电话手表 Z9\n联系我 138-1234-5678\n¥1499','https://item.taobao.com/item.htm?id=12&skuId=99'),
      mk('双路信号切换器\n南京路100号\ntest@example.com\n¥\n1,299\n.00','javascript:void(0)'),
      mk('显示器 128 2560 1440 2K\n手机号 10000000000\n¥899','https://item.taobao.com/item.htm?id=14')
    ]
    globalThis.document={title:'商品搜索',querySelectorAll:s=>s.includes('doubleCardWrapper')||s.includes('_info_')?cards:[]}
    let res=collect({platform:'淘宝',page:'搜索',path:'https://s.taobao.com/search'})
    assert.equal(res.rows.length,4)
    assert.doesNotMatch(res.rows[0].key,/BAD_SKU/)
    assert.equal(res.rows[1].key,'12-99')
    assert.doesNotMatch(res.rows[1].title,/138-1234-5678/)
    assert.equal(res.rows[2].price,'¥\n1,299\n.00')
    assert.equal(fen(res.rows[2].price.replaceAll('\n','')),129900)
    assert.equal(res.rows[3].title,'显示器 128 2560 1440 2K')
    globalThis.location={origin:'https://search.jd.com',pathname:'/Search'}
    cards=[mk('罗技 G304\n¥139','', {querySelector:()=>({href:'https://item.jd.com/10001234.html'})})]
    res=collect({platform:'京东',page:'搜索',path:'https://search.jd.com/Search'})
    assert.equal(res.rows[0].key,'10001234-')
  }finally{
    globalThis.document=prevDoc;globalThis.location=prevLoc;globalThis.getComputedStyle=prevStyle
  }
})

function search(cards){
  const {document,location,getComputedStyle}=globalThis
  const nodes=cards.map(([innerText,sku,id],i)=>({
    innerText,href:'https://item.taobao.com/item.htm?id='+(id??i)+(sku?'&skuId='+sku:''),
    getBoundingClientRect:()=>({width:100,height:20}),closest:()=>null
  }))
  try{
    globalThis.location={origin:'https://s.taobao.com',pathname:'/search'}
    globalThis.document={title:'商品搜索',querySelectorAll:s=>s.includes('doubleCardWrapper')?nodes:[]}
    globalThis.getComputedStyle=()=>({visibility:'visible'})
    return collect({platform:'淘宝',page:'搜索',path:'https://s.taobao.com/search'})
  }finally{Object.assign(globalThis,{document,location,getComputedStyle})}
}
test('价格分行只拼小数部分，下一组整数与销量不能接到价格后面',()=>{
  const inputs=['¥99\n1,299','¥99\n1,299.00','¥\n1,299\n.00','¥\n99\n.\n90\n¥\n1,299','¥99\n1000','¥99\n-\n199']
  const rows=analyze(search(inputs.map(x=>['测试耳机\n'+x])))
  assert.deepEqual(rows.map(r=>r.amount),[9900,9900,129900,9990,9900,null])
  assert.equal(rows[3].base,129900)
  assert.deepEqual(prices('¥99\n1,299'),[null,null])
})
test('标题、优惠和去重键不保留常见联系方式，保留商品前缀',()=>{
  const samples=['138 00000000','1380000-0000','１３８－００００ ００００','138 0000 0000','微信test123','某路甲1号','取件找 CONTACT_MARK，寄到 PLACE_MARK','138****0000','+86 138-0000-0000']
  for(const token of samples){
    const data=search([['测试耳机 '+token+'\n¥99\n立减10元 '+token,'13800000000']])
    assert.equal(data.rows[0]?.title,'测试耳机',token)
    assert.doesNotMatch(JSON.stringify(data),/138[- ]?0000|test123|甲1号|MARK/)
    assert.deepEqual(data.rows[0].tags,['立减10元'])
  }
  assert.equal(search([['电话手表 4K@144Hz\n¥59']]).rows[0].title,'电话手表 4K@144Hz')
  assert.equal(search([['音箱 138 00000000\n¥99']]).rows[0].title,'音箱')
})
test('可识别的品牌前缀支持连写，不对任意代码截取型号',()=>{
  for(const [title,model] of [['DJIPocket3','POCKET3'],['OsmoPocket 3','POCKET3'],['DJIOsmoPocket3','POCKET3'],['SonyWH-1000XM5','WH-1000XM5'],['LogitechG304','G304']]){
    assert.deepEqual(identify({title}).ids,[model])
  }
  assert.equal(identify({title:'DJIPocket3'}).brand,'大疆')
  assert.equal(identify({title:'罗技G304和LogitechG305'}).conflict,true)
  assert.deepEqual(identify({title:'ABCDEFPOCKET3 4K60 PD100W'}).ids,[])
  assert.equal(identify({title:'全新没有使用过 罗技G304'}).condition,'标称全新')
})
test('未知 SKU 不带出参数、不吞掉同名同价的规格，明确重复才合并',()=>{
  const data=search([['黑色耳机\n¥29','black',8],['白色耳机\n¥39','white',8],['白色耳机\n¥39','other',8],
    ['同款黑色\n¥50',null,9],['同款蓝色\n¥50',null,9],['同款灰色\n¥60','55',9],['同款灰色\n¥60','55',9]])
  assert.equal(data.rows.length,6)
  assert.notEqual(data.rows[1].key,data.rows[2].key)
  assert.doesNotMatch(JSON.stringify(data),/black|white|other/)
})
test('非法金额、倒置区间不放开筛选，零元和分位边界有效',()=>{
  const rows=[0,10012,10013,39900,null].map(amount=>({amount}))
  for(const f of [{max:'100.123'},{min:'-1'},{max:'1e3'},{min:'101',max:'100'}])assert.deepEqual(selectRows(rows,f),[])
  assert.deepEqual(selectRows(rows,{min:'100.12',max:'100.12'}),[rows[1]])
  assert.deepEqual(selectRows(rows,{max:0}),[rows[0]])
})
