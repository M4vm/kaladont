const path = require('path');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const words = require('./lib/words');

const PORT = Number(process.env.PORT) || 47321;
const RECONNECT_GRACE_MS = 30_000;
const TIME_LIMITS = [0, 15, 20, 30, 45, 60, 90];
const MAX_PLAYERS = 12;

words.loadDictionary();

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const io = new Server(server);

/** @type {Map<string, any>} code -> lobby */
const lobbies = new Map();

// ---------------------------------------------------------------- helpers
function newCode() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += A[crypto.randomInt(26)];
    if (!lobbies.has(c)) return c;
  }
}
const newToken = () => crypto.randomBytes(16).toString('hex');

function cleanName(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 16);
}

function defaultSettings() {
  return {
    timeLimit: 30,
    minLength: 3,
    wordMode: words.hasDictionary() ? 'dictionary' : 'free',
    kaladontRule: true,
    slang: true,
    customWords: [],
  };
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const playerById = (lobby, id) => lobby.players.find((p) => p.id === id);
const nameOf = (lobby, id) => playerById(lobby, id)?.name ?? lobby.game?.names[id] ?? '?';

// What every client sees. Tokens never leave the server.
function snapshot(lobby) {
  const g = lobby.game;
  return {
    code: lobby.code,
    hostId: lobby.hostId,
    phase: lobby.phase,
    hasDictionary: words.hasDictionary(),
    settings: lobby.settings,
    players: lobby.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected })),
    game: g && {
      order: g.order.map((id) => ({ id, name: nameOf(lobby, id), alive: g.alive.has(id) })),
      currentId: g.order[g.turnIdx],
      currentWord: g.currentWord,
      need: g.currentWord ? words.tailText(g.currentWord) : null,
      turnId: g.turnId,
      turnEndsAt: g.turnEndsAt,
      history: g.history.slice(-60),
      winnerId: g.winnerId,
      winnerName: g.winnerId ? nameOf(lobby, g.winnerId) : null,
    },
    now: Date.now(),
  };
}

const broadcast = (lobby) => io.to(lobby.code).emit('state', snapshot(lobby));
const announce = (lobby, ev) => io.to(lobby.code).emit('event', ev);

// ------------------------------------------------------------------- game
function clearTurnTimer(lobby) {
  if (lobby.game?.timer) clearTimeout(lobby.game.timer);
  if (lobby.game) lobby.game.timer = null;
}

function nextAliveIdx(g, fromIdx) {
  for (let step = 1; step <= g.order.length; step++) {
    const idx = (fromIdx + step) % g.order.length;
    if (g.alive.has(g.order[idx])) return idx;
  }
  return fromIdx;
}

function startGame(lobby) {
  const ids = shuffle(lobby.players.filter((p) => p.connected).map((p) => p.id));
  lobby.phase = 'playing';
  lobby.game = {
    order: ids,
    alive: new Set(ids),
    names: Object.fromEntries(ids.map((id) => [id, nameOf(lobby, id)])),
    turnIdx: 0,
    turnId: 0,
    currentWord: null,
    used: new Set(),
    customMap: words.customMapOf(lobby.settings.customWords),
    history: [],
    turnEndsAt: null,
    timer: null,
    winnerId: null,
  };
  announce(lobby, { type: 'start' });
  beginTurn(lobby);
}

function beginTurn(lobby) {
  const g = lobby.game;
  clearTurnTimer(lobby);
  if (g.alive.size <= 1) return endGame(lobby);
  g.turnId++;
  const limit = lobby.settings.timeLimit;
  if (limit > 0) {
    g.turnEndsAt = Date.now() + limit * 1000;
    const turnId = g.turnId;
    g.timer = setTimeout(() => {
      if (lobby.phase === 'playing' && lobby.game === g && g.turnId === turnId) {
        eliminate(lobby, g.order[g.turnIdx], 'timeout');
      }
    }, limit * 1000);
  } else {
    g.turnEndsAt = null;
  }
  broadcast(lobby);
}

// Knock a player out. If it was their turn, the next player opens a fresh round.
function eliminate(lobby, id, reason, byId) {
  const g = lobby.game;
  if (!g || !g.alive.has(id)) return;
  const wasCurrent = g.order[g.turnIdx] === id;
  g.alive.delete(id);
  g.history.push({ type: 'out', name: nameOf(lobby, id), reason, by: byId ? nameOf(lobby, byId) : null });
  announce(lobby, { type: reason === 'kaladont' ? 'kaladont' : 'eliminated', playerId: id, name: nameOf(lobby, id), reason, by: byId ? nameOf(lobby, byId) : null });

  if (g.alive.size <= 1) return endGame(lobby);
  if (wasCurrent) {
    g.turnIdx = nextAliveIdx(g, g.turnIdx);
    g.currentWord = null;
    beginTurn(lobby);
  } else {
    broadcast(lobby);
  }
}

