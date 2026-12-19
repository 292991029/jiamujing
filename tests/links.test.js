import test from 'node:test'
import assert from 'node:assert/strict'
import {collect} from '../extension/sites.js'
import {destination} from '../extension/links.js'
import {sameQuote} from '../extension/comparison.js'

function card(t,platform,href,extra={}){
  const el={innerText:'索尼 XM6\n¥1999',href,closest:()=>null,getBoundingClientRect:()=>({width:10,height:10}),...extra}
  const path='https://s.taobao.com/search'
  globalThis.location=new URL(path)
  globalThis.getComputedStyle=()=>({visibility:'visible'})
  globalThis.document={title:'搜索',querySelectorAll:s=>/doubleCardWrapper|_info_|\/item\?/.test(s)?[el]:[]}
  t.after(()=>{for(const k of ['location','getComputedStyle','document'])delete globalThis[k]})
  return collect({platform,page:'搜索',path}).rows[0]
}
test('仅保留三站详情路径和合法商品参数',t=>{
  for(const [site,url] of [['淘宝','https://detail.tmall.com/item.htm?id=123&skuId=99'],['淘宝','https://item.taobao.com/item.htm?id=12'],['闲鱼','https://www.goofish.com/item?id=55'],['京东','https://item.jd.com/12345.html']]){
    const row=card(t,site,url+(url.includes('?')?'&':'?')+'ref=private#anything')
    assert.equal(row.detailUrl,url)
    assert.deepEqual(destination({...row,platform:site}),{url,direct:true})
  }
})
test('京东卡片 SKU 可生成直链，多个目标有冲突时隐藏',t=>{
  const extra={closest:s=>s==='[data-sku]'?{getAttribute:()=>'999'}:null}
  assert.equal(card(t,'京东','',extra).detailUrl,'https://item.jd.com/999.html')
  assert.equal(card(t,'京东','https://item.jd.com/111.html',extra).detailUrl,'')
})
test('拒绝伪造、带凭据、重复 ID 和疑似手机号的链接',t=>{
  for(const url of ['javascript:alert(1)','https://item.taobao.com.evil.test/item.htm?id=1','https://user@item.taobao.com/item.htm?id=1','https://item.taobao.com/item.htm?id=1&id=2','https://item.taobao.com/item.htm?id=13800000000','https://item.taobao.com/item.htm?id=1&skuId=bad']){
    assert.equal(card(t,'淘宝',url).detailUrl,'')
    assert.equal(destination({platform:'淘宝',page:'结算',detailUrl:url}),null)
  }
})
test('同名不同商品保留，只有品牌型号作为备用搜索词',()=>{
  const r={page:'搜索',platform:'京东',type:'商品',brand:'Sony',ids:['XM6'],title:'索尼 XM6 其他文案'}
  assert.equal(sameQuote({...r,detailUrl:'https://item.jd.com/123.html'},{...r,detailUrl:'https://item.jd.com/456.html'}),false)
  const link=destination(r)
  assert.equal(link.direct,false)
  assert.equal(new URL(link.url).searchParams.get('keyword'),'Sony XM6')
  assert.equal(destination({...r,ids:[]}),null)
})
