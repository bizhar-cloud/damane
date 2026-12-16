(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.DamaneAI = factory(root.Damane);
})(globalThis, function (game) {
  'use strict';
  function evaluate(board, side) {
    let balance = 0;
    const pieces = game.counts(board);
    if (!pieces[side - 1]) return -100000;
    if (!pieces[2 - side]) return 100000;
    if (pieces[0] === 1 && pieces[1] === 1) return 0;
    for (let i = 0; i < 64; i++) {
      const piece = board[i];
      if (!piece) continue;
      const who = game.owner(piece), row = i >> 3, col = i % 8;
      const progress = who === 1 ? 7 - row : row;
      const center = (3.5 - Math.abs(3.5 - col)) + (3.5 - Math.abs(3.5 - row));
      let value = piece > 2 ? 370 + 5 * center : 100 + center * 2;
      if (piece <= 2) value += progress * progress * 1.25;
      if (col < 7 && game.owner(board[i + 1]) === who) value += 3;
      balance += who === side ? value : -value;
    }
    return balance;
  }
  function choose(board, side, chain, level = 'strong', budgetOverride) {
    const paths = game.legalPaths(board, side, chain);
    if (paths.length < 2) return paths[0] || null;
    if (level === 'easy') return paths[Math.floor(Math.random() * paths.length)];
    const strong = level === 'strong';
    const deadline = performance.now() + (budgetOverride ?? (strong ? 1050 : 145));
    const cut = {}, table = new Map();
    const order = (position, moves, player) => moves.map(path => {
      const next = game.afterPath(position, path);
      return {path, next, score: evaluate(next, player)};
    }).sort((a,b) => b.score - a.score);
    function search(position, player, depth, alpha, beta, ply) {
      if (performance.now() > deadline) throw cut;
      const material = game.counts(position);
      if (!material[player - 1]) return -100000 + ply;
      if (material[0] === 1 && material[1] === 1) return 0;
      const moves = game.legalPaths(position, player);
      if (!moves.length) return -100000 + ply;
      // At the horizon, finish forcing captures before assessing the exchange.
      if (depth <= 0 && (!strong || moves[0].steps[0].over < 0 || depth <= -2)) return evaluate(position, player);
      const id = position.join('') + '/' + player + '/' + depth + '/' + ply;
      const hit = table.get(id);
      if (hit !== undefined) return hit;
      const initialAlpha = alpha;
      let best = -Infinity;
      for (const entry of order(position, moves, player)) {
        const score = -search(entry.next, 3 - player, depth - 1, -beta, -alpha, ply + 1);
        best = Math.max(best, score);
        alpha = Math.max(alpha, score);
        if (alpha >= beta) break;
      }
      if (best > initialAlpha && best < beta) table.set(id, best);
      return best;
    }
    const options = order(board, paths, side);
    let choice = options[0];
    for (let depth = 1; depth <= (strong ? 10 : 3); depth++) {
      let best = -Infinity, candidate = choice;
      try {
        for (const entry of options) {
          const score = -search(entry.next, 3 - side, depth - 1, -Infinity, -best, 1);
          if (score > best) { best = score; candidate = entry; }
        }
      } catch (error) { if (error !== cut) throw error; break; }
      choice = candidate;
      options.splice(options.indexOf(choice), 1);
      options.unshift(choice);
      if (best > 99000) break;
    }
    return choice.path;
  }
  return {choose};
});
