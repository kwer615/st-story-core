import {test}from 'node:test';
import assert from 'node:assert/strict';
import {candidates,materialize} from '../lib/recall.js';

test('An implied informant needs a matching named source, listener, and a current quote about the same subject',()=>{
    const news=(name,quote,title=name+'说了库存的事')=>({name,title,quote,part:1,kind:'听闻',
        people:[name,'阿明'],knownBy:['阿明',name],summary:name+'提及防潮松木，'+quote});
    const reports=[
        news('老赵','货运那边没来消息。'),
        news('老赵','防潮松木只到了两箱。'),
        news('老郑','防潮松木全到了。'),
        news('老赵','那是另外两箱货。'),
        news('老赵','防潮松木快用完了。','外人说起木材'),
        {...news('老赵','防潮松木买不到了。'),knownBy:['老赵']},
        {...news('老赵','防潮松木有问题。'),knownBy:['阿明']},
    ].map((r,i)=>({...r,id:'E'+i+'-0',floor:i}));
    const chat=reports.map(r=>({mes:r.quote}));
    const read=query=>{
        const refs=[];
        const index=candidates(reports,[],query,'',[],undefined,undefined,[],'阿明');
        materialize({picks:[{id:'E0-0'}]},index,chat,query,4000,refs);
        return refs.map(r=>r.id);
    };
    assert.deepEqual(read('还有防潮松木吗'),['E0-0','E1-0']);
    assert.deepEqual(read('还有原来的那批货吗'),['E0-0']);
    chat[1].mes='这句话已改过。';
    assert.deepEqual(read('还有防潮松木吗'),['E0-0']);
});
