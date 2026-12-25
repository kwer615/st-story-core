import test from 'node:test';
import assert from 'node:assert/strict';
import {storyPreview,locateStory} from '../lib/timeline.js';
import {storyDays} from '../lib/story-days.js';

const old=Object.freeze({时间:'星海历9年12月29日 下午',地点:'南门'});
const book=[{plot:'D1·032',nodes:[
    {node:1,where:'星海历9年12月29日·南门',text:'说好等他。'},
    {node:2,where:'星海历10年1月2日·南门',text:'同伴到访。'}
]}];
test('A narrated scene transition positions the calendar before sending and agrees with the saved clock',()=>{
    for(const request of [
        '我挥手：“明天见！”回宿舍的事一笔带过，直接快进到星海历10年1月2日清晨。',
        '剧情推进至星海历10年1月2日。','把时间直接跳转到星海历10年1月2日。',
        '场景切换至1月2日，去看冰灯。','直接跨到10年1月2日。','时间一晃就到了1月2日。',
        '转眼便到了星海历十年一月二日，我在南门等他。','一转眼就到了1月2日。',
        '过完假期，时间已经来到了星海历10年1月2日。','星海历10年1月2日清晨，我出门了。',
        '一晃已是10年1月2日，我到南门接人。','到了12月30日，我回家。次日赶路，到了1月2日，我去南门。'
    ]){
        const next=storyPreview(old,request);
        assert.equal(next.时间,request.includes('清晨')?'星海历10年1月2日 清晨':'星海历10年1月2日',request);
        assert.equal(locateStory(book,next).current.code,'D1·032#2');
        const elapsed=storyDays();elapsed(old.时间);
        assert.equal(elapsed(next.时间),4);
    }
});
test('A narrated cut uses its dated destination instead of the place that the player left',()=>{
    const sites=[...book,{plot:'D1·033',nodes:[{node:1,where:'星海历10年1月2日·实验室',text:'演示实验。'}]}];
    const walk='一晃到了星海历10年1月2日下午。这天我背着书包、夹着工具箱去东侧实验室找朋友。';
    assert.deepEqual(storyPreview(old,walk,sites),{时间:'星海历10年1月2日 下午',地点:'实验室'});
    assert.equal(storyPreview(old,'星海历10年1月2日早上8:15，我去东侧实验室。',sites).时间,'星海历10年1月2日 早上8:15');
    for(const sentence of ['我正打算背着书包去实验室。','我准备让他去实验室。','他背着书包去实验室。','我去实验室或南门看看。','我背着书包想去实验室。']){
        assert.equal(storyPreview(old,'到了1月2日。'+sentence,sites).地点,old.地点,sentence);
    }
    const text='我对他说：“改天在南门等我。”杂事直接跳过，明确来到星海历10年1月2日傍晚五点十五分。我拎起书包，走进东侧实验室。';
    const preview=storyPreview(old,text,sites);
    assert.equal(preview.时间,'星海历10年1月2日 傍晚五点十五分');
    assert.equal(preview.地点,'实验室');
    assert.equal(storyPreview(old,'到了1月2日。我背着书包、拿着本子来到东侧实验室。',sites).地点,'实验室');
    assert.equal(storyPreview(old,'到了1月2日。我提前背着书包来到东侧实验室。',sites).地点,'实验室');
    assert.equal(locateStory(sites,preview).current.code,'D1·033#1');
    assert.equal(storyPreview(old,'到了1月2日，我在南门。朋友说：“快去实验室。”',sites).地点,'南门');
    assert.equal(storyPreview(old,'到了1月2日，阿枫走进实验室。我还在门口。',sites).地点,'南门');
    assert.equal(storyPreview(old,'到了1月2日，我打算明天去实验室。',sites).地点,'南门');
    assert.equal(storyPreview(old,'之前的琐事跳过，我想快进到星海历10年1月2日。',sites),old);
});
test('A contingent skip leaves both time and destination open until the condition is resolved',()=>{
    const sites=[...book,{plot:'D1·033',nodes:[{node:1,where:'星海历10年1月2日·实验室',text:'测试。'}]}];
    for(const condition of ['要是没有消息','如果到时他还没来','若没等到他','没消息的话','假如仍未收到信']){
        const move='我问问守门人；'+condition+'，日常一笔带过，直接跨到星海历10年1月2日早上，去实验室。';
        assert.equal(storyPreview(old,move,sites),old,condition);
    }
    const cut='如果他有消息，记得告诉我。直接跨到星海历10年1月2日早上，我到南门等候，若他还没有来，去实验室。';
    assert.deepEqual(storyPreview(old,cut,sites),{时间:'星海历10年1月2日 早上',地点:'南门'});
    assert.equal(storyPreview(old,'一直没收到信，日常略过，直接跨到星海历10年1月2日早上，去实验室。',sites).地点,'实验室');
});
test('Quotations, appointments, questions, invalid dates and another calendar are not a time jump',()=>{
    for(const q of ['【阿枫】{到了星海历10年1月2日。}','我说：“转眼便到了1月2日。”',
        '到了星海历10年1月2日？','我计划10年1月2日出发。',
        '要不要把时间快进到1月2日？','我想快进到1月2日。','我跟他说到1月2日才结束。',
        '如果时间跳转到1月2日，我就来。','我说：“直接快进到星海历10年1月2日吧。”','等到了1月2日再说。',
        '到了海历10年1月2日，我已收拾好行李。','到了去年1月2日。','到了10年2月30日。','如果到了1月2日怎么办？',
        '我们约好，到了1月2日再去接人。','我记得9年1月2日他来过。'])assert.equal(storyPreview(old,q),old,q);
});
