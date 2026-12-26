import {randomId} from './id.js';
// Only player-authored data and verified receipts reach these reducers. There is
// no executable formula language, and no operation on a sheet targets core state.
export const stages=['活跃','暂停','完成','移交','失效','归档','移除'];
export const kinds=['文本','数值','进度','列表','对象','表格','人物','物品','资源','时间','计算'];
const numeric=new Set(['数值','进度','资源']);
const text=(v,n=40)=>typeof v==='string'?v.trim().slice(0,n):'';
const arr=v=>Array.isArray(v)?v:[];
const norm=v=>text(v,80).normalize('NFKC').replace(/\s/g,'').toLowerCase();
const same=(a,name)=>[a.name,...arr(a.aliases)].some(v=>norm(v)===norm(name));
const number=v=>(typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(+v)&&Math.abs(+v)<=Number.MAX_SAFE_INTEGER?+v:null;
const key=v=>/^[a-zA-Z][\w-]{0,63}$/.test(text(v,65))?v.trim():'';
const unique=v=>[...new Set(arr(v).map(x=>text(x)).filter(Boolean))].slice(-12);
const fail=message=>{throw Error(message);};
const original=(x,y)=>({...x,...y,aliases:unique([...arr(y.aliases),...arr(x.aliases),...(x.name&&x.name!==y.name?[x.name]:[])])});
export const newId=()=> 'm'+randomId().replaceAll('-','');
function valueOf(kind,value){
    if(numeric.has(kind))return number(value)??fail('请输入有效数字');
    if(['列表','对象','表格'].includes(kind)){
        let data=value;
        if(typeof data==='string')try{data=JSON.parse(data);}catch{fail('列表、对象和表格请填写 JSON 数据');}
        if(!data||typeof data!=='object'||(kind==='对象')===Array.isArray(data)||
            (kind==='表格'&&data.some(r=>!r||typeof r!=='object'||Array.isArray(r)))||JSON.stringify(data).length>4000)fail('数据格式与字段类型不符');
        return data;
    }
    return text(value,600)||fail('请填写内容');
}
function field(x,i){
    const id=key(x?.id)||'f'+(i+1),kind=kinds.includes(x?.kind)?x.kind:'文本',name=text(x?.name);
    if(!name)fail('请填写字段名');
    const f={id,name,kind,group:text(x.group,60),aliases:unique(x.aliases)};
    if(kind==='计算'){
        if(!['+','-','*','/'].includes(x.op)||!key(x.left)||!key(x.right))fail('请指定计算关系');
        return {...f,op:x.op,left:key(x.left),right:key(x.right)};
    }
    if(kind==='进度'&&!(number(x.max)>0))fail('请填写进度上限');
    return {...f,value:valueOf(kind,x.value),...(kind==='进度'?{max:number(x.max)}:{})};
}
function calculate(cells){
    const map=new Map(cells.map(x=>[x.id,x])),busy=new Set(),done=new Set();
    if(map.size!==cells.length)fail('字段编号重复');
    function visit(id){
        const f=map.get(id);
        if(!f||(!numeric.has(f.kind)&&f.kind!=='计算'))fail('计算只能引用本模块内的数值');
        if(f.kind!=='计算'||done.has(id))return f.value;
        if(busy.has(id))fail('计算关系形成循环');
        busy.add(id);
        const a=visit(f.left),b=visit(f.right);
        const result=f.op==='+'?a+b:f.op==='-'?a-b:f.op==='*'?a*b:a/b;
        f.value=number(result)??fail('计算超出范围或除数为零');
        busy.delete(id);done.add(id);
        return f.value;
    }
    for(const f of cells)if(f.kind==='计算')visit(f.id);
    return cells;
}
export function sheet(input,old={}){
    const name=text(input.name),id=old.id||key(input.id)||newId();
    if(!name||!arr(input.cells).length||input.cells.length>48)fail('请填写名称和 1 至 48 个字段');
    const cells=[];
    for(const [i,v]of input.cells.entries()){
        const f=field(v,i),prev=old.cells?.find(c=>c.id===f.id);
        if(cells.some(c=>c.group===f.group&&same(c,f.name)))fail('同一类下有重复字段');
        cells.push(original(prev||{},f));
    }
    const result=original(old,{id,name,group:text(input.group),aliases:unique(input.aliases),rule:text(input.rule,600),
        stage:stages.includes(input.stage)?input.stage:'活跃',simple:!!input.simple,pinned:!!input.pinned,cells:calculate(cells)});
    if(JSON.stringify(result).length>32000)fail('单个模块过大');
    return result;
}
const exact=(parts,q)=>typeof q==='string'&&q.trim().length>=2&&q.length<=120&&parts.join('').includes(q.trim());
export function readExtras(raw,parts){
    const rows=[],seen=new Set();
    for(const r of arr(raw).slice(0,24)){
        if(!exact(parts,r?.quote))continue;
        const id=key(r.id),cell=key(r.cell),name=text(r.name),group=text(r.group);
        const k=id?id+'/'+cell:norm(group)+'/'+norm(name);
        if(seen.has(k)||(!id&&!name))continue;
        const change=number(r.change),value=typeof r.value==='number'?number(r.value):text(r.value,600);
        if((value===''||value==null)&&change===null)continue;
        seen.add(k);
        rows.push({id,cell,name,group,value,change,quote:r.quote});
    }
    return rows;
}
// Replaying a branch applies each receipt once. A same-floor manual edit
// supersedes the model for its own module only.
export function projectSheets(active){
    const book=new Map();
    for(const r of active){
        const seen=new Set();
        for(const [i,row]of arr(r.delta?.extras).entries()){
            try{
                const item=row.id?book.get(row.id):[...book.values()].find(x=>x.group===row.group&&same(x,row.name));
                if(!item){
                    if(row.id||!row.name||row.change!==null)continue;
                    const id='a'+r.id.slice(0,24)+'_'+i;
                    book.set(id,sheet({id,name:row.name,group:row.group,simple:true,
                        cells:[{name:row.name,kind:number(row.value)===null?'文本':'数值',value:row.value}]}));
                    continue;
                }
                if(item.stage!=='活跃'||(!row.id&&!item.simple))continue;
                const f=item.simple?item.cells[0]:item.cells.find(c=>c.id===row.cell);
                const k=item.id+'/'+f?.id;
                if(!f||f.kind==='计算'||seen.has(k))continue;
                const value=row.change!==null&&numeric.has(f.kind)?f.value+row.change:row.value;
                const cells=item.cells.map(c=>c===f?{...c,value}:c);
                book.set(item.id,sheet({...item,cells},item));seen.add(k);
            }catch{ /* Invalid optional values cannot invalidate an earlier receipt. */ }
        }
        for(const x of arr(r.sheet?.items)){
            if(!key(x?.id))continue;
            if(x.deleted===true){book.delete(x.id);continue;}
            try{book.set(x.id,sheet(x));}catch{ /* Ignore corrupt rows independently. */ }
        }
    }
    return [...book.values()];
}
function matches(terms,q){
    return terms.some(v=>{
        if(!v)return false;
        for(let i=q.indexOf(v);i>=0;i=q.indexOf(v,i+1)){
            if(/[0-9]$/.test(v)&&/[0-9]/.test(q[i+v.length]||''))continue;
            return true;
        }
        return false;
    });
}
function focus(m,q){
    const name=[m.name,...m.aliases].filter(v=>matches([v],q));
    if(name.length)return 3+Math.max(...name.map(v=>v.length));
    if(m.cells.some(f=>matches([f.name,...f.aliases],q)))return 2;
    if(matches([m.group,...m.cells.map(c=>c.group)],q))return 1;
    return 0;
}
// Bound optional data independently. A growing table must never push the
// main state, current scene, inventory or missing fields out of a request.
export function directory(book,q='',budget=3200){
    const ranked=book.filter(m=>m.stage==='活跃').map(m=>({m,score:focus(m,q)})).sort((a,b)=>b.score-a.score);
    const rows=[];
    for(const {m,score}of ranked){
        const row={id:m.id,name:m.name,group:m.group,...(m.aliases.length?{aliases:m.aliases}:{}),cells:[]};
        const overhead=JSON.stringify(row).length+1;
        if(overhead>=budget)continue;
        budget-=overhead;
        const fields=m.cells.filter(f=>f.kind!=='计算');
        const hit=f=>Number(matches([f.name,...f.aliases,f.group],q));
        if(score)fields.sort((a,b)=>hit(b)-hit(a));
        if(score||m.simple||ranked.length===1)for(const f of fields){
            const cell={id:f.id,name:f.name,kind:f.kind,group:f.group,value:display(f)};
            const size=JSON.stringify(cell).length+1;
            if(size>budget)continue;
            budget-=size;row.cells.push(cell);
        }
        rows.push(row);
    }
    return rows;
}
export function display(f){
    if(f.kind==='进度')return f.value+' / '+f.max;
    return typeof f.value==='object'?JSON.stringify(f.value):String(f.value);
}
export function highlights(book,query){
    const result=[];
    for(const m of book){
        if(m.stage!=='活跃')continue;
        if(!focus(m,query))continue;
        const title=[m.group,m.name].filter(Boolean).join(' · ');
        let line=title;
        for(const f of m.cells){
            const field=(m.simple?'':f.name+' ')+display(f);
            const next=line+(line===title?' · ':'，')+field;
            if(next.length<=1200)line=next;
        }
        if(line!==title)result.push(line);
    }
    return result.slice(0,6);
}
