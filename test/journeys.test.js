import test from 'node:test';
import assert from 'node:assert/strict';
import {worldHints} from '../lib/evolution.js';
import {worldRows} from '../lib/recall.js';
import {locateStory} from '../lib/timeline.js';

const book=worldRows({entries:[
    {comment:'D1|剧情|020|会面',content:'1. (历6年2月8日·山谷) 他们分道，杜禾回北城，方秋返回南岸学院，秘密约定了接头地点。'},
    {comment:'D1|地点·北城',content:'小城。'},
    {comment:'D1|组织·南岸风车学院',content:'学校。'}
]},'D1');
const route=locateStory(book,{时间:'历6年2月11日',地点:'码头'});
route.transition={to:'历6年2月11日'};
const {code:basis,text:source}=route.calendar;
const story={step:1,basis,source,stage:'结束',subject:'散会',progress:'杜禾回北城，方秋返回南岸学院准备改装，秘密约定了接头地点。'};
const turn=(floor,people,developments=[])=>({floor,delta:{world:{era:'D1',floor,anchor:basis,people,developments}}});
const old=turn(4,[{name:'杜禾',activity:'等他一同返校'}]);
const state=['杜禾','方秋'].map(name=>({type:'人物',name,field:'在场',value:'否',floor:4}));
const events=[{floor:4,kind:'离场安排',people:['我','杜禾','方秋'],knownBy:['我','杜禾','方秋'],quote:'改天见',recordedAt:'历6年1月31日'}];
const hints=(d=story,rows=state,q='我找方秋和杜禾。',ev=events)=>worldHints([old,turn(6,[],[d])],'D1',rows,q,route,book,ev).join('\n');
test('A meeting uses only corroborated destinations and the dated departure on this branch',()=>{
    assert.match(hints(),/杜禾回北城/);
    assert.match(hints(),/方秋返回南岸学院/);
    assert.match(hints(),/11天/);
    assert.doesNotMatch(hints(),/秘密|接头|准备改装|等他一同返校/);
    assert.doesNotMatch(hints(story,state,'我找方秋。'),/杜禾/);
    assert.equal(hints(story,state,'看风景。'),'');
    assert.doesNotMatch(hints(story,state,undefined,[{...events[0],inactive:true}]),/11天/);
});
test('An unverified activity does not rewind a completed itinerary; new physical evidence still wins',()=>{
    const end=turn(6,[],[story]);end.delta.world.time='历6年2月8日';
    const again=turn(8,[{name:'方秋',activity:'还在路上'}]);
    const see=rows=>worldHints([old,end,again],'D1',rows,'我找方秋。',route,book,events).join('\n');
    assert.match(see(state),/3天前.*方秋返回南岸学院/);
    assert.doesNotMatch(see(state),/还在路上/);
    const newer={...state[1],field:'位置',value:'外港',floor:9};
    assert.doesNotMatch(see([...state,newer]),/南岸学院/);
});
test('Stale plans, revised books and later sightings do not grant arrivals',()=>{
    for(const change of [{stage:'等待'},{source:'旧版。'},{basis:'other'},{progress:'考虑不同选择'}])
        assert.doesNotMatch(hints({...story,...change}),/北城|南岸学院/);
    assert.doesNotMatch(hints(story,state.map(r=>({...r,floor:8,value:'是'}))),/北城|南岸学院|11天/);
});

