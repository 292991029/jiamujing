import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {audit,coupon,fen,order,plans,prices,saving} from '../extension/rules.js'
import {analyze,identify,selectRows} from '../extension/product.js'
import {route} from '../extension/sites.js'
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
test('运行包只有两个权限，无截图、远程连接或页面写入代码',()=>{
 const mf=JSON.parse(readFileSync('extension/manifest.json','utf8'))
 assert.equal(mf.manifest_version,3);assert.deepEqual(mf.permissions,['activeTab','scripting'])
 for(const key of ['host_permissions','content_scripts','background','externally_connectable'])assert(!(key in mf))
 for(const f of readdirSync('extension').filter(x=>x.endsWith('.js'))){
   const src=readFileSync('extension/'+f,'utf8')
   assert.doesNotMatch(src,/captureVisibleTab|getDisplayMedia|desktopCapture|\.cookies|document\.cookie|localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|sendBeacon|fetch\s*\(|innerHTML|eval\s*\(|new Function|chrome\.debugger/)
   if(f==='sites.js')assert.doesNotMatch(src,/\.click\(|\.submit\(|dispatchEvent|document\.body|\.outerHTML/)
 }
})
