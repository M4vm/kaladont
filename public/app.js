const socket = io();
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

let me = loadSession();      // { code, playerId, token }
let state = null;            // last snapshot from the server
let clockOffset = 0;         // server time - local time
let warnedTurn = null;       // turnId we already played the 10s warning for
let lastTurnId = null;
let formMode = 'join';

// ---------------------------------------------------------------- session
function loadSession() {
  try { return JSON.parse(sessionStorage.getItem('kaladont') || 'null'); } catch { return null; }
}
function saveSession(s) {
  me = s;
  try {
    if (s) sessionStorage.setItem('kaladont', JSON.stringify(s));
    else sessionStorage.removeItem('kaladont');
  } catch {}
}
try { const n = localStorage.getItem('kaladont-name'); if (n) $('#in-name').value = n; } catch {}

// ---------------------------------------------------------------- screens
function show(name) {
  $$('.screen').forEach((s) => (s.hidden = s.id !== `screen-${name}`));
}
function goHome() {
  saveSession(null);
  state = null;
  show('home');
}

function openForm(mode) {
  formMode = mode;
  $('#form-title').textContent = mode === 'host' ? 'Host lobby' : 'Join lobby';
  $('#form-submit').textContent = mode === 'host' ? 'Create lobby' : 'Join';
  $('#code-field').hidden = mode === 'host';
  $('#form-error').textContent = '';
  show('form');
  (mode === 'join' ? $('#in-code') : $('#in-name')).focus();
}

$('#go-join').onclick = () => openForm('join');
$('#go-host').onclick = () => openForm('host');
$$('[data-back]').forEach((b) => (b.onclick = () => show('home')));
$$('[data-leave]').forEach((b) => (b.onclick = () => {
  socket.emit('leave');
  goHome();
}));

$('#in-code').addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
});

$('#entry-form').onsubmit = (e) => {
  e.preventDefault();
  const name = $('#in-name').value.trim();
  const code = $('#in-code').value.trim();
  if (formMode === 'join' && code.length !== 4) return ($('#form-error').textContent = 'Lobby codes are 4 letters');
  if (!name) return ($('#form-error').textContent = 'Pick a username');
  try { localStorage.setItem('kaladont-name', name); } catch {}
  socket.emit(formMode, { name, code }, (res) => {
    if (!res.ok) return ($('#form-error').textContent = res.error);
    saveSession({ code: res.code, playerId: res.playerId, token: res.token });
  });
};