function endGame(lobby) {
  const g = lobby.game;
  clearTurnTimer(lobby);
  g.winnerId = [...g.alive][0] ?? null;
  g.turnEndsAt = null;
  lobby.phase = 'over';
  announce(lobby, { type: 'win', playerId: g.winnerId, name: g.winnerId ? nameOf(lobby, g.winnerId) : null });
  broadcast(lobby);
}

function playWord(lobby, playerId, raw) {
  const g = lobby.game;
  if (lobby.phase !== 'playing' || g.order[g.turnIdx] !== playerId) {
    return { ok: false, reason: "It's not your turn" };
  }
  const res = words.check(raw, {
    previous: g.currentWord,
    used: g.used,
    settings: lobby.settings,
    customMap: g.customMap,
  });
  if (!res.ok) {
    announce(lobby, { type: 'wrong', playerId, name: nameOf(lobby, playerId), word: words.clean(raw).slice(0, 40), reason: res.reason });
    return res;
  }

  g.used.add(res.key);
  g.currentWord = res.word;
  g.history.push({ type: 'word', name: nameOf(lobby, playerId), word: res.word, tail: words.tailText(res.word) });
  announce(lobby, { type: 'correct', playerId, name: nameOf(lobby, playerId), word: res.word });

  if (res.endsNt && lobby.settings.kaladontRule) {
    // KALADONT! Nothing starts with "nt", so the next player is out
    // and the one after them opens a fresh round.
    const victimIdx = nextAliveIdx(g, g.turnIdx);
    const victim = g.order[victimIdx];
    g.turnIdx = victimIdx;
    eliminate(lobby, victim, 'kaladont', playerId);
    return { ok: true };
  }

  g.turnIdx = nextAliveIdx(g, g.turnIdx);
  beginTurn(lobby);
  return { ok: true };
}

// ---------------------------------------------------------------- players
function removePlayer(lobby, id) {
  const p = playerById(lobby, id);
  if (!p) return;
  clearTimeout(p.dropTimer);
  lobby.players = lobby.players.filter((x) => x.id !== id);
  announce(lobby, { type: 'leave', playerId: id, name: p.name });

  if (lobby.players.length === 0) {
    clearTurnTimer(lobby);
    lobbies.delete(lobby.code);
    return;
  }
  if (lobby.hostId === id) lobby.hostId = (lobby.players.find((x) => x.connected) || lobby.players[0]).id;
  if (lobby.phase === 'playing' && lobby.game.alive.has(id)) eliminate(lobby, id, 'left');
  else broadcast(lobby);
}

function attach(socket, lobby, player) {
  socket.data.code = lobby.code;
  socket.data.playerId = player.id;
  player.socketId = socket.id;
  player.connected = true;
  clearTimeout(player.dropTimer);
  socket.join(lobby.code);
}

function current(socket) {
  const lobby = lobbies.get(socket.data.code);
  const player = lobby && playerById(lobby, socket.data.playerId);
  return player ? { lobby, player } : {};
}

