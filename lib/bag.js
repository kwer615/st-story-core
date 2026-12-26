import {escapeHtml as h} from './layout.js';
import {splitList} from './inventory.js';
import {itemDetails} from './item-details.js';
import {detailList} from './card-facets.js';

const trashIcon='×';

function rawChildren(raw){
    const open=raw.lastIndexOf('（')>=0?raw.lastIndexOf('（'):raw.lastIndexOf('(');
    const close=raw.endsWith('）')||raw.endsWith(')')?raw.length-1:-1;
    if(open<0||close<=open)return [];
    const inner=raw.slice(open+1,close);
    const m=inner.match(/^内含[：:]?\s*/u);
    return m?splitList(inner.slice(m[0].length)):[];
}
function entry(item,notes,path,meta,spec){
    const note=[...new Set([item.description,notes.get(item.name)].filter(Boolean))].join('；');
    const childRaws=item.contents.length?rawChildren(meta.raw):[];
    const nested=item.contents.length?'<ul>'+item.contents.map((it,i)=>entry(it,notes,path+'/'+i,{
        owner:meta.owner,index:meta.index,raw:meta.raw,name:meta.name,
        childIndex:i,childRaw:childRaws[i]||it.name,childName:it.name
    })).join('')+'</ul>':'';
    // A single inventory entry is displayed as one unit unless the text specifies a count.
    const amount=item.quantity.split(' ')[0]||'1';
    const remove='<button type="button" class="corner-remove" data-remove-item="'+h(JSON.stringify(meta))+
        '" title="删除物品" aria-label="删除 '+h(item.name)+'">'+trashIcon+'</button>';
    const line='<b class="wrap">'+h(item.name)+'</b><span class="quantity">'+h(amount)+'</span>';
    const details=detailList(meta.details,spec,'items');
    if(!note&&!nested&&!details)return '<li class="bag-item"><div class="bag-line">'+line+'</div>'+remove+'</li>';
    return '<li class="bag-item"><details class="contents" data-fold="'+h(path)+'">'+
        '<summary class="bag-line">'+line+'</summary>'+
        (note?'<p class="wrap">'+h(note)+'</p>':'')+details+nested+'</details>'+remove+'</li>';
}

export function bagList(row,spec){
    const owner=row.type==='主角'?'主角':row.name;
    const notes=new Map((row.itemNotes||[]).map(n=>[n.name,n.note]));
    return '<ul>'+splitList(row.value).map((raw,j)=>{
        const item=itemDetails(raw);
        return entry(item,notes,JSON.stringify([row.name,j,item.name]),{owner,index:j,raw,name:item.name,details:row.cardDetails?.filter(f=>f.item===item.name)},spec);
    }).join('')+'</ul>';
}

export function inventoryHtml(state=[],spec){
    const here=new Set(state.filter(r=>r.field==='在场'&&r.value==='是').map(r=>r.name));
    const rank=r=>r.type==='主角'?0:here.has(r.name)?1:2;
    const bags=state.filter(r=>r.field==='物品'&&['主角','人物'].includes(r.type)&&splitList(r.value).length)
        .sort((a,b)=>rank(a)-rank(b));
    if(!bags.length)return '<p class="empty-inline">暂无物品</p>';
    return bags.map((row,i)=>{
        const self=row.type==='主角';
        const owner=self?'主角':row.name;
        const list=bagList(row,spec);
        if(self)return '<section class="bag own-bag">'+list+'</section>';
        return '<details class="bag" data-fold="bag:'+h(owner)+'" data-owner="'+h(owner)+'"'+
            (i===0?' open':'')+'><summary><strong class="wrap">'+h(owner)+'</strong></summary>'+
            list+'</details>';
    }).join('');
}
