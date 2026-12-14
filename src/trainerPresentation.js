// Presentation and chip accounting conventions shared with GTOSolver desktop.
// See GTOSolver solver/gui/{appearance.cpp,trainer_engine.hpp,trainer_tab.cpp}.
export const chipDenominations=[10000,1000,100,25,10,5,1]
export const chipColors=['#d5a649','#8955c4','#24282e','#248759','#367ec7','#c74751','#e0e1dc']
export const chipScales=[1.12,1.07,1.02,.97,.92,.87,.82]
export function chipCounts(amount){
  let remainder=Math.floor(Math.max(0,amount))
  return chipDenominations.map(value=>{
    const count=Math.floor(remainder/value)
    remainder-=count*value
    return count
  })
}
const bets=[[33,'#d97b3a'],[66,'#d34054'],[130,'#9a62c6']]
const raises=[[50,'#af398d'],[100,'#e153a8'],[150,'#fe7dc6']]
function sizingColor(size,anchors){
  if(size<=anchors[0][0])return anchors[0][1]
  if(size>=anchors[2][0])return anchors[2][1]
  const hi=anchors.findIndex(a=>a[0]>=size)
  const [low,a]=anchors[hi-1],[high,b]=anchors[hi]
  const t=(size-low)/(high-low)
  return '#'+[1,3,5].map(i=>{
    const x=parseInt(a.slice(i,i+2),16),y=parseInt(b.slice(i,i+2),16)
    return Math.round(x+(y-x)*t).toString(16).padStart(2,'0')
  }).join('')
}
export function trainerActionColor(action){
  if(action.label.startsWith('All-in'))return '#7c90a6'
  if(action.kind==='fold')return '#5288ca'
  if(action.kind==='check'||action.kind==='call')return '#008356'
  const anchors=action.kind==='raise'?raises:bets
  const match=/^(?:Bet|Raise|Donk) ([0-9.eE+-]+)%$/.exec(action.label)
  return match&&Number.isFinite(Number(match[1]))?sizingColor(Number(match[1]),anchors):anchors[1][1]
}
export function describeTrainerAction(action,committed,player,streetBase,startingPot,stack){
  const own=committed[player],other=committed[1-player]
  const aggression=action.kind==='bet'||action.kind==='raise'
  const allIn=aggression&&(action.label.startsWith('All-in')||action.total===stack)
  const to=allIn||action.kind==='raise'
  const name=allIn?'All-in':action.label.startsWith('Donk')?'Donk':
    action.kind[0].toUpperCase()+action.kind.slice(1)
  const call=Math.max(0,other-own),pot=startingPot+committed[0]+committed[1]
  const increase=action.paid-call
  const percentage=aggression&&increase>0&&pot+call>0?Math.round(100*increase/(pot+call)):null
  return {name,to,amount:action.paid>0?(to?action.total-streetBase:action.paid):null,
    paid:action.paid,percentage,color:allIn?'#7c90a6':trainerActionColor(action),original:action.label}
}
export function trainerTableAmounts(startingPot,committed,streetBase){
  const wagers=committed.map(v=>v-streetBase)
  const settled=startingPot+2*streetBase
  return {settled,wagers,total:settled+wagers[0]+wagers[1]}
}
export function trainerSettlement(startingPot,committed,winner,percent=0,cap=0){
  const matched=Math.min(...committed),gross=startingPot+2*matched
  const raw=gross*percent/100,rake=cap>0?Math.min(raw,cap):raw,net=gross-rake
  // Odd integral chip goes to OOP, matching the desktop heads-up seat rule.
  // Fractional rake is kept exact; fractional split pots are divided evenly.
  const prizes=winner===2?(Number.isInteger(net)?[Math.ceil(net/2),Math.floor(net/2)]:[net/2,net/2]):
    winner===0?[net,0]:[0,net]
  const returned=committed.map(n=>n-matched)
  return {prizes,returned,rake,gross,awards:prizes.map((n,p)=>n+returned[p])}
}
export function trainerFeedbackBands(actions,mix,inverted){
  const priority=a=>a.kind==='fold'?2:['check','call'].includes(a.kind)?1:0
  const order=actions.map((_,i)=>i).sort((a,b)=>priority(actions[a])-priority(actions[b])||actions[b].paid-actions[a].paid)
  if(inverted)order.reverse()
  const total=mix.reduce((a,b)=>a+b,0)
  let end=0
  const bands=order.map(index=>{const start=end;end+=100*mix[index]/total;return {index,start,end}})
  for(let i=bands.length-1;i>=0;i--){
    bands[i].end=100
    if(mix[bands[i].index]>0)break
    bands[i].start=100
  }
  return bands
}
