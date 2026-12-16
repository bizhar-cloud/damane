'use strict';
importScripts('engine.js', 'ai.js');
self.onmessage = ({data}) => {
  const {board, side, chain, level, budget} = data;
  self.postMessage(DamaneAI.choose(board, side, chain, level, budget));
};
