import {escapeHtml as h} from './html.js';
import {locateStory} from './timeline.js';
import {period} from './plot-scene.js';
import {plotFocus} from './plot-window.js';

// The view can look beyond a detour or jump. This fallback is for reading only:
// it never participates in recall, world updates or writes to the save.
export function nearbyPlot(world,scene,history=[],resolveScene){
    const route=locateStory(world,scene,'',history,'',resolveScene);
    const {at,label,matched}=plotFocus(route,scene);
    // Browsing other years must not add them to the eligible reading window.
    const nodes=route.nodes.filter(n=>n.inCalendar);
    const anchor=nodes.indexOf(at);
    const center=Math.max(0,anchor-2);
    let start=center,end=Math.min(nodes.length,center+size);
    // Without a decisive action several scenes may share both clock and
    // venue. Keep the whole reference day reachable without a page turn.
    if(!matched&&at?.distance===0){
        while(start>0&&nodes[start-1].distance===0)start--;
        while(end<nodes.length&&nodes[end].distance===0)end++;
    }
    return {scene,nodes,anchor,label,matched,side:!!route.side,start,end,center};
}

const size=5;
const dateOf=n=>n.where.split('·')[0];
function paragraphs(text){
    const lines=[];
    let line='';
    for(const part of text.match(/[^。！？\n]+[。！？]*[”」』]?|[。！？\n]+/gu)||[]){
        if(line.length>=86||part==='\n'){lines.push(line);line='';}
        line+=part.trim();
    }
    return [...lines,line].filter(Boolean).map(s=>h(s)).join('\n\n');
}
function entry(n,mark,index){
    const [, ...places]=n.where.split('·');
    const title=n.chapter.title?.replace(/^\d+续?\s+/u,'')||n.chapter.plot;
    const time=places.filter(p=>period(p)>=0);
    const place=places.filter(p=>period(p)<0).join(' · ');
    const text=n.text.trim();
    const summary=Array.from(text).slice(0,48).join('');
    return '<details class="plot-entry" data-plot-index="'+index+'"'+(mark?' data-center open':'')+'>'+
        '<summary><span class="plot-line">'+(mark?'<b>'+h(mark)+'</b>':'')+
        '<strong>'+h(place||title)+'</strong><small>'+h(time.join(' · '))+'</small></span>'+
        '<span class="plot-excerpt">'+h(summary)+(summary.length<text.length?'…':'')+'</span></summary>'+
        '<div class="plot-body">'+paragraphs(text)+'</div><footer>'+h(title)+' · '+h(n.code)+'</footer></details>';
}
export function plotHtml(model,start=model.start){
    const {scene,nodes,anchor,label,side}=model;
    if(!nodes.length)return '<p class="info">当前资料没有匹配的剧情时间线。</p>';
    start=Math.max(0,Math.min(start,nodes.length-1));
    const home=start===model.start;
    const length=start===0&&start<model.start?model.start%size||size:size;
    const end=home?model.end:Math.min(nodes.length,start+length);
    const previous=start===model.end?model.start:Math.max(0,start-size);
    const jump=(i,text,disabled)=>'<button type="button" class="action" data-plot-jump="'+i+'"'+
        (disabled?' disabled':'')+'>'+text+'</button>';
    function rows(lo,hi,fold=''){
        if(lo>=hi)return '';
        let last='';
        const content=nodes.slice(lo,hi).map((n,i)=>{
            const date=dateOf(n),heading=date!==last&&!fold?'<h3>'+h(date)+'</h3>':'';
            last=date;
            return heading+entry(n,i+lo===anchor?label:'',i+lo);
        }).join('');
        return fold?'<details class="plot-more"><summary>同日'+fold+' · '+(hi-lo)+' 场</summary>'+content+'</details>':content;
    }
    const left=home?model.center:start,right=home?Math.min(model.center+size,end):end;
    return '<div class="plot-view"><div class="plot-now"><b>本局'+(side?' · 支线':'')+'</b><span>'+
        h([scene.时间,scene.地点].filter(Boolean).join('　')||'尚无场景')+'</span></div>'+
        '<div class="plot-tools"><strong>原著参考</strong>'+jump(previous,'往前',start===0)+
        jump(model.start,'回到附近',home)+jump(end,'往后',end===nodes.length)+'</div>'+
        rows(start,left,'更早')+rows(left,right)+rows(right,end,'稍后')+'</div>';
}