// ---------------------------------------------------------------- mute
function renderMute() {
  const waves = Sounds.muted
    ? '<path d="M16 9l5 6M21 9l-5 6"/>'
    : '<path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>';
  $('#mute').innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/>${waves}</svg>`;
}
$('#mute').onclick = () => { Sounds.toggle(); renderMute(); };
renderMute();

// ---------------------------------------------------------------- socket
socket.on('connect', () => {
  if (!me) return;
  socket.emit('rejoin', { code: me.code, token: me.token }, (res) => {
    if (!res.ok) { goHome(); toast('Your previous lobby is gone'); }
  });
});

socket.on('kicked', () => { goHome(); toast('You were removed from the lobby'); });

socket.on('state', (s) => {
  clockOffset = s.now - Date.now();
  state = s;
  render();
});

socket.on('event', (ev) => {
  const mine = me && ev.playerId === me.playerId;
  switch (ev.type) {
    case 'join':
      if (!mine) { Sounds.play('join'); toast(`${ev.name} joined`); }
      break;
    case 'leave':
      Sounds.play('leave'); toast(`${ev.name} left`);
      break;
    case 'correct':
      Sounds.play('correct');
      break;
    case 'wrong':
      Sounds.play('wrong');
      if (mine) shake();
      else toast(`${ev.name}: "${ev.word}" ✗`, 'bad');
      break;
    case 'eliminated':
      Sounds.play('eliminated');
      toast(ev.reason === 'timeout' ? `${ev.name} ran out of time!` : ev.reason === 'left' ? `${ev.name} left the game` : `${ev.name} gave up`, 'bad');
      break;
    case 'kaladont':
      Sounds.play('kaladont');
      toast(`Kaladont — ${ev.by} knocked out ${ev.name}`, 'big');
      break;
    case 'win':
      setTimeout(() => Sounds.play('win'), 400);
      break;
  }
});

// ---------------------------------------------------------------- render
function render() {
  if (!state || !me) return;
  if (state.phase === 'lobby') renderLobby();
  else renderGame();
}

const isHost = () => state && me && state.hostId === me.playerId;

function playerItem(p, extra) {
  const li = document.createElement('li');
  const name = document.createElement('span');
  name.className = 'pname';
  name.textContent = p.name;
  li.append(name);
  if (p.id === state.hostId) li.append(badge('host'));
  if (p.id === me.playerId) li.append(badge('you'));
  if (p.connected === false) { li.classList.add('away'); li.append(badge('reconnecting…')); }
  if (extra) li.append(extra);
  return li;
}
// A word with its last two letters under the highlighter.
function highlighted(word, tail) {
  if (!tail || !word.endsWith(tail)) return [document.createTextNode(word)];
  const mark = document.createElement('mark');
  mark.textContent = tail;
  return [document.createTextNode(word.slice(0, -tail.length)), mark];
}
function badge(text) {
  const b = document.createElement('span');
  b.className = 'badge';
  b.textContent = text;
  return b;
}

function renderLobby() {
  show('lobby');
  $('#over').hidden = true;
  $('#lobby-code').textContent = state.code;

  const list = $('#lobby-players');
  list.replaceChildren(...state.players.map((p) => {
    let kick = null;
    if (isHost() && p.id !== me.playerId) {
      kick = document.createElement('button');
      kick.className = 'link danger small kick';
      kick.textContent = 'Kick';
      kick.onclick = () => socket.emit('kick', { playerId: p.id });
    }
    return playerItem(p, kick);
  }));
  $('#player-count').textContent = `${state.players.length}`;

  const s = state.settings;
  const host = isHost();
  for (const el of ['#set-time', '#set-min', '#set-mode', '#set-kaladont', '#set-custom']) $(el).disabled = !host;
  const slangApplies = s.wordMode === 'dictionary';
  $('#set-slang').disabled = !host || !slangApplies;
  $('#set-slang').checked = s.slang;
  $('#slang-row').classList.toggle('inactive', !slangApplies);
  $('#slang-hint').textContent = slangApplies ? '— kinta, keva, smor, žurka, pljuga…' : '— only with the dictionary';
  $('#set-time').value = String(s.timeLimit);
  $('#set-min').value = String(s.minLength);
  $('#set-mode').value = s.wordMode;
  $('#set-mode').querySelector('[value="dictionary"]').disabled = !state.hasDictionary;
  $('#set-kaladont').checked = s.kaladontRule;
  if (document.activeElement !== $('#set-custom')) $('#set-custom').value = s.customWords.join(', ');
  $('#custom-count').textContent = s.customWords.length ? `(${s.customWords.length})` : '';
  $('#settings-note').textContent = host ? '' : '(host only)';
  $('#start-btn').hidden = !host;
  $('#wait-host').hidden = host;
}

function sendSettings(patch) {
  socket.emit('settings', patch);
}
$('#set-time').onchange = (e) => sendSettings({ timeLimit: Number(e.target.value) });
$('#set-min').onchange = (e) => sendSettings({ minLength: Number(e.target.value) });
$('#set-mode').onchange = (e) => sendSettings({ wordMode: e.target.value });
$('#set-kaladont').onchange = (e) => sendSettings({ kaladontRule: e.target.checked });
$('#set-slang').onchange = (e) => sendSettings({ slang: e.target.checked });
// Send custom words shortly after the host stops typing (and on blur), so the
// count and everyone else's view stay current while the box is still focused.
let customTimer = null;
$('#set-custom').oninput = (e) => {
  clearTimeout(customTimer);
  customTimer = setTimeout(() => sendSettings({ customWords: e.target.value }), 400);
};
$('#set-custom').onchange = (e) => {
  clearTimeout(customTimer);
  sendSettings({ customWords: e.target.value });
};

$('#start-btn').onclick = () => {
  // Commit any custom words still being typed before starting.
  if (document.activeElement === $('#set-custom')) sendSettings({ customWords: $('#set-custom').value });
  $('#lobby-error').textContent = '';
  socket.emit('start', {}, (res) => { if (!res.ok && res.error) $('#lobby-error').textContent = res.error; });
};

// navigator.clipboard only exists on HTTPS or localhost. Friends reach the game
// over plain http://<ip>, so fall back to the older execCommand copy there.
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  ta.remove();
  return ok;
}

$$('.code-chip').forEach((chip) => (chip.onclick = async () => {
  if (!state?.code) return;
  const ok = await copyText(state.code);
  toast(ok ? `Code ${state.code} copied` : `Couldn't copy, the code is ${state.code}`);
}));

