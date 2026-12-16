/* Yarya Damane — Firebase Realtime Database REST client.
   The app can run on a static HTTPS site. Each turn is a conditional write.
   All seat secrets remain on the player's own device. */
(function(root, factory) {
  if (typeof module==='object' && module.exports) {
    module.exports=factory(require('./engine.js'),require('./assets/nacl-fast.min.js'));
  } else root.DamaneCloud=factory(root.Damane,root.nacl);
})(globalThis,function(game,nacl){
  'use strict';
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const roomCode=/^[A-HJ-NP-Z2-9]{6}$/;
  const secretPattern=/^[a-f0-9]{64}$/;
  const stamp={'.sv':'timestamp'};
  const day=86400000, grace=39000;
  const encoder=new TextEncoder(), decoder=new TextDecoder();
  const copy=value=>JSON.parse(JSON.stringify(value));
  const hash=value=>nacl.hash(encoder.encode(value));
  const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
  const bytes=key=>Uint8Array.from(key.match(/../g),x=>parseInt(x,16));
  const fail=key=>{throw Error(key);};
  function nameOf(value) {
    const name=typeof value==='string'?value.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim():'';
    if(!name || [...name].length>24) fail('identityError');
    return name;
  }
  function photoOf(value) {
    return typeof value==='string' && value.length<=32000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : '';
  }
  function to64(buf) {
    let data='';
    for (let i=0;i<buf.length;i+=8192) data+=String.fromCharCode(...buf.subarray(i,i+8192));
    return btoa(data);
  }
  function seal(value,key) {
    const nonce=nacl.randomBytes(24);
    const cipher=nacl.secretbox(encoder.encode(JSON.stringify(value)),nonce,key);
    const output=new Uint8Array(nonce.length+cipher.length);
    output.set(nonce);output.set(cipher,nonce.length);
    return to64(output);
  }
  function open(value,key) {
    try {
      if(typeof value!=='string' || value.length>600000) return null;
      const buf=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
      const plain=nacl.secretbox.open(buf.subarray(24),buf.subarray(0,24),key);
      return plain ? JSON.parse(decoder.decode(plain)) : null;
    } catch { return null; }
  }
  function serverCode(pushName) {
    // Use the server-issued push name, including its random suffix, rather than the clock prefix.
    return Array.from(hash(pushName).subarray(0,6),n=>alphabet[n&31]).join('');
  }
  function validPlayer(p) {
    return p && secretPattern.test(p.key) && typeof p.name==='string' && !!p.name && [...p.name].length<=24;
  }
  function validState(s) {
    return s && s.version===game.STATE_VERSION && Array.isArray(s.board) && s.board.length===64 &&
      s.board.every(n=>Number.isInteger(n)&&n>=0&&n<=4) && Number.isInteger(s.revision) && s.revision>=0 &&
      [1,2].includes(s.turn) && Array.isArray(s.misses) && s.misses.length===2 &&
      Number.isFinite(s.matchEnd) && Number.isFinite(s.deadline) && game.validClock(s.clock) &&
      (!s.chain || (Number.isInteger(s.chain.at) && game.owner(s.board[s.chain.at])===s.turn &&
      [-8,8,-1,1].includes(s.chain.dir) && game.legalPaths(s.board,s.turn,s.chain).length>0));
  }
  function hydrate(record,key) {
    if(!record) fail('roomMissing');
    const doc=open(record.payload,key);
    if(!doc || doc.v!==6 || !Number.isFinite(record.time) || !Number.isSafeInteger(doc.rev) ||
       !Array.isArray(doc.players) || !validPlayer(doc.players[0]) || !game.validClock(doc.clock) ||
       !Array.isArray(doc.chat) || doc.chat.length>60) fail('invalidRoom');
    // Firebase resolves the timestamp when the write commits. All screens derive the
    // same start/deadline even when the two phone clocks or their latencies differ.
    if(doc.anchor==='created') doc.created=record.time;
    if(doc.anchor==='started') doc.game=game.createMatch(record.time,doc.clock);
    if(doc.anchor==='turn' && doc.game)
      doc.game.deadline=Math.min(doc.game.matchEnd,record.time+doc.clock.turnSeconds*1000);
    if(doc.players.length>1 && (!validPlayer(doc.players[1]) || !validState(doc.game))) fail('invalidRoom');
    if(!Number.isFinite(doc.created)) fail('invalidRoom');
    delete doc.anchor;
    return doc;
  }
  function mapError(status) {
    if(status===401 || status===403) return 'permissionDenied';
    if(status===429) return 'slowDown';
    return 'serverError';
  }
  async function request(fetcher,url,method='GET',data,tag='',keepalive=false) {
    const headers={};
    if(method==='GET'||method==='PUT') headers['X-Firebase-ETag']='true';
    if(tag) headers['If-Match']=tag;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),16000);
    const sent=Date.now();
    try {
      let response;
      try {
        response=await fetcher(url,{method,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
          headers,signal:controller.signal,keepalive,
          body:data===undefined?undefined:JSON.stringify(data)});
      } catch { fail('serverError'); }
      if(response.status===412) return {conflict:true};
      if(!response.ok) fail(mapError(response.status));
      const body=await response.json().catch(()=>fail('serverError'));
      return {body,tag:response.headers.get('ETag'),sent,received:Date.now()};
    } finally {clearTimeout(timer);}
  }
  function make(options={}) {
    const url=options.url || globalThis.DAMANE_DATABASE;
    const fetcher=options.fetcher || ((...args)=>fetch(...args));
    const EventStream=options.EventSource || globalThis.EventSource;
    const base=url+'/rooms/';
    const session=options.token || hex(nacl.randomBytes(32));
    if(!secretPattern.test(session)) fail('seatError');
    const pair=nacl.box.keyPair.fromSecretKey(bytes(session)), pub=hex(pair.publicKey);
    let code='', key, path, player, role=0, doc=null, etag=null, offset=Number(options.offset)||0;
    let audience={}, heart=0, lastAudience=0, observer=null, streaming=false, closed=false;
    let streamRetry=0, retryIn=4000, delay=Infinity, privateKey=null, chatPeer='';
    let sequence=Promise.resolve(),pending=false;
    const time=()=>Date.now()+offset;
    const tableUrl=()=>path+'/table.json';
    const presenceUrl=()=>path+'/audience/'+pub+'.json';
    function choose(value) {
      if(!roomCode.test(value)) fail('roomMissing');
      code=value;
      key=hash('Yarya Damane/6/table/'+code).subarray(0,32);
      path=base+'YD6_'+hex(hash('Yarya Damane/6/address/'+code).subarray(0,16));
    }
    function calibrate(res) {
      const rtt=res.received-res.sent;
      if(!Number.isFinite(res.body?.time) || rtt>delay+120) return;
      delay=rtt;
      const estimate=res.body.time-(res.received+res.sent)/2;
      // Avoid shifting a reasonably accurate device clock by a slow asymmetric connection.
      offset=Math.abs(estimate)<Math.max(120,rtt/2)?0:Math.round(estimate);
    }
    function install(record,tag=null) {
      const next=hydrate(record,key);
      if(doc && next.rev<doc.rev) return;
      if(doc && next.rev===doc.rev && !tag) return;
      if(doc && next.players[0].key!==doc.players[0].key) fail('seatError');
      if(doc?.players[1] && next.players[1]?.key!==doc.players[1].key) fail('seatError');
      doc=next;etag=tag;
    }
    function checkAlive() {
      if(closed) fail('seatError');
      if(!doc || time()>(doc.game?.matchEnd || doc.created)+day) fail('roomMissing');
    }
    function authorize() {
      checkAlive();
      if(!role) fail('watchOnly');
      if(doc.players[role-1]?.key!==pub) fail('seatError');
    }
    function queue(task) {
      const work=sequence.then(task,task);
      sequence=work.catch(()=>{});
      return work;
    }
    async function read() {
      const res=await request(fetcher,tableUrl());
      if(!res.body) fail('roomMissing');
      install(res.body,res.tag);
      checkAlive();
    }
    async function put(next,tag) {
      if(!tag) fail('serverError'); // Never replace a state without an exact match.
      const out=await request(fetcher,tableUrl(),'PUT',{time:stamp,payload:seal(next,key)},tag);
      if(out.conflict) return false;
      calibrate(out);
      install(out.body,out.tag);
      return true;
    }
    async function reserve(saved,onCode) {
      for(let i=0;i<5;i++) {
        if(i===0 && roomCode.test(saved)) choose(saved);
        else {
          // POST null allocates a Firebase push key without leaving an allocation record.
          const result=await request(fetcher,base+'yd6Allocation.json','POST',null);
          if(typeof result.body?.name!=='string'||result.body.name.length<12) fail('serverError');
          choose(serverCode(result.body.name));
          onCode?.(code);
        }
        const next={v:6,rev:1,players:[player],clock:options.clock,game:null,anchor:'created',
          chat:[],replies:[null,null],offer:null,social:0};
        if(await put(next,'null_etag')) return;
        // Recover a successful create whose HTTP response was lost. Never take an existing code.
        const savedRoom=await request(fetcher,tableUrl());
        const actual=open(savedRoom.body?.payload,key);
        if(actual?.players?.[0]?.key===pub) {install(savedRoom.body,savedRoom.tag);return;}
      }
      fail('slowDown');
    }
    async function edit(change) {
      for(let i=0;i<8;i++) {
        if(!doc || !etag) await read();
        checkAlive();
        const expected=etag, next=copy(doc);
        if(next.game) game.expire(next.game,time());
        const outcome=change(next,time());
        if(outcome===false) return;
        if(outcome==='cancel') {
          const res=await request(fetcher,tableUrl(),'DELETE',undefined,expected);
          if(!res.conflict) return {closed:true};
        } else {
          next.rev++;
          if(await put(next,expected)) return;
        }
        etag=null;
        if(i) await new Promise(resolve=>setTimeout(resolve,40*i));
      }
      fail('positionChanged');
    }
    function chatKey() {
      const peer=doc.players[2-role]?.key;
      if(!role || !peer) fail('watchOnly');
      if(peer!==chatPeer) {
        privateKey=nacl.box.before(bytes(peer),pair.secretKey);
        chatPeer=peer;
      }
      return privateKey;
    }
    function roster() {
      const names=[];
      for(const entry of Object.values(audience)) {
        if(!Number.isFinite(entry?.time) || time()-entry.time>grace) continue;
        const label=open(entry.label,key);
        if(typeof label==='string' && label.length<=64) names.push(label);
      }
      return names;
    }
    function snapshot() {
      checkAlive();
      const live=doc.game?copy(doc.game):null;
      const instant=time();
      if(live) game.expire(live,instant);
      const names=doc.players.map(p=>p.name);
      const view={code,side:role,role:role?'player':'spectator',revision:doc.rev,
        selfName:player.name,names,photos:doc.players.map(p=>photoOf(p.photo)),clock:doc.clock,
        game:live,audience:roster(),now:instant,socialRevision:doc.social};
      if(!role || !live) return view;
      view.messages=doc.chat.map(item=>open(item,chatKey())).filter(m=>m && typeof m.text==='string' &&
        [1,2].includes(m.side) && typeof m.id==='string' && Number.isFinite(m.at));
      const reply=doc.replies[role-1];
      view.offer=live.result?null:doc.offer;
      view.drawReply=!live.result && reply && instant-reply.at<15000 ? reply : null;
      return view;
    }
    async function presence() {
      if(role || closed || !doc?.game) return;
      const r=await request(fetcher,presenceUrl(),'PUT',{time:stamp,label:seal(player.name,key)});
      if(closed) {void removePresence();return;}
      calibrate(r);audience[pub]=r.body;
    }
    async function removePresence() {
      if(role || !path || !doc?.game) return;
      try {await request(fetcher,presenceUrl(),'DELETE',undefined,'',true);} catch { /* Presence also times out. */ }
    }
    async function readAudience() {
      const res=await request(fetcher,path+'/audience.json');
      audience=res.body || {};lastAudience=Date.now();
    }
    async function enter(kind) {
      if(!['create','join','resume'].includes(kind)) fail('invalidRoom');
      player={name:nameOf(options.name),photo:photoOf(options.photo),key:pub};
      if(kind==='create') {
        if(!game.validClock(options.clock)) fail('invalidClock');
        await reserve(options.pending,options.onCode);
      } else {
        choose(options.code);
        await read();
      }
      role=doc.players.findIndex(p=>p.key===pub)+1;
      if(!role && doc.players.length===1 && kind!=='resume') {
        await edit(next=>{
          if(next.players[1]) return false;
          if(next.players[0].name.toLowerCase()===player.name.toLowerCase()) fail('nameInUse');
          next.players.push(player);
          next.anchor='started';
        });
        role=doc.players.findIndex(p=>p.key===pub)+1;
      }
      if(role) player=doc.players[role-1];
      else {
        if(!doc.game || (kind==='resume' && options.wasPlayer)) fail('seatError');
        await presence();
        heart=setInterval(()=>{if(!closed)void presence().catch(()=>{});},14000);
      }
      return snapshot();
    }
    function social(next,action,fields,now) {
      const {id,accept}=fields;
      if(!next.game || typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) fail('positionChanged');
      if(action==='chat') {
        const text=typeof fields.text==='string'?fields.text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim():'';
        if(!text || [...text].length>280) fail('invalidChat');
        const mine=next.chat.map(item=>open(item,chatKey())).filter(msg=>msg?.side===role);
        if(mine.some(m=>m.id===id)) return false;
        if(mine.filter(m=>now-m.at<10000).length>=12) fail('slowDown');
        next.chat.push(seal({id,side:role,text,at:now},chatKey()));
        if(next.chat.length>60) next.chat.shift();
      } else if(action==='offerDraw') {
        if(next.game.result) fail('positionChanged');
        if(next.replies[role-1]?.id===id) return false;
        if(next.offer) {
          if(next.offer.from===role && next.offer.id===id) return false;
          fail('drawPending');
        }
        next.offer={id,from:role};
      } else {
        const previous=next.replies[2-role];
        if(previous?.id===id && previous.accept===accept) return false;
        if(typeof accept!=='boolean' || next.game.result || !next.offer || next.offer.id!==id ||
            next.offer.from===role) fail('positionChanged');
        if(accept && !game.agreeDraw(next.game,now)) fail('positionChanged');
        next.replies[next.offer.from-1]={id,by:role,accept,at:now};
        next.offer=null;
      }
      next.social++;
    }
    function action(type,fields={}) {
      return queue(async()=>{
        authorize();
        pending=true;
        try {
          // An action can reach a resumed tab before the corresponding stream event.
          // Read the latest version once before checking its turn or invitation.
          if((!doc.game && type!=='cancel') || fields.revision>doc.game?.revision ||
             (type==='replyDraw' && fields.id!==doc.offer?.id)) etag=null;
          const outcome=await edit((next,now)=>{
            authorize();
            if(type==='cancel') {
              if(role!==1 || next.game) fail('positionChanged');
              return 'cancel';
            }
            if(['chat','offerDraw','replyDraw'].includes(type)) return social(next,type,fields,now);
            if(!next.game || fields.revision!==next.game.revision) fail('positionChanged');
            if(type==='resign') {
              if(!game.resign(next.game,role,now)) fail('positionChanged');
            } else if(type==='move') {
              if(!game.play(next.game,role,fields.from,fields.to,now)) fail('positionChanged');
              if(!next.game.chain && !next.game.result) next.anchor='turn';
            } else fail('positionChanged');
          });
          return outcome || snapshot();
        } finally {pending=false;}
      });
    }
    function subscribe(onSnapshot,onRetry) {
      if(!EventStream || closed || observer) return;
      function connect() {
        if(closed) return;
        let source;
        try {source=observer=new EventStream(path+'.json');} catch {return;}
        const reconnect=()=>{
          if(source!==observer || closed) return;
          observer=null;source.close();streaming=false;
          onRetry();
          streamRetry=setTimeout(connect,retryIn);
          retryIn=Math.min(60000,retryIn*2);
        };
        source.onerror=reconnect;
        for(const e of ['cancel','auth_revoked','patch']) source.addEventListener(e,reconnect);
        source.addEventListener('put',event=>{
          if(closed || source!==observer) return;
          try {
            const delta=JSON.parse(event.data);
            if(delta.path==='/') {
              install(delta.data?.table);
              audience=delta.data?.audience || {};
            } else if(delta.path==='/table') install(delta.data);
            else if(delta.path==='/audience') audience=delta.data || {};
            else if(/^\/audience\/[a-f0-9]{64}$/.test(delta.path)) {
              const k=delta.path.slice(10);
              if(delta.data===null) delete audience[k];else audience[k]=delta.data;
            } else {onRetry();return;}
            streaming=true;retryIn=4000;
            onSnapshot(snapshot());
          } catch {reconnect();}
        });
      }
      connect();
    }
    async function refresh({background=false}={}) {
      if(closed) fail('seatError');
      const peers=!background || (doc?.game && Date.now()-lastAudience>5500) ? readAudience().catch(()=>{}) : Promise.resolve();
      await read();
      await peers;
      return snapshot();
    }
    function close() {
      if(closed) return;
      closed=true;clearInterval(heart);clearTimeout(streamRetry);
      observer?.close();observer=null;streaming=false;
      void removePresence();
    }
    return {enter,action,subscribe,refresh,snapshot,close,time,removePresence,presence,
      get offset(){return offset;},get live(){return streaming;},get pending(){return pending;}};
  }
  return {make,roomCode,serverCode};
});
