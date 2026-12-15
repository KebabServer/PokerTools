import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInThisContext } from 'node:vm'
import { actionLoss, dealTrainer, decodeTrainer, disjoint, drawCard, fnv64, propagateFlop, rngTarget,
  trainerCardId, trainerComboId, turnConfig, validatePortable } from '../src/compactTrainer.ts'

const card=trainerCardId, combo=(s)=>trainerComboId(card(s.slice(0,2)),card(s.slice(2)))
const oop=combo('AhAd'),ip=combo('JhJd'),bluff=combo('KsQs')
const check=(next)=>({kind:'check',label:'Check',total:0,paid:0,next})
const bet={kind:'bet',label:'Bet 50%',total:50,paid:50,next:2}
function portable(){
  const rules={board:['As','8h','3d'],pot:100,stack:100,ranges:[[['AhAd',.75],['KsQs',1]],[['JhJd',1]]],
    turnSizes0:['e'],turnSizes1:[],sizes0:['e'],sizes1:[],turnRaiseSizes0:[],turnRaiseSizes1:['2x','a'],
    raiseSizes0:[],raiseSizes1:[],maxRaises:1,allInThreshold:65}
  const nodes=[
    {history:['Flop'],player:0,committed:[0,0],actions:[check(1),bet],rows:[[oop,[.25,.75]],[bluff,[1,0]]]},
    {history:['Flop','Check'],player:1,committed:[0,0],actions:[check('turn')],rows:[[ip,[1]]]},
    {history:['Flop','Bet 50%'],player:1,committed:[50,0],actions:[
      {kind:'fold',label:'Fold',paid:0,total:0,next:'fold'},
      {kind:'call',label:'Call',paid:50,total:50,next:'turn'}],rows:[[ip,[.2,.8]]]}
  ]
  return {format:'GTOSolver.trainer.v1',rules,iteration:30,nodes,decisions:{
    '["Flop"]':{actions:['Check','Bet 50%'],rows:[[oop,90,[85,95]],[bluff,0,[0,0]]]}}}
}
function gtoc(source){
  const encode=x=>new TextEncoder().encode(JSON.stringify(x))
  const rules=encode(source.rules)
  const ev=encode({decisions:source.decisions,trainer:{format:source.format,nodes:source.nodes}})
  const out=new Uint8Array(56+rules.length+16+ev.length),d=new DataView(out.buffer)
  out.set([71,84,79,67]);d.setUint32(4,8,true);d.setBigUint64(8,fnv64(rules),true)
  d.setUint32(16,rules.length,true);d.setInt32(20,30,true);d.setFloat64(40,1,true)
  out.set(rules,56);const at=56+rules.length;d.setBigUint64(at,BigInt(ev.length),true);d.setBigUint64(at+8,fnv64(ev),true)
  out.set(ev,at+16);return out
}
test('portable and binary policies match, corrupt payload rejected',()=>{
  const raw=portable(),capture=validatePortable(raw)
  assert.deepEqual(capture.nodes[0].rows.get(oop).mix,[.25,.75])
  assert.equal(actionLoss(capture.nodes[0].rows.get(oop),0),10)
  const bytes=gtoc(raw)
  assert.deepEqual(decodeTrainer(bytes.buffer).nodes[0].rows.get(oop),capture.nodes[0].rows.get(oop))
  bytes[bytes.length-1]^=1
  assert.throws(()=>decodeTrainer(bytes.buffer),/Corrupted/)
  raw.nodes[0].rows[0][1]=[.5,.1]
  assert.throws(()=>validatePortable(raw),/sum/)
})
test('weighted physical deals, RNG boundaries and flop conditional reach',()=>{
  const c=validatePortable(portable()),range=c.ranges.map(r=>r.slice())
  const hands=dealTrainer(range,()=>0)
  assert.ok(disjoint(...hands))
  assert.ok(!c.board.includes(drawCard(c.board,hands,()=>0)))
  const n=c.nodes[0]
  assert.equal(rngTarget(n.actions,[.25,.75],24),0)
  assert.equal(rngTarget(n.actions,[.25,.75],25),1)
  assert.equal(rngTarget(n.actions,[1,0],100),0)
  propagateFlop(range,n,1)
  assert.equal(range[0][oop],.75*.75);assert.equal(range[0][bluff],0)
  propagateFlop(range,c.nodes[2],1)
  assert.equal(range[1][ip],.8)
  const config=turnConfig(c,[...c.board,card('2c')],range,50,false)
  assert.equal(config.pot,200);assert.equal(config.stack,50)
  assert.equal(config.nativeTrainerSizing.allInLimit,15)
  assert.equal(config.weights0[oop],.5625)
  assert.equal(config.memoryLimitBytes,1024*1024*1024)
  assert.equal(config.preparationLimitBytes,config.memoryLimitBytes)
  const large=turnConfig(c,[...c.board,card('2c')],range,50,false,2048)
  assert.equal(large.memoryLimitBytes,2048*1024*1024)
  assert.equal(large.preparationLimitBytes,large.memoryLimitBytes)
  assert.throws(()=>turnConfig(c,[...c.board,card('2c')],range,50,false,0),/memory budget/)
  const raked=portable();raked.rules.rakePercent=5
  const restricted=validatePortable(raked)
  assert.deepEqual(turnConfig(restricted,[...restricted.board,card('2c')],restricted.ranges,0,false).trainerRake,{percent:5,cap:0})
})
test('actual browser core solves turn and exposes river decisions with native sizing',()=>{
  const source=readFileSync(new URL('../public/turn-river-lab/core.js',import.meta.url),'utf8')
  const core=runInThisContext(source+'\ncreateSolverCore()')
  const c=validatePortable(portable()),config=turnConfig(c,[...c.board,card('2c')],c.ranges,0,false)
  assert.equal(core.comboId(card('Ah'),card('Ad')),oop)
  const game=core.makeGame(config),solver=new core.CFRSolver(game)
  const node=id=>game.nodeAt?game.nodeAt(id):game.nodes[id]
  const root=node(game.root)
  assert.equal(root.actions.find(a=>a.type==='bet').total,37)
  const raised=node(root.actions.find(a=>a.type==='bet').child)
  assert.equal(raised.actions.find(a=>a.type==='raise').total,100) // 2x crosses 65-chip cutoff
  for(let i=0;i<10;i++)solver.step()
  assert.ok(Number.isFinite(solver.checkConvergence().exploitability))
  assert.ok(solver.nodeReport(game.root).hands.some(h=>h[0]===oop))
  const checked=node(root.actions[0].child),chance=node(checked.actions[0].child)
  assert.ok(chance.chance)
  const river=node(chance.runouts.find(r=>r.card===card('7s')).child)
  assert.equal(river.p,0)
  assert.ok(solver.nodeReport(river.id).hands.some(h=>h[0]===oop))
})

