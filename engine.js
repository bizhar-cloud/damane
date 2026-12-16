/* Shared by the board, computer opponent and authoritative room server. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Damane = api;
})(globalThis, function () {
  'use strict';
  const STATE_VERSION = 2;
  const DEFAULT_CLOCK = Object.freeze({matchMinutes:20, turnSeconds:20});
  const CLOCK_LIMITS = Object.freeze({matchMinutes:240, turnSeconds:600});
  const TURN_MS = DEFAULT_CLOCK.turnSeconds * 1000, MATCH_MS = DEFAULT_CLOCK.matchMinutes * 60000;
  function validClock(clock) {
    return !!clock && Object.keys(CLOCK_LIMITS).every(key =>
      Number.isInteger(clock[key]) && clock[key] >= 1 && clock[key] <= CLOCK_LIMITS[key]);
  }
  const directions = [-8, 8, -1, 1];
  const manDirections = [[], [-8, -1, 1], [8, -1, 1]];
  const owner = value => value ? (value % 2 || 2) : 0;
  const backRank = (side, square) => side === 1 ? square < 8 : square >= 56;
  function next(square, dir) {
    if ((dir === -1 && square % 8 === 0) || (dir === 1 && square % 8 === 7)) return -1;
    const n = square + dir;
    return n >= 0 && n < 64 ? n : -1;
  }
  function opening() {
    const board = Array(64).fill(0);
    board.fill(2, 8, 24);
    board.fill(1, 40, 56);
    return board;
  }
  function counts(board) {
    const result = [0, 0];
    for (const piece of board) if (piece) result[owner(piece) - 1]++;
    return result;
  }
  function destinations(board, from, previousDir, captureOnly) {
    const piece = board[from], side = owner(piece), king = piece > 2;
    const moves = [];
    for (const dir of king ? directions : manDirections[side]) {
      if (dir === -previousDir) continue;
      let at = next(from, dir);
      if (king) {
        while (at !== -1 && !board[at]) {
          if (!captureOnly) moves.push({to: at, over: -1, dir});
          at = next(at, dir);
        }
      } else if (at !== -1 && !board[at] && !captureOnly) {
        moves.push({to: at, over: -1, dir});
      }
      if (at === -1 || !board[at] || owner(board[at]) === side) continue;
      const over = at;
      at = next(at, dir);
      while (at !== -1 && !board[at]) {
        moves.push({to: at, over, dir});
        if (!king) break;
        at = next(at, dir);
      }
    }
    return moves;
  }
  function legalPaths(position, side, chain = null) {
    const board = position.slice(), captures = [], quiet = [];
    let longest = 0;
    function explore(origin, from, previousDir, steps) {
      const options = destinations(board, from, previousDir, true);
      if (!options.length && steps.length && steps.length >= longest) {
        if (steps.length > longest) { captures.length = 0; longest = steps.length; }
        captures.push({from: origin, steps: steps.slice()});
      }
      for (const step of options) {
        const man = board[from], enemy = board[step.over];
        board[from] = board[step.over] = 0;
        board[step.to] = man;
        steps.push(step);
        explore(origin, step.to, step.dir, steps);
        steps.pop();
        board[from] = man;
        board[step.over] = enemy;
        board[step.to] = 0;
      }
    }
    if (chain) {
      explore(chain.at, chain.at, chain.dir, []);
      return captures;
    }
    for (let from = 0; from < 64; from++) {
      if (owner(board[from]) === side) explore(from, from, 0, []);
    }
    if (longest) return captures;
    for (let from = 0; from < 64; from++) {
      if (owner(board[from]) !== side) continue;
      for (const step of destinations(board, from, 0, false)) quiet.push({from, steps: [step]});
    }
    return quiet;
  }
  function promote(board, square, side) {
    if (board[square] !== side || !backRank(side, square)) return false;
    board[square] += 2;
    return true;
  }
  function moveStone(board, from, step) {
    const piece = board[from];
    board[from] = 0;
    if (step.over >= 0) board[step.over] = 0;
    board[step.to] = piece;
  }
  function afterPath(position, path) {
    const board = position.slice(), side = owner(board[path.from]);
    let from = path.from;
    for (const step of path.steps) { moveStone(board, from, step); from = step.to; }
    promote(board, from, side);
    return board;
  }
  function createMatch(now = Date.now(), clock = DEFAULT_CLOCK) {
    if (!validClock(clock)) throw new RangeError('invalidClock');
    const {matchMinutes, turnSeconds} = clock, matchEnd = now + matchMinutes * 60000;
    return {version: STATE_VERSION, board: opening(), turn: 1, clock:{matchMinutes,turnSeconds},
      deadline: Math.min(now + turnSeconds * 1000, matchEnd), matchEnd,
      misses: [0, 0], chain: null, revision: 0, result: null, last: null};
  }
  function upgradeMatch(state) {
    if (state?.version !== 1 || !Array.isArray(state.board) || state.board.length !== 64) return false;
    if (!state.result) {
      // The old edition could leave a lone ordinary stone stranded on its crown row.
      // A stone still making a compulsory capture must finish the sequence first.
      for (let col = 0; col < 8; col++) {
        if (state.chain?.at !== col) promote(state.board, col, 1);
        if (state.chain?.at !== 56 + col) promote(state.board, 56 + col, 2);
      }
    }
    delete state.undo;
    delete state.undoUsed;
    if (state.last?.kind === 'undo') state.last = null;
    state.version = STATE_VERSION;
    state.revision++;
    return true;
  }
  function end(state, winner, reason, at) {
    state.finishedAt = at;
    state.result = {winner, reason};
    state.chain = null;
  }
  function endTurn(state, now) {
    state.chain = null;
    state.turn = 3 - state.turn;
    state.deadline = Math.min(now + (state.clock || DEFAULT_CLOCK).turnSeconds * 1000, state.matchEnd);
    const left = counts(state.board);
    if (!left[state.turn - 1]) end(state, 3 - state.turn, 'captured', now);
    else if (!legalPaths(state.board, state.turn).length) end(state, 3 - state.turn, 'blocked', now);
    else if (left[0] === 1 && left[1] === 1) end(state, 0, 'oneEach', now);
  }
  function recordStep(state, from, path, now, automatic) {
    const side = state.turn, step = path.steps[0];
    moveStone(state.board, from, step);
    state.misses[side - 1] = 0;
    state.last = {kind: 'move', side, from, to: step.to, over: step.over, crowned: false, automatic};
    state.revision++;
    if (path.steps.length > 1) {
      state.chain = {at: step.to, dir: step.dir};
    } else {
      state.last.crowned = promote(state.board, step.to, side);
      endTurn(state, now);
    }
  }
  function expire(state, now = Date.now()) {
    const initialRevision = state.revision;
    while (!state.result && now >= Math.min(state.deadline, state.matchEnd)) {
      if (state.matchEnd <= state.deadline) {
        const [ivory, ebony] = counts(state.board);
        end(state, ivory === ebony ? 0 : ivory > ebony ? 1 : 2, 'matchTime', state.matchEnd);
        state.revision++;
        break;
      }
      const deadline = state.deadline, side = state.turn;
      if (state.chain) {
        // A started compulsory capture is completed at the original turn deadline.
        while (state.chain && !state.result) {
          const paths = legalPaths(state.board, side, state.chain);
          recordStep(state, state.chain.at, paths[0], deadline, true);
        }
        continue;
      }
      state.misses[side - 1]++;
      state.last = {kind: 'timeout', side};
      state.revision++;
      if (state.misses[side - 1] >= 3) end(state, 3 - side, 'missed', deadline);
      else endTurn(state, deadline);
    }
    return state.revision !== initialRevision;
  }
  function play(state, side, from, to, now = Date.now()) {
    expire(state, now);
    if (state.result || state.turn !== side) return false;
    const path = legalPaths(state.board, side, state.chain).find(p => p.from === from && p.steps[0].to === to);
    if (!path) return false;
    recordStep(state, from, path, now, false);
    return true;
  }
  function resign(state, side, now = Date.now()) {
    expire(state, now);
    if (state.result || (side !== 1 && side !== 2)) return false;
    end(state, 3 - side, 'resigned', now);
    state.revision++;
    return true;
  }
  function agreeDraw(state, now = Date.now()) {
    expire(state, now);
    if (state.result) return false;
    end(state, 0, 'agreedDraw', now);
    state.revision++;
    return true;
  }
  return {STATE_VERSION, TURN_MS, MATCH_MS, DEFAULT_CLOCK, CLOCK_LIMITS, validClock, owner, counts, opening, legalPaths, afterPath, createMatch, upgradeMatch, expire, play, resign, agreeDraw};
});
