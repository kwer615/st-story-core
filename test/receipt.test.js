import test from 'node:test';
import assert from 'node:assert/strict';
import {writeReceipt} from '../lib/receipt.js';
const packet={scope:'isolated',id:'floor',version:1,delta:{changes:[{value:'test'}]}};
const none=async()=>{};
test('A lost acknowledgement is verified against the exact SQLite row before retrying',async()=>{
    let count=0;
    const db=async lane=>{
        if(lane==='read')return [{...packet,version:2}];
        count++;throw TypeError('lost');
    };
    assert.equal((await writeReceipt(db,packet,none,none,none)).version,2);
    assert.equal(count,1);
});
test('A short service outage only replays the missing write and a changed version is never overwritten',async()=>{
    for(const changed of [false,true]){
        let attempts=0;
        const db=async lane=>{
            if(++attempts<=2)throw TypeError('offline');
            if(lane==='read')return [{id:packet.id,version:changed?2:1}];
            return {...packet,version:2};
        };
        const job=writeReceipt(db,packet,none,none,none);
        if(changed)await assert.rejects(job,/变化/);else assert.equal((await job).version,2);
        assert.equal(attempts,changed?3:4);
    }
});
test('A branch change while waiting prevents any subsequent write',async()=>{
    let calls=0,stopped=false;
    await assert.rejects(writeReceipt(async()=>{calls++;throw TypeError('offline')},packet,async()=>{
        if(stopped)throw new DOMException('changed','AbortError');
    },none,async()=>{stopped=true}),{name:'AbortError'});
    assert.equal(calls,1);
});