test('raked trainer continuations use matched-pot rake and actual deviation gains',()=>{
  const core=runInThisContext(readFileSync(new URL('../public/turn-river-lab/core.js',import.meta.url),'utf8')+'\ncreateSolverCore()')
  const raw=portable();raw.rules.ranges[0]=[['AhAd',1]];raw.nodes[0].rows=[[oop,[.25,.75]]]
  raw.rules.rakePercent=5;raw.rules.rakeCap=6
  const c=validatePortable(raw)
  const cfg={...turnConfig(c,[...c.board,card('2c')],c.ranges,0,false),
    sizes0:[],sizes1:[],raiseSizes0:[],raiseSizes1:[],turnSizes0:[],turnSizes1:[],turnRaiseSizes0:[],turnRaiseSizes1:[],
    nativeTrainerSizing:{allInLimit:100,dont3bet:[false,false,false]}}
  const solver=new core.CFRSolver(core.makeGame(cfg))
  const report=solver.checkConvergence()
  assert.equal(report.oopEvBounds,null);assert.ok(report.exploitability<1e-8)
  assert.ok(Math.abs(solver.nodeReport(solver.game.root).hands[0][4][0]-95)<1e-8)
  const shove=new core.CFRSolver(core.makeGame({...cfg,turnSizes0:['a']}))
  assert.ok(Math.abs(shove.nodeReport(shove.game.root).hands[0][4][1]-144.5)<1e-8)
  assert.ok(Math.abs(shove.checkConvergence().exploitability-24.875)<1e-8)
})


