import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { evaluate } from './cards.ts'
import { actionLoss, dealTrainer, decodeTrainer, drawCard, normalizedMix, propagateFlop, rngTarget,
  trainerCard, trainerCombos, turnConfig, trainerMemoryOptions, trainerDefaultMemoryMiB, weightedIndex, type Pair, type TrainerAction, type TrainerCapture,
  type TrainerRow } from './compactTrainer.ts'
import { chipCounts, chipDenominations, chipColors, chipScales, describeTrainerAction, trainerTableAmounts,
  trainerSettlement, trainerFeedbackBands, type DisplayAction } from './trainerPresentation.js'
import './compact-trainer.css'

type Decision={player:0|1;actions:TrainerAction[];row:TrainerRow}
type RemoteNode=({kind:'decision';committed:Pair<number>}&Decision)|{kind:'chance';runouts:{card:number;child:number}[]}|{kind:'terminal';winner:number|null}
type WorkerReply={type:'result';node:RemoteNode;iteration?:number;exploitability?:number;pot?:number}
type Source={name:string;read:()=>Promise<ArrayBuffer>}
type Settings={hero:'0'|'1'|'random';target:number;iterations:number;delay:number;threshold:number;invert:boolean;bb:number;showBB:boolean;feedbackSeconds:number;memoryMiB:number}
type HistoryEntry={text:string;street?:boolean}|{player:0|1;action:DisplayAction;reviewIndex?:number}
type Hand={capture:TrainerCapture;name:string;hero:0|1;hands:Pair<number>;board:number[];ranges:Pair<Float64Array>;
  committed:Pair<number>;streetBase:number;flopNode:number;turnBase:number;onTurn:boolean;ipAggressor:boolean;decision:Decision|null;
  roll:number;pending:boolean;ended:boolean;terminal:boolean;awards:Pair<number>;prizes:Pair<number>;returned:Pair<number>;rake:number;
  lastActions:Pair<DisplayAction|null>;folded:0|1|null;history:HistoryEntry[];status:string;settings:Settings}
