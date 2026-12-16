(() => {
  'use strict';
  const G=Bingo, rooms=BingoRooms, voice=BingoVoice, $=id=>document.getElementById(id);
  const pages=['home','lobby','waiting','game'];
  const themes={classic:'کلاسیک',dark:'تاری',blue:'شین',green:'کەسک',purple:'مۆر',orange:'پرتەقاڵی',pink:'پەمبەیی',coffee:'قاوەیی',neon:'نیۆن',ocean:'ئۆقیانووس'};
  const languages={en:'English',ar:'العربية',fa:'فارسی',tr:'Türkçe',ku:'Kurdî'};
  const errText={NAME:'ناڤەکێ ژ ١ تا ٤٨ پیتان بنڤیسە.',TICKET:'ژمارەیەکا دروست د ناڤبەرا 1 و ژمارا کۆتایی دا بنڤیسە.',COUNT:'هەمی خانەیێن ژمارەیان تژی بکە.',DUPLICATE:'هەر ژمارەیەکێ بتنێ جارەکێ بنڤیسە.',TAKEN:'ئەڤ ژمارە پێشتر هاتیە هەلبژارتن',RANGE:'ژمارا کۆتایی د ناڤبەرا 10 و 500 دا هەلبژێرە.',TWO:'بۆ دەستپێکرنێ دوو یاریزانان زێدە بکە.',READY:'پێدڤییە ب کێمی دوو یاریزان هەبن و هەمی ئامادە بن.',FINISHED:'ئەڤ دەورە ب دوماهی هات.',STARTED:'یاری دەست پێ کرییە.',HOST:'بتنێ خودانێ ژوورێ دشێت ڤی کاری بکەت.',KICKED:'تو ئێدی د ڤێ ژوورێ دا نینە.',GONE:'ئەڤ ژوورە هاتیە گرتن یان کۆد نە دروستە.',CODE:'کۆدێ چوار پیت و ژمارەیان بنڤیسە.',NETWORK:'گرێدان پچڕی. ئینتەرنێت یان سێرڤەری بپشکنە و دووبارە تاقی بکە.',PERMISSION:'Firebase دەستویریا ڤێ ژوورێ نادەت. خودانێ پڕۆژەیێ دکاریت ڕێکخستنێن Firebase بپشکنیت یان سێرڤەرێ ناڤ ZIP بکاربینیت.',ETAG:'خزمەتگوزاریا ژووران نەشیا گوهۆڕینێ پاشەکەفت بکەت.',BUSY:'ژوور هاتە گوهۆڕین. دووبارە تاقی بکە.',STALE:'ژوور هاتیە نویکرن. دووبارە تاقی بکە.',FULL:'ژوور پڕە.',PROVIDER:'بۆ ڤەگەڕیانێ، هەمان سێرڤەرێ ژوورا بەرێ ڤەکە.',MESSAGE:'نامەکێ ژ ١ تا ٥٠٠ پیتان بنڤیسە.',VOICE:'گرێدانا دەنگی سەرنەکەفت. ئینتەرنێت و ڕێکخستنێن Agora بپشکنە.',MIC:'مایک نەهاتە ڤەکرن. دەستویریا مایکی ل وێبگەڕێ بدە.',HTTPS:'بۆ مایکرۆفۆنێ یاریێ ب HTTPS ڤەکە.',SPEED:'دەمەکێ ژ 1 تا 30 چرکەیان بنڤیسە.',FILE:'بۆ لینکا ژوورێ، یاریێ ژ ناڤنیشانەکێ HTTP یان HTTPS ڤەکە.',STORE:'پاشەکەفتکرن ل ڤی ئامێری بەردەست نینە.',ACTION:'ئەڤ کارە نەهاتە جێبەجێکرن.'};
  const memory=new Map();
  let storageWarned=false;
  function get(key,scope='local'){
    try{return (scope==='session'?sessionStorage:localStorage).getItem(key)??memory.get(scope+key)??null;}catch{return memory.get(scope+key)??null;}
  }
  function put(key,value,scope='local'){
    if(value===null)memory.delete(scope+key);else memory.set(scope+key,value);
    try{const st=scope==='session'?sessionStorage:localStorage;if(value===null)st.removeItem(key);else st.setItem(key,value);}
    catch{if(!storageWarned){storageWarned=true;setTimeout(()=>notice(errText.STORE),0);}}
  }
  function json(key,fallback,scope='local'){try{return JSON.parse(get(key,scope))??fallback;}catch{return fallback;}}
  const prefs=json('bizharBingoPrefs',{}), config={
    theme:prefs.theme||get('bingoCustomTheme')||'classic',lang:prefs.lang||get('bingoCustomLang')||'en',
    sound:[0,1,2].includes(prefs.sound)?prefs.sound:2,speed:G.between(prefs.speed,1,30)?prefs.speed:3,
    alerts:{draw:true,win:true,lose:true,...prefs.alerts}};
  if(!Object.hasOwn(themes,config.theme))config.theme='classic';
  if(!Object.hasOwn(languages,config.lang))config.lang='en';
  const savePrefs=()=>put('bizharBingoPrefs',JSON.stringify(config));
  document.body.dataset.theme=config.theme;
  let state=null, mode='', screen='home', session=null, saved=null, unwatch=null;
  if(saved && (!G.validId(saved.playerId)||!/^[A-HJ-NP-Z2-9]{4}$/.test(saved.roomCode)))saved=null;
  let currentTab='board', dialogKind='', editId=null, promptAction=null, auto=false, timer=0, drawing=false, net=true, working=false, connectionEpoch=0, unread=0;
  let animating=false, pendingReveal=null;
  const displayState=()=>pendingReveal||state;
  function cancelSpin(){animating=false;pendingReveal=null;BingoDrum.cancel();}
  let boardSize=0, waitKey='', rosterStamp='', boardMark='', toastTimer=0, oldFocus=null, audio=null, chatStamp='';
  const el=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;};
  function icon(key){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','ico');svg.setAttribute('aria-hidden','true');const use=document.createElementNS(svg.namespaceURI,'use');use.setAttribute('href','#i-'+key);svg.append(use);return svg;}
  function button(action,label,glyph,cls='secondary',iconOnly=false){const b=el('button',cls);b.type='button';b.dataset.action=action;if(glyph)b.append(icon(glyph));if(iconOnly){b.setAttribute('aria-label',label);b.title=label;}else b.append(document.createTextNode(label));return b;}
  function btnText(b,label,key){b.replaceChildren(icon(key),document.createTextNode(label));}
  function errorMessage(e){const [code,detail]=String(e?.message||e).split('|');return (errText[code]||errText.ACTION)+(code==='TAKEN'?' ('+detail+')':'');}
  function notice(text){clearTimeout(toastTimer);const t=$('toast');t.textContent=text;t.hidden=!text;t.classList.toggle('visible',!!text);if(text)toastTimer=setTimeout(()=>{t.hidden=true;},3300);}
  function report(e){if(e?.message==='CANCELLED')return;const text=errorMessage(e);
    if(dialogKind) $('dialogError').textContent=text;
    else if(screen==='lobby')$('lobbyError').textContent=text;
    else if(screen==='waiting')$('roomError').textContent=text;
    else notice(text);
  }
  function loadLocal(){
    let raw=json('bizharBingoRound',null);
    if(!raw)raw={maxNumbers:get('bingoOfflineMaxNum')||99,players:json('bingoOfflinePlayers',{}),drawnNumbers:json('bingoOfflineDrawn',[])};
    const r=G.normalize(raw);r.status=G.score(r).finished?'finished':r.drawnNumbers.length?'playing':'waiting';
    return r;
  }
  function saveLocal(){put('bizharBingoRound',JSON.stringify(state));}
  function keepSession(s){saved=s;put('bingoOnlineSession',s?JSON.stringify(s):null,'session');updateResume();}
  function updateResume(){$('resumeBtn').hidden=!saved;$('resumeCode').textContent=saved?.roomCode||'';}
  const host=()=>mode==='offline'||(session && state?.hostId===session.playerId);
  const me=()=>state?.players[session?.playerId];
  const localEditable=()=>mode==='offline' && !state.drawnNumbers.length;
  function page(name){
    if(!pages.includes(name))return;
    const changed=name!==screen;screen=name;document.body.dataset.screen=name;
    for(const id of pages)$(id).hidden=id!==name;
    $('homeBtn').hidden=name==='home';$('modePill').hidden=name==='home';
    $('modePill').textContent=mode==='offline'?'یارییا ئۆفلاین':session?'ژوور '+session.roomCode:'یارییا ئۆنلاین';
    $('roomBar').hidden=!(session && ['waiting','game'].includes(name));
    if(changed){window.scrollTo(0,0);$(name).querySelector('h1')?.focus({preventScroll:true});}
  }
  function detach(){
    connectionEpoch++;cancelSpin();unwatch?.();unwatch=null;voice.leave();stopAuto();window.speechSynthesis?.cancel();
    if(dialogKind)closeDialog();session=null;state=null;boardSize=0;boardMark='';waitKey='';rosterStamp='';unread=0;chatStamp='';$('effects').replaceChildren();
    $('unread').hidden=true;setNet(true);
  }
  function home(){detach();mode='';page('home');updateResume();}
  function enterLocal(){detach();mode='offline';state=loadLocal();currentTab=G.playerList(state).length<2 && !state.drawnNumbers.length?'players':'board';page('game');renderGame();tryLandscape();}
  function lobby(){detach();mode='online';page('lobby');$('lobbyError').textContent='';tryLandscape();}
  function setNet(ok){net=ok;$('connection').textContent=ok?'گرێدایە':'گرێدان دێ نوێ بیتەڤە';$('connection').classList.toggle('dropped',!ok);if(!ok)stopAuto();}
  function roomEnded(e){if(!session)return;keepSession(null);home();notice(errorMessage(e));}
  function attach(data){
    detach();mode='online';session=data.session;keepSession(session);state=G.normalize(data.room);
    if(state.roomId && !session.roomId){session.roomId=state.roomId;keepSession(session);}
    currentTab='board';setNet(true);snapshot(state,true);const s=session;
    unwatch=rooms.watch(s,r=>{if(session===s)snapshot(r);},ok=>{if(session===s){const changed=net!==ok;setNet(ok);if(screen==='game')updateControls();else if(changed && screen==='waiting')renderWaiting();}},e=>{if(session===s)roomEnded(e);});
  }
  async function entry(which){
    if(working)return;
    if(which!=='resume' && saved && saved.provider===BingoConfig.provider){
      if(which==='join' && $('joinCode').value.trim().toUpperCase()===saved.roomCode)return entry('resume');
      return confirmBox('ژوورا بەرێ','بۆ چوونە ژوورەکا دی، تو دێ ژ ژوورا بەرێ دەرکەڤی. ئەگەر تو خودان بی، ژوورا بەرێ دێ هێتە گرتن.',async()=>{
        try{await rooms.act(saved,{type:'leave',roomId:saved.roomId});}catch(e){if(!['GONE','KICKED'].includes(e.message))throw e;}
        keepSession(null);await entry(which);
      });
    }
    working=true;const epoch=connectionEpoch;
    $('lobbyError').textContent='';for(const id of ['createBtn','joinBtn','resumeBtn'])$(id).disabled=true;
    try{
      const result=which==='create'?await rooms.create():which==='join'?await rooms.join($('joinCode').value.trim().toUpperCase()):await rooms.resume(saved);
      if(epoch!==connectionEpoch){keepSession(result.session);return;}
      attach(result);
    }catch(e){if(epoch===connectionEpoch){if(which==='resume' && ['KICKED','GONE'].includes(e.message))keepSession(null);report(e);}}
    finally{working=false;for(const id of ['createBtn','joinBtn','resumeBtn'])$(id).disabled=false;}
  }
  async function act(action){
    const s=session;if(!s)return;
    if(!net)throw Error('NETWORK');
    try{
      const room=await rooms.act(s,{...action,roomId:s.roomId,round:state.round});
      if(session===s && room)snapshot(room);
      return room;
    }catch(e){if(session===s && ['GONE','KICKED'].includes(e.message))roomEnded(e);throw e;}
  }
  function snapshot(next,initial=false){
    if(!initial && next.revision && state?.revision>next.revision)return;
    const prev=initial?null:state;state=next;
    const newRound=prev && prev.round!==state.round;
    if(newRound){cancelSpin();if(dialogKind)closeDialog();stopAuto();waitKey='';unread=0;currentTab='board';$('unread').hidden=true;$('roomError').textContent='';}
    const playing=state.status!=='waiting';
    if(playing){
      page('game');
      if(!initial && !newRound && prev && next.drawnNumbers.length>prev.drawnNumbers.length)onDraw(prev);
      else renderGame();
    }else{page('waiting');renderWaiting();}
    if(prev && !newRound && !initial){
      const last=next.reactions.at(-1),old=prev.reactions.at(-1);
      if(last && (last.id||last.time)!==(old?.id||old?.time) && Date.now()-last.time<6000)reaction(last.emoji);
      const oldChat=new Set(prev.chat.map(m=>m.id||m.time)), added=next.chat.filter(m=>!oldChat.has(m.id||m.time) && m.senderId!==session.playerId);
      if(dialogKind!=='chat' && added.length){unread+=added.length;$('unread').hidden=false;$('unread').textContent=unread;}
    }
    if(dialogKind==='chat')renderChat();
  }
  function fieldNumbers(parent,values,max,required=false){
    parent.replaceChildren();for(const v of values)addNumber(parent,v,max,required);
  }
  function addNumber(parent,value,max,required=false){
    const n=el('input');n.type='text';n.inputMode='numeric';n.dir='ltr';n.maxLength=3;n.autocomplete='off';n.required=required;n.placeholder='–';n.value=value??'';
    n.setAttribute('aria-label','ژمارە '+(parent.children.length+1)+' (1–'+max+')');parent.append(n);
  }
  const valuesOf=parent=>Array.from(parent.querySelectorAll('input'),x=>x.value.trim()).filter(Boolean);
  function renderWaiting(){
    const p=me();if(!p)return;
    $('roomCode').textContent=session.roomCode;
    const key=[session.roomCode,state.round,state.requiredNumbers,state.maxNumbers,p.isReady].join('/');
    if(key!==waitKey){
      $('roomName').value=p.name||$('roomName').dataset.draft||'';
      fieldNumbers($('roomNumbers'),Array.from({length:state.requiredNumbers},(_,i)=>p.numbers[i]||''),state.maxNumbers,true);
      $('roomNumbersLabel').textContent='ژمارەیێن تە (1–'+state.maxNumbers+')';
      $('hostMax').value=state.maxNumbers;$('hostCount').value=state.requiredNumbers;
      waitKey=key;
    }
    $('readyForm').hidden=p.isReady;$('readySummary').hidden=!p.isReady;$('readySummaryText').textContent=p.name+' · ئامادە\n'+p.numbers.join(' · ');
    $('hostTools').hidden=!host();const players=G.playerList(state);
    $('startBtn').disabled=!net || players.length<2 || !players.every(u=>u.isReady);
    const list=$('roomRoster');list.replaceChildren();
    for(const u of players){
      const li=el('li');li.append(icon(u.id===state.hostId?'crown':'users'),el('b','',u.name||'یاریزان'),el('small','',u.isReady?'ئامادە':'چاڤەڕێ'));
      if(host() && u.id!==session.playerId){const b=button('kick','دەرکرن','x','icon-btn',true);b.dataset.id=u.id;li.append(b);}list.append(li);
    }
  }
  function board(){
    const view=displayState();
    const grid=$('boardGrid'),n=view.maxNumbers,draws=view.drawnNumbers,key=n+':'+draws.join(',');
    if(boardSize!==n){const cells=document.createDocumentFragment();for(let i=1;i<=n;i++){const c=el('span','cell',i);cells.append(c);}grid.replaceChildren(cells);boardSize=n;}
    if(boardMark!==key){
      const seen=new Set(draws),last=draws.at(-1);
      for(let i=0;i<n;i++){const num=i+1,c=grid.children[i];c.className='cell'+(seen.has(num)?' drawn':'')+(last===num?' latest':'');c.setAttribute('aria-label',String(num)+(last===num?'، ژمارا دوماهیێ':seen.has(num)?'، دەرکەفتی':''));}
      boardMark=key;
    }
    $('boardRange').textContent='1 — '+n;
  }
  function tab(which){
    currentTab=which;const b=which==='board';
    $('boardView').hidden=!b;$('playersView').hidden=b;
    for(const [id,on] of [['tabBoard',b],['tabPlayers',!b]]){$(id).setAttribute('aria-pressed',String(on));$(id).classList.toggle('active',on);}
    if(b)board();else renderPlayers();
  }
  function renderPlayers(){
    const view=displayState();
    const wrap=$('playersList'),scores=G.score(view),players=G.playerList(view);
    $('addBtn').hidden=!localEditable();$('clearBtn').hidden=!localEditable()||!players.length;
    const stamp=JSON.stringify([players,view.drawnNumbers,mode,localEditable()]);
    if(rosterStamp===stamp)return;rosterStamp=stamp;wrap.replaceChildren();
    if(!players.length){const empty=el('p','empty');empty.append(icon('ticket'),document.createTextNode('بۆ دەستپێکرنێ، ناڤ و ژمارەیێن دوو یاریزانان زێدە بکە.'));wrap.append(empty);return;}
    const hits=new Set(view.drawnNumbers),latest=view.drawnNumbers.at(-1);
    for(const p of players){
      const card=el('div','player-card'+(scores.loser===p.id?' loser':'')), info=el('div','player-info');
      info.append(el('strong','',p.name||'یاریزان'));const label=scores.safe.includes(p.id)?'قورتال بوو':scores.loser===p.id?'دوماهی یاریزان':p.away?'دەرکەفتی':'';
      if(label)info.append(el('small','',label));
      const chips=el('div','chips');for(const n of p.numbers)chips.append(el('span','chip'+(hits.has(n)?' drawn':'')+(latest===n?' latest':''),n));info.append(chips);card.append(info);
      if(localEditable()){const actions=el('div','player-actions');for(const [action,title,key] of [['edit','دەستکاریکرن','edit'],['delete','ژێبرن','trash']]){const b=button(action,title+' '+p.name,key,'icon-btn',true);b.dataset.id=p.id;actions.append(b);}card.append(actions);}
      if(localEditable()){
        let start=null;
        card.addEventListener('touchstart',e=>{if(e.touches.length===1)start=[e.touches[0].clientX,e.touches[0].clientY];},{passive:true});
        card.addEventListener('touchend',e=>{
          if(!start||!localEditable())return;
          const dx=Math.abs(e.changedTouches[0].clientX-start[0]),dy=Math.abs(e.changedTouches[0].clientY-start[1]);start=null;
          if(dx>65 && dx>dy*1.6)card.querySelector('[data-action="delete"]')?.click();
        },{passive:true});
      }
      wrap.append(card);
    }
  }
  function renderGame(){
    const view=displayState();
    const drawn=view.drawnNumbers,n=drawn.length,last=drawn.at(-1),score=G.score(view);
    if(!animating){BingoDrum.set(last,view.maxNumbers,drawn);$('drawNumber').textContent=n?String(last):'–';}
    $('drawIndex').textContent='#'+String(n).padStart(2,'0');
    $('remaining').textContent=view.maxNumbers-n;$('progress').max=view.maxNumbers;$('progress').value=n;
    const hit=G.playerList(view).find(p=>p.numbers.includes(last));
    $('matchLine').textContent=score.finished?'ئەڤ دەورە ب دوماهی هات.':n?(hit?'ژمارە '+last+' یا '+hit.name+' دەرکەفت.':'ژمارە '+last+' دەرکەفت.'):(G.playerList(view).length<2?errText.TWO:'ئامادەی ڕاکێشانا ئێکەمین ژمارەیێ.');
    $('matchLine').hidden=!config.alerts.draw && !score.finished;
    $('tabPlayerCount').textContent=G.playerList(view).length;$('leaveGame').hidden=mode!=='online';
    tab(currentTab);updateControls();
  }
  function updateControls(){
    if(!state)return;
    const end=G.score(state).finished||state.status==='finished',eligible=G.playerList(state).length>=2&&!end;
    $('drawControls').hidden=!host();$('guestWait').hidden=host()||end;
    $('drawBtn').disabled=!eligible||drawing||animating||auto||(mode==='online'&&!net);
    $('autoBtn').disabled=!eligible||(mode==='online'&&!net);
    btnText($('autoBtn'),auto?'ڕاوەستان':'ئۆتۆماتیک',auto?'pause':'play');
    $('roundBtn').hidden=!host()||(!state.drawnNumbers.length && mode!=='online');
  }
  function stopAuto(){auto=false;clearTimeout(timer);if(screen==='game'&&state)updateControls();}
  function schedule(){clearTimeout(timer);if(auto)timer=setTimeout(async()=>{if(auto){await drawOne();schedule();}},config.speed*1000);}
  async function drawOne(){
    if(drawing||animating||screen!=='game'||!host())return;
    drawing=true;updateControls();const thisMode=mode;
    try{
      warmAudio();
      if(thisMode==='online')await act({type:'draw',expected:state.drawnNumbers.length});
      else{const old=G.normalize(state);G.draw(state);saveLocal();onDraw(old);}
    }catch(e){stopAuto();report(e);}
    finally{drawing=false;if(screen==='game' && state)updateControls();}
  }
  function onDraw(previous){
    const score=G.score(state),old=G.score(previous),last=state.drawnNumbers.at(-1),fresh=score.safe.filter(id=>!old.safe.includes(id));
    if(fresh.length||score.finished)stopAuto();
    animating=true;pendingReveal=previous;renderGame();BingoDrum.spin(last,state.maxNumbers,state.drawnNumbers.slice(0,-1),()=>{
      animating=false;pendingReveal=null;if(screen!=='game'||!state)return;renderGame();
      sound(fresh.length?'safe':'draw');speak(last);
      if(fresh.length && config.alerts.win){confetti();if(!score.finished||!config.alerts.lose)notice('پیرۆزە! '+fresh.map(id=>state.players[id].name).join('، ')+' قورتال بوو.');}
      if(score.finished && config.alerts.lose)resultDialog();
    });
  }
  function warmAudio(){
    if(!config.sound)return;
    try{const A=window.AudioContext||window.webkitAudioContext;if(A&&!audio)audio=new A();if(audio?.state==='suspended')audio.resume().catch(()=>{});}catch{}
  }
  function sound(type){
    if(!config.sound || !audio || audio.state!=='running')return;
    try{const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();o.type=type==='safe'?'triangle':'sine';o.frequency.setValueAtTime(type==='safe'?440:680,t);o.frequency.exponentialRampToValueAtTime(type==='safe'?880:420,t+.15);g.gain.setValueAtTime(.045,t);g.gain.exponentialRampToValueAtTime(.001,t+.2);o.connect(g);g.connect(audio.destination);o.start();o.stop(t+.21);o.onended=()=>{o.disconnect();g.disconnect();};}catch{}
  }
  function speak(n){
    if(config.sound!==2 || !window.speechSynthesis || !window.SpeechSynthesisUtterance)return;
    try{
      const syn=window.speechSynthesis,voices=syn.getVoices(),code=config.lang;
      const v=voices.find(x=>x.lang.toLowerCase().split(/[-_]/)[0]===code || (code==='ku' && /^(kmr|ckb)\b/i.test(x.lang)));
      if(code==='ku'&&!v)return;
      syn.cancel();const msg=new SpeechSynthesisUtterance(String(n));if(v)msg.voice=v;msg.lang=v?.lang||code;syn.speak(msg);
    }catch{}
  }
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  function confetti(){
    if(reduced())return;
    for(let i=0;i<32;i++){const e=el('i','confetti');e.style.left=Math.random()*100+'%';e.style.background=['#ffcb71','#78d8c3','#ec929d','#b49deb'][i%4];e.style.setProperty('--drift',(-65+Math.random()*130)+'px');e.style.animationDelay=Math.random()*.22+'s';$('effects').append(e);setTimeout(()=>e.remove(),2300);}
  }
  function reaction(symbol){if(!G.emojis.includes(symbol))return;if(reduced()){notice(symbol);return;}const e=el('span','reaction',symbol);e.style.left=(12+Math.random()*72)+'%';$('effects').append(e);setTimeout(()=>e.remove(),1900);}
  function showDialog(kind,title){
    if(!dialogKind)oldFocus=document.activeElement;
    document.body.dataset.theme=config.theme;
    dialogKind=kind;const d=$('dialog');d.dataset.kind=kind;$('dialogTitle').textContent=title;$('dialogError').textContent='';const body=$('dialogBody');body.replaceChildren();d.scrollTop=0;
    if(!d.open){if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');}
    return body;
  }
  function closeDialog(){
    const d=$('dialog');if(d.open && d.close)d.close();else d.removeAttribute('open');
    document.body.dataset.theme=config.theme;
    dialogKind='';promptAction=null;oldFocus?.isConnected&&oldFocus.focus({preventScroll:true});oldFocus=null;
  }
  function confirmBox(title,text,fn){
    const box=showDialog('confirm',title);box.append(el('p','',text));const row=el('div','dialog-actions');
    row.append(button('confirm','بەلێ','check','primary'),button('close','پاڤە',null));box.append(row);promptAction=fn;
  }
  function addDialog(id=null){
    if(!localEditable())return;
    editId=id;const player=id?state.players[id]:null,box=showDialog('player',id?'دەستکاریکرنا یاریزانی':'زێدەکرنا یاریزانی');
    const form=el('form');form.id='playerForm';const label=el('label','','ناڤێ یاریزانی');label.htmlFor='playerName';
    const input=el('input');input.id='playerName';input.maxLength=48;input.required=true;input.dir='auto';input.autocomplete='off';input.value=player?.name||'';
    const fs=el('fieldset');fs.append(el('legend','','ژمارەیێن یاریزانی (1–'+state.maxNumbers+')'));
    const nums=el('div','number-fields');nums.id='playerNumbers';fieldNumbers(nums,player?.numbers||['','',''],state.maxNumbers);fs.append(nums);
    const hint=el('p','form-help','ب کێمی ژمارەیەکێ هەلبژێرە. هەر ژمارە بۆ یاریزانەکێ بتنێیە.');
    const add=button('more','خانەیەکا دی','plus','small-btn');const row=el('div','dialog-actions');
    const save=button('','پاشەکەفتکرن','check','primary');save.removeAttribute('data-action');save.type='submit';row.append(save,button('close','پاڤە',null));
    form.append(label,input,fs,hint,add,row);box.append(form);input.focus({preventScroll:true});
  }
  function settings(){
    if(auto)stopAuto();
    const box=showDialog('settings','ڕێکخستن');
    const form=el('form');form.id='settingsForm';
    const swatches={classic:'#ffcb71',dark:'#dfdfe9',blue:'#98c9ff',green:'#93e5aa',purple:'#d6b2ff',orange:'#ffb17d',pink:'#ffacd7',coffee:'#e6bd94',neon:'#c3f784',ocean:'#86e6ed'};
    function choiceRow(id,title,choices,current,glyph){
      const panel=el('details','game-picker'),head=el('summary','picker-head');
      const value=el('b','picker-value',choices[current]);
      head.append(icon(glyph),el('span','',title),value,el('i','picker-chevron'));
      const options=el('fieldset','picker-options');
      options.append(el('legend','visually-hidden',title));
      for(const [key,text] of Object.entries(choices)){
        const item=el('label','game-choice'),radio=el('input');
        radio.type='radio';radio.name=id;radio.value=key;radio.checked=key===String(current);
        const mark=el('i',id==='sTheme'?'colour-dot':'choice-dot');
        if(id==='sTheme')mark.style.background=swatches[key];
        const name=el('span','',text);name.dir='auto';
        item.append(radio,mark,name,icon('check'));options.append(item);
        radio.addEventListener('change',()=>{
          value.textContent=text;
          if(id==='sTheme')document.body.dataset.theme=key;
        });
      }
      panel.append(head,options);form.append(panel);
      panel.addEventListener('toggle',()=>{
        if(panel.open)form.querySelectorAll('.game-picker').forEach(other=>{if(other!==panel)other.open=false;});
      });
    }
    function numRow(id,title,value,disabled=false){
      const row=el('div','row'),l=el('label','',title);l.htmlFor=id;const i=el('input');i.id=id;i.type='text';i.inputMode='numeric';i.dir='ltr';i.required=true;i.value=value;i.disabled=disabled;row.append(l,i);form.append(row);
    }
    choiceRow('sTheme','ڕەنگێ یاریێ',themes,config.theme,'settings');
    choiceRow('sSound','دەنگێ یاریێ',{'0':'بێدەنگ','1':'تنێ ئیفێکت','2':'دەنگ و خواندن'},config.sound,'sound');
    choiceRow('sLang','زمانێ خواندنا ژمارەیان',languages,config.lang,'globe');
    form.append(el('p','note','خواندن ب دەنگێن ل سەر ئامێرێ تە بەردەست کار دکەت.'));
    if(mode!=='online'||host())numRow('sSpeed','ناڤبەرا ڕاکێشانان (چرکە)',config.speed);
    if(mode==='offline'&&state){const locked=!!(G.playerList(state).length||state.drawnNumbers.length);numRow('sMax','ژمارا کۆتایی (10–500)',state.maxNumbers,locked);if(locked)form.append(el('p','note','ژمارا کۆتایی بەری زێدەکرنا یاریزانان بهێتە گوهۆڕین.'));}
    const alerts=el('details');alerts.append(el('summary','','ئاگەهدارکرن'));for(const [key,label] of Object.entries({draw:'نامەیا ڕاکێشانێ',win:'پیرۆزباهی',lose:'ئەنجامێ دەورەیێ'})){
      const row=el('div','row'),i=el('input'),l=el('label','',label);l.htmlFor=i.id='a'+key;i.type='checkbox';i.checked=config.alerts[key];row.append(l,i);alerts.append(row);}
    const row=el('div','dialog-actions'),save=button('','پاشەکەفتکرن','check','primary');save.removeAttribute('data-action');save.type='submit';row.append(save);form.append(alerts,row);box.append(form);
    if(session)box.append(button('leave','دەرکەفتن ژ ژوورێ','exit','text-btn danger'));
    box.append(button('about','دەربارەی گەشەپێدەر','help','text-btn'));
  }
  function help(){
    const box=showDialog('help','چەوا بینگۆ بلێزم؟'),ol=el('ol','steps');
    ['ئۆفلاین بۆ یاریێ ل سەر ئامێرەکێ هەلبژێرە. بۆ یاریێ ژ ئامێرێن جودا، ژوورەکا ئۆنلاین ڤەکە و کۆدی بدە هەڤالان.',
     'ب کێمی دوو یاریزان پێدڤی نە. هەر یاریزان ناڤ و ژمارەیێن خۆ هەلدبژێریت. هەر ژمارە بۆ یاریزانەکێ بتنێیە.',
     'ژمارەیان ب دەست یان ئۆتۆماتیک ڕاکێشە. دەمێ هەمی ژمارەیێن تە دەرکەڤن، تو قورتال دبی. دەمێ بتنێ یاریزانەک بمینیت، دەورە ب دوماهی دهێت.'].forEach(t=>ol.append(el('li','',t)));
    box.append(ol,button('install','دانان ل سەر شاشا سەرەکی','plus','small-btn'));
  }
  function about(){
    const box=showDialog('about','دەربارەی گەشەپێدەر');
    const card=el('section','developer-card'),header=el('div','developer-head');
    const img=el('img','developer-logo');img.src='assets/icon-180.png';img.alt='Bizhar Bingo';
    const identity=el('div','developer-identity'),name=el('h3','','BIZHAR RASHEED');name.dir='ltr';
    identity.append(el('span','developer-role','گەشەپێدەرێ یارییا بینگۆ'),name);
    header.append(img,identity);
    const note=el('div','developer-note');
    note.append(el('p','','هیڤیە ڤێ یاریێ بۆ چ کارێن خراپ و حەرام بکارنەئینن، بتنێ بۆ زەوق و دەمبۆراندنێ بکاربینن گونەها هەوە د ستۆیێ هەوە دابیت 😂'),
      el('p','developer-sign','هیڤیا دەمێن خۆش بۆ هەوە. ❤️'));
    const link=el('a','developer-link');link.href='https://bizhar-cloud.github.io/BizharRasheed/';link.target='_blank';link.rel='noopener noreferrer';
    link.append(icon('globe'),document.createTextNode('وێبسایتێ بژار ڕەشید'));
    card.append(header,note,link);box.append(card);
  }
  function installHelp(){
    const box=showDialog('install','دانان ل سەر شاشا سەرەکی');
    box.append(el('p','','ل ئایفونێ لینکێ یاریێ د Safari دا ڤەکە. Share و پاشی Add to Home Screen هەلبژێرە. ئەگەر Open as Web App دیار بوو، وێ چالاک بکە.'),
      el('p','','ل ئەندرۆیدێ ژ مینۆیا وێبگەڕێ Install app یان Add to Home screen هەلبژێرە. پاشی ژ لوگویێ BIZHAR BINGO یاریێ ڤەکە.'));
  }
  function history(){const box=showDialog('history','مێژوویا ڕاکێشانێ');if(!state.drawnNumbers.length){box.append(el('p','empty','هێشتا چ ژمارە نەدەرکەفتینە.'));return;}
    const list=el('div','history-grid');state.drawnNumbers.forEach((n,i)=>{const e=el('span','chip '+(i===state.drawnNumbers.length-1?'latest':'drawn'),n);e.title='ڕاکێشان '+(i+1);list.append(e);});box.append(list);
  }
  function resultDialog(){const scores=G.score(state),box=showDialog('result','ئەنجامێ دەورەیێ'),card=el('div','result');card.append(icon('trophy'));
    card.append(el('strong','','قورتال بوون'),el('p','',scores.safe.map(id=>state.players[id].name).join('، ')));
    if(scores.loser)card.append(el('strong','','دوماهی یاریزان'),el('p','',state.players[scores.loser].name));
    const row=el('div','dialog-actions');if(host())row.append(button('reset','دەورەیەکا نوی','refresh','primary'));row.append(button('close','دیتنا تەختەیێ','grid'));box.append(card,row);
  }
  function reset(){
    stopAuto();confirmBox('دەورەیەکا نوی','ژمارەیێن دەرکەفتی دێ هێنە پاککرن. ناڤێن یاریزانان دێ مینن.',async()=>{
      cancelSpin();
      if(mode==='online')await act({type:'reset'});else{G.restart(state,false);saveLocal();currentTab='board';renderGame();}
    });
  }
  function chat(){
    const box=showDialog('chat','چاتا ژوورێ');const log=el('div','chat-log');log.id='chatLog';log.setAttribute('role','log');log.setAttribute('aria-live','polite');
    const form=el('form','chat-form');form.id='chatForm';const i=el('input');i.id='chatText';i.dir='auto';i.maxLength=500;i.required=true;i.setAttribute('aria-label','نامە');i.placeholder='نامەیەکێ بنڤیسە…';const send=el('button','primary','بفرێکە');form.append(i,send);
    const emojis=el('div','reaction-row');for(const e of G.emojis){const b=button('react',e,null,'');b.dataset.emoji=e;emojis.append(b);}box.append(log,form,emojis);unread=0;$('unread').hidden=true;chatStamp='';renderChat();
  }
  function renderChat(){
    const log=$('chatLog');if(!log)return;
    const stamp=JSON.stringify(state.chat);if(stamp===chatStamp)return;chatStamp=stamp;
    const bottom=log.scrollHeight-log.scrollTop-log.clientHeight<36||!log.children.length;log.replaceChildren();
    if(!state.chat.length)log.append(el('p','empty','هێشتا چ نامە نینن.'));
    for(const m of state.chat){const div=el('div','message'+(m.senderId===session.playerId?' mine':''));div.dir='auto';div.append(el('b','',m.senderId===session.playerId?'ئەز':m.sender),document.createTextNode(String(m.text||'')));log.append(div);}
    if(bottom)log.scrollTop=log.scrollHeight;
  }
  function voicePanel(){
    const box=showDialog('voice','چاتا دەنگی'),v=voice.state();
    if(!v.active)box.append(el('p','', 'دەنگێ ژوورێ ڤەکە بۆ گوهداریکرنێ. مایکرۆفۆنا تە ب دوکمەکا جودا ڤە دبیت.'),button('listen','گوهداریکرن','sound','primary'));
    else {
      const bar=el('div','dialog-actions');bar.append(button('mic',v.mic?'مایکی بگرە':'مایکی ڤەکە','mic','primary'),button('muteAll',v.muteAll?'دەنگێ هەمیان ڤەکە':'هەمیان بێدەنگ بکە','sound'));
      box.append(bar);const list=el('div','voice-list');
      G.playerList(state).filter(p=>p.id!==session.playerId).forEach(p=>{const row=el('div','row');const b=button('mutePerson',voice.muted(p.id)?'دەنگی ڤەکە':'بێدەنگ بکە','sound','small-btn');b.dataset.id=p.id;row.append(el('b','',p.name||'یاریزان'),b);list.append(row);});box.append(list,button('endVoice','دەنگێ ژوورێ بگرە','exit','text-btn'));
    }
  }
  async function copy(text,title){
    try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(text);notice('هاتە کۆپیکرن');}
    catch{const box=showDialog('copy',title),field=el('input');field.dir='ltr';field.value=text;field.readOnly=true;box.append(field);field.focus();field.select();}
  }
  async function share(){if(!/^https?:$/.test(location.protocol))throw Error('FILE');const u=new URL('.',location.href);if(session)u.searchParams.set('room',session.roomCode);
    if(navigator.share){try{await navigator.share({title:'Bizhar Bingo',text:'دگەل من بینگۆ بلێزە.',url:u.href});return;}catch(e){if(e.name==='AbortError')return;}}
    await copy(u.href,'لینکا یاریێ');
  }
  const mobileLandscape=matchMedia('(orientation:landscape) and (max-height:600px) and (max-width:1150px) and (pointer:coarse)');
  const appDisplay=matchMedia('(display-mode: standalone), (display-mode: fullscreen)');
  const installed=()=>navigator.standalone===true||appDisplay.matches;
  const full=()=>document.fullscreenElement||document.webkitFullscreenElement;
  function configureMobileAppZoom(){
    if(navigator.standalone!==true && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent))return;
    const viewport=document.querySelector('meta[name="viewport"]');
    const browserViewport=viewport.content;
    const root=document.documentElement;
    function syncZoom(){
      // Entering fullscreen from a browser tab does not change its launch mode.
      if(full())return;
      const fixed=installed();
      if(root.hasAttribute('data-fixed-zoom')===fixed)return;
      root.toggleAttribute('data-fixed-zoom',fixed);
      viewport.content=fixed ? browserViewport+',minimum-scale=1,maximum-scale=1,user-scalable=no' : browserViewport;
    }
    function preventWebKitPinch(event){
      if(root.hasAttribute('data-fixed-zoom') && event.cancelable)event.preventDefault();
    }
    syncZoom();
    if(appDisplay.addEventListener)appDisplay.addEventListener('change',syncZoom);
    else appDisplay.addListener(syncZoom);
    document.addEventListener('gesturestart',preventWebKitPinch,{capture:true,passive:false});
    document.addEventListener('gesturechange',preventWebKitPinch,{capture:true,passive:false});
  }
  configureMobileAppZoom();
  let suppressFull=false, retryOnTouch=false,fullBusy=false;
  async function enterFull(manual=false){
    if(full() || installed() || fullBusy)return;
    const root=document.documentElement, fn=root.requestFullscreen||root.webkitRequestFullscreen;
    if(!fn){if(manual)installHelp();return;}
    fullBusy=true;
    try{await fn.call(root);retryOnTouch=false;}
    catch{if(manual)installHelp();else retryOnTouch=true;}
    finally{fullBusy=false;}
  }
  function tryLandscape(){if(mobileLandscape.matches&&!suppressFull)enterFull();}
  function orientation(){suppressFull=false;retryOnTouch=false;if(!document.activeElement?.matches('input,select,textarea'))tryLandscape();}
  if(mobileLandscape.addEventListener)mobileLandscape.addEventListener('change',orientation);else mobileLandscape.addListener(orientation);
  document.addEventListener('click',e=>{if(retryOnTouch && mobileLandscape.matches && !suppressFull && !e.target.closest('[data-action="fullscreen"]')){retryOnTouch=false;enterFull();}},true);
  async function toggleFull(){if(full()){suppressFull=true;await (document.exitFullscreen||document.webkitExitFullscreen).call(document);}else if(installed())notice('یاری ل شاشا تەمام ڤەکرییە.');else {suppressFull=false;await enterFull(true);}}
  async function leave(){
    if(!session)return;const owner=host();stopAuto();confirmBox(owner?'گرتنا ژوورێ':'دەرکەفتن ژ ژوورێ',owner?'ژوور بۆ هەمی یاریزانان دێ هێتە گرتن.':'تو دێ ژ ڤێ ژوورێ دەرکەڤی.',async()=>{
      const s=session;await rooms.act(s,{type:'leave',roomId:s.roomId,round:state.round});keepSession(null);home();
    });
  }
  async function action(type,b){
    switch(type){
      case 'home':return home();case 'offline':return enterLocal();case 'online':return lobby();
      case 'create':case 'resume':return entry(type);case 'help':return help();case 'install':return installHelp();case 'about':return about();case 'settings':return settings();case 'fullscreen':return toggleFull();
      case 'close':return closeDialog();case 'confirm':{const fn=promptAction;closeDialog();if(fn)await fn();return;}
      case 'copyCode':return copy(session.roomCode,'کۆدێ ژوورێ');case 'leave':return leave();case 'start':return act({type:'start'});case 'unready':return act({type:'unready'});
      case 'kick':return confirmBox('دەرکرنا یاریزانی',state.players[b.dataset.id].name||'یاریزان',()=>act({type:'kick',target:b.dataset.id}));
      case 'board':case 'players':return tab(type);case 'history':return history();case 'add':return addDialog();case 'edit':return addDialog(b.dataset.id);
      case 'more':if($('playerNumbers').children.length<state.maxNumbers){addNumber($('playerNumbers'),'',state.maxNumbers);$('playerNumbers').lastChild.focus();}return;
      case 'delete':if(localEditable())return confirmBox('ژێبرنا یاریزانی',state.players[b.dataset.id].name,()=>{delete state.players[b.dataset.id];saveLocal();renderGame();});return;
      case 'clear':if(localEditable())return confirmBox('پاککرنا لیستا یاریزانان','هەمی ناڤ و ژمارەیێن یاریزانان دێ هێنە ژێبرن.',()=>{state.players={};saveLocal();renderGame();});return;
      case 'draw':return drawOne();case 'auto':if(auto)return stopAuto();if(!host()||G.playerList(state).length<2||G.score(state).finished)return;auto=true;warmAudio();updateControls();await drawOne();schedule();return;
      case 'reset':return reset();case 'share':return share();case 'chat':return chat();case 'react':return act({type:'react',id:G.id(),value:b.dataset.emoji});
      case 'voice':return voicePanel();case 'endVoice':voice.leave();return voicePanel();case 'listen':await voice.connect(session);if(dialogKind==='voice')voicePanel();return;
      case 'mic':await voice.toggleMic(session);if(dialogKind==='voice')voicePanel();return;
      case 'mutePerson':voice.toggle(b.dataset.id);return voicePanel();case 'muteAll':voice.toggleAll();return voicePanel();
    }
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-action]');if(!b||b.disabled)return;
    const type=b.dataset.action, guarded=['listen','mic','start','unready','react'].includes(type);
    if(guarded)b.disabled=true;
    try{await action(type,b);}catch(err){report(err);}finally{if(guarded&&b.isConnected){b.disabled=false;if(type==='start'&&screen==='waiting')renderWaiting();}}
  });
  document.addEventListener('submit',async e=>{
    e.preventDefault();const form=e.target;const submit=form.querySelector('button[type="submit"],button:not([type])');
    if(form.dataset.pending)return;form.dataset.pending='1';if(submit)submit.disabled=true;
    $('dialogError').textContent='';$('roomError').textContent='';
    try{
      switch(form.id){
        case 'joinForm':await entry('join');break;
        case 'readyForm':await act({type:'ready',name:$('roomName').value,numbers:valuesOf($('roomNumbers'))});break;
        case 'rulesForm':await act({type:'settings',max:$('hostMax').value,count:$('hostCount').value});break;
        case 'playerForm':{
          if(!localEditable())return;
          const id=editId||G.id();state.players[id]=G.ticket($('playerName').value,valuesOf($('playerNumbers')),state,id);
          saveLocal();closeDialog();currentTab=G.playerList(state).length===2?'board':'players';renderGame();notice('یاریزان هاتە پاشەکەفتکرن');break;
        }
        case 'settingsForm':{
          const speed=$('sSpeed')?G.integer($('sSpeed').value):config.speed;
          if(!G.between(speed,1,30))throw Error('SPEED');
          if($('sMax')&&!$('sMax').disabled){const max=G.integer($('sMax').value);if(!G.between(max,10,500))throw Error('RANGE');state.maxNumbers=max;saveLocal();}
          config.speed=speed;config.sound=Number(form.elements.namedItem('sSound').value);config.theme=form.elements.namedItem('sTheme').value;config.lang=form.elements.namedItem('sLang').value;
          for(const key of ['draw','win','lose'])config.alerts[key]=$('a'+key).checked;
          savePrefs();document.body.dataset.theme=config.theme;if(config.sound!==2)window.speechSynthesis?.cancel();warmAudio();closeDialog();if(screen==='game'){renderGame();if(auto)schedule();}break;
        }
        case 'chatForm':{const input=$('chatText'),value=input.value.trim();if(!value)return;await act({type:'chat',id:G.id(),value});if(input.value.trim()===value)input.value='';break;}
      }
    }catch(err){report(err);}finally{delete form.dataset.pending;if(submit?.isConnected)submit.disabled=false;}
  });
  $('joinCode').addEventListener('input',()=>{$('joinCode').value=$('joinCode').value.toUpperCase();});
  $('roomName').addEventListener('input',()=>{$('roomName').dataset.draft=$('roomName').value;});
  $('dialog').addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
  $('dialog').addEventListener('click',e=>{if(e.target===$('dialog'))closeDialog();});
  function unlockSound(){if(config.sound && (!audio||audio.state==='suspended'))warmAudio();}
  document.addEventListener('pointerdown',unlockSound,{passive:true});
  document.addEventListener('keydown',unlockSound);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stopAuto();window.speechSynthesis?.cancel();}});
  window.addEventListener('pagehide',()=>{stopAuto();voice.leave();});
  window.addEventListener('offline',()=>{if(session){setNet(false);if(screen==='game')updateControls();}});
  window.DamaneBingoOffline={
    snapshot:()=>drawing || animating || auto || dialogKind ? null : {screen,tab:currentTab},
    restore:view=>{if(view?.screen==='home') home(); else if(view?.tab==='board' || view?.tab==='players') tab(view.tab);}
  };
  if (location.protocol === 'file:' && parent !== window) window.addEventListener('message', event => {
    if (event.source === parent && event.data === 'damane-ready-to-switch')
      event.ports[0]?.postMessage(!!window.DamaneBingoOffline.snapshot());
  });
  updateResume();enterLocal();
  $('offlineStatus').textContent='یاریا Bingo · بێ ئینتەرنێت';
})();
