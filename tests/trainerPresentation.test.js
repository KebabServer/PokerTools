import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chipCounts,chipDenominations,trainerActionColor,describeTrainerAction,trainerTableAmounts,trainerSettlement,trainerFeedbackBands } from '../src/trainerPresentation.js'
const action=(kind,label,total,paid)=>({kind,label,total,paid,next:1})
test('desktop chip denominations preserve exact integral counts',()=>{
  for(const n of [0,1,7,49,175,999,12345,1000000000]){
    const counts=chipCounts(n)
    assert.equal(counts.reduce((sum,c,i)=>sum+c*chipDenominations[i],0),n)
  }
  assert.deepEqual(chipCounts(11141),[1,1,1,1,1,1,1])
})
test('desktop colors use sizing anchors, interpolation and all-in palette',()=>{
  assert.equal(trainerActionColor(action('fold','Fold',0,0)),'#5288ca')
  assert.equal(trainerActionColor(action('check','Check',0,0)),'#008356')
  assert.equal(trainerActionColor(action('bet','Bet 33%',33,33)),'#d97b3a')
  assert.equal(trainerActionColor(action('bet','Bet 66%',66,66)),'#d34054')
  assert.equal(trainerActionColor(action('bet','Bet 130%',130,130)),'#9a62c6')
  assert.equal(trainerActionColor(action('raise','Raise 100%',300,300)),'#e153a8')
  assert.equal(trainerActionColor(action('raise','Raise 75%',250,250)),'#c8469b')
  assert.equal(trainerActionColor(action('bet','All-in 500',500,500)),'#7c90a6')
})
test('raise-to uses current street wager and percentage is measured after calling',()=>{
  const d=describeTrainerAction(action('raise','Raise 50%',350,250),[100,200],0,100,100,1000)
  assert.equal(d.amount,250)
  assert.equal(d.percentage,30) // 150 above the call / 500 after calling
  assert.equal(d.paid,250)
  assert.equal(d.to,true)
  const rer=describeTrainerAction(action('raise','Raise 50%',550,200),[350,450],0,100,100,1000)
  assert.equal(rer.amount,450)
  assert.equal(rer.percentage,10)
  const call=describeTrainerAction(action('call','Call 100',450,100),[350,450],0,100,100,1000)
  assert.equal(call.amount,100)
  assert.equal(call.percentage,null)
  const jam=describeTrainerAction(action('raise','All-in 650',1000,650),[350,450],0,100,100,1000)
  assert.equal(jam.amount,900)
  assert.equal(jam.color,'#7c90a6')
})
test('settled pot plus live wagers and exact award/uncalled accounting',()=>{
  assert.deepEqual(trainerTableAmounts(100,[350,450],100),{settled:300,wagers:[250,350],total:900})
  assert.deepEqual(trainerTableAmounts(100,[450,450],450),{settled:1000,wagers:[0,0],total:1000})
  const fold=trainerSettlement(100,[350,450],1,5,6)
  assert.deepEqual(fold.prizes,[0,794])
  assert.deepEqual(fold.returned,[0,100])
  assert.deepEqual(fold.awards,[0,894])
  assert.equal(fold.rake,6)
  const split=trainerSettlement(101,[50,50],2)
  assert.deepEqual(split.prizes,[101,100])
  const raked=trainerSettlement(101,[50,50],2,5)
  assert.ok(Math.abs(raked.prizes[0]-95.475)<1e-10)
})
test('feedback follows desktop RNG order, with zero-frequency actions at zero width',()=>{
  const actions=[action('fold','Fold',0,0),action('call','Call 20',20,20),action('raise','Raise 50%',50,50),action('raise','All-in 100',100,100)]
  const bands=trainerFeedbackBands(actions,[.1,.2,0,.7],true)
  assert.deepEqual(bands.map(b=>b.index),[0,1,2,3])
  assert.equal(bands[2].start,bands[2].end)
  assert.equal(bands[3].end,100)
  assert.deepEqual(trainerFeedbackBands(actions,[.1,.2,0,.7],false).map(b=>b.index),[3,2,1,0])
})