type Feedback={actions:TrainerAction[];displays:DisplayAction[];row:TrainerRow;chosen:number;target:number;roll:number;loss:number|null;grade:string;inverted:boolean;board:number[];combo:number;pot:number;sequence:number}
type Stats={hands:number;terminal:number;decisions:number;hits:number;errors:number;evCount:number;loss:number}
const initialStats:Stats={hands:0,terminal:0,decisions:0,hits:0,errors:0,evCount:0,loss:0}
const defaults:Settings={hero:'random',target:.2,iterations:2000,delay:2,threshold:1,invert:true,bb:10,showBB:false,feedbackSeconds:5,memoryMiB:trainerDefaultMemoryMiB}
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
const message=(e:unknown)=>e instanceof Error?e.message:String(e)
function Card({id,hidden=false}:{id:number;hidden?:boolean}){
  const c=trainerCard(id),s=c[1],glyph=({s:'♠',h:'♥',d:'♦',c:'♣'} as Record<string,string>)[s]
  return <span className={'ct-card '+(hidden?'ct-back':'ct-suit-'+s)} role="img" aria-label={hidden?'Hidden card':c}>
    {hidden?<span className="ct-back-pattern" aria-hidden="true"/>:<span className="ct-card-face" aria-hidden="true">
      <span className="ct-corner-rank">{c[0]}</span><span className="ct-corner-suit">{glyph}</span><span className="ct-large-rank">{c[0]}</span>
    </span>}
  </span>
}
function ChipPile({amount}:{amount:number}){
  if(amount<=0)return null
  const counts=chipCounts(amount)
  return <div className="ct-chip-pile" aria-label={String(amount)+' chips'} title={counts.map((n,i)=>n?String(n)+' × '+chipDenominations[i]:null).filter(Boolean).join(', ')}>
    {counts.map((count,i)=>count>0&&<div key={i} className="ct-chip-stack" style={{'--chip-color':chipColors[i],'--chip-size':(23*chipScales[i])+'px',height:(13+Math.min(count,12)*3)+'px'} as CSSProperties}>
      {Array.from({length:Math.min(count,12)},(_,j)=><i key={j} className="ct-chip" style={{bottom:j*3+'px'}}/>)}
    </div>)}
  </div>
}
function startingSettings(userId:string):Settings{
  try {
    const s=JSON.parse(localStorage.getItem('compact-trainer-settings:'+userId)??'null')
    if(!s||typeof s!=='object')return defaults
    const value={...defaults,...s}
    if(!['0','1','random'].includes(value.hero)||![value.target,value.iterations,value.delay,value.threshold,value.bb].every(Number.isFinite)||
       value.target<0||value.iterations<1||value.iterations>100000||value.delay<0||value.delay>30||value.threshold<0||value.threshold>100||value.bb<=0||!Number.isFinite(value.feedbackSeconds)||value.feedbackSeconds<0||value.feedbackSeconds>60||!trainerMemoryOptions.some(n=>n===value.memoryMiB))return defaults
    return value
  }catch{return defaults}
}
export default function CompactTrainer({userId}:{userId:string}){
  const [settings,setSettings]=useState<Settings>(()=>startingSettings(userId))
  useEffect(()=>{try{localStorage.setItem('compact-trainer-settings:'+userId,JSON.stringify(settings))}catch{}},[settings,userId])
  const [sources,setSources]=useState<Source[]>([])
  const [selected,setSelected]=useState('random')
  const [manifest,setManifest]=useState('trainer-library/index.json')
  const [libraryStatus,setLibraryStatus]=useState('Looking for hosted library…')
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const [view,setView]=useState<Hand|null>(null)
  const [reviews,setReviews]=useState<Feedback[]>([])
  const [autoVisible,setAutoVisible]=useState(false)
  const [reviewIndex,setReviewIndex]=useState<number|null>(null)
  const feedback=reviewIndex===null?reviews.at(-1):reviews[reviewIndex]
  const feedbackVisible=reviewIndex!==null||autoVisible
  const reviewPanel=useRef<HTMLElement|null>(null)
  const scrollReview=useRef(false)
  const latestReview=reviews.at(-1)
  useEffect(()=>{
    setAutoVisible(!!latestReview&&settings.feedbackSeconds>0)
    if(!latestReview||settings.feedbackSeconds<=0)return
    const timer=window.setTimeout(()=>setAutoVisible(false),settings.feedbackSeconds*1000)
    return ()=>window.clearTimeout(timer)
  },[latestReview,settings.feedbackSeconds])
  useEffect(()=>{
    if(reviewIndex!==null&&scrollReview.current){
      scrollReview.current=false
      reviewPanel.current?.scrollIntoView({block:'nearest',behavior:'smooth'})
    }
  },[reviewIndex])
  function openReview(index:number){
    if(index<0||index>=reviews.length)return
    if(index===reviewIndex){reviewPanel.current?.scrollIntoView({block:'nearest',behavior:'smooth'});return}
    scrollReview.current=true
    setReviewIndex(index)
  }
  function closeReview(){setReviewIndex(null);setAutoVisible(false)}
  const [stats,setStats]=useState<Stats>(initialStats)
  const generation=useRef(0),libraryGeneration=useRef(0),live=useRef<Hand|null>(null),worker=useRef<Worker|null>(null)
  const rejectWorker=useRef<((reason:Error)=>void)|null>(null)
  function stopWorker(){
    worker.current?.terminate();worker.current=null
    rejectWorker.current?.(Error('Cancelled'));rejectWorker.current=null
  }
  useEffect(()=>()=>{generation.current++;libraryGeneration.current++;stopWorker()},[])
  useEffect(()=>{void loadManifest('trainer-library/index.json',true)},[])
  const publish=(h:Hand)=>setView({...h,board:[...h.board],committed:[...h.committed],history:[...h.history],awards:[...h.awards],prizes:[...h.prizes],returned:[...h.returned],lastActions:[...h.lastActions]})
  function check(h:Hand,token:number){if(token!==generation.current||live.current!==h)throw Error('Cancelled')}
  function stop(){
    ++generation.current;stopWorker();setLoading(false)
    const h=live.current
    if(h&&!h.ended){h.ended=true;h.pending=false;h.decision=null;h.status='Hand cancelled';h.history.push({text:h.status});publish(h)}
  }
  function finish(h:Hand,winner:number|null,reason:string){
    h.ended=true;h.pending=false;h.decision=null;h.status=reason
    if(winner!==null){
      h.terminal=true
      const settled=trainerSettlement(h.capture.rules.pot,h.committed,winner,h.capture.rules.rakePercent,h.capture.rules.rakeCap)
      h.awards=settled.awards;h.prizes=settled.prizes;h.returned=settled.returned;h.rake=settled.rake
      h.history.push({text:reason+' · '+(winner===2?'Split pot':winner===h.hero?'Hero wins':'Villain wins')})
      setStats(s=>({...s,terminal:s.terminal+1}))
    }else h.history.push({text:reason})
    publish(h);stopWorker()
  }
  function showdown(h:Hand){
    while(h.board.length<5)h.board.push(drawCard(h.board,h.hands))
    const ranks=h.hands.map(id=>evaluate([...h.board,...trainerCombos[id]].map(c=>c^3)))
    finish(h,ranks[0]===ranks[1]?2:ranks[0]>ranks[1]?0:1,'Showdown')
  }
  function flopDecision(h:Hand,id:number){
    const node=h.capture.nodes[id],row=node.rows.get(h.hands[node.player])
    if(!row)throw Error('No saved strategy for the dealt combination')
    h.flopNode=id;h.decision={player:node.player,actions:node.actions,row}
  }
  function request(h:Hand,token:number,data:Record<string,unknown>):Promise<WorkerReply>{
    check(h,token)
    if(!worker.current)worker.current=new Worker(import.meta.env.BASE_URL+'turn-river-lab/trainer-worker.js')
    const w=worker.current
    return new Promise((resolve,reject)=>{
      rejectWorker.current=reject
      const done=()=>{rejectWorker.current=null;w.onmessage=null;w.onerror=null}
      w.onmessage=({data:m})=>{
        if(token!==generation.current){done();reject(Error('Cancelled'));return}
        if(m.type==='progress'){h.status='Solving turn · '+m.iteration+' iterations · '+(100*m.exploitability/m.pot).toFixed(3)+'% exploitability';publish(h);return}
        done()
        if(m.type==='error'){
          const detail=String(m.message)
          const hint=/memory budget|memory limit/i.test(detail)&&!detail.includes('WebAssembly linear memory')?
            ' Increase Options → Turn solver memory and deal a new hand if your device has sufficient RAM.':''
          reject(Error(detail+hint))
        }
        else if(m.type==='result')resolve(m as WorkerReply)
        else reject(Error('Unexpected solver reply'))
      }
      w.onerror=e=>{done();reject(Error(e.message||'Turn worker failed'))}
      w.postMessage({...data,hands:h.hands})
    })
  }
  async function enterRemote(h:Hand,token:number,node:RemoteNode){
    check(h,token)
    if(node.kind==='terminal'){
      if(node.winner===null)showdown(h);else finish(h,node.winner,'Fold')
    }else if(node.kind==='chance'){
      if(h.committed.every(n=>n===h.capture.rules.stack)){showdown(h);return}
      const card=drawCard(h.board,h.hands,Math.random,node.runouts.map(r=>r.card))
      h.streetBase=h.committed[0];h.lastActions=[null,null]
      h.board.push(card);h.history.push({text:'River · '+trainerCard(card),street:true});h.status='Loading river strategy';publish(h)
      const reply=await request(h,token,{type:'inspect',id:node.runouts.find(r=>r.card===card)!.child})
      await enterRemote(h,token,reply.node)
    }else{
      const row={...node.row,mix:normalizedMix(node.row.mix,node.actions.length)}
      h.decision={player:node.player,row,actions:node.actions.map(a=>({...a,total:a.total+h.turnBase}))}
    }
  }
  async function enterTurn(h:Hand,token:number){
    if(h.capture.continuationProblem){finish(h,null,h.capture.continuationProblem);return}
    if(h.committed[0]!==h.committed[1])throw Error('Unmatched turn commitments')
    if(h.hands.some((id,p)=>h.ranges[p][id]<=0)){finish(h,null,'Off-strategy action left a dealt hand outside the conditional range');return}
    h.board.push(drawCard(h.board,h.hands));h.history.push({text:'Turn · '+trainerCard(h.board[3]),street:true})
    h.streetBase=h.committed[0];h.lastActions=[null,null]
    h.turnBase=h.committed[0];h.onTurn=true;h.decision=null;h.status='Preparing conditional turn solve';publish(h)
    const config=turnConfig(h.capture,h.board,h.ranges,h.turnBase,h.ipAggressor,h.settings.memoryMiB)
    const reply=await request(h,token,{type:'start',config,max:h.settings.iterations,target:h.settings.target})
    if(reply.exploitability!==undefined&&reply.pot){
      const pct=100*reply.exploitability/reply.pot
      h.history.push({text:'Conditional turn: '+pct.toFixed(3)+'% · '+reply.iteration+' iterations'+(pct>h.settings.target?' (iteration cap; target not met)':'')})
    }
    await enterRemote(h,token,reply.node)
  }
  async function apply(h:Hand,token:number,k:number,reviewIndex?:number){
    check(h,token)
    const d=h.decision
    if(!d||!d.actions[k])throw Error('Invalid action')
    const action=d.actions[k]
    if(action.total!==h.committed[d.player]+action.paid)throw Error('Continuation commitment mismatch')
    const display=describeTrainerAction(action,h.committed,d.player,h.streetBase,h.capture.rules.pot,h.capture.rules.stack)
    h.lastActions[d.player]=display
    h.history.push({player:d.player,action:display,reviewIndex})
    h.committed[d.player]=action.total
    if(!h.onTurn){
      propagateFlop(h.ranges,h.capture.nodes[h.flopNode],k)
      if(action.kind==='bet'||action.kind==='raise')h.ipAggressor=d.player===1
    }
    h.decision=null
    if(action.kind==='fold'){h.folded=d.player;finish(h,1-d.player,'Fold');return}
    if(h.committed.every(n=>n===h.capture.rules.stack)){showdown(h);return}
    if(!h.onTurn){
      if(typeof action.next==='number')flopDecision(h,action.next)
      else if(action.next==='runout')showdown(h)
      else if(action.next==='turn')await enterTurn(h,token)
      else throw Error('Invalid flop transition')
    }else{
      if(typeof action.next!=='number')throw Error('Invalid continuation link')
      h.status='Reading continuation';publish(h)
      const reply=await request(h,token,{type:'inspect',id:action.next})
      await enterRemote(h,token,reply.node)
    }
  }
  async function drive(h:Hand,token:number){
    while(!h.ended){
      check(h,token)
      const d=h.decision
      if(!d)throw Error('Missing decision')
      if(d.player===h.hero){
        h.roll=Math.floor(Math.random()*101);h.pending=false;h.status='Your decision';publish(h);return
      }
      h.pending=true;h.status='Villain thinking';publish(h)
      if(h.settings.delay>0)await delay(h.settings.delay*1000)
      check(h,token)
      await apply(h,token,weightedIndex(d.row.mix))
    }
  }
  function failed(h:Hand,token:number,e:unknown){
    if(token===generation.current&&live.current===h)finish(h,null,message(e))
  }
  async function deal(){
    if(!sources.length)return
    if(!Number.isFinite(settings.target)||settings.target<0||!Number.isInteger(settings.iterations)||settings.iterations<1||settings.iterations>100000||
       !Number.isFinite(settings.delay)||settings.delay<0||settings.delay>30||!Number.isFinite(settings.threshold)||settings.threshold<0||settings.threshold>100||!Number.isFinite(settings.bb)||settings.bb<=0||!Number.isFinite(settings.feedbackSeconds)||settings.feedbackSeconds<0||settings.feedbackSeconds>60||!trainerMemoryOptions.some(n=>n===settings.memoryMiB)){
      setError('Check trainer options: positive iteration cap / BB, valid target, memory budget, delay 0–30 and threshold 0–100.');return
    }
    const token=++generation.current;stopWorker();live.current=null;setView(null);setReviews([]);setReviewIndex(null);setAutoVisible(false);scrollReview.current=false;setError('');setLoading(true)
    try{
      const source=sources[selected==='random'?Math.floor(Math.random()*sources.length):Number(selected)]
      const capture=decodeTrainer(await source.read())
      if(token!==generation.current)return
      const hero=(settings.hero==='random'?(Math.random()<.5?0:1):Number(settings.hero)) as 0|1
      const h:Hand={capture,name:source.name,hero,hands:dealTrainer(capture.ranges),board:[...capture.board],
        ranges:[capture.ranges[0].slice(),capture.ranges[1].slice()],committed:[0,0],streetBase:0,flopNode:0,turnBase:0,onTurn:false,
        ipAggressor:false,decision:null,roll:0,pending:true,ended:false,terminal:false,awards:[0,0],prizes:[0,0],returned:[0,0],rake:0,lastActions:[null,null],folded:null,history:[{text:'Flop · '+capture.rules.board.join(' '),street:true}],
        status:'Dealing',settings:{...settings}}
      live.current=h;setStats(s=>({...s,hands:s.hands+1}));flopDecision(h,0);setLoading(false);publish(h)
      try{await drive(h,token)}catch(e){failed(h,token,e)}
    }catch(e){if(token===generation.current){setError(message(e));setLoading(false)}}
  }
  async function choose(index:number){
    const h=live.current,token=generation.current
    if(!h||h.pending||h.ended||h.decision?.player!==h.hero)return
    const d=h.decision
    h.pending=true;publish(h)
    try{
      const target=rngTarget(d.actions,d.row.mix,h.roll,h.settings.invert)
      const loss=actionLoss(d.row,index),hit=index===target
      const grade=hit?'Correct RNG':d.row.mix[index]*100>h.settings.threshold?'Mixing mistake':'Error'
      // Capture the original decision, before commitments or board advance.
      // Keep plain snapshots only, so review never needs a solver or worker.
      const sequence=h.history.filter(entry=>'action' in entry&&entry.reviewIndex!==undefined).length
      const snapshot:Feedback={actions:d.actions.map(a=>({...a})),displays:d.actions.map(a=>describeTrainerAction(a,h.committed,d.player,h.streetBase,h.capture.rules.pot,h.capture.rules.stack)),
        row:{mix:[...d.row.mix],ev:[...d.row.ev]},chosen:index,target,roll:h.roll,loss,grade,inverted:h.settings.invert,board:[...h.board],combo:h.hands[h.hero],
        pot:h.capture.rules.pot+h.committed[0]+h.committed[1],sequence}
      setReviews(previous=>[...previous,snapshot])
      setStats(s=>({...s,decisions:s.decisions+1,hits:s.hits+Number(hit),errors:s.errors+Number(grade==='Error'),
        evCount:s.evCount+Number(loss!==null),loss:s.loss+(loss??0)}))
      await apply(h,token,index,sequence);await drive(h,token)
    }catch(e){failed(h,token,e)}
  }
  function setFiles(files:FileList|null){
    if(!files?.length)return
    ++libraryGeneration.current;stop();setError('');setLibraryStatus('Local saves selected')
    setSources(Array.from(files).map(file=>({name:file.name,read:()=>file.arrayBuffer()})));setSelected('random')
  }
  async function loadManifest(path=manifest,automatic=false){
    const token=++libraryGeneration.current
    try{
      setError('')
      const base=new URL(import.meta.env.BASE_URL,location.origin)
      const url=new URL(path,base)
      if(url.origin!==location.origin||!url.pathname.startsWith(base.pathname))throw Error('Use a same-site manifest under the PokerTools Pages folder')
      const response=await fetch(url,{cache:'no-cache'});if(!response.ok){if(automatic&&response.status===404){if(token===libraryGeneration.current)setLibraryStatus('No hosted library yet');return}throw Error('Cannot read trainer manifest')}
      const json=await response.json() as {files?:{name:string;path:string}[]}
      if(!Array.isArray(json.files)||json.files.length>10000)throw Error('Invalid trainer library manifest')
      const entries=json.files.map(file=>{
        if(typeof file?.name!=='string'||typeof file.path!=='string')throw Error('Invalid manifest entry')
        const path=new URL(file.path,url)
        if(path.origin!==location.origin||!path.pathname.startsWith(base.pathname))throw Error('Trainer files must be same-site')
        return {name:file.name,read:async()=>{const r=await fetch(path);if(!r.ok)throw Error('Cannot read '+file.name);return r.arrayBuffer()}}
      })
      if(token!==libraryGeneration.current)return
      stop();setSources(entries);setSelected('random');setLibraryStatus(entries.length?entries.length.toLocaleString()+' hosted solutions loaded':'Hosted library is empty')
    }catch(e){if(token===libraryGeneration.current){setLibraryStatus('Hosted library unavailable');if(!automatic)setError(message(e))}}
  }
  const amount=(n:number)=>settings.showBB?
    Number((n/settings.bb).toFixed(3)).toLocaleString('en-US',{maximumFractionDigits:3})+' BB':
    n.toLocaleString('en-US',{maximumFractionDigits:3})+' chips'
  const actionText=(a:DisplayAction)=>a.name+(a.amount!==null?(a.to?' to ':' ')+amount(a.amount):'')+(a.percentage!==null?' ('+a.percentage+'%)':'')
  const actionStyle=(a:DisplayAction)=>({'--action-color':a.color} as CSSProperties)
  const table=view?trainerTableAmounts(view.capture.rules.pot,view.committed,view.streetBase):null
  const seat=(p:0|1)=>{
    if(!view||!table)return null
    const hero=p===view.hero,active=!view.ended&&view.decision?.player===p
    const wager=view.terminal?0:table.wagers[p]
    const last=view.lastActions[p]
    return <div className={'ct-seat '+(hero?'ct-hero':'ct-villain')+(active?' ct-active':'')}>
      <div className="ct-seat-body">
        <div className={'ct-cards'+(view.folded===p?' ct-folded':'')}>{trainerCombos[view.hands[p]].map(c=><Card key={c} id={c} hidden={!hero&&!view.ended}/>)}</div>
        <div className="ct-name">{p===1&&<span className="ct-dealer" title="IP / dealer">D</span>}
          <span>{hero?'Hero':'Villain'} <small>{p===0?'OOP':'IP'}</small></span>
          <strong>{amount(view.capture.rules.stack-view.committed[p]+view.awards[p])}</strong>
          {hero&&!view.ended&&!view.pending&&active&&<span className="ct-rng"><small>RNG</small>{view.roll}</span>}
        </div>
      </div>
      <div className="ct-wager">
        {view.terminal?<>{view.prizes[p]>0&&<><ChipPile amount={view.prizes[p]}/><span className="ct-win">{view.prizes[1-p]>0?'Split':'Wins'} {amount(view.prizes[p])}</span></>}
          {view.returned[p]>0&&<span className="ct-return">Returned {amount(view.returned[p])}</span>}</>:<>
          <ChipPile amount={wager}/>
          {last&&<span className="ct-action-tag" style={actionStyle(last)} title={last.original+' · paid '+amount(last.paid)}>{actionText(last)}</span>}
          {wager>0&&<span className="ct-wager-total">{amount(wager)}</span>}
        </>}
      </div>
    </div>
  }
  const decisionActions=view?.decision?.actions.map(a=>describeTrainerAction(a,view.committed,view.decision!.player,view.streetBase,view.capture.rules.pot,view.capture.rules.stack))??[]
  const bands=feedback?trainerFeedbackBands(feedback.actions,feedback.row.mix,feedback.inverted):[]
  return <section className="compact-trainer">
    <header className="ct-header"><div><h1>Postflop Trainer</h1><p>GTOSolver compact flop strategies · conditional browser turn/river solver</p></div>
      <button onClick={()=>setStats(initialStats)}>Reset statistics</button></header>
    <div className="ct-setup">
      <label>Open compact saves <input type="file" multiple accept=".gtoc,.json" onChange={e=>setFiles(e.target.files)}/></label>
      <label>Solution<select value={selected} onChange={e=>setSelected(e.target.value)} disabled={!sources.length}>
        <option value="random">Random loaded solution ({sources.length})</option>
        {sources.map((s,i)=><option value={i} key={i}>{s.name}</option>)}
      </select></label>
      <details><summary>Hosted library</summary><label>Manifest path<input value={manifest} placeholder="trainer-library/index.json" onChange={e=>setManifest(e.target.value)}/></label><button onClick={()=>void loadManifest()}>Load manifest</button></details>
      <span className="ct-source" role="status">{libraryStatus}</span>
      <details><summary>Options</summary><div className="ct-options">
        <label>Hero<select value={settings.hero} onChange={e=>setSettings(s=>({...s,hero:e.target.value as Settings['hero']}))}><option value="random">Random</option><option value="0">OOP</option><option value="1">IP</option></select></label>
        <label>Turn exploitability (%)<input type="number" min="0" step=".1" value={settings.target} onChange={e=>setSettings(s=>({...s,target:Number(e.target.value)}))}/></label>
        <label>Turn iteration cap<input type="number" min="1" max="100000" value={settings.iterations} onChange={e=>setSettings(s=>({...s,iterations:Number(e.target.value)}))}/></label>
        <label>Turn solver memory<select value={settings.memoryMiB} onChange={e=>setSettings(s=>({...s,memoryMiB:Number(e.target.value)}))}>
          {trainerMemoryOptions.map(n=><option key={n} value={n}>{n<1024?n+' MiB':n/1024+' GiB'}{n===trainerDefaultMemoryMiB?' (default)':''}</option>)}
        </select><small>Higher limits need more available RAM; applies to the next hand.</small></label>
        <label>Villain delay (s)<input type="number" min="0" max="30" step=".5" value={settings.delay} onChange={e=>setSettings(s=>({...s,delay:Number(e.target.value)}))}/></label>
        <label>Mixing threshold (%)<input type="number" min="0" max="100" step=".5" value={settings.threshold} onChange={e=>setSettings(s=>({...s,threshold:Number(e.target.value)}))}/></label>
        <label>Chips per BB<input type="number" min="1" value={settings.bb} onChange={e=>setSettings(s=>({...s,bb:Number(e.target.value)}))}/></label>
        <label>Feedback duration (s)<input type="number" min="0" max="60" step="1" value={settings.feedbackSeconds} onChange={e=>setSettings(s=>({...s,feedbackSeconds:Number(e.target.value)}))}/></label>
        <label><input type="checkbox" checked={settings.invert} onChange={e=>setSettings(s=>({...s,invert:e.target.checked}))}/> Invert RNG</label>
        <label><input type="checkbox" checked={settings.showBB} onChange={e=>setSettings(s=>({...s,showBB:e.target.checked}))}/> Show BB</label>
      </div></details>
      <button className="ct-primary" disabled={!sources.length||loading} onClick={()=>void deal()}>Deal hand</button>
      <button disabled={!loading&&(!view||view.ended)} onClick={stop}>Cancel hand</button>
    </div>
    {error&&<p role="alert" className="ct-error">{error}</p>}
    {loading&&<p role="status">Reading compact solution…</p>}
    {view&&<><p className="ct-source">{view.name} · saved iteration {view.capture.iteration.toLocaleString()} {view.capture.continuationProblem?' · Flop only':''}</p>
      {view.capture.continuationProblem&&<p className="ct-warning">{view.capture.continuationProblem}</p>}
      <div className="ct-workspace"><div className="ct-play-area">
        <div className="ct-table">
          {seat((1-view.hero) as 0|1)}
          <div className="ct-center">
            <span className="ct-total-pot">Total pot: {amount(view.terminal?0:table!.total)}</span>
            <div className="ct-cards ct-board">{view.board.map(c=><Card key={c} id={c}/>)}</div>
            <div className="ct-settled">
              <ChipPile amount={view.terminal?0:table!.settled}/>
              <span className="ct-pot-amount">Pot {amount(view.terminal?0:table!.settled)}</span>
              {view.terminal&&view.rake>0&&<small>Rake {amount(view.rake)}</small>}
            </div>
          </div>
          {seat(view.hero)}
          <span className="ct-table-status" role="status">{view.status}</span>
        </div>
        <div className="ct-actions">
          {!view.ended&&!view.pending&&view.decision?.player===view.hero&&decisionActions.map((a,i)=><button className="ct-action" style={actionStyle(a)} key={i} title={a.original+(a.paid?' · Pays '+amount(a.paid):'')} onClick={()=>void choose(i)}>
            <strong>{a.name}{a.to?' to':''}</strong>
            {a.amount!==null&&<span>{amount(a.amount)}{a.percentage!==null&&<small> ({a.percentage}%)</small>}</span>}
          </button>)}
          {view.ended&&<button className="ct-primary ct-next" onClick={()=>void deal()}>Deal next hand</button>}
        </div>
        {reviews.length>0&&<div className="ct-review-toolbar">
          <button type="button" className="ct-review" onClick={()=>openReview(reviews.length-1)}>Review last decision</button>
          <span>{reviews.length} saved {reviews.length===1?'decision':'decisions'} · click a Hero action in history</span>
        </div>}
        {feedback&&feedbackVisible&&<section ref={reviewPanel} className={'ct-feedback ct-grade-'+(feedback.grade==='Correct RNG'?'correct':feedback.grade==='Error'?'error':'mixing')} aria-label="Decision feedback">
          <div className="ct-review-controls">
            <strong>{reviewIndex===null?'Latest feedback':'Review'} · {feedback.sequence+1} / {reviews.length}</strong>
            <div>
              <button type="button" disabled={feedback.sequence===0} onClick={()=>openReview(feedback.sequence-1)} aria-label="Previous decision">‹</button>
              <button type="button" disabled={feedback.sequence===reviews.length-1} onClick={()=>openReview(feedback.sequence+1)} aria-label="Next decision">›</button>
              {reviewIndex===null?<button type="button" onClick={()=>openReview(feedback.sequence)}>Keep open</button>:<button type="button" onClick={closeReview}>Close review</button>}
            </div>
          </div>
          <div className="ct-feedback-head"><div className="ct-cards ct-feedback-cards">{trainerCombos[feedback.combo].map(c=><Card id={c} key={c}/>)}</div>
            <div><h3>{feedback.grade==='Correct RNG'?'✓':feedback.grade==='Error'?'×':'−'} {feedback.grade}</h3><small>{['Flop','Turn','River'][feedback.board.length-3]} · RNG {feedback.roll} · Pot {amount(feedback.pot)}</small></div>
          </div>
          <div className="ct-review-board" aria-label="Board at this decision"><div className="ct-cards ct-feedback-cards">{feedback.board.map(c=><Card id={c} key={c}/>)}</div></div>
          <div className="ct-mix" aria-label="Strategy frequencies in RNG order">{bands.filter(b=>b.end>b.start).map(b=><span key={b.index} style={{width:(b.end-b.start)+'%',background:feedback.displays[b.index].color}}/>)}<i className="ct-rng-marker" style={{left:feedback.roll+'%'}}/></div>
          {bands.map(({index:i})=><div className={'ct-feedback-row'+(i===feedback.chosen?' ct-chosen':'')+(i===feedback.target?' ct-target':'')} key={i} style={actionStyle(feedback.displays[i])}><span>{actionText(feedback.displays[i])}{i===feedback.chosen&&<small> · Selected</small>}{i===feedback.target&&<small> · RNG target</small>}</span><b>{(100*feedback.row.mix[i]).toFixed(1)}%</b><span>{feedback.row.ev[i]===null?'—':amount(feedback.row.ev[i]!)}</span></div>)}
          <small>EV loss: {feedback.loss===null?'unavailable':amount(feedback.loss)}</small>
        </section>}
      </div><aside className="ct-history"><h3>Betting history</h3>
        <button type="button" className="ct-review" disabled={!reviews.length} onClick={()=>openReview(reviews.length-1)}>Review last decision</button>
        {view.history.map((entry,i)=>{
          if(!('action' in entry))return <p key={i} className={entry.street?'ct-history-street':undefined}>{entry.text}</p>
          const index=entry.reviewIndex,review=index===undefined?undefined:reviews[index]
          return review&&index!==undefined?<button type="button" key={i}
            className={'ct-history-action ct-history-review'+(reviewIndex===index?' ct-review-selected':'')}
            style={actionStyle(entry.action)} onClick={()=>openReview(index)} aria-pressed={reviewIndex===index}
            title="Review this decision">
            <small>Hero · Decision {index+1} <span className={'ct-review-grade ct-review-'+(review.grade==='Correct RNG'?'correct':review.grade==='Error'?'error':'mixing')}>{review.grade==='Correct RNG'?'✓':review.grade==='Error'?'×':'−'}</span></small>
            <span>{actionText(entry.action)}</span><small className="ct-review-hint">View feedback ›</small>
          </button>:<div className="ct-history-action" key={i} style={actionStyle(entry.action)}><small>{entry.player===view.hero?'Hero':'Villain'}</small><span>{actionText(entry.action)}</span></div>
        })}
        {view.terminal&&([0,1] as const).map(p=>view.awards[p]>0&&<p key={'award'+p}>{p===view.hero?'Hero':'Villain'} receives {amount(view.prizes[p])}{view.returned[p]>0?' + '+amount(view.returned[p])+' returned':''}</p>)}
        {view.rake>0&&<p>Rake {amount(view.rake)}</p>}
      </aside></div>
    </>}
    <div className="ct-stats"><span>Dealt <b>{stats.hands}</b></span><span>Finished <b>{stats.terminal}</b></span><span>Decisions <b>{stats.decisions}</b></span>
      <span>RNG hits <b>{stats.decisions?(100*stats.hits/stats.decisions).toFixed(1)+'%':'—'}</b></span><span>Errors <b>{stats.errors}</b></span>
      <span>Mean EV loss <b>{stats.evCount?amount(stats.loss/stats.evCount):'—'}</b> <small>({stats.evCount} graded)</small></span></div>
    <p className="ct-footnote">Files are read on your device. Later streets are newly solved conditional on the flop betting line; they are not the original full-tree solution. Study mode only.</p>
  </section>
}
