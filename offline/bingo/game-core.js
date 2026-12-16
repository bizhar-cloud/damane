/* Game rules shared by the web client and the optional room server. */
(function (root) {
  'use strict';
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const emojis = ['😂', '🎉', '😡', '💔'];
  const fail = code => { throw new Error(code); };
  const plain = value => String(value ?? '').trim();
  const latin = value => plain(value).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776));
  const integer = value => /^\d+$/.test(latin(value)) ? Number(latin(value)) : NaN;
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,70}$/.test(id) && !['__proto__','prototype','constructor','toString','valueOf'].includes(id);
  const between = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const list = value => value && typeof value === 'object' ? Object.values(value) : [];
  const unique = value => [...new Set(value)];
  const playerList = r => Object.values(r.players || {});
  const alphabet = '0123456789abcdef';
  function id() {
    const bytes = new Uint8Array(16);
    root.crypto.getRandomValues(bytes);
    return 'p_' + Array.from(bytes, b => alphabet[b >> 4] + alphabet[b & 15]).join('');
  }
  function randomIndex(length) {
    const limit = Math.floor(4294967296 / length) * length;
    const sample = new Uint32Array(1);
    do { root.crypto.getRandomValues(sample); } while (sample[0] >= limit);
    return sample[0] % length;
  }
  const makeCode = () => Array.from({length:4}, () => letters[randomIndex(letters.length)]).join('');
  function member(pid) { return {id:pid, name:'', numbers:[], isReady:false, away:false}; }
  function fresh(hostId = '') {
    return {hostId, roomId:id(), status: 'waiting', maxNumbers:99, requiredNumbers:3, round:1, revision:1, updatedAt:Date.now(),
      players:hostId ? {[hostId]:member(hostId)} : {}, drawnNumbers:[], chat:[], reactions:[]};
  }
  function normalize(raw) {
    const maximum = integer(raw.maxNumbers);
    const maxNumbers = between(maximum,10,500) ? maximum : 99;
    const required = integer(raw.requiredNumbers);
    const players = Object.create(null);
    for (const [k,p] of Object.entries(raw.players || {})) {
      if (!p || !validId(k)) continue;
      const numbers = unique(list(p.numbers).map(integer).filter(n => between(n,1,maxNumbers)));
      players[k] = {id:k, name:plain(p.name).slice(0,48), numbers, isReady: Boolean(p.isReady), away:Boolean(p.away)};
    }
    return {hostId:String(raw.hostId || ''),roomId:String(raw.roomId || ''),status:['waiting','playing','finished'].includes(raw.status) ? raw.status : 'waiting',
      maxNumbers,requiredNumbers:between(required,1,5)?required:3,round:integer(raw.round)||1,revision:integer(raw.revision)||0,updatedAt:Number(raw.updatedAt)||0,
      players,drawnNumbers:unique(list(raw.drawnNumbers).map(integer).filter(n=>between(n,1,maxNumbers))),
      chat:list(raw.chat).filter(Boolean).slice(-80),reactions:list(raw.reactions).filter(Boolean).slice(-12)};
  }
  function ticket(name, values, r, playerId, count) {
    name = plain(name);
    if (!name || name.length > 48) fail('NAME');
    if (!Array.isArray(values)) fail('TICKET');
    const numbers = values.map(integer);
    if (!numbers.length || numbers.length > r.maxNumbers || numbers.some(n => !between(n,1,r.maxNumbers))) fail('TICKET');
    if (count && numbers.length !== count) fail('COUNT');
    if (new Set(numbers).size !== numbers.length) fail('DUPLICATE');
    const used = new Set(playerList(r).filter(p => p.id !== playerId).flatMap(p => p.numbers));
    const dup = numbers.find(n => used.has(n));
    if (dup !== undefined) fail('TAKEN|' + dup);
    return {id:playerId,name,numbers,isReady:true,away:false};
  }
  function score(r) {
    const turns = new Map(r.drawnNumbers.map((n,i)=>[n,i+1]));
    const ranks = playerList(r).filter(p=>p.numbers.length).map(p=>{
      const hits = p.numbers.map(n=>turns.get(n) || Infinity);
      return {id:p.id, turn:Math.max(...hits)};
    }).sort((a,b)=>a.turn-b.turn);
    const cutoff = ranks.length>=2 ? ranks[ranks.length-2].turn : Infinity;
    const finished = Number.isFinite(cutoff);
    const safe = ranks.filter(p=>Number.isFinite(p.turn) && p.turn<=cutoff).map(p=>p.id);
    const loser = finished ? ranks.find(p=>p.turn>cutoff)?.id || null : null;
    return {safe,loser,finished};
  }
  function draw(r) {
    if (playerList(r).filter(p=>p.numbers.length).length<2) fail('TWO');
    if (r.status === 'finished' || score(r).finished) fail('FINISHED');
    const seen = new Set(r.drawnNumbers), pool = [];
    for (let n=1; n<=r.maxNumbers; n++) if (!seen.has(n)) pool.push(n);
    if (!pool.length) fail('FINISHED');
    r.drawnNumbers.push(pool[randomIndex(pool.length)]);
    r.status = score(r).finished ? 'finished' : 'playing';
  }
  function restart(r, online) {
    r.drawnNumbers=[]; r.chat=[]; r.reactions=[]; r.status='waiting'; r.round++;
    for (const p of playerList(r)) {
      if (online && p.away) delete r.players[p.id];
      else if (online) { p.isReady=false; p.numbers=[]; }
    }
  }
  function command(raw, actor, action) {
    const r=normalize(raw);
    if (!validId(actor) || !action || typeof action!=='object') fail('ROOM');
    if (action.roomId && r.roomId && action.roomId!==r.roomId) fail('GONE');
    if (action.round && action.round!==r.round) fail('STALE');
    const p=r.players[actor], host=actor===r.hostId;
    if (action.type==='join') {
      if (!p && r.status!=='waiting') fail('STARTED');
      if (!p && playerList(r).length>=Math.min(100,r.maxNumbers)) fail('FULL');
      if (p) p.away=false; else r.players[actor]=member(actor);
    } else {
      if (!p) fail('KICKED');
      if (['settings','start','draw','reset','kick'].includes(action.type) && !host) fail('HOST');
      switch(action.type) {
        case 'ready':
          if (r.status!=='waiting') fail('STARTED');
          r.players[actor]=ticket(action.name,action.numbers,r,actor,r.requiredNumbers);
          break;
        case 'unready':
          if (r.status!=='waiting') fail('STARTED');
          p.isReady=false; p.numbers=[]; break;
        case 'settings': {
          if (r.status!=='waiting') fail('STARTED');
          const max=integer(action.max), count=integer(action.count);
          if (!between(max,10,500) || !between(count,1,5)) fail('RANGE');
          if (max!==r.maxNumbers || count!==r.requiredNumbers) {
            r.maxNumbers=max; r.requiredNumbers=count;
            for(const player of playerList(r)) { player.isReady=false; player.numbers=[]; }
          }
          break;
        }
        case 'kick':
          if (r.status!=='waiting' || action.target===r.hostId || !validId(action.target)) fail('STARTED');
          delete r.players[action.target]; break;
        case 'start':
          if (r.status!=='waiting') fail('STARTED');
          if (playerList(r).length<2 || !playerList(r).every(x=>x.isReady && x.numbers.length===r.requiredNumbers)) fail('READY');
          r.status='playing'; break;
        case 'draw':
          if (r.status!=='playing') fail('FINISHED');
          if (action.expected!==r.drawnNumbers.length) fail('STALE');
          draw(r); break;
        case 'reset': restart(r,true); break;
        case 'leave':
          if (host) return null;
          if (r.status==='waiting') delete r.players[actor]; else p.away=true;
          break;
        case 'chat':
        case 'react': {
          const voice=action.type==='react', value=plain(action.value);
          if (!value || value.length>500 || (voice && !emojis.includes(value)) || !validId(action.id)) fail('MESSAGE');
          const feed=voice?r.reactions:r.chat;
          if (!feed.some(m=>m.id===action.id)) feed.push({id:action.id,senderId:actor,sender:p.name||'یاریزان',text:value,emoji:voice?value:'',time:Date.now()});
          if (voice) r.reactions=feed.slice(-12); else r.chat=feed.slice(-80);
          break;
        }
        default: fail('ACTION');
      }
    }
    r.revision++; r.updatedAt=Date.now();
    return r;
  }
  const api={letters,emojis,integer,between,validId,id,makeCode,member,fresh,normalize,playerList,ticket,score,draw,restart,command};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.Bingo=api;
})(globalThis);
