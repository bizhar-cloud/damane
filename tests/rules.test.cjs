const {test} = require('node:test');
const assert = require('node:assert/strict');
const g = require('../engine.js');
const ai = require('../ai.js');
const start = 1_000_000;
function setup(stones, side=1) {
  const state=g.createMatch(start);
  state.board.fill(0);state.turn=side;
  for(const [i,p] of stones) state.board[i]=p;
  return state;
}
function move(s,a,b,delta=100) {assert.equal(g.play(s,s.turn,a,b,start+delta),true);}
test('a draw by agreement cannot override a finished game or an expired clock',()=>{
  const s=g.createMatch(start);
  assert.equal(g.agreeDraw(s,start+400),true);
  assert.deepEqual(s.result,{winner:0,reason:'agreedDraw'});
  assert.equal(s.finishedAt,start+400);
  assert.equal(g.play(s,1,40,32,start+500),false);
  assert.equal(g.agreeDraw(s,start+600),false);
  assert.equal(s.revision,1);
  const expired=g.createMatch(start,{matchMinutes:1,turnSeconds:60});
  expired.board[8]=0;
  assert.equal(g.agreeDraw(expired,expired.matchEnd),false);
  assert.deepEqual(expired.result,{winner:1,reason:'matchTime'});
});
test('16 stones each, open back ranks, eight legal opening moves',()=>{
  const s=g.createMatch(start);
  assert.deepEqual(g.counts(s.board),[16,16]);
  assert.deepEqual(s.board.slice(0,8),Array(8).fill(0));
  assert.deepEqual(s.board.slice(-8),Array(8).fill(0));
  assert.equal(g.legalPaths(s.board,1).length,8);
  assert.equal(g.play(s,1,40,33,start+10),false);
  assert.equal(g.play(s,2,16,24,start+10),false);
  move(s,40,32);assert.equal(s.turn,2);
});
test('ordinary stones only step or capture forward and sideways without board wrap',()=>{
  const s=setup([[24,1],[32,2],[33,2]]);
  assert.deepEqual(g.legalPaths(s.board,1).map(p=>p.steps[0].to).sort((a,b)=>a-b),[16,25]);
  const horizontal=setup([[26,1],[27,2],[50,2]]);
  assert.deepEqual(g.legalPaths(horizontal.board,1)[0].steps[0],{to:28,over:27,dir:1});
});
test('global maximum captures, same stone continuation and immediate material counts',()=>{
  const s=setup([[40,1],[47,1],[32,2],[16,2],[39,2],[7,2]]);
  assert.deepEqual(g.legalPaths(s.board,1).map(p=>[p.from,p.steps.length]),[[40,2]]);
  assert.equal(g.play(s,1,47,31,start),false);
  const clock=s.deadline;move(s,40,24);
  assert.deepEqual(g.counts(s.board),[2,3]);
  assert.deepEqual(s.chain,{at:24,dir:-8});assert.equal(s.deadline,clock);assert.equal(s.turn,1);
  assert.equal(g.play(s,1,47,31,start+150),false);
  move(s,24,8,200);assert.deepEqual(g.counts(s.board),[2,2]);assert.equal(s.turn,2);
});
test('flying kings choose landing squares and cannot immediately reverse a capture',()=>{
  const s=setup([[27,3],[25,2],[29,2],[56,1]]);
  const moves=g.legalPaths(s.board,1).filter(p=>p.from===27);
  assert.deepEqual(moves.map(p=>p.steps[0].to).sort((a,b)=>a-b),[24,30,31]);
  assert(moves.every(p=>p.steps.length===1));
});
test('promotion happens after the whole chain and the new king starts flying next turn',()=>{
  const s=setup([[16,1],[56,1],[8,2],[1,2],[4,2],[47,2]]);
  move(s,16,0);
  assert.equal(s.board[0],1);assert.equal(s.turn,1);
  move(s,0,2,400);
  assert.equal(s.board[2],3);assert.equal(s.turn,2);assert(s.last.crowned);
});
test('either last ordinary stone crowns on the far rank by step or jump, never merely from surviving',()=>{
  const quiet=setup([[8,1],[35,2],[47,2]]);
  move(quiet,8,0);assert.equal(quiet.board[0],3);assert(quiet.last.crowned);
  const jump=setup([[16,1],[8,2],[44,2],[47,2]]);
  move(jump,16,0);assert.equal(jump.board[0],3);assert(jump.last.crowned);
  const lose=setup([[8,1],[20,1],[12,2],[45,2]],2);
  move(lose,12,28);assert.equal(lose.board[8],1);
  const black=setup([[55,2],[17,1],[25,1]],2);
  move(black,55,63);assert.equal(black.board[63],4);assert(black.last.crowned);
  const oldKing=setup([[8,3],[20,1],[12,2],[45,2]],2);
  move(oldKing,12,28);assert.equal(oldKing.board[8],3);
});
test('two equal longest routes remain selectable',()=>{
  const s=setup([[35,1],[34,2],[36,2],[7,2],[48,1]]);
  assert.deepEqual(g.legalPaths(s.board,1).map(p=>p.steps[0].to).sort((a,b)=>a-b),[33,37]);
});
test('capture, mobility and one-stone-each outcomes',()=>{
  const win=setup([[32,1],[24,2]]);move(win,32,16);assert.deepEqual(win.result,{winner:1,reason:'captured'});
  const stuck=setup([[56,2],[57,2],[58,1],[59,1],[42,1]]);move(stuck,42,34);
  assert.deepEqual(stuck.result,{winner:1,reason:'blocked'});
  const tie=setup([[32,1],[24,2],[52,2]]);move(tie,32,16);
  assert.deepEqual(tie.result,{winner:0,reason:'oneEach'});
});
test('end of a started capture automatically completes the forced route without a miss',()=>{
  const s=setup([[40,1],[47,1],[32,2],[16,2],[39,2],[7,2]]);move(s,40,24);
  g.expire(s,start+20000);assert.equal(s.board[8],1);assert.equal(s.board[16],0);
  assert.deepEqual(s.misses,[0,0]);assert.equal(s.turn,2);assert.equal(s.deadline,start+40000);
});
test('per-player consecutive misses, no duplication at the boundary, legal move clears only its mover',()=>{
  const s=g.createMatch(start);
  g.expire(s,start+20000);const rev=s.revision;g.expire(s,start+20000);
  assert.equal(s.revision,rev);assert.deepEqual(s.misses,[1,0]);
  g.expire(s,start+40000);assert.deepEqual(s.misses,[1,1]);
  move(s,40,32,40500);assert.deepEqual(s.misses,[0,1]);
  g.expire(s,start+60500);assert.deepEqual(s.misses,[0,2]);
  move(s,41,33,60900);
  g.expire(s,start+80900);assert.deepEqual(s.result,{winner:1,reason:'missed'});
  assert.equal(s.finishedAt,start+80900);
});
test('sleep catches up and a late click cannot move on an expired turn',()=>{
  const s=g.createMatch(start);assert.equal(g.play(s,1,40,32,start+20000),false);assert.equal(s.board[40],1);
  g.expire(s,start+100001);assert.deepEqual(s.result,{winner:2,reason:'missed'});
});
test('the 20-minute boundary is absolute, material decides, equal counts draw',()=>{
  for(const [remove,winner] of [[null,0],[8,1],[40,2]]) {
    const s=g.createMatch(start);if(remove!==null)s.board[remove]=0;
    s.deadline=s.matchEnd;s.misses=[2,2];
    assert.equal(g.play(s,1,41,33,s.matchEnd),false);
    assert.deepEqual(s.result,{winner,reason:'matchTime'});assert.equal(s.finishedAt,s.matchEnd);
  }
});
test('a committed move stays applied after a reload and an expired opposing turn',()=>{
  const s=g.createMatch(start);
  move(s,40,32);
  const resumed=JSON.parse(JSON.stringify(s));
  assert.equal(g.play(resumed,1,32,40,start+110),false);
  assert.equal(g.play(resumed,2,32,40,start+120),false);
  g.expire(resumed,resumed.deadline);
  assert.equal(resumed.board[32],1);
  assert.equal(resumed.board[40],0);
  assert.equal(resumed.matchEnd,start+1200000);
  assert.equal('undo' in resumed,false);
  assert.equal('undoUsed' in resumed,false);
  assert.equal(g.takeBack,undefined);
});
test('lone stones finish compulsory capture chains before crowning, also in AI forecasts',()=>{
  const positions=[
    {pieces:[[16,1],[8,2],[1,2],[47,2]],side:1,route:[16,0,2]},
    {pieces:[[47,2],[55,1],[62,1],[8,1]],side:2,route:[47,63,61]},
  ];
  for(const {pieces,side,route:[from,middle,to]} of positions){
    const s=setup(pieces,side);
    const routes=g.legalPaths(s.board,side);
    const route=routes.find(p=>p.from===from && p.steps.length===2 && p.steps[1].to===to);
    assert(route);
    const forecast=g.afterPath(s.board,route);
    move(s,from,middle);
    assert.equal(s.board[middle],side);
    assert.deepEqual(g.legalPaths(s.board,side,s.chain).map(p=>p.steps[0].to),[to]);
    g.expire(s,s.deadline);
    assert.equal(s.board[to],side+2);
    assert(s.last.crowned);
    assert.deepEqual(s.board,forecast);
  }
});
test('old live matches upgrade once, preserve clocks and moves, and repair stranded back-rank stones',()=>{
  const s=setup([[1,1],[55,2],[58,2]],2);
  Object.assign(s,{version:1,revision:12,undo:{board:Array(64).fill(0)},undoUsed:[true,false],misses:[2,1]});
  const deadline=s.deadline,matchEnd=s.matchEnd;
  assert(g.upgradeMatch(s));
  assert.equal(s.version,g.STATE_VERSION);assert.equal(s.revision,13);assert.equal(s.turn,2);
  assert.deepEqual([s.board[1],s.board[55],s.board[58]],[3,2,4]);
  assert.deepEqual(s.misses,[2,1]);assert.equal(s.deadline,deadline);assert.equal(s.matchEnd,matchEnd);
  assert.equal('undo' in s,false);assert.equal('undoUsed' in s,false);
  assert.equal(g.upgradeMatch(s),false);assert.equal(s.revision,13);
  const chain=setup([[0,1],[1,2],[47,2]]);
  Object.assign(chain,{version:1,chain:{at:0,dir:-8}});
  g.upgradeMatch(chain);assert.equal(chain.board[0],1);
  move(chain,0,2);assert.equal(chain.board[2],3);
  const finished=setup([[7,1],[60,2]]);
  Object.assign(finished,{version:1,result:{winner:0,reason:'oneEach'},last:{kind:'undo'}});
  g.upgradeMatch(finished);
  assert.deepEqual(finished.result,{winner:0,reason:'oneEach'});assert.equal(finished.board[7],1);assert.equal(finished.last,null);
});
test('all three AI strengths generate legal full moves and leave their input untouched',()=>{
  const s=g.createMatch(start);const original=s.board.slice();const legal=g.legalPaths(original,1);
  for(const level of ['strong','medium','easy']) {
    const chosen=ai.choose(s.board,1,null,level,80);
    assert(legal.some(p=>JSON.stringify(p)===JSON.stringify(chosen)));assert.deepEqual(s.board,original);
  }
});
test('independent step commits match whole-route simulation over complete games',()=>{
  let seed=16;
  const pick=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let round=0;round<6;round++) {
    const s=g.createMatch(start);let t=start;
    for(let ply=0;ply<200 && !s.result;ply++){
      const paths=g.legalPaths(s.board,s.turn), route=paths[pick(paths.length)];
      const forecast=g.afterPath(s.board,route),side=s.turn;
      let from=route.from;
      for(const step of route.steps) {t+=20;assert(g.play(s,side,from,step.to,t));from=step.to;}
      assert.deepEqual(s.board,forecast);assert.equal(s.turn,3-side);
    }
  }
});

