// Variable exposure times keep a blink short and a resting pose quiet.
import {createProgressTracker,normalizeProgressMode} from './progress.js';
import {LONG_PRESS_MS,DRAG_CANCEL_PX} from './quick.js';

const reels={
    idle:[[0,2600],[1,85],[2,115],[1,80],[0,1400],[3,1350],[0,950],[2,420],[0,1100]],
    reading:[[4,420],[5,160],[6,190],[7,480],[4,220]],
    writing:[[8,190],[9,180],[10,210],[9,150],[10,190],[11,440]],
    done:[[12,160],[13,115],[14,340],[13,130],[15,360],[15,360]]
};
export function mountPet(el,engine,open,signal,quick){
    const icon=el.firstElementChild, cfg=engine.config;
    const quickMenu=quick||{};
    const bubble=el.getRootNode?.()?.querySelector?.('#pet-progress');
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const tracker=createProgressTracker();
    const edge=4,bubbleEdge=8,gap=8;
    let mode='',timer,played=Number.isSafeInteger(engine.finished)?engine.finished:0,drag,longTimer;
    let toastTimer=0,toastToken=0,progressVisible=false,suppressClickUntil=0;
    const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
    const quickMode=()=>cfg.quick?.mode||'longpress';
    const cancelLong=()=>{
        if(longTimer)clearTimeout(longTimer);
        longTimer=0;
    };
    function endDrag(){
        drag=null;
        cancelLong();
        el.classList?.toggle('is-dragging',false);
    }

    function clearToast(){
        if(toastTimer)clearTimeout(toastTimer);
        toastTimer=0;toastToken++;
    }
    function hideBubble(){
        clearToast();
        if(!bubble)return;
        bubble.hidden=true;bubble.textContent='';
        delete bubble.dataset.kind;
    }
    function showBubble(kind,text,ms=0){
        if(!bubble)return;
        const same=!bubble.hidden&&bubble.dataset.kind===kind&&bubble.textContent===text;
        if(ms&&same&&toastTimer)return;
        clearToast();
        bubble.dataset.kind=kind;bubble.textContent=text;bubble.hidden=false;
        if(!ms)return;
        const token=toastToken;
        toastTimer=setTimeout(()=>{
            if(token!==toastToken||!bubble)return;
            toastTimer=0;bubble.hidden=true;bubble.textContent='';delete bubble.dataset.kind;
        },ms);
    }
    function placeBubble(left,top,size){
        if(!bubble||bubble.hidden)return;
        const width=bubble.offsetWidth,height=bubble.offsetHeight;
        const maxLeft=Math.max(bubbleEdge,innerWidth-width-bubbleEdge);
        const x=clamp(left+size/2-width/2,bubbleEdge,maxLeft);
        const above=top-bubbleEdge,below=innerHeight-bubbleEdge-(top+size);
        let y;
        if(above>=height+gap)y=top-gap-height;
        else if(below>=height+gap)y=top+size+gap;
        else y=above>=below?top-gap-height:top+size+gap;
        const maxTop=Math.max(bubbleEdge,innerHeight-height-bubbleEdge);
        bubble.style.left=Math.round(x)+'px';
        bubble.style.top=Math.round(clamp(y,bubbleEdge,maxTop))+'px';
    }
    function animate(next){
        if(mode===next)return;
        mode=next;el.dataset.motion=mode;
        clearTimeout(timer);
        const sheet=reels[mode];
        function frame(i){
            if(signal.aborted)return;
            const [pos,ms]=sheet[i];
            icon.style.backgroundPosition=(pos%4*100/3)+'% '+(Math.floor(pos/4)*100/3)+'%';
            if(motion.matches||cfg.still){
                if(mode==='done')timer=setTimeout(()=>animate('idle'),1000);
                return;
            }
            timer=setTimeout(()=>{
                if(i+1===sheet.length&&mode==='done')animate('idle');
                else frame((i+1)%sheet.length);
            },ms);
        }
        frame(0);
    }
    function draw(force=false){
        const maxSize=Math.max(1,Math.min(innerWidth,innerHeight)-edge*2);
        const size=Math.min(maxSize,Math.max(52,Math.min(148,Number(cfg.size)||90)));
        const w=Math.max(0,innerWidth-size-edge*2),h=Math.max(0,innerHeight-size-edge*2);
        const left=Math.round(edge+w*clamp(cfg.x??.97,0,1));
        const top=Math.round(edge+h*clamp(cfg.y??.67,0,1));
        Object.assign(el.style,{width:size+'px',height:size+'px',left:left+'px',top:top+'px'});

        const finished=Number.isSafeInteger(engine.finished)?engine.finished:0;
        const progress=tracker.sync({
            scope:engine.current?.()||'',action:engine.action,tasks:engine.tasks,finished,error:!!engine.data.error
        });
        if(progress.reset){
            played=finished;progressVisible=false;hideBubble();
        }
        const bubbleMode=normalizeProgressMode(cfg.progress);
        if(bubble)bubble.dataset.size=bubbleMode;
        if(bubbleMode==='off'){
            progressVisible=false;hideBubble();
        }else if(progress.active){
            progressVisible=true;
            showBubble(progress.message.kind,progress.message.text);
        }else if(progress.message){
            progressVisible=false;
            showBubble(progress.message.kind,progress.message.text,progress.message.ms);
        }else if(progressVisible){
            progressVisible=false;hideBubble();
        }
        placeBubble(left,top,size);

        el.classList?.toggle('bad',!!engine.data.error);
        el.title=engine.data.error?'k喵 · 任务未完成，打开书页之间查看后台任务':
            ({idle:'k喵 · 打开书页之间，拖动调整位置',reading:'正在查找相关记忆',writing:'正在整理本轮记录'})[engine.action];
        const still=String(!!(motion.matches||cfg.still));
        if(force||el.dataset.still!==still)mode='';
        el.dataset.still=still;
        if(engine.action!=='idle')animate(engine.action);
        else if(played!==finished){played=finished;animate('done');}
        else if(mode!=='done')animate('idle');
        quickMenu.sync?.();
    }
    draw.reset=()=>{
        clearTimeout(timer);endDrag();mode='';
        tracker.reset();progressVisible=false;hideBubble();
        played=Number.isSafeInteger(engine.finished)?engine.finished:0;
        quickMenu.reset?.();
    };
    el.addEventListener('pointerdown',e=>{
        if(e.button||!e.isPrimary)return;
        const box=el.getBoundingClientRect();
        cancelLong();
        drag={x:e.clientX,y:e.clientY,left:box.left,top:box.top,moved:false,longPressed:false};
        el.setPointerCapture(e.pointerId);
        if(quickMode()==='longpress'){
            longTimer=setTimeout(()=>{
                longTimer=0;
                if(!drag||drag.moved)return;
                drag.longPressed=true;
                suppressClickUntil=Date.now()+700;
                quickMenu.open?.();
            },LONG_PRESS_MS);
        }
    },{signal});
    el.addEventListener('pointermove',e=>{
        if(!drag||!e.isPrimary||drag.longPressed)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(!drag.moved&&Math.hypot(dx,dy)<DRAG_CANCEL_PX)return;
        if(!drag.moved){
            drag.moved=true;
            el.classList?.toggle('is-dragging',true);
            cancelLong();quickMenu.close?.();
        }
        const xRange=Math.max(1,innerWidth-el.offsetWidth-edge*2);
        const yRange=Math.max(1,innerHeight-el.offsetHeight-edge*2);
        cfg.x=clamp((drag.left+dx-edge)/xRange,0,1);
        cfg.y=clamp((drag.top+dy-edge)/yRange,0,1);
        draw();
    },{signal});
    el.addEventListener('pointerup',e=>{
        if(!drag||!e.isPrimary)return;
        const state=drag;endDrag();
        if(state.longPressed){quickMenu.cancelClose?.();return;}
        if(state.moved)engine.saved();
        else{quickMenu.close?.();open();}
    },{signal});
    el.addEventListener('pointercancel',endDrag,{signal});
    el.addEventListener('click',e=>{
        if(e.detail!==0||Date.now()<suppressClickUntil)return;
        quickMenu.close?.();
        open();
    },{signal});
    el.addEventListener('pointerenter',e=>{
        if(e.pointerType!=='mouse'||quickMode()!=='hover')return;
        quickMenu.open?.();
    },{signal});
    el.addEventListener('pointerleave',e=>{
        if(e.pointerType!=='mouse'||quickMode()!=='hover')return;
        quickMenu.scheduleClose?.();
    },{signal});
    window.addEventListener('resize',()=>draw(),{signal});
    motion.addEventListener('change',()=>draw(true),{signal});
    signal.addEventListener('abort',()=>{clearTimeout(timer);endDrag();clearToast();},{once:true});
    draw();
    return draw;
}
