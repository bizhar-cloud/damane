// Run offline with node --test tests/*.test.cjs. This fixture never contacts a real project.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const cloud=require('../firebase-rooms.js');

const secret=()=>crypto.randomBytes(32).toString('hex');
const id=()=>crypto.randomBytes(16).toString('hex');
const clone=obj=>JSON.parse(JSON.stringify(obj));
const clock={matchMinutes:9,turnSeconds:45};
const newPush=()=>'-'+crypto.randomBytes(14).toString('base64url');
function dbFixture() {
  const store=new Map();
  const meta={conflicts:0, pushes:[], readError:0, loseNextWrite:false};
  const getTag=raw=>raw===null?'null_etag':'"'+crypto.createHash('sha256').update(JSON.stringify(raw)).digest('hex')+'"';
  async function fetcher(url,init) {
    const key=new URL(url).pathname;
    const response=(status,body)=>({status,ok:status===200,json:async()=>clone(body),
      headers:{get:n=>n.toLowerCase()==='etag'?getTag(body):null}});
    await new Promise(resolve=>setImmediate(resolve));
    if(meta.readError) return response(meta.readError,{});
    if(init.method==='POST') {
      assert.equal(key,'/rooms/yd6Allocation.json');
      assert.equal(init.body,'null');
      return response(200,{name:meta.pushes.shift()||newPush()});
    }
    assert.match(key,/^\/rooms\/YD6_[0-9a-f]{32}\//);
    const current=store.get(key)??null;
    if(init.method==='GET') {
      if(key.endsWith('/audience.json')) {
        const list={};
        for(const [path,value] of store) if(path.startsWith(key.slice(0,-5)+'/')) list[path.split('/').pop().split('.')[0]]=value;
        return response(200,list);
      }
      return response(200,current);
    }
    if(key.endsWith('/table.json')) {
      assert.ok(init.headers['If-Match']);
      if(init.headers['If-Match']!==getTag(current)) {
        meta.conflicts++;return response(412,current);
      }
    }
    if(init.method==='DELETE') {store.delete(key);return response(200,null);}
    assert.equal(init.method,'PUT');
    const value=JSON.parse(init.body);
    assert.deepEqual(value.time,{'.sv':'timestamp'});
    value.time=Date.now();
    store.set(key,value);
    if(meta.loseNextWrite) {meta.loseNextWrite=false;throw Error('Response interrupted');}
    return response(200,value);
  }
  function client(name,extra={}) {
    return cloud.make({url:'https://sample.invalid',name,clock,fetcher,token:secret(),...extra});
  }
  return {client,store,meta};
}
async function table(t) {
  const db=dbFixture(), host=db.client('A');
  const waiting=await host.enter('create');
  const guest=db.client('B',{code:waiting.code});
  const played=await guest.enter('join');
  t.after(()=>{host.close();guest.close();});
  return {...db,host,guest,code:waiting.code,played};
}

test('host receives a committed push-derived code and an interrupted create can be recovered',async t=>{
  const {client,meta,store}=dbFixture(), token=secret(), push=newPush();
  meta.pushes.push(push);
  let saved='';
  const a=client('A',{token,onCode:code=>saved=code});
  meta.loseNextWrite=true;
  await assert.rejects(a.enter('create'),/serverError/);
  a.close();
  assert.equal(saved,cloud.serverCode(push));
  assert.match(saved,cloud.roomCode);
  const retry=client('A',{token,pending:saved});
  const waiting=await retry.enter('create');
  assert.equal(waiting.code,saved);
  assert.equal(waiting.game,null);assert.equal(waiting.side,1);
  assert.equal(store.size,1);
  const other=client('C');
  meta.pushes.push(push);
  const alternate=await other.enter('create');
  assert.notEqual(alternate.code,saved);
  assert.equal(store.size,2);
  assert.deepEqual(await retry.action('cancel'),{closed:true});
  await assert.rejects(client('X',{code:saved}).enter('join'),/roomMissing/);
  retry.close();other.close();
});

test('the cloud rejects unreadable or unwritable rooms without a local substitute',async()=>{
  const {client,meta}=dbFixture();
  meta.readError=403;
  await assert.rejects(client('A').enter('create'),/permissionDenied/);
  meta.readError=401;
  await assert.rejects(client('B',{code:'ABCDEF'}).enter('join'),/permissionDenied/);
  meta.readError=0;
  await assert.rejects(client('',{}).enter('create'),/identityError/);
  await assert.rejects(client('A',{clock:{matchMinutes:0,turnSeconds:1}}).enter('create'),/invalidClock/);
  await assert.rejects(client('B',{code:'ABC'}).enter('join'),/roomMissing/);
});

test('simultaneous joins give exactly one second player and one spectator',async t=>{
  const {client,meta}=dbFixture();
  const a=client('A'), {code}=await a.enter('create');
  const seats=[client('B',{code}),client('C',{code})];
  t.after(()=>[a,...seats].forEach(c=>c.close()));
  const results=await Promise.all(seats.map(c=>c.enter('join')));
  assert.deepEqual(results.map(s=>s.side).sort(),[0,2]);
  assert.ok(meta.conflicts);
  const viewer=seats[results.findIndex(r=>!r.side)];
  const view=await a.refresh();
  assert.equal(view.audience.length,1);
  for(const action of ['move','cancel','resign','chat','offerDraw','replyDraw'])
    await assert.rejects(viewer.action(action,{revision:0,from:40,to:32}),/watchOnly/);
  assert.equal((await a.refresh()).game.revision,0);
  await viewer.removePresence();
  assert.deepEqual((await a.refresh()).audience,[]);
});

test('host clocks, turns, capture counts and duplicate moves survive concurrent access',async t=>{
  const {host,guest,played}=await table(t);
  assert.equal(played.side,2);
  const initial=await host.refresh();
  assert.deepEqual(initial.game,played.game);
  assert.deepEqual(initial.game.clock,clock);
  assert.equal(initial.game.matchEnd-initial.game.deadline,495000);
  const m={revision:0,from:40,to:32};
  await assert.rejects(guest.action('move',m),/positionChanged/);
  const dup=await Promise.allSettled([host.action('move',m),host.action('move',m)]);
  assert.deepEqual(dup.map(r=>r.status),['fulfilled','rejected']);
  await guest.action('move',{revision:1,from:16,to:24});
  const after=await host.action('move',{revision:2,from:32,to:16});
  assert.equal(after.game.board[24],0);assert.equal(after.game.board[16],1);
  assert.deepEqual((await guest.refresh()).game,after.game);
  await assert.rejects(host.action('undo',{revision:3}),/positionChanged/);
  await guest.action('resign',{revision:3});
  assert.deepEqual((await host.refresh()).game.result,{winner:1,reason:'resigned'});
});

test('chat is private to the players, never resets the clocks and retries do not duplicate it',async t=>{
  const {client,store,host,guest,code,played}=await table(t);
  const viewer=client('A',{code});
  t.after(()=>viewer.close());
  assert.equal((await viewer.enter('join')).side,0);
  const msg={id:id(),text:'سلاڤ هەڤال 🤝'};
  await Promise.all([host.action('chat',msg),guest.action('chat',{id:id(),text:'Good luck 😊'})]);
  await host.action('chat',msg);
  const received=await guest.refresh();
  assert.deepEqual(received.game,played.game);
  assert.equal(received.messages.length,2);
  assert.ok(received.messages.some(m=>m.text===msg.text));
  assert.equal((await viewer.refresh()).messages,undefined);
  assert.equal(JSON.stringify([...store.values()]).includes(msg.text),false);
  await assert.rejects(guest.action('chat',{id:id(),text:'a'.repeat(281)}),/invalidChat/);
});

test('a new tab recovers the same seat and a declined offer cannot turn into a draw',async t=>{
  const {host,client,code}=await table(t);
  const token=secret();
  const v=client('Guest',{code,token});t.after(()=>v.close());
  await assert.rejects(v.enter('resume').then(()=>v.action('offerDraw',{id:id()})),/watchOnly/);
  const fresh=client('Nobody',{code,token:secret(),wasPlayer:true});
  await assert.rejects(fresh.enter('resume'),/seatError/);
  assert.equal((await host.refresh()).side,1);
  const db=dbFixture(), a=db.client('P1',{token});
  const room=await a.enter('create'), b=db.client('P2',{code:room.code});
  await b.enter('join');
  const req={id:id()};
  await a.action('offerDraw',req);a.close();
  const restored=db.client('P1',{code:room.code,token,wasPlayer:true});
  assert.equal((await restored.enter('resume')).side,1);
  await assert.rejects(restored.action('replyDraw',{...req,accept:true}),/positionChanged/);
  await b.action('replyDraw',{...req,accept:false});
  const refusal=await restored.refresh();
  assert.equal(refusal.drawReply.by,2);assert.equal(refusal.drawReply.accept,false);
  assert.equal(refusal.game.result,null);
  await assert.rejects(b.action('replyDraw',{...req,accept:true}),/positionChanged/);
  const reverse={id:id()};
  await b.action('offerDraw',reverse);
  const accept=()=>restored.action('replyDraw',{...reverse,accept:true});
  await Promise.all([accept(),accept()]);
  const finished=await b.refresh();
  assert.deepEqual(finished.game.result,{winner:0,reason:'agreedDraw'});
  assert.equal(finished.game.revision,1);
  restored.close();b.close();
});
