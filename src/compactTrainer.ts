import { reconstructNativeFlop } from './nativeCompact.js'
// GTOSolver portable compact checkpoint adapter. Both engines use rank-major
// shdc card IDs and lexicographic unordered combo IDs. Do not mix with the
// application's cdhs card IDs without converting suits.
export const trainerCombos: [number,number][] = []
for(let a=0;a<52;a++) for(let b=a+1;b<52;b++) trainerCombos.push([a,b])
export const trainerCard = (id:number) => '23456789TJQKA'[id>>2]+'shdc'[id&3]
export const trainerCardId = (s:string) => {
  if(typeof s!=='string'||! /^[2-9TJQKA][shdc]$/.test(s)) throw Error('Invalid card code: '+s)
  return '23456789TJQKA'.indexOf(s[0])*4+'shdc'.indexOf(s[1])
}
export const trainerComboId = (a:number,b:number) => {
  if(a>b) [a,b]=[b,a]
  if(a===b||a<0||b>51) throw Error('Invalid combo')
  return a*(103-a)/2+b-a-1
}
export type Pair<T>=[T,T]
export type ActionKind='check'|'fold'|'call'|'bet'|'raise'
export type TrainerAction={kind:ActionKind;label:string;total:number;paid:number;next:number|'fold'|'turn'|'runout'}
export type TrainerRow={mix:number[];ev:(number|null)[]}
export type TrainerNode={history:string[];player:0|1;committed:Pair<number>;actions:TrainerAction[];rows:Map<number,TrainerRow>}
type Size=number|string
export type NativeRules={
  board:string[];pot:number;stack:number;ranges:Pair<[string,number][]>;
  rakePercent?:number;rakeCap?:number;maxRaises?:number;allIn?:boolean;allInThreshold?:number;
  flopDont3bet?:boolean;turnDont3bet?:boolean;riverDont3bet?:boolean;useSuitIsomorphism?:boolean;
  flopOpening?:'normal'|'force-oop-bet'|'force-ip-bet';flopEntryMode?:'normal'|'ip-aggressor';
  flopSizes0?:Size[];flopSizes1?:Size[];flopRaiseSizes0?:Size[];flopRaiseSizes1?:Size[];flopDonkSizes0?:Size[];
  sizes0?:Size[];sizes1?:Size[];raiseSizes0?:Size[];raiseSizes1?:Size[];
  turnSizes0?:Size[];turnSizes1?:Size[];turnRaiseSizes0?:Size[];turnRaiseSizes1?:Size[];
  turnDonkSizes0?:Size[];riverDonkSizes0?:Size[];
  nodeLocks?:{history:string[]}[];
}
export type TrainerCapture={rules:NativeRules;iteration:number;board:number[];ranges:Pair<Float64Array>;nodes:TrainerNode[];continuationProblem:string|null}
type PortableNode=Omit<TrainerNode,'rows'>&{rows:[number,number[]][]}
export type Portable={format:string;rules:NativeRules;iteration:number;nodes:PortableNode[];decisions?:Record<string,{actions:string[];rows:[number,number|null,(number|null)[]][]}>}
const validInt=(n:unknown,min=0,max=Number.MAX_SAFE_INTEGER):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max
function fail(s:string):never{throw Error(s)}
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)
const maxFile=384*1024*1024
export function fnv64(bytes:Uint8Array){
  let h=14695981039346656037n
  for(const byte of bytes) h=BigInt.asUintN(64,(h^BigInt(byte))*1099511628211n)
  return h
}
export function normalizedMix(mix:number[],n=mix.length){
  if(!Array.isArray(mix)||mix.length!==n||!n||mix.some(p=>!finite(p)||p<0||p>1+1e-6))fail('Invalid saved strategy probabilities')
  const sum=mix.reduce((a,b)=>a+b,0)
  if(Math.abs(sum-1)>1e-4)fail('Saved strategy does not sum to one')
  return mix.map(p=>p/sum)
}
const blocked=(id:number,board:number[])=>trainerCombos[id].some(c=>board.includes(c))
export function validatePortable(raw:Portable):TrainerCapture{
  if(raw?.format!=='GTOSolver.trainer.v1')fail('Unsupported portable trainer file')
  const r=raw.rules
  if(!r||!Array.isArray(r.board)||r.board.length!==3||!validInt(r.pot,1,1e9)||!validInt(r.stack,1,1e9)||!validInt(raw.iteration))
    fail('Invalid saved flop rules')
  const board=r.board.map(trainerCardId)
  if(new Set(board).size!==3||!Array.isArray(r.ranges)||r.ranges.length!==2)fail('Invalid saved board or ranges')
  const ranges=r.ranges.map(rows=>{
    if(!Array.isArray(rows))fail('Invalid range rows')
    const weights=new Float64Array(1326),seen=new Set<number>()
    for(const row of rows){
      if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||row[0].length!==4||!finite(row[1])||row[1]<0||row[1]>1)fail('Invalid range row')
      const id=trainerComboId(trainerCardId(row[0].slice(0,2)),trainerCardId(row[0].slice(2)))
      if(seen.has(id))fail('Duplicate range combo')
      seen.add(id); if(!blocked(id,board)) weights[id]=row[1]
    }
    if(!weights.some(w=>w>0))fail('Empty saved range')
    return weights
  }) as Pair<Float64Array>
  if(!Array.isArray(raw.nodes)||!raw.nodes.length||raw.nodes.length>100000)fail('Invalid portable flop tree')
  const parent=new Uint32Array(raw.nodes.length)
  const nodes=raw.nodes.map((n,index):TrainerNode=>{
    if(!n||!(n.player===0||n.player===1)||!Array.isArray(n.history)||n.history.some(x=>typeof x!=='string')||
       !Array.isArray(n.committed)||n.committed.length!==2||n.committed.some(x=>!validInt(x,0,r.stack))||
       !Array.isArray(n.actions)||!n.actions.length||n.actions.length>32||!Array.isArray(n.rows))
      fail('Invalid flop decision '+index)
    if(index===0&&(n.player!==0||n.committed.some(Boolean)||JSON.stringify(n.history)!=='["Flop"]'))fail('Invalid flop root')
    const own=n.committed[n.player],other=n.committed[1-n.player]
    const actionLabels=new Set<string>()
    for(const a of n.actions){
      if(!a||!['check','fold','call','bet','raise'].includes(a.kind)||typeof a.label!=='string'||actionLabels.has(a.label)||
         !validInt(a.total,own,r.stack)||a.paid!==a.total-own||
         (a.kind==='check'&&(own!==other||a.paid!==0))||(a.kind==='fold'&&(own>=other||a.paid!==0))||
         (a.kind==='call'&&(own>=other||a.total!==other))||
         (a.kind==='bet'&&(own!==other||a.total<=other))||(a.kind==='raise'&&(own>=other||a.total<=other)))
        fail('Invalid saved action at decision '+index)
      actionLabels.add(a.label)
      if(typeof a.next==='number'){
        if(!validInt(a.next,index+1,raw.nodes.length-1)||++parent[a.next]!==1||a.kind==='fold'||a.kind==='call')fail('Invalid flop child')
        const child=raw.nodes[a.next]
        if(!child||child.player===n.player||!Array.isArray(child.committed)||child.committed[n.player]!==a.total||
           child.committed[1-n.player]!==other||JSON.stringify(child.history)!==JSON.stringify([...n.history,a.label]))fail('Mismatched flop child')
      }else if(a.next==='fold'){
        if(a.kind!=='fold')fail('Invalid fold terminal')
      }else if(a.next==='turn'||a.next==='runout'){
        if(!['check','call'].includes(a.kind)||a.total!==other||(a.next==='runout')!==(other===r.stack))fail('Invalid street transition')
      }else fail('Unknown flop action destination')
    }
    const saved=raw.decisions?.[JSON.stringify(n.history)]
    const evs=new Map<number,(number|null)[]>()
    if(saved){
      if(JSON.stringify(saved.actions)!==JSON.stringify(n.actions.map(a=>a.label))||!Array.isArray(saved.rows))fail('Saved EV action order differs from policy')
      for(const row of saved.rows){
        if(!Array.isArray(row)||!validInt(row[0],0,1325)||evs.has(row[0])||!Array.isArray(row[2])||
           row[2].length!==n.actions.length||row[2].some(v=>v!==null&&!finite(v)))fail('Invalid saved EV row')
        evs.set(row[0],row[2])
      }
    }
    const rows=new Map<number,TrainerRow>()
    for(const [id,mix] of n.rows){
      if(!validInt(id,0,1325)||rows.has(id)||blocked(id,board)||ranges[n.player][id]<=0)fail('Invalid saved combo row')
      rows.set(id,{mix:normalizedMix(mix,n.actions.length),ev:evs.get(id)??n.actions.map(()=>null)})
    }
    for(let id=0;id<1326;id++)if(ranges[n.player][id]>0&&!rows.has(id))fail('Missing saved policy for a range combo')
    return {...n,rows}
  })
  if(parent[0]||parent.slice(1).some(n=>n!==1))fail('Unreachable flop decision')
  if(r.rakePercent!==undefined&&(!finite(r.rakePercent)||r.rakePercent<0||r.rakePercent>100))fail('Invalid rake')
  if(r.rakeCap!==undefined&&(!finite(r.rakeCap)||r.rakeCap<0))fail('Invalid rake cap')
  const continuationProblem=r.nodeLocks?.some(lock=>lock.history.some(step=>step.startsWith('Turn ')||step.startsWith('River ')))?
    'This file has later-street node locks. Browser continuations cannot preserve them yet.':null
  return {rules:r,iteration:raw.iteration,board,ranges,nodes,continuationProblem}
}
export function decodeTrainer(bytes:ArrayBuffer):TrainerCapture{
  if(bytes.byteLength===0||bytes.byteLength>maxFile)fail('Trainer file exceeds the 384 MiB limit or is empty')
  const u=new Uint8Array(bytes),decoder=new TextDecoder('utf-8',{fatal:true})
  const json=(start:number,end:number)=>JSON.parse(decoder.decode(u.subarray(start,end)))
  if(u[0]!==71||u[1]!==84||u[2]!==79||u[3]!==67)return validatePortable(json(0,u.length))
  if(u.length<56)fail('Truncated GTOC header')
  const d=new DataView(bytes),version=d.getUint32(4,true)
  if(![5,6,7,8].includes(version))fail('Expected an original GTOSolver compact flop save (GTOC v5–v8)')
  const len=d.getUint32(16,true),iteration=d.getInt32(20,true),scalars=d.getBigUint64(24,true),algorithm=d.getUint32(36,true)
  if(len===0||len>64*1024*1024||iteration<0||![0,3,6].includes(algorithm)||d.getUint32(32,true)!==0||d.getFloat64(40,true)!==1||d.getBigUint64(48,true)!==0n||
     scalars>BigInt(Math.floor(u.length/8)))fail('Invalid native checkpoint header')
  const start=56+len,count=Number(scalars),offset=start+8*count
  if(start>u.length||offset>u.length||fnv64(u.subarray(56,start))!==d.getBigUint64(8,true))fail('Corrupted GTOC rules or learner length')
  const rules=json(56,start)
  let decisions:Portable['decisions']
  if(version===7||version===8){
    if(offset+16>u.length)fail('Missing GTOC EV payload')
    const size=d.getBigUint64(offset,true)
    if(size===0n||size>256n*1024n*1024n||BigInt(offset+16)+size!==BigInt(u.length))fail('Invalid GTOC EV payload length')
    if(fnv64(u.subarray(offset+16))!==d.getBigUint64(offset+8,true))fail('Corrupted GTOC strategy payload')
    const payload=json(offset+16,u.length)
    if(payload.trainer)return validatePortable({...payload.trainer,rules,iteration,decisions:payload.decisions})
    decisions=payload.decisions
    if(!decisions||typeof decisions!=='object'||Array.isArray(decisions)||!Object.keys(decisions).length)fail('Missing native flop EV decisions')
  }else if(offset!==u.length)fail('Unexpected data after native compact learner planes')
  return validatePortable(reconstructNativeFlop({rules,iteration,algorithm,scalars:count,decisions,
    readRegret:i=>d.getFloat32(start+4*i,true),readAverage:i=>d.getFloat32(start+4*count+4*i,true)}))
}
export function weightedIndex(weights:ArrayLike<number>,random=Math.random){
  let sum=0,last=-1
  for(let i=0;i<weights.length;i++){const w=weights[i];if(!finite(w)||w<0)fail('Invalid sampling weight');if(w>0)last=i;sum+=w}
  if(!(sum>0)||!Number.isFinite(sum))fail('No compatible positive-reach strategy')
  let roll=random()*sum
  for(let i=0;i<weights.length;i++){roll-=weights[i];if(weights[i]>0&&roll<0)return i}
  return last
}
export const disjoint=(a:number,b:number)=>!trainerCombos[a].some(c=>trainerCombos[b].includes(c))
export function dealTrainer(ranges:Pair<Float64Array>,random=Math.random):Pair<number>{
  const marginal=new Float64Array(1326)
  for(let a=0;a<1326;a++)if(ranges[0][a]>0){
    let mass=0
    for(let b=0;b<1326;b++)if(ranges[1][b]>0&&disjoint(a,b))mass+=ranges[1][b]
    marginal[a]=ranges[0][a]*mass
  }
  const a=weightedIndex(marginal,random)
  const other=Float64Array.from(ranges[1],(w,b)=>disjoint(a,b)?w:0)
  return [a,weightedIndex(other,random)]
}
export function rngTarget(actions:TrainerAction[],mix:number[],roll:number,invert=true){
  const normalized=normalizedMix(mix,actions.length)
  if(!validInt(roll,0,100))fail('Invalid RNG roll')
  const priority=(a:TrainerAction)=>a.kind==='fold'?2:['check','call'].includes(a.kind)?1:0
  const order=actions.map((_,i)=>i).sort((a,b)=>priority(actions[a])-priority(actions[b])||actions[b].paid-actions[a].paid)
  if(invert)order.reverse()
  const positive=order.filter(i=>normalized[i]>0)
  let end=0
  for(const i of positive){end+=normalized[i]*100;if(roll<end||i===positive[positive.length-1])return i}
  return fail('No RNG target')
}
export function actionLoss(row:TrainerRow,index:number):number|null{
  if(row.ev.length!==row.mix.length||row.ev.some(v=>!finite(v))||!validInt(index,0,row.mix.length-1))return null
  return Math.max(0,Math.max(...row.ev as number[])-(row.ev[index] as number))
}
export function drawCard(board:number[],hands:Pair<number>,random=Math.random,candidates:number[]=Array.from({length:52},(_,i)=>i)){
  const used=new Set([...board,...trainerCombos[hands[0]],...trainerCombos[hands[1]]])
  const legal=candidates.filter(c=>validInt(c,0,51)&&!used.has(c))
  if(!legal.length)fail('No legal public card in continuation')
  return legal[Math.floor(random()*legal.length)]
}
export function propagateFlop(ranges:Pair<Float64Array>,node:TrainerNode,action:number){
  const next=ranges[node.player]
  for(let id=0;id<1326;id++)if(next[id]>0)next[id]*=node.rows.get(id)?.mix[action]??0
}
export const trainerMemoryOptions=[512,1024,2048,3072,4096] as const
export const trainerDefaultMemoryMiB=1024
export function turnConfig(capture:TrainerCapture,board:number[],ranges:Pair<Float64Array>,invested:number,ipAggressor:boolean,memoryMiB:number=trainerDefaultMemoryMiB){
  if(!trainerMemoryOptions.some(n=>n===memoryMiB))fail('Invalid turn solver memory budget')
  if(capture.continuationProblem)fail(capture.continuationProblem)
  const r=capture.rules,stack=r.stack-invested
  if(board.length!==4||!validInt(invested,0,r.stack-1)||stack<=0)fail('Invalid turn entry')
  const weights=ranges.map(range=>Float64Array.from(range,(w,id)=>blocked(id,board)?0:w))
  const sizes0=r.sizes0??[],sizes1=r.sizes1??[],turnSizes0=r.turnSizes0??sizes0,turnSizes1=r.turnSizes1??sizes1
  // Native all-in threshold is cumulative from the flop root.
  if(r.allInThreshold!==undefined&&(!finite(r.allInThreshold)||r.allInThreshold<0||r.allInThreshold>100))fail('Invalid native all-in threshold')
  const cutoff=r.stack*(r.allInThreshold??100)
  let limit=Math.floor(cutoff/100)
  while(limit>0&&limit*100>cutoff)limit--
  while(limit<r.stack&&(limit+1)*100<=cutoff)limit++
  return {board,pot:r.pot+2*invested,stack,weights0:weights[0],weights1:weights[1],
    sizes0,sizes1,turnSizes0,turnSizes1,raiseSizes0:r.raiseSizes0??sizes0,raiseSizes1:r.raiseSizes1??sizes1,
    turnRaiseSizes0:r.turnRaiseSizes0??turnSizes0,turnRaiseSizes1:r.turnRaiseSizes1??turnSizes1,
    turnDonkSizes0:r.turnDonkSizes0??null,riverDonkSizes0:r.riverDonkSizes0??null,
    turnEntryMode:ipAggressor?'ip-aggressor':'normal',maxRaises:r.maxRaises??0,allIn:r.allIn??false,
    nativeTrainerSizing:{allInLimit:Math.max(-stack,limit-invested),dont3bet:[false,!!r.turnDont3bet,!!r.riverDont3bet]},
    trainerRake:(r.rakePercent??0)>0?{percent:r.rakePercent!,cap:r.rakeCap??0}:null,
    useSuitIsomorphism:r.useSuitIsomorphism!==false,storageLayout:'compact',storagePrecision:'f32-regrets',
    maxNodes:1000000,memoryLimitBytes:memoryMiB*1024*1024,preparationLimitBytes:memoryMiB*1024*1024,gtoAlgorithm:'dcfr',equilibrium:'gto'}
}