// ---------------------------------------------------------------- sockets
io.on('connection', (socket) => {
  const reply = (cb, data) => typeof cb === 'function' && cb(data);

  socket.on('host', ({ name } = {}, cb) => {
    name = cleanName(name);
    if (!name) return reply(cb, { ok: false, error: 'Pick a username' });
    const code = newCode();
    const player = { id: newToken().slice(0, 8), token: newToken(), name, connected: true };
    const lobby = { code, hostId: player.id, phase: 'lobby', settings: defaultSettings(), players: [player], game: null };
    lobbies.set(code, lobby);
    attach(socket, lobby, player);
    reply(cb, { ok: true, code, playerId: player.id, token: player.token });
    broadcast(lobby);
  });

  socket.on('join', ({ code, name } = {}, cb) => {
    code = String(code || '').toUpperCase().trim();
    name = cleanName(name);
    const lobby = lobbies.get(code);
    if (!/^[A-Z]{4}$/.test(code) || !lobby) return reply(cb, { ok: false, error: `No lobby with code ${code || '????'}` });
    if (!name) return reply(cb, { ok: false, error: 'Pick a username' });
    if (lobby.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return reply(cb, { ok: false, error: 'That name is taken in this lobby' });
    }
    if (lobby.players.length >= MAX_PLAYERS) return reply(cb, { ok: false, error: 'This lobby is full' });
    const player = { id: newToken().slice(0, 8), token: newToken(), name, connected: true };
    lobby.players.push(player);
    attach(socket, lobby, player);
    reply(cb, { ok: true, code, playerId: player.id, token: player.token });
    announce(lobby, { type: 'join', playerId: player.id, name });
    broadcast(lobby);
  });

  // Picks a session back up after a refresh or a dropped phone connection.
  socket.on('rejoin', ({ code, token } = {}, cb) => {
    const lobby = lobbies.get(String(code || '').toUpperCase());
    const player = lobby?.players.find((p) => p.token === token);
    if (!player) return reply(cb, { ok: false });
    attach(socket, lobby, player);
    reply(cb, { ok: true, code: lobby.code, playerId: player.id, token: player.token });
    broadcast(lobby);
  });

  socket.on('leave', () => {
    const { lobby, player } = current(socket);
    if (!lobby) return;
    socket.leave(lobby.code);
    socket.data = {};
    removePlayer(lobby, player.id);
  });

  socket.on('settings', (patch = {}, cb) => {
    const { lobby, player } = current(socket);
    if (!lobby || lobby.hostId !== player.id || lobby.phase === 'playing') return reply(cb, { ok: false });
    const s = lobby.settings;
    if (TIME_LIMITS.includes(Number(patch.timeLimit))) s.timeLimit = Number(patch.timeLimit);
    if (Number.isInteger(patch.minLength) && patch.minLength >= 2 && patch.minLength <= 6) s.minLength = patch.minLength;
    if (['dictionary', 'custom', 'free'].includes(patch.wordMode)) {
      if (patch.wordMode !== 'dictionary' || words.hasDictionary()) s.wordMode = patch.wordMode;
    }
    if (typeof patch.kaladontRule === 'boolean') s.kaladontRule = patch.kaladontRule;
    if (typeof patch.slang === 'boolean') s.slang = patch.slang;
    if (patch.customWords !== undefined) s.customWords = words.parseCustomWords(patch.customWords);
    reply(cb, { ok: true });
    broadcast(lobby);
  });

  socket.on('kick', ({ playerId } = {}) => {
    const { lobby, player } = current(socket);
    if (!lobby || lobby.hostId !== player.id || playerId === player.id) return;
    const target = playerById(lobby, playerId);
    if (!target) return;
    io.to(target.socketId).emit('kicked');
    io.sockets.sockets.get(target.socketId)?.leave(lobby.code);
    removePlayer(lobby, playerId);
  });

  socket.on('start', (_ = {}, cb) => {
    const { lobby, player } = current(socket);
    if (!lobby || lobby.hostId !== player.id || lobby.phase === 'playing') return reply(cb, { ok: false });
    if (lobby.players.filter((p) => p.connected).length < 2) return reply(cb, { ok: false, error: 'You need at least 2 players' });
    if (lobby.settings.wordMode === 'custom' && lobby.settings.customWords.length < 2) {
      return reply(cb, { ok: false, error: 'Add some custom words first (or switch the word mode)' });
    }
    startGame(lobby);
    reply(cb, { ok: true });
  });

  socket.on('word', ({ word } = {}, cb) => {
    const { lobby, player } = current(socket);
    if (!lobby || !lobby.game) return reply(cb, { ok: false, reason: 'No game running' });
    reply(cb, playWord(lobby, player.id, word));
  });

  socket.on('giveup', () => {
    const { lobby, player } = current(socket);
    if (lobby?.phase === 'playing' && lobby.game.order[lobby.game.turnIdx] === player.id) {
      eliminate(lobby, player.id, 'gaveup');
    }
  });

  socket.on('toLobby', () => {
    const { lobby, player } = current(socket);
    if (!lobby || lobby.hostId !== player.id || lobby.phase !== 'over') return;
    lobby.phase = 'lobby';
    lobby.game = null;
    broadcast(lobby);
  });

  socket.on('disconnect', () => {
    const { lobby, player } = current(socket);
    if (!lobby || player.socketId !== socket.id) return;
    player.connected = false;
    broadcast(lobby);
    player.dropTimer = setTimeout(() => {
      if (!player.connected) removePlayer(lobby, player.id);
    }, RECONNECT_GRACE_MS);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nKaladont is running!\n  On this computer:  http://localhost:${PORT}`);
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  On your network:   http://${a.address}:${PORT}`);
    }
  }
  console.log('');
});
