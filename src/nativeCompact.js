// Read the original GTOSolver compact checkpoint learner planes.
// Reference: GTOSolver native/game/tree.cpp, prepare.cpp, engine.cpp and
// app/checkpoint.cpp at 8e839f1 (before the portable trainer export).
// No native solver or conversion is required. Never guess a row layout.
const invalid = message => { throw Error('Native compact save: '+message) }
const cardId = s => {
  if(typeof s!=='string'||!/^[2-9TJQKA][shdc]$/i.test(s))invalid('invalid card code')
  return '23456789TJQKA'.indexOf(s[0].toUpperCase())*4+'shdc'.indexOf(s[1].toLowerCase())
}
const cardText = c => '23456789TJQKA'[c>>2]+'shdc'[c&3]
const comboId = (a,b) => {
  if(a===b)invalid('repeated card in combo')
  if(a>b)[a,b]=[b,a]
  return a*(103-a)/2+b-a-1
}
const comboTextId = s => {
  if(typeof s!=='string'||s.length!==4)invalid('invalid combo')
  return comboId(cardId(s.slice(0,2)),cardId(s.slice(2)))
}
const combos=[]
for(let a=0;a<52;a++)for(let b=a+1;b<52;b++)combos.push([a,b])
const permute = (xs,prefix=[],out=[]) => {
  if(!xs.length)out.push(prefix)
  else for(let i=0;i<xs.length;i++)permute(xs.filter((_,j)=>j!==i),[...prefix,xs[i]],out)
  return out
}
const permutations=permute([0,1,2,3])
const mapCard=(c,p)=>(c&~3)+p[c&3]
const mapCombo=(id,p)=>comboId(...combos[id].map(c=>mapCard(c,p)))
const sameMix=(a,b)=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i])
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const int=(x,low,high)=>Number.isInteger(x)&&x>=low&&x<=high
function readRange(rows,board) {
  if(!Array.isArray(rows))invalid('invalid range')
  const seen=new Set(),weights=new Float64Array(1326)
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==2||!Number.isFinite(row[1])||row[1]<0||row[1]>1)invalid('invalid range weight')
    const id=comboTextId(row[0])
    if(seen.has(id))invalid('duplicate range combo')
    seen.add(id)
    if(!combos[id].some(c=>board.includes(c)))weights[id]=row[1]
  }
  const ids=Array.from(weights.keys()).filter(id=>weights[id]>0)
  const total=sum(ids.map(id=>weights[id]))
  if(!ids.length||!Number.isFinite(total)||total<=0)invalid('empty range')
  // Native make_range normalizes the unblocked range in lexicographic combo order.
  for(const id of ids)weights[id]/=total
  return {ids,weights}
}
function readLocks(rules){
  const locks=new Map()
  if(rules.nodeLocks!==undefined&&!Array.isArray(rules.nodeLocks))invalid('invalid node locks')
  for(const raw of rules.nodeLocks??[]){
    if(!raw||!Array.isArray(raw.history)||raw.history[0]!=='Flop'||raw.history.some(s=>typeof s!=='string'))invalid('invalid lock history')
    const key=JSON.stringify(raw.history)
    if(locks.has(key))invalid('duplicate node lock')
    const global=raw.percentages,perCombo=new Map()
    if((global!==undefined)===(raw.comboPercentages!==undefined))invalid('invalid lock form')
    if(global===undefined){
      if(!raw.comboPercentages||typeof raw.comboPercentages!=='object'||Array.isArray(raw.comboPercentages))invalid('invalid combo locks')
      for(const [name,mix] of Object.entries(raw.comboPercentages)){
        const id=comboTextId(name)
        if(perCombo.has(id))invalid('duplicate locked combo')
        perCombo.set(id,mix)
      }
      if(!perCombo.size)invalid('empty combo locks')
    }
    const validate=mix=>{
      if(!Array.isArray(mix)||!mix.length||mix.some(x=>!Number.isFinite(x)||x!==-1&&(x<0||x>100)))invalid('invalid lock percentages')
      const free=mix.filter(x=>x===-1).length,fixed=sum(mix.filter(x=>x>=0))
      if(free?free===mix.length||fixed>100:Math.abs(fixed-100)>1e-7)invalid('invalid lock mass')
    }
    if(global!==undefined)validate(global)
    for(const mix of perCombo.values())validate(mix)
    locks.set(key,{history:raw.history,global,perCombo})
  }
  return locks
}
function transforms(rules,board,ranges,locks){
  if(rules.useSuitIsomorphism===false)return [permutations[0]]
  return permutations.filter(p=>{
    if(!board.every(c=>board.includes(mapCard(c,p))))return false
    for(const range of ranges){
      for(const id of range.ids){
        const mapped=mapCombo(id,p)
        if(!(range.weights[mapped]>0)||range.weights[mapped]!==range.weights[id])return false
      }
    }
    // Later-street locks also constrain the global native suit orbit, even
    // though they cannot be continued in the browser yet.
    for(const lock of locks.values()){
      const history=lock.history.map(s=>/^(Turn|River) [2-9TJQKA][shdc]$/.test(s)?s.slice(0,-2)+cardText(mapCard(cardId(s.slice(-2)),p)):s)
      const other=locks.get(JSON.stringify(history))
      if(!other||!sameMix(lock.global,other.global)||lock.perCombo.size!==other.perCombo.size)return false
      for(const [id,mix] of lock.perCombo)if(!sameMix(mix,other.perCombo.get(mapCombo(id,p))))return false
    }
    return true
  })
}
function parseSizes(sizes,raise){
  if(!Array.isArray(sizes))invalid('invalid sizing list')
  const parsed=sizes.map(s=>{
    if(typeof s==='number'&&Number.isFinite(s)&&s>0&&s<=1000)return {kind:0,value:s}
    if(s==='e')return {kind:1,value:0}
    if(s==='a')return {kind:2,value:0}
    if(typeof s==='string'&&/^[0-9]+(?:\.[0-9]+)?[ex]$/.test(s)){
      const n=Number(s.slice(0,-1))
      if(s.endsWith('e')&&int(n,1,100))return {kind:1,value:n}
      if(s.endsWith('x')&&raise&&n>=2&&n<=1000)return {kind:3,value:n}
    }
    return invalid('unsupported sizing expression '+String(s))
  }).sort((a,b)=>a.kind-b.kind||a.value-b.value)
  const distinct=parsed.filter((s,i)=>i===0||s.kind!==parsed[i-1].kind||s.value!==parsed[i-1].value)
  if(distinct.length>8)invalid('too many sizes')
  return distinct
}
function flopSizes(r,p,raise){
  const suffix=String(p),bets=r['flopSizes'+suffix]??r['turnSizes'+suffix]??r['sizes'+suffix]??[]
  return parseSizes(raise?(r['flopRaiseSizes'+suffix]??bets):bets,raise)
}
function reconstructTree(r,decisions){
  const nodes=[],seen=new Set()
  const stack=r.stack,pot=r.pot,cutoff=r.allInThreshold??100,maxRaises=r.maxRaises??0
  if(!int(stack,1,2147483647)||!int(pot,1,2147483647)||!int(maxRaises,0,4)||!Number.isFinite(cutoff)||cutoff<0||cutoff>100)invalid('invalid betting rules')
  const opening=r.flopOpening??'normal',entry=r.flopEntryMode??'normal'
  if(!['normal','force-oop-bet','force-ip-bet'].includes(opening)||!['normal','ip-aggressor'].includes(entry))invalid('unsupported flop entry')
  const bet=[flopSizes(r,0,false),flopSizes(r,1,false)],raise=[flopSizes(r,0,true),flopSizes(r,1,true)]
  const donk=r.flopDonkSizes0===undefined?null:parseSizes(r.flopDonkSizes0,false)
  const cap=r.flopDont3bet?Math.min(maxRaises,1):maxRaises
  const labelNumber=n=>n<1e-6?n.toExponential():String(n)
  function visit(history,player,committed,checked,lastRaise,raises){
    if(nodes.length>=100000||history.length>32)invalid('flop decision tree too large')
    const id=nodes.length,node={history,player,committed,actions:[],rows:[]}
    nodes.push(node)
    const key=JSON.stringify(history),saved=decisions?.[key]
    if(decisions&&!saved)invalid('missing saved EV decision at '+history.join(' / '))
    if(saved&&!Array.isArray(saved.actions))invalid('invalid saved EV action list')
    seen.add(key)
    const own=committed[player],other=committed[1-player],toCall=other-own
    const forceCheck=id===0&&opening==='force-ip-bet'
    const forceBet=!toCall&&(id===0&&opening==='force-oop-bet'||player===1&&checked&&opening==='force-ip-bet')
    const close=other===stack?'runout':'turn'
    function add(kind,label,total,next,expectedFraction){
      const recorded=saved?.actions[node.actions.length]
      if(saved){
        let matches=recorded===label
        if(!matches&&expectedFraction!==undefined&&typeof recorded==='string'){
          const match=/^(Bet|Raise|Donk) ([0-9.eE+-]+)%$/.exec(recorded)
          const expectedKind=label.split(' ')[0]
          matches=!!match&&match[1]===expectedKind&&Number(match[2])===expectedFraction
        }
        if(!matches)invalid('saved EV action does not match reconstructed tree at '+history.join(' / ')+': '+String(recorded)+' versus '+label)
        label=recorded
      }
      // Native allocates nodes pre-order; later streets have no flop learner slots.
      const action={kind,label,total,paid:total-own,next:null}
      node.actions.push(action)
      action.next=typeof next==='function'?next(label):next
    }
    const descend=(total,wasChecked,nextLast,nextRaises)=>label=>{
      const c=committed.slice();c[player]=total
      return visit([...history,label],1-player,c,wasChecked,nextLast,nextRaises)
    }
    if(!toCall&&!forceBet)add('check','Check',own,checked?close:descend(own,true,lastRaise,raises))
    else if(toCall){
      add('fold','Fold',own,'fold')
      add('call','Call '+toCall,other,close)
    }
    if(!forceCheck&&!(toCall&&(raises>=cap||other>=stack))){
      const isDonk=!toCall&&!checked&&player===0&&entry==='ip-aggressor'&&donk!==null
      const sizes=toCall?raise[player]:isDonk?donk:bet[player]
      const afterCall=pot+committed[0]+committed[1]+toCall,remaining=stack-other
      const options=[]
      for(const spec of sizes){
        let amount
        if(spec.kind===0)amount=afterCall*spec.value/100
        else if(spec.kind===1)amount=0.5*afterCall*Math.expm1(Math.log1p(2*remaining/afterCall)/(spec.value||3))
        else if(spec.kind===2)amount=remaining
        else amount=(spec.value-1)*other // street base is zero on flop
        const rounded=Math.round(Math.min(amount,remaining))
        const capped=Math.min(stack,other+Math.max(toCall?lastRaise:1,rounded))
        const total=capped*100>stack*cutoff?stack:capped
        const fraction=spec.kind===0?spec.value:100*(capped-other)/afterCall
        options.push({total,fraction})
      }
      if(r.allIn)options.push({total:stack,fraction:0})
      options.sort((a,b)=>a.total-b.total) // stable, as in native tree
      let previous=other
      for(const {total,fraction} of options){
        if(total===previous)continue
        previous=total
        const kind=toCall?'raise':'bet'
        const allIn=total===stack
        const prefix=toCall?'Raise':isDonk?'Donk':'Bet'
        const label=allIn?'All-in '+(total-own):prefix+' '+labelNumber(fraction)+'%'
        add(kind,label,total,descend(total,false,Math.max(lastRaise,total-other),raises+Number(toCall>0)),allIn?undefined:fraction)
      }
    }
    if(!node.actions.length||saved&&saved.actions.length!==node.actions.length)invalid('saved EV action count does not match native tree')
    return id
  }
  visit(['Flop'],0,[0,0],false,1,0)
  if(decisions&&Object.keys(decisions).length!==seen.size)invalid('unmatched saved flop EV decisions')
  return nodes
}
function constraint(mix,count){
  if(!mix)return null
  if(mix.length!==count)invalid('lock action count does not match tree')
  const free=mix.filter(x=>x<0).length,fixed=sum(mix.filter(x=>x>=0))
  if(!free)return {fixed:mix.map(v=>v/100)}
  if(free===1||fixed>=100)return {fixed:mix.map(v=>(v<0?(100-fixed)/free:v)/100)}
  return {partial:mix,remaining:(100-fixed)/100,free}
}
function applyConstraint(mix,c){
  if(!c?.partial)return mix
  const mass=sum(mix.filter((_,i)=>c.partial[i]<0))
  return mix.map((p,i)=>c.partial[i]<0?c.remaining*(mass>0?p/mass:1/c.free):c.partial[i]/100)
}
export function reconstructNativeFlop({rules,iteration,algorithm,scalars,readRegret,readAverage,decisions}){
  if(!rules||!Array.isArray(rules.board)||rules.board.length!==3||!Array.isArray(rules.ranges)||rules.ranges.length!==2)invalid('expected a flop and two exact ranges')
  if(![0,3,6].includes(algorithm))invalid('unsupported algorithm')
  if(!int(iteration,0,2147483647)||!int(scalars,0,50000000))invalid('invalid learner header')
  // Normalize card spelling, which native parse_combo accepts case-insensitively.
  const board=rules.board.map(cardId)
  if(new Set(board).size!==3)invalid('duplicate flop card')
  const ranges=rules.ranges.map(r=>readRange(r,board))
  const locks=readLocks(rules),suits=transforms(rules,board,ranges,locks)
  const masters=ranges.map(range=>{
    const result=new Int32Array(1326).fill(-1)
    for(const id of range.ids)result[id]=Math.min(...suits.map(s=>mapCombo(id,s)))
    return result
  })
  const nodes=reconstructTree(rules,decisions)
  const scale=2**(-Math.floor(Math.log2(Math.max(rules.pot,rules.stack))))
  const tieFloor=16*Number.EPSILON*(rules.pot+rules.stack)*scale
  const maxRegret=(Math.max(1,iteration)+1)*8*(rules.pot+rules.stack)*scale
  let offset=0
  const usedLocks=new Set()
  // All flop decision records appear in the same depth-first order as the
  // native tree, even when full turn/river subtrees occur between them.
  for(const node of nodes){
    const count=node.actions.length,p=node.player,ids=ranges[p].ids
    const key=JSON.stringify(node.history),lock=locks.get(key)
    if(lock){
      usedLocks.add(key)
      for(const id of lock.perCombo.keys())if(!ids.includes(id))invalid('locked combo absent or blocked at flop decision')
    }
    const learners=new Map(),fixed=new Map(),partial=new Map(),rowIds=new Map()
    for(const id of ids){
      if(count===1){rowIds.set(id,-1);continue}
      const c=constraint(lock?.global??lock?.perCombo.get(id),count)
      if(c?.fixed){fixed.set(id,c.fixed);continue}
      const master=masters[p][id]
      if(master!==id){
        if(!rowIds.has(master)||rowIds.get(master)<0)invalid('inconsistent lock in suit orbit')
        rowIds.set(id,rowIds.get(master))
      }else{
        const row=learners.size
        learners.set(id,row);rowIds.set(id,row)
        if(c?.partial)partial.set(row,c)
      }
    }
    const n=learners.size,slots=n*count
    if(offset+slots>scalars)invalid('learner plane is shorter than reconstructed tree')
    const policies=[]
    for(let row=0;row<n;row++){
      const avg=[],reg=[]
      for(let k=0;k<count;k++){
        const a=readAverage(offset+k*n+row),v=readRegret(offset+k*n+row)
        if(!Number.isFinite(a)||a<0||!Number.isFinite(v)||algorithm===0&&v<0||Math.abs(v)>maxRegret)invalid('invalid saved learner value')
        avg.push(a);reg.push(Math.max(0,v))
      }
      const as=sum(avg),rs=sum(reg)
      const mix=as>0?avg.map(a=>a/as):rs>tieFloor?reg.map(v=>v/rs):Array(count).fill(1/count)
      policies.push(applyConstraint(mix,partial.get(row)))
    }
    for(const id of ids)node.rows.push([id,count===1?[1]:fixed.get(id)??policies[rowIds.get(id)]])
    offset+=slots
    if(decisions){
      const rows=decisions[key].rows
      if(!Array.isArray(rows)||rows.length!==ids.length||rows.some((r,i)=>!Array.isArray(r)||r[0]!==ids[i]))invalid('saved EV combo order differs from native range at '+node.history.join(' / '))
    }
  }
  if(offset!==scalars)invalid('learner plane length does not match reconstructed tree ('+offset+' vs '+scalars+')')
  for(const [key,lock] of locks)if(!lock.history.some(s=>s.startsWith('Turn ')||s.startsWith('River '))&&!usedLocks.has(key))invalid('unmatched flop lock')
  const normalizedRules={...rules,board:board.map(cardText),ranges:rules.ranges.map(rows=>rows.map(([name,w])=>[combos[comboTextId(name)].map(cardText).join(''),w]))}
  return {format:'GTOSolver.trainer.v1',rules:normalizedRules,iteration,nodes,decisions}
}
