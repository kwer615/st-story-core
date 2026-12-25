import {escapeHtml as h} from './layout.js';

// A path may have thousands of turns. Collapse straight runs and retain
// every fork, including siblings saved at the same floor.
export function branchRuns(rows,active){
    const byId=new Map(rows.map(r=>[r.id,r])),children=new Map(),starts=[];
    for(const r of byId.values()){
        const p=byId.get(r.parent);
        if(!p||p.floor>=r.floor){starts.push(r);continue;}
        if(!children.has(r.parent))children.set(r.parent,[]);
        children.get(r.parent).push(r);
    }
    const order=(a,b)=>Number(active.has(b.id))-Number(active.has(a.id))||a.floor-b.floor;
    const stack=starts.sort(order).reverse().map(row=>({row,level:0}));
    const runs=[];
    while(stack.length){
        const {row,level}=stack.pop(),current=active.has(row.id),path=[row];
        let list=children.get(row.id)||[];
        while(list.length===1&&active.has(list[0].id)===current){
            path.push(list[0]);list=children.get(list[0].id)||[];
        }
        runs.push({path,current,level,split:list.length,orphan:!level&&!!row.parent&&row.floor>2});
        for(const child of list.sort(order).reverse())stack.push({row:child,level:level+1});
    }
    return runs;
}
export function branchTree(rows,active){
    const runs=branchRuns(rows,active);
    if(!runs.length)return '<p class="empty-inline">暂无分支</p>';
    const forks=runs.filter(r=>r.split>1).length;
    return '<div class="tree-tools"><b>'+forks+' 处分叉</b><label>缩放<input type="range" id="tree-scale" min="80" max="145" value="100" step="5"></label></div>'+
        '<div class="story-tree">'+runs.map(({path,current,level,split,orphan})=>{
            const first=path[0],last=path.at(-1);
            const title=r=>r.memory?.events?.[0]?.title||r.delta?.changes?.find(t=>t.field==='阶段')?.value||'楼层记录';
            const range='#'+first.floor+(last!==first?' – '+last.floor:'');
            const label=orphan?'前段未保存':current?'当前路径':'其他分支';
            return '<details class="tree-run" data-fold="run-'+h(first.id)+'" data-current="'+current+'" style="--level:'+Math.min(level,7)+'">'+
                '<summary><small>'+label+'　'+range+(split>1?'　分出 '+split+' 条':'')+'</small><b>'+h(title(first))+'</b>'+
                (last!==first?'<span>'+h(title(last))+'</span>':'')+'</summary>'+
                '<div class="tree-log">'+path.map(r=>'<div><small>#'+r.floor+'</small> '+h(title(r))+'</div>').join('')+'</div></details>';
        }).join('')+'</div>';
}
