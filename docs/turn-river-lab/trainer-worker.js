/* A single conditional turn solve per hand. No network or server. */
importScripts('core.js','source-kernel-data.js','wasm-kernel-data.js','compiled-traversal.js');
const core=createSolverCore();
let solver=null;
function inspect(id,hands){
  const game=solver.game,node=game.nodeAt?game.nodeAt(id):game.nodes[id];
  if(!node)throw Error('Missing continuation node');
  if(node.terminal)return {kind:'terminal',winner:node.type==='fold'?node.winner:null};
  if(node.chance)return {kind:'chance',runouts:Array.from(node.runouts,x=>({card:x.card,child:x.child}))};
  const record=solver.nodeReport(id);
  const hand=record?.hands.find(row=>row[0]===hands[node.p]);
  if(!hand)throw Error('Dealt combo is not available in the conditional continuation');
  return {kind:'decision',player:node.p,committed:Array.from(node.c),
    actions:Array.from(node.actions,a=>({kind:a.type,label:a.label,total:a.total,paid:a.increment,next:a.child})),
    row:{mix:Array.from(hand[3]),ev:Array.from(hand[4])}};
}
self.onmessage=({data:m})=>{
  try{
    if(m.type==='start'){
      const game=core.makeGame(m.config);
      if(!game.trainerRake){try{game.compiled=createCompiledTraversal(game,WASM_TRAVERSAL_BYTES,m.config.memoryLimitBytes);}catch(_){game.compiled=null;}}
      solver=new core.CFRSolver(game);
      const target=m.config.pot*m.target/100;
      let report=solver.checkConvergence();
      postMessage({type:'progress',iteration:0,exploitability:report.exploitability,pot:m.config.pot});
      while(solver.iteration<m.max&&report.exploitability>target){
        solver.step();
        if(solver.iteration%10===0||solver.iteration===m.max){
          report=solver.checkConvergence();
          postMessage({type:'progress',iteration:solver.iteration,exploitability:report.exploitability,pot:m.config.pot});
        }
      }
      postMessage({type:'result',node:inspect(game.root,m.hands),iteration:solver.iteration,exploitability:report.exploitability,pot:m.config.pot});
    }else if(m.type==='inspect'){
      if(!solver)throw Error('No turn solve');
      postMessage({type:'result',node:inspect(m.id,m.hands)});
    }
  }catch(e){postMessage({type:'error',message:e instanceof Error?e.message:String(e)});}
};