function originalGtoc(rules,version,regrets,averages,decisions){
  const encode=x=>new TextEncoder().encode(JSON.stringify(x))
  const r=encode(rules),ev=version>=7?encode({decisions}):null
  const start=56+r.length,offset=start+8*regrets.length
  const out=new Uint8Array(offset+(ev?16+ev.length:0)),d=new DataView(out.buffer)
  out.set([71,84,79,67]);d.setUint32(4,version,true);d.setBigUint64(8,fnv64(r),true)
  d.setUint32(16,r.length,true);d.setInt32(20,30,true);d.setBigUint64(24,BigInt(regrets.length),true);d.setFloat64(40,1,true)
  out.set(r,56)
  regrets.forEach((v,i)=>d.setFloat32(start+4*i,v,true))
  averages.forEach((v,i)=>d.setFloat32(start+4*regrets.length+4*i,v,true))
  if(ev){d.setBigUint64(offset,BigInt(ev.length),true);d.setBigUint64(offset+8,fnv64(ev),true);out.set(ev,offset+16)}
  return out.buffer
}
test('original compact v5-v8 reconstruct physical flop strategies without portable payload',()=>{
  const rules={board:['As','8h','3d'],pot:100,stack:100,ranges:[[['AhAd',1],['KsQs',1]],[['JhJd',1]]],
    flopSizes0:[50],flopSizes1:[],flopRaiseSizes1:[],maxRaises:0,useSuitIsomorphism:false}
  // Native range order is lexicographic: KsQs precedes AhAd.
  const ev={
    '["Flop"]':{actions:['Check','Bet 50%'],rows:[[bluff,0,[0,0]],[oop,90,[85,95]]]},
    '["Flop","Check"]':{actions:['Check'],rows:[[ip,0,[0]]]},
    '["Flop","Bet 50%"]':{actions:['Fold','Call 50'],rows:[[ip,0,[0,0]]]}
  }
  for(const v of [5,6,7,8]){
    const c=decodeTrainer(originalGtoc(rules,v,[0,0,0,0,0,0],[1,3,3,1,2,8],ev))
    assert.deepEqual(c.nodes[0].rows.get(bluff).mix,[.25,.75])
    assert.deepEqual(c.nodes[0].rows.get(oop).mix,[.75,.25])
    assert.deepEqual(c.nodes[1].rows.get(ip).mix,[1])
    assert.deepEqual(c.nodes[2].rows.get(ip).mix,[.2,.8])
    assert.equal(c.nodes[2].actions[1].paid,50)
    assert.equal(actionLoss(c.nodes[0].rows.get(oop),0),v>=7?10:null)
  }
  const wrong=structuredClone(ev);wrong['["Flop"]'].actions.reverse()
  assert.throws(()=>decodeTrainer(originalGtoc(rules,8,[0,0,0,0,0,0],[1,3,3,1,2,8],wrong)),/does not match/)
  assert.throws(()=>decodeTrainer(originalGtoc(rules,5,[0,0,0,0],[1,3,2,8])),/shorter/)
})
test('native suit orbits, fixed flop locks and regret fallback',()=>{
  const rules={board:['As','8s','3s'],pot:100,stack:100,ranges:[
    [['AhAd',1],['AhAc',1],['AdAc',1]],[['JhJd',1],['JhJc',1],['JdJc',1]]],
    flopSizes0:[50],flopSizes1:[],maxRaises:0}
  const c=decodeTrainer(originalGtoc(rules,6,[0,0,0,0],[1,3,2,8]))
  for(const row of c.nodes[0].rows.values())assert.deepEqual(row.mix,[.25,.75])
  for(const row of c.nodes[2].rows.values())assert.deepEqual(row.mix,[.2,.8])
  const fixed={...rules,nodeLocks:[{history:['Flop'],percentages:[60,40]}]}
  const locked=decodeTrainer(originalGtoc(fixed,5,[0,0],[2,8]))
  for(const row of locked.nodes[0].rows.values())assert.deepEqual(row.mix,[.6,.4])
  const fallback=decodeTrainer(originalGtoc(rules,5,[1,3,0,0],[0,0,0,0]))
  for(const row of fallback.nodes[0].rows.values())assert.deepEqual(row.mix,[.25,.75])
  for(const row of fallback.nodes[2].rows.values())assert.deepEqual(row.mix,[.5,.5])
})

test('native partial lock constraints and all-in conversion',()=>{
  const rules={board:['As','8h','3d'],pot:100,stack:100,ranges:[[['AhAd',1]],[['JhJd',1]]],
    flopSizes0:[25,50],flopSizes1:[],flopRaiseSizes1:[],maxRaises:0,useSuitIsomorphism:false,
    nodeLocks:[{history:['Flop'],percentages:[20,-1,-1]}]}
  const c=decodeTrainer(originalGtoc(rules,6,Array(7).fill(0),[0,1,3,2,8,2,8]))
  const mix=c.nodes[0].rows.get(oop).mix
  mix.forEach((v,i)=>assert.ok(Math.abs(v-[.2,.2,.6][i])<1e-12))
  const jam=decodeTrainer(originalGtoc({...rules,flopSizes0:['e'],allInThreshold:20,nodeLocks:[]},
    5,Array(4).fill(0),[1,3,2,8]))
  assert.equal(jam.nodes[0].actions[1].label,'All-in 100')
  assert.equal(jam.nodes[2].actions[1].next,'runout')
})
