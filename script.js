(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const all = query => Array.from(document.querySelectorAll(query));
  const game = window.Damane;
  const dictionaries = window.DamaneLanguages;
  const tags = {'ku-badini':'kmr-Arab','ku-sorani':'ckb',ar:'ar',fa:'fa',tr:'tr',en:'en'};
  const rtl = new Set(['ku-badini','ku-sorani','ar','fa']);
  const languageNames = {'ku-badini':'کوردی (بادینی)','ku-sorani':'کوردی (سۆرانی)',fa:'فارسی',ar:'العربية',tr:'Türkçe',en:'English'};
  const languageFlags = {'ku-badini':'krd','ku-sorani':'krd',fa:'ir',ar:'iq',tr:'tr',en:'gb'};
  const themes = ['wood','neon','gold','dark','ocean','cyber','forest','vintage','lava','royal'];
  const appearance = $('appearance-dialog');
  let pickerOpener = null;
  function load(key, tab = false) {
    try { return JSON.parse((tab ? sessionStorage : localStorage).getItem(key)); } catch { return null; }
  }
  function store(key, value, tab = false) {
    try {
      const storage = tab ? sessionStorage : localStorage;
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(value));
    } catch { /* Private or full storage still allows play in this session. */ }
  }
  const legacy = load('damaSave') || {};
  const prefs = Object.assign({lang:legacy.lang || 'ku-badini',theme:'wood',muted:!!legacy.isMuted,level:'strong',name:'',local1:'',local2:''},load('yd-prefs'));
  if (!Object.hasOwn(dictionaries,prefs.lang)) prefs.lang = 'ku-badini';
  if (!themes.includes(prefs.theme)) prefs.theme = 'wood';
  if (!['strong','medium','easy'].includes(prefs.level)) prefs.level = 'strong';
  if (!game.validClock(prefs.clock)) prefs.clock = {...game.DEFAULT_CLOCK};
  let mode = 'online', entry = 'create', screen = 'lobby', dialogKind = '';
  let state = null, names = ['', ''], photos = ['', ''], selected = null, mySide = 1, options = [];
  function roomMode() {return mode==='online';}
  const seatKey='yd-cloud-6';
  function readSeat(code='') {
    const key=code?seatKey+'-'+code:seatKey;
    for(const tab of [true,false]) {
      const saved=load(key,tab);
      if(saved && DamaneCloud.roomCode.test(saved.code) && (!code || code===saved.code) &&
         typeof saved.name==='string' && /^[a-f0-9]{64}$/.test(saved.token)) return saved;
    }
    return null;
  }
  let savedOnline=readSeat(),currentRoom=savedOnline,savedLocal=load('yd-local');
  let tableInfo={},channel=null,roomClock=null,queuedInvitation='';
  const displayedClock=()=>state ? state.clock || game.DEFAULT_CLOCK : roomClock || prefs.clock;
  let busy = false, connected = true, epoch = 0;
  let pollTimer = 0, pollInFlight = false, failures = 0, aiTimer = 0, worker = null;
  let toastTimer = 0, formError = '', waitError = '', latestResult = null, audio = null, installPrompt = null;
  const validBoard = b => Array.isArray(b) && b.length === 64 && b.every(p => Number.isInteger(p) && p >= 0 && p <= 4);
  const validMatch = s => s && s.version === game.STATE_VERSION && validBoard(s.board) && (s.turn === 1 || s.turn === 2) &&
    Number.isFinite(s.deadline) && Number.isFinite(s.matchEnd) && (!s.clock || game.validClock(s.clock)) && Array.isArray(s.misses) && s.misses.length === 2;
  if (savedLocal && validBoard(savedLocal.state?.board) && game.upgradeMatch(savedLocal.state)) store('yd-local',savedLocal);
  if (savedLocal && !validMatch(savedLocal.state)) { savedLocal = null; store('yd-local',null); }
  if (!savedLocal && !load('yd-imported') && legacy.isGameStarted && legacy.mode !== 'online' && Array.isArray(legacy.board)) {
    const board = legacy.board.flat(), side = Number(legacy.currentPlayer);
    if (validBoard(board) && [1,2].includes(side) && game.counts(board).every(n=>n>0 && n<=16)) {
      const s = game.createMatch();
      s.board = board; s.turn = side;
      const m = legacy.multiJumpPiece, last = legacy.lastMoveData;
      if (m && last && Number.isInteger(m.r) && Number.isInteger(m.c)) {
        const at = m.r * 8 + m.c, dir = Math.sign(last.endR-last.startR)*8 + Math.sign(last.endC-last.startC);
        const chain = {at,dir};
        if (game.owner(board[at]) === side && game.legalPaths(board,side,chain).length) s.chain = chain;
      }
      // Apply the same promotion migration to the older nested-board save format.
      s.version = 1;
      game.upgradeMatch(s);
      savedLocal = {state:s,mode:legacy.mode === 'pve' ? 'ai' : 'local',names:['',''],level:({hard:'strong',normal:'medium',easy:'easy'})[legacy.difficulty] || 'strong'};
      store('yd-local',savedLocal);
    }
  }
  store('yd-imported',true);
  const text = (key, args={}) => (dictionaries[prefs.lang][key] || key).replace(/\{(\w+)\}/g,(_,k) => '\u2068' + String(args[k] ?? '') + '\u2069');
  const normDigits = str => str.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16));
  const playerName = side => names[side-1] || text(mode === 'ai' ? side === 1 ? 'you' : 'computer' : side === 1 ? 'player1' : 'player2');
  const now = () => roomMode() && channel ? channel.time() : Date.now();
  const glyph = (key) => '<svg class="icon" aria-hidden="true"><use href="#i-' + key + '"></use></svg>';
  const tableRoom = createDamaneTableRoom({
    text, playerName, reportError:toast,
    sendChat:message => sendTableAction('chat',message),
    offerDraw:id => sendTableAction('offerDraw',{id}),
    replyDraw:(id,accept) => sendTableAction('replyDraw',{id,accept})
  });
  function renderTableRoom() {
    tableRoom.render({
      room:roomMode(), shared:mode==='local', side:mySide, connected,
      started:!!state, finished:!!state?.result,
      audience:tableInfo.audience || [], messages:tableInfo.messages || [],
      offer:tableInfo.offer, reply:tableInfo.drawReply
    });
  }
  function resetTable() {
    tableRoom.reset();
    tableInfo = {};
  }
  function sound(kind) {
    if (prefs.muted) return;
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') { audio.resume().catch(()=>{}); }
      const tones = {move:[255],capture:[190,300],king:[350,525],win:[392,494,587]};
      const ring = tones[kind] || tones.move;
      ring.forEach((frequency,i) => {
        const oscillator = audio.createOscillator(), gain = audio.createGain(), start = audio.currentTime + i*.075;
        oscillator.type = kind === 'win' ? 'sine' : 'triangle';
        oscillator.frequency.setValueAtTime(frequency,start);
        oscillator.frequency.exponentialRampToValueAtTime(frequency*.7,start+.09);
        gain.gain.setValueAtTime(.055,start); gain.gain.exponentialRampToValueAtTime(.0001,start+.14);
        oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(start); oscillator.stop(start+.15);
      });
    } catch { /* Audio availability has no effect on moves. */ }
  }
  function toast(key) { $('toast').textContent = text(key); $('toast').hidden = false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,2700); }
  function setFormError(key='') {
    formError=key; $('form-error').textContent=key ? text(key) : ''; $('form-error').hidden=!key;
  }
  function setWaitError(key='') { waitError=key; $('wait-msg').textContent=key ? text(key) : ''; $('wait-msg').hidden=!key; }
  function optionLabel(kind, value) {
    return kind === 'language' ? languageNames[value] : text(value);
  }
  function updatePickerTriggers() {
    for (const button of all('[data-picker]')) {
      const kind = button.dataset.picker;
      const value = kind === 'language' ? prefs.lang : prefs.theme;
      const label = optionLabel(kind, value);
      button.querySelector('.picker-value').textContent = label;
      button.setAttribute('aria-label', text(kind) + ' · ' + label);
      button.title = text(kind);
      if (kind === 'language') button.querySelector('.language-flag').dataset.flag = languageFlags[value];
      else button.querySelector('.board-swatch').dataset.theme = value;
    }
  }
  function closePicker() {
    if (!appearance.open) return;
    appearance.close();
    const button = pickerOpener;
    pickerOpener = null;
    if (button) {
      button.setAttribute('aria-expanded', 'false');
      if (button.getClientRects().length) button.focus({preventScroll:true});
    }
  }
  function positionPicker() {
    if (!appearance.open || !pickerOpener) return;
    const anchor = pickerOpener.getBoundingClientRect();
    if (!anchor.width) { closePicker(); return; }
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? innerWidth, height = viewport?.height ?? innerHeight;
    const margin = 10, gap = 6;
    appearance.style.maxHeight = Math.max(100, height - 2 * margin) + 'px';
    const box = appearance.getBoundingClientRect();
    const aligned = document.documentElement.dir === 'rtl' ? anchor.right - box.width : anchor.left;
    const below = anchor.bottom + gap;
    const above = anchor.top - box.height - gap;
    const y = below + box.height > top + height - margin && above >= top + margin ? above : below;
    appearance.style.left = Math.max(left + margin, Math.min(aligned, left + width - box.width - margin)) + 'px';
    appearance.style.top = Math.max(top + margin, Math.min(y, top + height - box.height - margin)) + 'px';
  }
  function openPicker(button) {
    if (appearance.open) closePicker();
    const kind = button.dataset.picker;
    const isLanguage = kind === 'language';
    const selected = isLanguage ? prefs.lang : prefs.theme;
    const options = $('picker-options');
    $('appearance-title').textContent = text(kind);
    options.replaceChildren();
    for (const value of (isLanguage ? Object.keys(languageNames) : themes)) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'picker-choice';
      choice.dataset.value = value;
      choice.setAttribute('aria-pressed', String(value === selected));
      const sample = document.createElement('span');
      sample.className = isLanguage ? 'language-flag' : 'board-swatch';
      if (isLanguage) sample.dataset.flag = languageFlags[value];
      else sample.dataset.theme = value;
      sample.setAttribute('aria-hidden', 'true');
      choice.append(sample);
      const label = document.createElement('span');
      label.textContent = optionLabel(kind, value);
      if (isLanguage) { label.lang = tags[value]; label.dir = 'auto'; }
      choice.append(label);
      if (value === selected) choice.insertAdjacentHTML('beforeend', glyph('check'));
      options.append(choice);
    }
    pickerOpener = button;
    button.setAttribute('aria-expanded', 'true');
    appearance.showModal();
    positionPicker();
    options.querySelector('[aria-pressed=true]').focus({preventScroll:true});
  }
  function selectOption(event) {
    const option = event.target.closest('button[data-value]');
    if (!option || !pickerOpener) return;
    const language = pickerOpener.dataset.picker === 'language';
    closePicker();
    if (language) prefs.lang = option.dataset.value;
    else prefs.theme = option.dataset.value;
    store('yd-prefs', prefs);
    if (language) applyLanguage();
    else {
      document.body.dataset.theme = prefs.theme;
      updatePickerTriggers();
    }
  }
  function focusOption(event) {
    const options = Array.from($('picker-options').children);
    const index = options.indexOf(document.activeElement);
    if (index < 0) return;
    const forward = document.documentElement.dir === 'rtl' ? -1 : 1;
    const indices = {ArrowLeft:index-forward, ArrowRight:index+forward, ArrowUp:index-2, ArrowDown:index+2, Home:0, End:options.length-1};
    if (!Object.hasOwn(indices, event.key)) return;
    event.preventDefault();
    options[Math.max(0, Math.min(options.length-1, indices[event.key]))].focus();
  }
  function showScreen(which) {
    closePicker();
    screen = which;
    for (const id of ['lobby','waiting','match']) $(id).hidden = id !== which;
    $('page-label').textContent = text(which==='match'?'table':'lobby');
    if (which !== 'match') closeDialog();
    window.scrollTo(0,0);
  }
  function closeDialog() {
    cancelLinkRequest();
    if ($('dialog').open) $('dialog').close();
    dialogKind='';
  }
  function openDialog(kind) {
    if(kind!=='settings') cancelLinkRequest();
    closePicker();
    for (const id of ['rules','settings','resign','result']) $(id+'-content').hidden = kind !== id;
    dialogKind=kind;
    $('dialog-title').textContent = text(kind === 'result' ? 'finished' : kind);
    if (kind==='rules') {
      for (const key of ['timeRule','endRule'])
        $('rules-content').querySelector('[data-i18n="'+key+'"]').textContent=text(key,displayedClock());
    }
    if (kind==='settings') {
      $('sound-state').textContent=text(prefs.muted?'off':'on');
    }
    if (kind==='result' && state?.result) {
      const {winner,reason}=state.result;
      $('result-winner').textContent=winner ? text('won',{name:playerName(winner)}) : text('draw');
      $('result-reason').textContent=text(reason,displayedClock());
    }
    if (!$('dialog').open) $('dialog').showModal();
  }
  function setupView() {
    for (const btn of all('[data-mode]')) btn.setAttribute('aria-pressed',String(btn.dataset.mode === mode));
    $('online-fields').hidden=!roomMode();
    $('ai-fields').hidden=mode!=='ai';$('local-fields').hidden=mode!=='local';
    $('name').disabled=$('room-input').disabled=busy;
    $('host-tab').setAttribute('aria-pressed',String(entry==='create'));
    $('join-tab').setAttribute('aria-pressed',String(entry==='join'));
    $('room-field').hidden=entry!=='join';
    $('join-hint').hidden=entry!=='join';
    for (const btn of all('[data-level]')) btn.setAttribute('aria-pressed',String(btn.dataset.level===prefs.level));
    $('submit').querySelector('span').textContent = text(busy?'working':mode==='online'?entry:'start');
    $('submit').disabled=busy;
    for (const btn of all('[data-mode], #host-tab, #join-tab')) btn.disabled=busy;
    $('resume').hidden = roomMode() ? (!currentRoom) : savedLocal?.mode!==mode;
    $('resume').disabled=busy;
    const joining=roomMode() && entry==='join';
    for (const key of ['matchMinutes','turnSeconds']) {
      const label=key==='matchMinutes'?'minutesMatch':'secondsTurn';
      $('spec-'+key).textContent=joining?'—':prefs.clock[key];
      const button=$('spec-'+key).closest('button');
      button.disabled=busy || joining;
      button.setAttribute('aria-label',joining ? text('hostTimes') : text('gameTimes')+' · '+prefs.clock[key]+' '+text(label));
      button.title=joining ? text('hostTimes') : text('gameTimes');
    }
    $('setup-clock').hidden=mode==='online' || joining;
    $('setup-clock').disabled=busy;
    $('clock-summary-value').textContent=text('clockSummary',prefs.clock);
    setFormError(formError);
  }
  function applyLanguage() {
    const lang=prefs.lang;
    document.documentElement.lang=tags[lang];
    document.documentElement.dir=rtl.has(lang)?'rtl':'ltr';
    document.body.dataset.theme=prefs.theme;
    updatePickerTriggers();
    all('[data-i18n]').forEach(el=>el.textContent=text(el.dataset.i18n));
    all('[data-ph]').forEach(el=>el.placeholder=text(el.dataset.ph));
    all('[data-hint]').forEach(el=>{const hint=text(el.dataset.hint);el.title=hint;el.setAttribute('aria-label',hint);});
    $('page-label').textContent=text(screen==='match'?'table':'lobby');
    setupView();setWaitError(waitError);
    if (state && screen==='match') render(false);
    if (dialogKind) openDialog(dialogKind);
  }
  function saveLocal() {
    if (roomMode() || !state) return;
    savedLocal={mode,state,names,level:prefs.level,offer:tableInfo.offer || null};
    store('yd-local',savedLocal);
  }
  function cancelAI() {
    clearTimeout(aiTimer); aiTimer=0;
    if (worker) {worker.terminate();worker=null;}
  }
  function aiTurn() {
    if (mode!=='ai' || screen!=='match' || !state || state.turn!==2 || state.result || worker || aiTimer) return;
    const expected=state, revision=state.revision;
    const current=()=>state===expected && state.revision===revision && screen==='match' && state.turn===2 && !state.result;
    const budget=maximum=>Math.max(0,Math.min(maximum,(Math.min(expected.deadline,expected.matchEnd)-Date.now()-90)*.65));
    function deliver(path) {
      if (worker) {worker.terminate();worker=null;}
      if (!current() || !path) return;
      moveLocal(path.from,path.steps[0].to,2);
    }
    function fallback() {
      if (!current()) return;
      deliver(DamaneAI.choose(state.board,2,state.chain,prefs.level,budget(prefs.level==='strong'?430:110)));
    }
    aiTimer=setTimeout(()=>{
      aiTimer=0;if(!current()) return;
      try {
        if (location.protocol==='file:') return fallback();
        worker=new Worker('ai-worker.js');
        worker.onmessage=e=>deliver(e.data);
        worker.onerror=()=>{if(worker) worker.terminate();worker=null;fallback();};
        worker.postMessage({board:state.board,side:2,chain:state.chain,level:prefs.level,budget:budget(prefs.level==='strong'?1050:145)});
      } catch {worker=null;fallback();}
    },Math.min(state.chain?160:310,Math.max(0,(Math.min(expected.deadline,expected.matchEnd)-Date.now())*.12)));
  }
  function positionChanged(before, playTone=true) {
    selected=state.chain?.at ?? null;
    if (playTone && before!==null && before!==state.revision) {
      if (state.result) sound('win');
      else if (state.last?.kind==='move') sound(state.last.crowned?'king':state.last.over>=0?'capture':'move');
    }
    if (!roomMode()) saveLocal();
    render();
    if (playTone && before!==null && state.revision!==before && state.last?.kind==='move' &&
        !['agreedDraw','resigned','matchTime'].includes(state.result?.reason)) animateStone();
  }
  function animateStone() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const {from,to,over}=state.last;
    const cells=$('board').children, flipped=roomMode() && mySide===2;
    const cellAt=at=>cells[flipped?63-at:at];
    const target=cellAt(to), stone=target.querySelector('.stone');
    if(!stone?.animate) return;
    const a=cellAt(from).getBoundingClientRect(), b=target.getBoundingClientRect();
    target.classList.add('arriving');
    const animation=stone.animate([{transform:'translate('+ (a.left-b.left)+'px,'+(a.top-b.top)+'px)'},{transform:'translate(0,0)'}],{duration:160,easing:'cubic-bezier(.2,.7,.3,1)'});
    animation.finished.then(()=>target.classList.remove('arriving'),()=>target.classList.remove('arriving'));
    if(over>=0) cellAt(over).animate([{boxShadow:'inset 0 0 0 3px #f6db9a'},{boxShadow:'inset 0 0 0 0 transparent'}],{duration:230});
  }
  function moveLocal(from,to,side) {
    const before=state.revision;
    game.play(state,side,from,to,Date.now());
    if(before!==state.revision) positionChanged(before);
  }
  function startLocal(resume=false) {
    epoch++; stopPolling();cancelAI();selected=null;latestResult=null;connected=true;
    resetTable();
    if(resume && savedLocal?.mode===mode) {
      state=savedLocal.state;names=savedLocal.names.slice();prefs.level=savedLocal.level;
      if (mode==='local') tableInfo.offer=savedLocal.offer;
      game.expire(state,Date.now());
    } else {
      names=mode==='local'?[$('local1').value.trim(),$('local2').value.trim()]:['',''];
      prefs.local1=$('local1').value.trim();prefs.local2=$('local2').value.trim();store('yd-prefs',prefs);
      state=game.createMatch(Date.now(),prefs.clock);
    }
    photos=['',''];mySide=1;selected=state.chain?.at??null;showScreen('match');saveLocal();render();
  }
  function rememberSeat(seat) {
    savedOnline=currentRoom=seat;
    store(seatKey,seat,true);store(seatKey,seat);
    store(seatKey+'-'+seat.code,seat);
  }
  function forgetRoom() {
    if(currentRoom) {
      for(const key of [seatKey,seatKey+'-'+currentRoom.code]) {
        if(load(key)?.token===currentRoom.token) store(key,null);
      }
      if(load(seatKey,true)?.token===currentRoom.token) store(seatKey,null,true);
    }
    savedOnline=currentRoom=null;
  }
  function useSnapshot(value,first=false) {
    if(!currentRoom || currentRoom.code!==value.code) return;
    if(!first && (value.revision<tableInfo.serial ||
       value.revision===tableInfo.serial && value.game?.revision<state?.revision)) return;
    const before=state?.revision??null, wasConnected=connected;
    connected=true;failures=0;
    names=value.names;photos=value.photos;mySide=value.side;
    tableInfo={serial:value.revision,audience:value.audience,messages:value.messages||[],
      offer:value.offer,drawReply:value.drawReply};
    roomClock=value.clock;
    $('wait-code').textContent=value.code;
    if(!value.game) {
      setWaitError();
      if(screen!=='waiting') {
        $('invite-box').hidden=true;
        showScreen('waiting');
      }
      return;
    }
    if(!validMatch(value.game)) throw Error('invalidRoom');
    state=value.game;
    if(screen!=='match') {showScreen('match');first=true;}
    if(first || before!==state.revision) positionChanged(first?null:before);
    else if(!wasConnected) render(false);
    else {updateClocks();renderTableRoom();}
  }
  function stopPolling() {
    clearTimeout(pollTimer);pollTimer=0;pollInFlight=false;failures=0;
    channel?.close();channel=null;
  }
  function schedulePoll(delay) {
    clearTimeout(pollTimer);
    if(!channel || !currentRoom || !roomMode() || screen==='lobby') return;
    // A realtime stream is the primary transport. Timed reads cover browsers which buffer streams.
    const interval=channel.live?16500:state?.result?4600:state?1360:1850;
    const id=epoch;
    pollTimer=setTimeout(()=>poll(id),delay??interval);
  }
  function connectionIssue(key) {
    if(['roomMissing','seatError','invalidRoom'].includes(key)) {
      forgetRoom();lobby();setFormError(key);return;
    }
    connected=false;failures++;
    const error=key==='permissionDenied' ? key : 'reconnecting';
    if(screen==='waiting') setWaitError(error);
    if(screen==='match') render(false);
  }
  async function poll(id=epoch) {
    if(id!==epoch || !currentRoom || !channel || screen==='lobby' || !roomMode() || pollInFlight) return;
    pollInFlight=true;
    try {
      const view=await channel.refresh({background:true});
      if(id===epoch) useSnapshot(view);
    } catch(e) {
      if(id===epoch) connectionIssue(e.message);
    } finally {
      if(id===epoch) {
        pollInFlight=false;
        schedulePoll(failures?Math.min(6500,1200*failures):undefined);
      }
    }
  }
  function credentials(name,code) {
    if(entry==='join') {
      const saved=readSeat(code);
      if(saved && saved.name.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase())
        return {token:saved.token,offset:saved.offset,wasPlayer:!!saved.side};
    }
    const intent=JSON.stringify([entry,name,entry==='join'?code:prefs.clock]);
    const prior=load(seatKey+'-pending',true);
    if(prior?.intent===intent && /^[a-f0-9]{64}$/.test(prior.token)) return prior;
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
    const pending={intent,token};
    store(seatKey+'-pending',pending,true);
    return pending;
  }
  const cleanCode=value=>normDigits(value).toUpperCase().replace(/[\s\u200B-\u200F\u2066-\u2069-]+/g,'');
  async function enterRoom(resume=false) {
    if(busy || (resume && !currentRoom)) return;
    const name=resume?currentRoom.name:$('name').value.trim();
    const code=resume?currentRoom.code:cleanCode($('room-input').value);
    if(!name || [...name].length>24) {setFormError('identityError');$('name').focus();return;}
    if((resume || entry==='join') && !DamaneCloud.roomCode.test(code)) {
      setFormError('roomMissing');$('room-input').focus();return;
    }
    if(!navigator.onLine) {setFormError('serverError');return;}
    const id=++epoch;
    stopPolling();resetTable();state=null;roomClock=null;selected=null;latestResult=null;
    setFormError();busy=true;setupView();
    try {
      const proof=resume?currentRoom:credentials(name,code);
      const service=DamaneCloud.make({name,code,token:proof.token,wasPlayer:resume?!!currentRoom.side:proof.wasPlayer,
        photo:prefs.photo||'',clock:{...prefs.clock},offset:proof.offset,pending:proof.pending,
        onCode:reserved=>{
          if(id===epoch) store(seatKey+'-pending',{...proof,pending:reserved},true);
        }});
      channel=service;
      const value=await service.enter(resume?'resume':entry);
      if(id!==epoch) {service.close();return;}
      rememberSeat({code:value.code,token:proof.token,name:value.selfName,side:value.side,offset:service.offset});
      store(seatKey+'-pending',null,true);
      prefs.name=value.selfName;store('yd-prefs',prefs);
      busy=false;
      useSnapshot(value,true);
      service.subscribe(view=>{if(id===epoch)useSnapshot(view);},()=>{if(id===epoch)schedulePoll(0);});
      schedulePoll();
    } catch(e) {
      if(id!==epoch) return;
      stopPolling();
      if(resume && ['roomMissing','seatError','invalidRoom'].includes(e.message)) forgetRoom();
      if(screen!=='lobby') showScreen('lobby');
      setFormError(Object.hasOwn(dictionaries.en,e.message)?e.message:'serverError');
    } finally {if(id===epoch){busy=false;setupView();}}
  }
  async function onlineAction(action,fields={}) {
    if(busy || !currentRoom || !channel || !mySide) return;
    const id=epoch;busy=true;if(state) render(false);else $('cancel-room').disabled=true;
    try {
      const value=await channel.action(action,{revision:state?.revision,...fields});
      if(id!==epoch) return;
      if(value.closed){forgetRoom();lobby();return;}
      useSnapshot(value);
    } catch(e) {
      if(id!==epoch) return;
      const key=Object.hasOwn(dictionaries.en,e.message)?e.message:'serverError';
      if(['roomMissing','seatError','invalidRoom'].includes(key)) {connectionIssue(key);return;}
      if(key==='serverError') connected=false;
      if(screen==='waiting') setWaitError(key); else toast(key);
      schedulePoll(0);
    } finally {
      $('cancel-room').disabled=false;
      if(id===epoch){busy=false;if(state) render(false);setupView();}
    }
  }
  async function sendTableAction(action,fields) {
    if (!state || !mySide) return;
    if (mode==='local') {
      tick();
      if (state.result) return;
      if (action==='offerDraw') {
        tableInfo.offer={id:fields.id,from:state.turn};
        tableInfo.drawReply=null;
      } else if (action==='replyDraw' && fields.id===tableInfo.offer?.id) {
        const before=state.revision, by=3-tableInfo.offer.from;
        tableInfo.offer=null;
        if (fields.accept) {
          game.agreeDraw(state,Date.now());
          positionChanged(before);
          return;
        }
        tableInfo.drawReply={by,id:fields.id,accept:false};
      }
      saveLocal();
      renderTableRoom();
      return;
    }
    if (!roomMode() || !channel) return;
    const id=epoch;
    try {
      const value=await channel.action(action,fields);
      if (id===epoch) useSnapshot(value);
    } catch (error) {
      if (id!==epoch) return;
      schedulePoll(0);
      throw Error(Object.hasOwn(dictionaries.en,error.message)?error.message:'serverError');
    }
  }
  function leaveAudience() {
    if(roomMode() && !mySide && channel) void channel.removePresence();
  }
  function lobby(finish=false) {
    resetTable();
    if(finish || state?.result){
      if(roomMode()) forgetRoom();
      else if(savedLocal?.mode===mode) {savedLocal=null;store('yd-local',null);}
    }
    epoch++;stopPolling();cancelAI();state=null;roomClock=null;selected=null;options=[];busy=false;connected=true;latestResult=null;
    closeDialog();showScreen('lobby');setFormError();setupView();
    if(queuedInvitation) {
      entry='join';$('room-input').value=queuedInvitation;queuedInvitation='';
      selectMode('online');
    }
  }
  function humanCanMove() {
    if(!state || state.result || busy || !mySide) return false;
    if(now()>=state.deadline || now()>=state.matchEnd) return false;
    return mode==='local' || (state.turn===mySide && (!roomMode() || connected));
  }
  function clickSquare(square) {
    if(!roomMode()) tick();
    if(!humanCanMove()) return;
    const allowed=options.find(p=>p.from===selected && p.steps[0].to===square);
    if(allowed) {
      if(roomMode()) {void onlineAction('move',{from:selected,to:square});}
      else moveLocal(selected,square,state.turn);
      return;
    }
    if(state.chain) return;
    selected=options.some(p=>p.from===square) && selected!==square?square:null;
    renderHint(state);
    drawBoard();
  }
  function drawBoard() {
    const position=state;
    const board=$('board'), flipped=roomMode() && mySide===2, active=humanCanMove();
    board.setAttribute('aria-disabled',String(!mySide || !!position.result));
    const movable=new Set(), targets=new Set(), crossed=new Set(), ends=new Set();
    if (active || !mySide) {
      for (const path of options) {
        movable.add(path.from);
        if (!active || selected!==path.from) continue;
        targets.add(path.steps[0].to);
        // Only the next landing is actionable. Show every legal continuation of a maximum capture.
        let start=path.from;
        for (const step of path.steps) {
          for (let at=start+step.dir; at!==step.to; at+=step.dir) crossed.add(at);
          start=step.to;
          if (step.over>=0) crossed.add(start);
        }
        if (path.steps.length>1) ends.add(start);
      }
    }
    for(let displayIndex=0;displayIndex<64;displayIndex++) {
      const at=flipped?63-displayIndex:displayIndex, square=board.children[displayIndex], piece=position.board[at],side=game.owner(piece);
      square.dataset.square=at;square.dataset.piece=piece;
      const dark=((at>>3)+(at%8))%2===1;
      const mark=active && at===selected ? 'source' : targets.has(at) ? 'target' :
        ends.has(at) ? 'routeEnd' : crossed.has(at) ? 'route' : movable.has(at) ? 'movable' : '';
      const last=position.last?.kind==='move' && [position.last.from,position.last.to].includes(at);
      square.className='square'+(dark?' dark':'')+(mark?' '+mark:last?' last':'');
      const pos='abcdefgh'[at%8]+String(8-(at>>3));
      const label=piece ? text(side===1?'ivory':'ebony')+(piece>2?' · '+text('king'):'') : text('empty');
      square.setAttribute('aria-label',pos+' · '+label+(mark?' · '+text(mark):''));
      square.setAttribute('aria-pressed',String(at===selected && active));
      const stone=piece?'<span class="stone '+(side===2?'ebony':'ivory')+'">'+(piece>2?glyph('crown'):'')+'</span>':'';
      if(square.dataset.rendered!==String(piece)) {square.innerHTML=stone;square.dataset.rendered=piece;}
    }
  }
  function updateClocks() {
    if(!state || screen!=='match') return;
    const clock=displayedClock(),turnMs=clock.turnSeconds*1000;
    const time=state?.result ? (state.finishedAt ?? state.matchEnd) : now();
    const total=Math.ceil(Math.max(0,state.matchEnd-time)/1000);
    $('match-clock').textContent=String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
    $('match-clock').parentNode.title=text('matchClock');
    const remaining=state.result ? 0 : Math.max(0,Math.min(turnMs,state.deadline-time));
    const frac=remaining/turnMs;
    for(const el of all('.player')) {
      const side=Number(el.dataset.side),active=state.turn===side && !state.result;
      el.classList.toggle('active',active);
      const ring=el.querySelector('.portrait');
      ring.style.setProperty('--progress',(frac*360)+'deg');
      ring.title=active?text('turnLabel')+' · '+Math.ceil(remaining/1000):playerName(side);
      const seconds=el.querySelector('.seconds');
      seconds.textContent=active?Math.ceil(remaining/1000):'';
      seconds.dataset.long=String(remaining>99000);
    }
    $('turn-fill').style.setProperty('--remaining',frac);

  }
  function render(scheduleComputer=true) {
    if (!state || screen!=='match') return;
    const position=state;
    options=position.result?[]:game.legalPaths(position.board,position.turn,position.chain);
    if(position.chain) selected=position.chain.at;
    const counts=game.counts(position.board);
    const firstSide=mySide || 1;
    for(const [idx,side] of [firstSide,3-firstSide].entries()) {
      const el=$('player-'+(idx+1)),name=playerName(side),miss=position.misses[side-1];
      el.dataset.side=side;
      const label=el.querySelector('.player-name');
      label.textContent=name;label.title=name;
      const avatar=el.querySelector('.avatar'), picture=photos[side-1];
      avatar.style.backgroundImage=picture ? 'url("'+picture+'")' : '';
      avatar.classList.toggle('has-photo',!!picture);
      avatar.textContent=picture?'':Array.from(name.trim()).slice(0,1).join('').toLocaleUpperCase();
      el.querySelector('.count').textContent=counts[side-1];
      const info=text('remaining')+' '+counts[side-1]+' · '+text('missLabel')+' '+miss+'/3';
      el.querySelector('.material').setAttribute('aria-label',info);el.querySelector('.material').title=info;
      [...el.querySelectorAll('.misses i')].forEach((dot,i)=>dot.classList.toggle('used',i<miss));
    }
    $('match-mode').textContent=mySide ? text(mode)+(mode==='ai'?' · '+text(prefs.level):'') : text('watching');
    $('match').dataset.turn=position.result ? '0' : position.turn;
    $('match').dataset.left=firstSide;
    $('room-tag').hidden=!roomMode();
    if(roomMode()) {
      $('table-code').textContent=currentRoom.code;
      $('room-tag').setAttribute('aria-label',text('copy')+' · '+currentRoom.code);
    }
    const actor=playerName(position.turn);
    let status=mode==='local' || !mySide ? text('theirTurn',{name:actor}):position.turn===mySide?text('yourTurn'):text('opponentTurn',{name:actor});
    if(position.result) status=position.result.winner?text('won',{name:playerName(position.result.winner)}):text('draw');
    $('turn-status').textContent=status;
    renderHint(position);
    $('resign').hidden=!mySide;
    $('resign').disabled=!mySide || !!position.result || busy || (roomMode()&&!connected);
    renderTableRoom();
    drawBoard();updateClocks();
    if(position.result && latestResult!==position.revision) {
      latestResult=position.revision;cancelAI();openDialog('result');
    }
    if(scheduleComputer) aiTurn();
  }
  function renderHint(position) {
    let hint=position.chain?'chainHint':options[0]?.steps[0].over>=0?'captureHint':selected!==null?'pickTarget':'pick';
    if(mode!=='local' && position.turn!==mySide) hint=mode==='ai'?'thinking':'waitMove';
    if(!mySide) hint='watchOnly';
    if(roomMode() && !connected) hint='reconnecting';
    if(position.result) hint=position.result.reason;
    $('play-hint').textContent=(!position.result && position.last?.kind==='timeout'?text('timedOut',{name:playerName(position.last.side)})+' ':'')+text(hint,displayedClock());
  }
  function tick() {
    if(screen!=='match' || !state) return;
    if(roomMode() && channel && connected && !state.result && now()>=Math.min(state.deadline,state.matchEnd)) {
      // Each client can derive the same automatic passes from the last committed position.
      try {useSnapshot(channel.snapshot());} catch(error) {connectionIssue(error.message);}
      schedulePoll(0);
    } else if(!roomMode() && !state.result) {
      const rev=state.revision;
      if(game.expire(state,Date.now())) {cancelAI();positionChanged(rev);return;}
    }
    updateClocks();
  }
  function initBoards() {
    const mini=$('mini-board'), board=$('board'), position=game.opening();
    for(let i=0;i<64;i++) {
      const dark=((i>>3)+i%8)%2,cell=document.createElement('div'),btn=document.createElement('button');
      cell.className='mini-cell'+(dark?' dark':'');
      if(position[i]) cell.innerHTML='<span class="stone '+(position[i]===1?'ivory':'ebony')+'"></span>';
      for(const element of [cell,btn]) {
        element.style.setProperty('--wood-x',(i*17%100)+'%');
        element.style.setProperty('--wood-y',(i*31%100)+'%');
      }
      mini.append(cell);btn.type='button';btn.className='square';btn.tabIndex=i===40?0:-1;board.append(btn);
    }
    board.onclick=e=>{
      const cell=e.target.closest('button[data-square]');if(!cell)return;
      for(const item of board.children)item.tabIndex=item===cell?0:-1;
      clickSquare(Number(cell.dataset.square));
    };
    board.onkeydown=e=>{
      const dx={ArrowRight:1,ArrowLeft:-1,ArrowDown:8,ArrowUp:-8}[e.key];
      if(!dx) return;e.preventDefault();
      const cells=Array.from(board.children),at=cells.indexOf(document.activeElement),to=at+dx;
      if(at<0 || to<0 || to>=64 || (Math.abs(dx)===1 && (at>>3)!==(to>>3))) return;
      cells[at].tabIndex=-1;cells[to].tabIndex=0;cells[to].focus();
    };
  }
  function showPhoto() {
    const pic=prefs.photo || '';
    $('photo-preview').style.backgroundImage=pic?'url("'+pic+'")':'';
    $('photo-preview').innerHTML=pic?'':glyph('users');
    $('remove-photo').hidden=!pic;
  }
  $('photo-input').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    const url=URL.createObjectURL(file);
    try {
      const im=new Image();im.src=url;await im.decode();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
      const ctx=canvas.getContext('2d'), edge=Math.min(im.naturalWidth,im.naturalHeight);
      ctx.fillStyle='#264739';ctx.fillRect(0,0,96,96);
      ctx.drawImage(im,(im.naturalWidth-edge)/2,(im.naturalHeight-edge)/2,edge,edge,0,0,96,96);
      prefs.photo=canvas.toDataURL('image/jpeg',.82);store('yd-prefs',prefs);showPhoto();
    } catch {setFormError('photoError');}
    finally {URL.revokeObjectURL(url);e.target.value='';}
  };
  $('remove-photo').onclick=()=>{prefs.photo='';store('yd-prefs',prefs);showPhoto();};
  all('[data-picker]').forEach(button => button.onclick = () => openPicker(button));
  $('picker-close').onclick = closePicker;
  $('picker-options').onclick = selectOption;
  $('picker-options').onkeydown = focusOption;
  appearance.addEventListener('cancel', event => { event.preventDefault(); closePicker(); });
  appearance.onclick = event => {
    if (event.target !== appearance) return;
    const box = appearance.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closePicker();
  };
  window.addEventListener('resize', positionPicker);
  window.visualViewport?.addEventListener('resize', positionPicker);
  window.visualViewport?.addEventListener('scroll', positionPicker);
  $('table-settings').onclick=()=>openDialog('settings');
  $('rules').onclick=()=>openDialog('rules');$('settings').onclick=()=>openDialog('settings');
  $('dialog-close').onclick=closeDialog;$('continue').onclick=closeDialog;
  $('dialog').addEventListener('cancel',()=>{cancelLinkRequest();dialogKind='';});
  $('dialog').onclick=e=>{if(e.target===$('dialog')){const box=$('dialog').getBoundingClientRect();if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom)closeDialog();}};
  $('sound-toggle').onclick=()=>{prefs.muted=!prefs.muted;store('yd-prefs',prefs);openDialog('settings');if(!prefs.muted)sound('move');};
  $('install').onclick=async()=>{
    if(!installPrompt){$('install-help').hidden=false;return;}
    try{await installPrompt.prompt();await installPrompt.userChoice;}catch{$('install-help').hidden=false;}installPrompt=null;
  };
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
  window.addEventListener('appinstalled',()=>{installPrompt=null;$('install').hidden=true;});
  $('install').hidden=window.matchMedia('(display-mode: standalone)').matches || navigator.standalone===true;
  all('[data-mode]').forEach(b=>b.onclick=()=>selectMode(b.dataset.mode));
  all('[data-level]').forEach(b=>b.onclick=()=>{prefs.level=b.dataset.level;store('yd-prefs',prefs);setupView();});
  for(const [id,value] of [['host-tab','create'],['join-tab','join']]) $(id).onclick=()=>{entry=value;setFormError();setupView();};
  $('setup').onsubmit=e=>{e.preventDefault();if(roomMode())void enterRoom();else startLocal();};
  $('resume').onclick=()=>{if(roomMode())void enterRoom(true);else startLocal(true);};
  const clockDialog=$('clock-dialog');
  for (const trigger of all('[data-edit-clock]')) trigger.onclick=()=>{
    if (screen!=='lobby' || busy || (roomMode() && entry==='join')) return;
    $('match-minutes').value=prefs.clock.matchMinutes;
    $('turn-seconds').value=prefs.clock.turnSeconds;
    $('clock-error').hidden=true;
    for (const input of [$('match-minutes'),$('turn-seconds')]) input.removeAttribute('aria-invalid');
    clockDialog.showModal();
    const input=trigger.dataset.editClock==='turnSeconds'?$('turn-seconds'):$('match-minutes');
    input.focus();input.select();
  };
  $('clock-close').onclick=()=>clockDialog.close();
  $('clock-form').onsubmit=event=>{
    event.preventDefault();
    const clock={}, fields={matchMinutes:$('match-minutes'),turnSeconds:$('turn-seconds')};
    for (const [key,input] of Object.entries(fields)) {
      const value=normDigits(input.value.trim());
      clock[key]=/^\d+$/.test(value)?Number(value):NaN;
      input.setAttribute('aria-invalid',String(!Number.isInteger(clock[key]) || clock[key]<1 || clock[key]>game.CLOCK_LIMITS[key]));
    }
    if (!game.validClock(clock)) {
      $('clock-error').hidden=false;clockDialog.querySelector('[aria-invalid=true]').focus();return;
    }
    prefs.clock=clock;store('yd-prefs',prefs);clockDialog.close();setupView();
  };
  $('room-input').oninput=()=>{
    const input=$('room-input');
    input.value=cleanCode(input.value).slice(0,6);
  };
  $('room-input').onpaste=e=>{
    const content=e.clipboardData?.getData('text')||'';
    const match=Array.from(content.toUpperCase().matchAll(/(?:^|[^A-Z0-9])([A-HJ-NP-Z2-9]{6})(?![A-Z0-9])/g)).at(-1);
    const param=content.match(/[#?&]room=([A-HJ-NP-Z2-9]{6})(?![a-z0-9])/i);
    if(param||match) {
      e.preventDefault();
      $('room-input').value=(param||match)[1].toUpperCase();
    }
  };
  $('copy-room').onclick=()=>copyText($('wait-code'));
  $('copy-invitation').onclick=()=>copyText($('invitation'));
  $('share-room').onclick=async()=>{
    if(!currentRoom)return;
    const code=currentRoom.code;
    const message='Yarya Damane · '+text('roomCode')+' '+code;
    const payload={title:'Yarya Damane',text:message};
    // A public page can be opened directly. A file path or a private origin is never sent.
    if(location.protocol==='https:' && /\.[a-z]{2,}$/i.test(location.hostname) && !/\.(local|internal|lan)$/i.test(location.hostname)) {
      const target=new URL(location.href);
      target.search='';target.hash='room='+code;
      payload.url=target.href;
    }
    if(navigator.share) {
      try {await navigator.share(payload);return;}
      catch(error) {if(error.name==='AbortError') return;}
    }
    $('invite-box').hidden=false;
    $('invitation').value=message+(payload.url?' '+payload.url:'');
    await copyText($('invitation'));
  };
  $('wait-lobby').onclick=()=>lobby();
  $('cancel-room').onclick=()=>void onlineAction('cancel');
  $('to-lobby').onclick=()=>lobby();
  $('resign').onclick=()=>openDialog('resign');
  $('confirm-resign').onclick=()=>{
    closeDialog();if(!state)return;
    if(roomMode()){void onlineAction('resign');return;}
    const before=state.revision;game.resign(state,mode==='local'?state.turn:mySide,Date.now());positionChanged(before);
  };
  $('new-game').onclick=()=>lobby(true);
  function selectMode(next) {
    mode=next;roomClock=null;
    currentRoom=roomMode()?savedOnline:null;
    setFormError();
    setupView();
  }
  async function copyText(element) {
    const isInput=element instanceof HTMLInputElement;
    const value=(isInput?element.value:element.textContent).trim();
    if (!value) return;
    try {
      if (!navigator.clipboard?.writeText) throw Error();
      await navigator.clipboard.writeText(value);
      toast(isInput?'inviteCopied':'copied');return;
    } catch { /* Fall through to native text selection. */ }
    if(isInput) {element.focus();element.select();}
    else {
      const range=document.createRange();range.selectNodeContents(element);
      const selection=window.getSelection();
      selection.removeAllRanges();selection.addRange(range);
    }
    let copied=false;
    try {copied=document.execCommand('copy');} catch {}
    toast(copied?(isInput?'inviteCopied':'copied'):'manualCopy');
  }
  function captureView() {
    if (busy || tableRoom.composing() || linkRequest || $('clock-dialog').open || channel?.pending) return false;
    const extra=companionSnapshot();
    if (extra===false) return false;
    const snapshot={url:location.href,stamp:Date.now(),screen,mode,entry,dialogKind,selected,extra,
      form:['name','room-input','local1','local2'].map(id=>$(id).value)};
    if (screen!=='lobby') {
      if (roomMode()) {
        if(!currentRoom) return false;
        snapshot.room={code:currentRoom.code};
      } else if (state) {
        saveLocal();snapshot.local=savedLocal;
      }
    }
    store('yd-return-view',snapshot,true);
    return load('yd-return-view',true)?.stamp===snapshot.stamp;
  }
  function restoreView() {
    let saved=load('yd-return-view',true);
    store('yd-return-view',null,true);
    if(saved?.url!==location.href || !['online','ai','local'].includes(saved.mode)) saved=null;
    const params=new URL(location.href).searchParams;
    if(!saved) {
      const fragment=new URLSearchParams(location.hash.slice(1));
      const code=cleanCode(fragment.get('room')||params.get('room')||'');
      if(DamaneCloud.roomCode.test(code)) {
        entry='join';$('room-input').value=code;selectMode('online');
      }
      return;
    }
    entry=saved.entry==='join'?'join':'create';
    if(Array.isArray(saved.form)) ['name','room-input','local1','local2'].forEach((id,i)=>$(id).value=saved.form[i] || '');
    selectMode(saved.mode);
    if(roomMode() && saved.room?.code===currentRoom?.code && currentRoom && saved.room) {
      if(saved.screen==='match'||saved.screen==='waiting') void enterRoom(true);
    } else if(!roomMode() && saved.screen==='match' && saved.local?.mode===mode && validMatch(saved.local.state)) {
      const revision=saved.local.state.revision;
      savedLocal=saved.local;startLocal(true);
      if (state.revision===revision && Number.isInteger(saved.selected) &&
          options.some(path=>path.from===saved.selected)) {selected=saved.selected;drawBoard();}
    }
    if((saved.dialogKind==='settings'||saved.dialogKind==='rules') && !state?.result) openDialog(saved.dialogKind);
    if(saved.extra && Object.hasOwn(companions,saved.extra.key)) showCompanion(saved.extra.key,'local',saved.extra);
  }
  const companions = {
    bingo: {link:'bingo-link', page:'offline/bingo/index.html', title:'bingo', icon:'assets/icon-180.png'},
    profile: {link:'author-link', page:'offline/profile/index.html', title:'about', icon:'bizhar-180.png'}
  };
  let activeCompanion = null, linkRequest = null, linkTimer = 0;

  function cancelLinkRequest() {
    const request = linkRequest;
    linkRequest = null;
    request?.abort();
    $('link-status').hidden = true;
  }

  function companionSnapshot() {
    if (!activeCompanion) return null;
    if (activeCompanion.source === 'live') return false;
    try {
      const frame = $('companion-frame').contentWindow;
      if (frame.document.readyState !== 'complete') return false;
      if (activeCompanion.key === 'bingo') {
        const bingo = frame.DamaneBingoOffline?.snapshot();
        return bingo ? {key:'bingo', bingo} : false;
      }
      const page = frame.location.pathname.split('/').pop();
      if (!['index.html','about.html','contact.html','skills.html'].includes(page) ||
          frame.document.activeElement?.matches('input,textarea,select,[contenteditable=true]')) return false;
      return {key:'profile', page, scroll:frame.scrollY};
    } catch { return false; }
  }

  function canSwitchToWebsite() {
    if (!activeCompanion?.loaded) return false;
    const frame = $('companion-frame').contentWindow;
    try {
      if (activeCompanion.key === 'bingo') return !!frame.DamaneBingoOffline?.snapshot();
      return !frame.document.querySelector('dialog[open]') &&
        !frame.document.activeElement?.matches('input,textarea,select,[contenteditable=true]');
    } catch {
      if (location.protocol !== 'file:') return false;
      // Raw files can have separate origins. Ask only whether the local editor is idle.
      return new Promise(resolve => {
        const channel = new MessageChannel();
        const finish = ready => {
          clearTimeout(timer);
          channel.port1.close();
          resolve(ready === true);
        };
        const timer = setTimeout(() => finish(false), 700);
        channel.port1.onmessage = event => finish(event.data);
        try { frame.postMessage('damane-ready-to-switch', '*', [channel.port2]); }
        catch { finish(false); }
      });
    }
  }

  function scheduleLinkCheck(delay) {
    clearTimeout(linkTimer);
    if (activeCompanion && !document.hidden)
      linkTimer = setTimeout(syncCompanion, delay);
  }

  function showCompanion(key, source, restored = null) {
    const item = companions[key], dialog = $('companion-dialog');
    if (!activeCompanion) activeCompanion = {key, local:restored};
    const view = activeCompanion;
    if (view.source === 'local') view.local = companionSnapshot() || view.local;
    view.source = source;
    view.misses = 0;
    view.loaded = false;
    const local = source === 'local', saved = view.local;
    let url = local ? item.page : $(item.link).href;
    if (local && key === 'profile' && ['index.html','about.html','contact.html','skills.html'].includes(saved?.page))
      url = 'offline/profile/' + saved.page;

    // A fresh frame starts its own history for each switch and releases the previous game's audio.
    const oldFrame = $('companion-frame'), frame = oldFrame.cloneNode(false);
    frame.title = text(item.title);
    frame.src = url;
    frame.addEventListener('load', () => {
      if (frame !== $('companion-frame')) return;
      view.loaded = true;
      if (!local || !saved) return;
      try {
        if (key === 'bingo') frame.contentWindow.DamaneBingoOffline?.restore(saved.bingo);
        else frame.contentWindow.scrollTo(0, Number(saved.scroll) || 0);
      } catch { /* Local files can have isolated origins. */ }
    }, {once:true});
    oldFrame.replaceWith(frame);
    $('companion-title').textContent = frame.title;
    if (!dialog.open) dialog.showModal();
    scheduleLinkCheck(restored ? 0 : local ? 12000 : 30000);
  }

  function closeCompanion() {
    clearTimeout(linkTimer);
    cancelLinkRequest();
    activeCompanion = null;
    $('companion-dialog').close();
    const oldFrame = $('companion-frame'), empty = oldFrame.cloneNode(false);
    empty.removeAttribute('src');
    oldFrame.replaceWith(empty);
  }

  // Some local-file viewers cannot read cross-origin response headers. A real image
  // from the same published site also distinguishes a working site from a captive portal.
  function probeIcon(url, signal) {
    return new Promise(resolve => {
      if (signal.aborted) { resolve(false); return; }
      const icon = new Image();
      const finish = ok => {
        icon.onload = icon.onerror = null;
        signal.removeEventListener('abort', abort);
        icon.removeAttribute('src');
        resolve(ok);
      };
      const abort = () => finish(false);
      signal.addEventListener('abort', abort, {once:true});
      icon.referrerPolicy = 'no-referrer';
      icon.onload = () => finish(icon.naturalWidth > 0);
      icon.onerror = abort;
      url.searchParams.set('damane-check', Date.now());
      icon.src = url.href;
    });
  }

  async function websiteAvailable(key) {
    const item = companions[key], href = $(item.link).href, request = new AbortController();
    linkRequest = request;
    const timeout = setTimeout(() => request.abort(), 4000);
    let online = false;
    try {
      const options = {method:'HEAD', mode:'cors', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer', signal:request.signal};
      let response = await fetch(href, options);
      if (response.status === 405 || response.status === 501)
        response = await fetch(href, {...options, method:'GET'});
      online = response.ok && new URL(response.url).origin === new URL(href).origin;
    } catch {
      if (navigator.onLine && !request.signal.aborted)
        online = await probeIcon(new URL(item.icon, href), request.signal);
    } finally {
      clearTimeout(timeout);
      request.abort();
    }
    if (linkRequest !== request) return null;
    linkRequest = null;
    return navigator.onLine && online;
  }

  async function syncCompanion() {
    const view = activeCompanion;
    if (!view || document.hidden) return;
    if (!navigator.onLine) {
      cancelLinkRequest();
      if (view.source === 'live') showCompanion(view.key, 'local');
      else scheduleLinkCheck(12000);
      return;
    }
    if (view.checking || linkRequest) return;
    view.checking = true;
    try {
      if (view.source === 'local') {
        const ready = await canSwitchToWebsite();
        if (activeCompanion !== view || document.hidden) return;
        if (!ready) { scheduleLinkCheck(1500); return; }
      }
      const online = await websiteAvailable(view.key);
      if (activeCompanion !== view || document.hidden) return;
      if (online === null) { scheduleLinkCheck(2000); return; }
      if (online && view.source === 'local') {
        const ready = await canSwitchToWebsite();
        if (activeCompanion !== view || document.hidden) return;
        if (ready && navigator.onLine) showCompanion(view.key, 'live');
        else scheduleLinkCheck(1500);
        return;
      }
      if (!online && view.source === 'live') {
        // A dropped connection may leave navigator.onLine true. Confirm before interrupting play.
        if (++view.misses >= 2 || !navigator.onLine) showCompanion(view.key, 'local');
        else scheduleLinkCheck(2000);
        return;
      }
      view.misses = 0;
      scheduleLinkCheck(view.source === 'live' ? 30000 : 12000);
    } finally { view.checking = false; }
  }

  async function openDestination(event) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    cancelLinkRequest();
    const key = event.currentTarget.dataset.companion;
    if (!navigator.onLine) { showCompanion(key, 'local'); return; }
    $('link-status').textContent = text('openingLink');
    $('link-status').hidden = false;
    const online = await websiteAvailable(key);
    if (online === null || dialogKind !== 'settings') return;
    $('link-status').hidden = true;
    showCompanion(key, online ? 'live' : 'local');
  }

  for (const item of Object.values(companions)) $(item.link).addEventListener('click', openDestination);
  $('close-companion').onclick = closeCompanion;
  $('companion-dialog').addEventListener('cancel', event => { event.preventDefault(); closeCompanion(); });
  window.addEventListener('online', syncCompanion);
  window.addEventListener('offline', syncCompanion);
  window.addEventListener('pageshow', syncCompanion);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncCompanion(); });
  function onReturn() {
    if(document.hidden)return;
    tick();
    if(roomMode() && screen!=='lobby'){schedulePoll(0);if(!mySide && channel)void channel.presence().catch(()=>{});}
  }

  window.addEventListener('online',onReturn);
  window.addEventListener('offline',()=>{if(roomMode() && screen!=='lobby'){connected=false;if(state)render(false);else setWaitError('reconnecting');}});
  window.addEventListener('pagehide',leaveAudience);
  window.addEventListener('hashchange',()=>{
    const code=cleanCode(new URLSearchParams(location.hash.slice(1)).get('room')||'');
    if(!DamaneCloud.roomCode.test(code)) {queuedInvitation='';return;}
    if(screen==='lobby' && !busy) {
      entry='join';$('room-input').value=code;selectMode('online');return;
    }
    // Preserve a game in progress. A new invitation can replace an already finished board.
    queuedInvitation=code;
    if(state?.result && !busy) lobby(true);
  });
  document.addEventListener('visibilitychange',onReturn);window.addEventListener('pageshow',event=>{if(event.persisted) store('yd-return-view',null,true);onReturn();});
  for(const name of ['gesturestart','gesturechange','gestureend']) document.addEventListener(name,e=>e.preventDefault(),{passive:false});
  document.addEventListener('touchmove',e=>{if(e.touches.length>1)e.preventDefault();},{passive:false});
  document.addEventListener('dblclick',e=>{if(!e.target.closest('input'))e.preventDefault();},{passive:false});
  document.addEventListener('wheel',e=>{if(e.ctrlKey)e.preventDefault();},{passive:false});
  $('name').value=prefs.name;$('local1').value=prefs.local1;$('local2').value=prefs.local2;
  initBoards();showPhoto();applyLanguage();restoreView();setInterval(tick,150);
  startDamaneUpdates({captureView,onReachable:onReturn,onAvailability:key=>{
    $('offline-readiness').dataset.i18n=key;$('offline-readiness').textContent=text(key);
  }});
})();
