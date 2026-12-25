import test from 'node:test';
import assert from 'node:assert/strict';
import {scopeName,lineage} from '../lib/ledger.js';
import {cardKey,cardSource} from '../lib/card-sync.js';
import {editionKey} from '../lib/library.js';
test('a local rename preserves save lineage without selecting the old world or conflating imports',async()=>{
    const fixture=avatar=>({characters:[{avatar,data:{extensions:{world:'new',storageAliases:{'new.png':'foreign.png'}}}}],
        characterId:0,chatId:'synthetic',chat:[{is_user:true,mes:'前往公园'},{mes:'林荫下有两个人。'}],getWorldInfoNames:()=>['old','new']});
    const old=fixture('old.png'),next=fixture('new.png');
    assert.notEqual(scopeName(old),scopeName(next));
    next.extensionSettings={st_story_core:{storageAliases:{'new.png':'old.png'}}};
    assert.equal(scopeName(old),scopeName(next));
    assert.equal(cardKey(old),cardKey(next));
    assert.deepEqual(await lineage(old),await lineage(next));
    assert.equal(cardSource(next,{}).name,'new');
    assert.equal(editionKey(next,'new'),editionKey(old,'old'));
    assert.notEqual(editionKey(next,'other'),editionKey(old,'old'));
    assert.notEqual(scopeName(old),scopeName({...next,groupId:'new.png'}));
    assert.notEqual(scopeName(old),scopeName({...next,chatId:'different'}));
});
