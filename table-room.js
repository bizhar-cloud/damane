'use strict';

/* Room controls share the board's live snapshot. Chat and draw messages never consume a move. */
window.createDamaneTableRoom = function ({text, playerName, sendChat, offerDraw, replyDraw, reportError}) {
  const $ = id => document.getElementById(id);
  const input = $('chat-input'), log = $('chat-log'), picker = $('emoji-choices');
  const draw = $('draw-dialog'), audience = $('audience-dialog');
  let view = null, generation = 0, lastPrompt = '', lastRoster = '', lastLog = '';
  let sending = false, drawing = false, draft = null, chatError = '';
  let lastReply = '', noticeTimer = 0;

  function newId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  function hidePicker() {
    picker.hidden = true;
    $('emoji-toggle').setAttribute('aria-expanded','false');
  }
  function reset() {
    generation++;
    view = null;
    clearTimeout(noticeTimer);
    noticeTimer = 0;
    lastReply = '';
    lastPrompt = lastRoster = lastLog = chatError = '';
    sending = drawing = false;
    draft = null;
    input.value = '';
    log.replaceChildren();
    hidePicker();
    if (draw.open) draw.close();
    if (audience.open) audience.close();
    for (const id of ['table-chat','draw-notice','audience-button','offer-draw']) $(id).hidden = true;
    $('draw-error').hidden = true;
  }
  function renderAudience() {
    const button = $('audience-button');
    button.hidden = !view.room;
    if (!view.room) return;
    const names = view.audience, label = text('spectators') + ' · ' + names.length;
    $('audience-count').textContent = names.length;
    button.setAttribute('aria-label',label);
    button.title = label;
    const fingerprint = JSON.stringify(names);
    if (fingerprint === lastRoster) return;
    lastRoster = fingerprint;
    $('audience-empty').hidden = names.length > 0;
    $('audience-list').replaceChildren(...names.map(name => {
      const row = document.createElement('li');
      row.dir = 'auto';
      row.textContent = name;
      return row;
    }));
  }
  $('audience-button').onclick = () => audience.showModal();
  $('audience-close').onclick = () => audience.close();

  function renderLog() {
    const messages = view.messages;
    const lang = document.documentElement.lang;
    const fingerprint = JSON.stringify([lang, messages.length, messages.at(-1)?.side, messages.at(-1)?.id]);
    if (fingerprint === lastLog) return;
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 18 || messages.at(-1)?.side === view.side;
    // Maintain existing nodes and scroll position when a new message arrives.
    const keyOf = m => [lang,m.side,m.id].join('-');
    const keys = new Set(messages.map(keyOf));
    for (const row of Array.from(log.children)) if (!keys.has(row.dataset.key)) row.remove();
    const existing = new Set(Array.from(log.children, row => row.dataset.key));
    const format = new Intl.DateTimeFormat(lang,{hour:'2-digit',minute:'2-digit'});
    for (const m of messages) {
      const key = keyOf(m);
      if (existing.has(key)) continue;
      const row = document.createElement('li'), head = document.createElement('div');
      const sender = document.createElement('bdi'), time = document.createElement('time'), body = document.createElement('p');
      row.className = m.side === view.side ? 'own-message' : 'other-message';
      row.dataset.key = key;
      sender.textContent = playerName(m.side);
      time.dateTime = new Date(m.at).toISOString();
      time.textContent = format.format(m.at);
      head.append(sender,time);
      body.dir = 'auto';
      body.textContent = m.text;
      row.append(head,body);
      log.append(row);
    }
    log.hidden = !messages.length;
    if (follow) log.scrollTop = log.scrollHeight;
    lastLog = fingerprint;
  }
  function compose() {
    if (!view) return;
    const length = Array.from(input.value.trim()).length;
    const error = length > 280 ? 'invalidChat' : chatError;
    $('chat-error').hidden = !error;
    $('chat-error').textContent = error ? text(error) : '';
    $('chat-send').disabled = sending || !view.connected || !length || length > 280;
    input.setAttribute('aria-invalid',String(length > 280));
  }
  function renderChat() {
    const visible = view.room && view.started && view.side !== 0;
    $('table-chat').hidden = !visible;
    if (!visible) return;
    log.setAttribute('aria-label',text('tableChat'));
    picker.setAttribute('aria-label',text('emoji'));
    renderLog();
    compose();
  }
  input.maxLength = 560;
  input.oninput = () => { chatError = ''; compose(); };
  for (const emoji of ['👍','👏','😊','🤝','🎉','🤔','😮','❤️']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = emoji;
    b.onclick = () => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      input.setRangeText(emoji,start,end,'end');
      hidePicker();
      input.focus();
      chatError = '';
      compose();
    };
    picker.append(b);
  }
  $('emoji-toggle').onclick = () => {
    picker.hidden = !picker.hidden;
    $('emoji-toggle').setAttribute('aria-expanded',String(!picker.hidden));
    if (!picker.hidden) picker.firstElementChild.focus({preventScroll:true});
  };
  picker.onkeydown = e => {
    if (e.key === 'Escape') { hidePicker(); $('emoji-toggle').focus(); }
  };
  $('chat-form').onsubmit = async e => {
    e.preventDefault();
    if (!view?.room || !view.side || !view.connected || $('chat-send').disabled) return;
    const raw = input.value, message = raw.trim(), session = generation;
    if (!draft || draft.text !== message) draft = {id:newId(), text:message};
    sending = true;
    chatError = '';
    hidePicker();
    compose();
    try {
      await sendChat(draft);
      if (generation !== session) return;
      if (input.value === raw) input.value = '';
      draft = null;
    } catch (err) {
      if (generation === session) chatError = err.message;
    } finally {
      if (generation === session) { sending = false; compose(); }
    }
  };

  function renderDraw() {
    const {room, side, started, finished, connected, offer, reply} = view;
    const visible = started && !finished && (view.shared || (room && side !== 0));
    const button = $('offer-draw'), notice = $('draw-notice');
    button.hidden = !visible;
    const incoming = !!offer && (view.shared || offer.from !== side);
    button.disabled = !connected || drawing || (!!offer && !incoming);
    const label = text(incoming ? 'answerDraw' : 'offerDraw');
    button.title = label;
    button.setAttribute('aria-label',label);
    button.classList.toggle('pending',!!offer);
    if (reply && reply.id !== lastReply) {
      lastReply = reply.id;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => {
        noticeTimer = 0;
        renderDraw();
      },10000);
    }
    let message = '';
    if (visible && offer && !incoming && connected) message = text('drawWaiting',{name:playerName(3-offer.from)});
    else if (visible && !offer && reply && !reply.accept && noticeTimer) message = text('drawDeclined',{name:playerName(reply.by)});
    if (notice.textContent !== message) notice.textContent = message;
    notice.hidden = !message;
    if (!visible || !incoming) {
      if (draw.open) draw.close();
      lastPrompt = '';
      return;
    }
    $('draw-parties').textContent = text('drawFrom',{from:playerName(offer.from),to:playerName(3-offer.from)});
    $('draw-offline').hidden = connected;
    draw.querySelector('.draw-actions').hidden = !connected;
    $('draw-yes').disabled = $('draw-no').disabled = drawing || !connected;
    if (lastPrompt !== offer.id) {
      lastPrompt = offer.id;
      $('draw-error').hidden = true;
      if (!draw.open) draw.showModal();
    }
  }
  async function submitDraw(send) {
    if (!view?.connected || drawing) return;
    const session = generation;
    drawing = true;
    renderDraw();
    try { await send(); }
    catch (err) {
      if (generation !== session) return;
      if (draw.open) {
        $('draw-error').textContent = text(err.message);
        $('draw-error').hidden = false;
      } else reportError(err.message);
    }
    finally { if (generation === session) { drawing = false; renderDraw(); } }
  }
  $('offer-draw').onclick = () => {
    if (!view || $('offer-draw').disabled || $('offer-draw').hidden) return;
    if (view.offer) {
      if (!draw.open) draw.showModal();
      return;
    }
    void submitDraw(() => offerDraw(newId()));
  };
  $('draw-close').onclick = () => draw.close();
  for (const [id,accept] of [['draw-yes',true],['draw-no',false]]) {
    $(id).onclick = () => {
      const offer = view?.offer;
      if (offer) void submitDraw(() => replyDraw(offer.id,accept));
    };
  }
  function render(next) {
    if (next.finished && !view?.finished && audience.open) audience.close();
    view = next;
    renderAudience();
    renderDraw();
    renderChat();
  }
  return {render, reset, composing:() => !!input.value || sending || drawing};
};
