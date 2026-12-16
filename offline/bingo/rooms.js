/* Two transports for the same rules: static Firebase hosting or the bundled server. */
(() => {
  'use strict';
  const cfg=window.BingoConfig, G=window.Bingo;
  const server=cfg.provider==='server';
  const validity=24*60*60*1000;
  const endpoint=code=>cfg.databaseURL.replace(/\/$/,'')+'/rooms/'+code+'.json';
  const api=(code='',suffix='')=> new URL('api/rooms'+(code?'/'+code:'')+suffix,document.baseURI).href;
  const auth=s=>({Authorization:'Bearer '+s.token});
  const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
  async function request(url,options={}) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),9000);
    try {
      const r=await fetch(url,{cache:'no-store',...options,signal:controller.signal});
      if(r.status===412)return {conflict:true};
      if(!r.ok) {
        let detail;
        try{detail=(await r.json()).error;}catch{}
        throw Error(typeof detail==='string' && /^[A-Z_|0-9]+$/.test(detail)?detail:([401,403].includes(r.status)?'PERMISSION':'NETWORK'));
      }
      return {v:await r.json(),tag:r.headers.get('etag')};
    } catch(e){ if(e.name==='AbortError' || e instanceof TypeError) throw Error('NETWORK'); throw e; }
    finally{clearTimeout(timer);}
  }
  const post=(url,data,headers={})=>request(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const expired=r=>r?.updatedAt && Date.now()-r.updatedAt>validity;
  async function conditional(code,job) {
    for(let attempt=0;attempt<7;attempt++){
      const {v,tag}=await request(endpoint(code),{headers:{'X-Firebase-ETag':'true'}});
      if(!tag)throw Error('ETAG');
      const result=job(v);
      const put=await request(endpoint(code),{method:'PUT',headers:{'if-match':tag,'Content-Type':'application/json'},body:JSON.stringify(result)});
      if(!put.conflict)return result;
      await sleep(30+Math.random()*100);
    }
    throw Error('BUSY');
  }
  function extract(payload) {
    const {room,...session}=payload;
    session.provider=cfg.provider;session.roomId=room.roomId;
    return {room:G.normalize(room),session};
  }
  function verify(raw,s) {
    if(!raw || expired(raw) || (s.roomId && raw.roomId && s.roomId!==raw.roomId))throw Error('GONE');
    return G.normalize(raw);
  }
  async function create() {
    if(server)return extract((await post(api(),{})).v);
    const actor=G.id();
    for(let i=0;i<7;i++) {
      const code=G.makeCode();
      try {
        const room=await conditional(code,old=>{if(old && !expired(old))throw Error('COLLISION');return G.fresh(actor);});
        return extract({roomCode:code,playerId:actor,room});
      } catch(e){if(e.message!=='COLLISION')throw e;}
    }
    throw Error('BUSY');
  }
  async function join(code) {
    if(!/^[A-HJ-NP-Z2-9]{4}$/.test(code))throw Error('CODE');
    if(server)return extract((await post(api(code,'/join'),{})).v);
    const actor=G.id();
    const room=await conditional(code,raw=>G.command(verify(raw,{}),actor,{type:'join'}));
    return extract({roomCode:code,playerId:actor,room});
  }
  async function read(s) {
    const {v}=await request(server?api(s.roomCode):endpoint(s.roomCode),server?{headers:auth(s)}:{});
    const r=verify(v,s);
    if(!r.players[s.playerId])throw Error('KICKED');
    return r;
  }
  async function resume(s) {
    if((s.provider||'firebase')!==cfg.provider)throw Error('PROVIDER');
    if(!server && !s.roomId) {
      const room=await conditional(s.roomCode,raw=>{
        const r=verify(raw,s);
        if(!r.players[s.playerId] && r.hostId!==s.playerId && r.status!=='waiting')throw Error('KICKED');
        return G.command(r,s.playerId,{type:'join'});
      });
      return extract({...s,room});
    }
    return {session:s,room:await read(s)};
  }
  async function act(s,action) {
    const result=server?(await post(api(s.roomCode,'/actions'),action,auth(s))).v:
      await conditional(s.roomCode,raw=>G.command(verify(raw,s),s.playerId,action));
    return result?G.normalize(result):null;
  }
  /* Reconnectable SSE; catch up with a fresh snapshot after any interruption. */
  function watch(s,onRoom,onNetwork,onEnd) {
    let closed=false, es=null, stream=null, retry=null, misses=0;
    const terminal=e=>['GONE','KICKED','PERMISSION'].includes(e.message);
    const deliver=raw=>{
      if(closed)return;
      try {
        const r=verify(raw,s);
        if(!r.players[s.playerId])throw Error('KICKED');
        misses=0;onNetwork(true);onRoom(r);
      }catch(e){onEnd(e);}
    };
    async function recover(){
      if(closed)return;
      onNetwork(false);
      try { const r=await read(s);if(closed)return;deliver(r); }
      catch(e){if(closed)return;if(terminal(e)){onEnd(e);return;}misses++;}
      if(!closed)retry=setTimeout(connect,Math.min(12000,1200*Math.pow(2,Math.min(misses,4))));
    }
    async function connect(){
      if(closed)return;
      if(!server && window.EventSource) {
        es=new EventSource(endpoint(s.roomCode));
        es.addEventListener('put',e=>{try{const v=JSON.parse(e.data);if(v.path==='/')deliver(v.data);else refresh();}catch{refresh();}});
        es.addEventListener('patch',refresh);
        es.addEventListener('cancel',()=>onEnd(Error('PERMISSION')));
        es.onerror=()=>{es?.close();es=null;recover();};
        return;
      }
      if(!server) {await refresh();if(!closed)retry=setTimeout(connect,2000);return;}
      try {
        stream=new AbortController();
        const r=await fetch(api(s.roomCode,'/events'),{headers:auth(s),signal:stream.signal,cache:'no-store'});
        if(!r.ok || !r.body)throw Error('NETWORK');
        const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='';
        while(!closed) {
          const piece=await reader.read();if(piece.done)break;
          buffer+=decoder.decode(piece.value,{stream:true});
          let end;
          while((end=buffer.indexOf('\n\n'))!==-1) {
            const block=buffer.slice(0,end);buffer=buffer.slice(end+2);
            if(block.startsWith('data: ')) deliver(JSON.parse(block.slice(6)));
          }
        }
      } catch{} 
      if(!closed)recover();
    }
    async function refresh(){
      if(closed)return;
      try{deliver(await read(s));}catch(e){if(!closed){if(terminal(e))onEnd(e);else onNetwork(false);}}
    }
    connect();window.addEventListener('online',refresh);
    const visible=()=>{if(!document.hidden)refresh();};document.addEventListener('visibilitychange',visible);
    return ()=>{closed=true;clearTimeout(retry);es?.close();stream?.abort();window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',visible);};
  }
  window.BingoRooms={create,join,resume,read,act,watch};
})();