function renderGame() {
  show('game');
  const g = state.game;
  $('#game-code').textContent = state.code;
  const myTurn = state.phase === 'playing' && g.currentId === me.playerId;

  // Turn order strip
  $('#turn-order').replaceChildren(...g.order.map((p) => {
    const li = document.createElement('li');
    li.textContent = p.name;
    if (!p.alive) li.classList.add('out');
    if (p.id === g.currentId && state.phase === 'playing') li.classList.add('now');
    if (p.id === me.playerId) li.classList.add('me');
    return li;
  }));

  // Current word with its last two letters highlighted
  const cw = $('#current-word');
  cw.classList.toggle('empty', !g.currentWord);
  if (g.currentWord) {
    cw.replaceChildren(...highlighted(g.currentWord, g.need));
    $('#stage-label').textContent = 'Current word';
  } else {
    cw.replaceChildren(document.createTextNode('—'));
    $('#stage-label').textContent = 'New round';
  }

  const current = g.order.find((p) => p.id === g.currentId);
  const amSpectator = !g.order.some((p) => p.id === me.playerId);
  const amOut = !amSpectator && !g.order.find((p) => p.id === me.playerId).alive;
  $('#turn-msg').textContent = state.phase !== 'playing' ? ''
    : myTurn ? (g.currentWord ? `Your turn — start with "${g.need}"` : 'Your turn — say any word')
    : `${current?.name ?? '?'} is thinking…${amOut ? ' (you\'re out)' : amSpectator ? ' (watching — you\'ll play next round)' : ''}`;
  $('#turn-msg').classList.toggle('mine', myTurn);

  const input = $('#in-word');
  $('#word-form').hidden = !myTurn;
  $('#giveup').hidden = !myTurn;
  if (!myTurn) $('#word-error').textContent = '';
  input.placeholder = g.currentWord ? `${g.need}…` : 'any word';
  if (g.turnId !== lastTurnId) {
    lastTurnId = g.turnId;
    input.value = '';
    $('#word-error').textContent = '';
    if (myTurn) {
      input.focus();
      setTimeout(() => Sounds.play('yourTurn'), 350);
    }
  }

  // History (newest first)
  $('#history').replaceChildren(...g.history.slice().reverse().map((h) => {
    const li = document.createElement('li');
    if (h.type === 'word') {
      const w = document.createElement('b');
      w.replaceChildren(...highlighted(h.word, h.tail));
      const n = document.createElement('span');
      n.className = 'who';
      n.textContent = h.name;
      li.append(w, n);
    } else {
      li.className = 'out-line';
      const why = { timeout: 'ran out of time', gaveup: 'gave up', left: 'left', kaladont: `was knocked out by ${h.by}'s kaladont` }[h.reason];
      li.textContent = `${h.name} ${why}`;
    }
    return li;
  }));
  if (!g.history.length) {
    const li = document.createElement('li');
    li.className = 'empty-note';
    li.textContent = 'No words yet';
    $('#history').append(li);
  }

  // Game over
  $('#over').hidden = state.phase !== 'over';
  if (state.phase === 'over') {
    $('#winner-name').textContent = g.winnerName ? `${g.winnerName}${g.winnerId === me.playerId ? ' (you)' : ''}` : 'Nobody';
    const count = g.history.filter((h) => h.type === 'word').length;
    $('#over-stats').textContent = `${count} word${count === 1 ? '' : 's'} played`;
    $('#to-lobby').hidden = !isHost();
    $('#over-wait').hidden = isHost();
  }
  tick();
}

$('#to-lobby').onclick = () => socket.emit('toLobby');

$('#word-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $('#in-word');
  const word = input.value.trim();
  if (!word) return;
  socket.emit('word', { word }, (res) => {
    if (!res.ok) {
      $('#word-error').textContent = res.reason;
      input.select();
    }
  });
};
$('#giveup').onclick = () => {
  if (confirm('Give up and leave this round?')) socket.emit('giveup');
};

// ---------------------------------------------------------------- timer
function tick() {
  const g = state?.game;
  const timer = $('#timer');
  if (!g || state.phase !== 'playing' || !g.turnEndsAt) { timer.hidden = true; return; }
  timer.hidden = false;
  const total = state.settings.timeLimit * 1000;
  const left = Math.max(0, g.turnEndsAt - (Date.now() + clockOffset));
  $('#timer-fill').style.transform = `scaleX(${left / total})`;
  $('#timer-text').textContent = Math.ceil(left / 1000);
  timer.classList.toggle('low', left <= 10_000);
  if (left <= 10_000 && left > 0 && total > 10_000 && warnedTurn !== g.turnId) {
    warnedTurn = g.turnId;
    Sounds.play('tenLeft');
  }
}
setInterval(tick, 100);

// ---------------------------------------------------------------- feedback
function toast(text, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = text;
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('fade'), kind === 'big' ? 2600 : 1800);
  setTimeout(() => t.remove(), kind === 'big' ? 3000 : 2200);
}
function shake() {
  const f = $('#word-form');
  f.classList.remove('shake');
  void f.offsetWidth;
  f.classList.add('shake');
}

show(me ? 'lobby' : 'home');