test('selected clocks govern initial and subsequent turns, expiry, saved states and the match boundary',()=>{
  const clock={matchMinutes:3,turnSeconds:7};
  const s=g.createMatch(start,clock);
  assert.deepEqual(s.clock,clock);assert.equal(s.matchEnd,start+180000);assert.equal(s.deadline,start+7000);
  assert(g.play(s,1,40,32,start+1500));assert.equal(s.deadline,start+8500);
  const restored=JSON.parse(JSON.stringify(s));g.expire(restored,start+8500);
  assert.deepEqual(restored.misses,[0,1]);assert.equal(restored.deadline,start+15500);
  g.expire(restored,start+36500);assert.deepEqual(restored.result,{winner:1,reason:'missed'});
  const short=g.createMatch(start,{matchMinutes:1,turnSeconds:600});
  assert.equal(short.deadline,short.matchEnd);g.expire(short,start+60000);
  assert.deepEqual(short.result,{winner:0,reason:'matchTime'});
  const old=g.createMatch(start);delete old.clock;
  assert(g.play(old,1,40,32,start+200));assert.equal(old.deadline,start+20200);
  for (const invalid of [{matchMinutes:0,turnSeconds:5},{matchMinutes:241,turnSeconds:1},{matchMinutes:10,turnSeconds:601},{matchMinutes:4,turnSeconds:0},{matchMinutes:1.2,turnSeconds:10},{}])
    assert.throws(()=>g.createMatch(start,invalid),RangeError);
});
