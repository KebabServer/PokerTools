import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readCards } from '../src/cards.ts'
import { preflopComboIndex, preflopCombos, preflopComboOrder, legacyPreflopComboOrder, parsePreflopPresets, mixForHand, preflopHands } from '../src/preflop.ts'
import { exportPreflopPreset, formatWeightedPreflopRange, fromLegacyPreset, hasOverlappingSource, parseActionWeights, parseWeightedPreflopRange,
  readPreflopImport, readPreflopVector, readStoredDecision, wireDecision } from '../src/preflopImport.ts'
import { buildEditableAction, decisionKey, parseHistoryLines, presetGameConfig, readPresetMetadata, validatePreset } from '../src/preflopCustom.ts'
import { createGtoRoot, currentGtoNode, followGtoBranch, makeCustomGtoStudy, traceGtoHistory } from '../src/gtoPreflop.ts'
import { gtoPlayer } from '../src/gtoGame.ts'
import { readStudySnapshot } from './studySnapshot.js'

const exampleText = readFileSync(new URL('../docs/preflop-preset.example.json', import.meta.url), 'utf8')
const example = () => readPreflopImport(exampleText)[0]
const combo = text => preflopComboIndex(...readCards(text))
const asAh = combo('AsAh')
const asKs = combo('AsKs')
const saved = (document, revision = 1, fingerprint = 'a'.repeat(64)) => ({
  id: '16000000-0000-0000-0000-000000000004', revision, configurationFingerprint: 'b'.repeat(64),
  strategyFingerprint: fingerprint, ...document,
})

test('exact combo indices and both documented vector orders name the same physical cards', () => {
  const source = Array.from({ length: 1326 }, (_, index) => index / 1326)
  const highMajor = readPreflopVector(source, legacyPreflopComboOrder)
  const lowMajor = parseActionWeights(source.join(','), preflopComboOrder)
  assert.equal(preflopCombos.length, 1326)
  for (const [index, [low, high]] of preflopCombos.entries()) {
    assert.equal(preflopComboIndex(high, low), index)
    assert.equal(highMajor[index], source[high * (high - 1) / 2 + low])
    assert.equal(lowMajor[index], source[index])
  }
  assert.throws(() => readPreflopVector(source.slice(1), preflopComboOrder), /1,326/)
  const malformed = [...source]
  malformed[18] = '0.25'
  assert.throws(() => readPreflopVector(malformed, preflopComboOrder), /between 0 and 1/)
  malformed[18] = 1.001
  assert.throws(() => readPreflopVector(malformed, preflopComboOrder), /between 0 and 1/)
})

test('notation expands class ranges and preserves suit-specific weights when copied', () => {
  const vector = parseWeightedPreflopRange('77+, A5s-A2s:50, AsKs:12.5, AhKh:25, 7h6h:0.000000001')
  assert.equal(vector[combo('AcAd')], 1)
  assert.equal(vector[combo('Ac4c')], 0.5)
  assert.equal(vector[asKs], 0.125)
  assert.equal(vector[combo('AhKh')], 0.25)
  assert.equal(vector[combo('AcKc')], 0)
  assert.deepEqual(parseWeightedPreflopRange(formatWeightedPreflopRange(vector)), vector)
  assert.throws(() => parseWeightedPreflopRange('AKs:30, AsKs:20'), /Conflicting weights/)
  assert.throws(() => parseWeightedPreflopRange('A5s:101'), /from 0 to 100/)
  assert.throws(() => parseWeightedPreflopRange('AsAs'), /Duplicate card/)
})

test('fraction notation preserves exact combos and leaves existing percentage and vector imports intact', () => {
  const sample = '2d2c: 0.079,2h2c: 0.079,5c4c: 0.398,6d6c: 1.000,Kc6c: 0.001\nAsKs:25%'
  const vector = parseActionWeights(sample, legacyPreflopComboOrder, 'fraction')
  assert.equal(vector[combo('2c2d')], 0.079)
  assert.equal(vector[combo('5c4c')], 0.398)
  assert.equal(vector[combo('6d6c')], 1)
  assert.equal(vector[combo('Kc6c')], 0.001)
  assert.equal(vector[combo('Kh6h')], 0)
  assert.equal(vector[asKs], 0.25)
  assert.deepEqual(parseWeightedPreflopRange(formatWeightedPreflopRange(vector, 'fraction'), 'fraction'), vector)
  assert.deepEqual(parseActionWeights(JSON.stringify([...vector]), preflopComboOrder, 'fraction'), vector)
  assert.equal(parseActionWeights('6d6c: 1.000', preflopComboOrder)[combo('6d6c')], 0.01)
  assert.throws(() => parseWeightedPreflopRange('AsAh:1.001', 'fraction'), /fraction from 0 to 1/)
  assert.throws(() => parseWeightedPreflopRange('AsAh:0.4, AhAs:0.5', 'fraction'), /Conflicting weights/)
})

test('preset JSON export and database transport preserve identifiers, configuration, and exact Float64 vectors', () => {
  const original = example()
  const co = original.decisions[2]
  co.actions[0].comboFrequencies[asKs] = 0.39456101420935
  const exported = exportPreflopPreset(original)
  const [imported] = readPreflopImport(exported)
  assert.equal(exportPreflopPreset(imported), exported)
  assert.deepEqual(imported.metadata, original.metadata)
  assert.equal(imported.decisions[2].actions[0].comboFrequencies[asKs], 0.39456101420935)
  assert.equal(imported.decisions[2].actions[0].comboFrequencies[combo('AhKh')], 0)
  assert.equal(imported.decisions[2].id, co.id)
  assert.deepEqual(readStoredDecision(wireDecision(imported.decisions[2])), imported.decisions[2])
  const addition = readFileSync(new URL('../docs/preflop-decision.example.json', import.meta.url), 'utf8')
  assert.throws(() => readPreflopImport(addition), /metadata/)
  assert.equal(readPreflopImport(addition, original.metadata)[0].decisions[0].actor, 'BB')
})

test('import forbids duplicate decisions, invalid betting histories, sizes, and overallocated combos', () => {
  const input = () => JSON.parse(exampleText)
  let file = input()
  file.decisions.push({ ...file.decisions[0], label: 'Duplicate UTG' })
  assert.throws(() => readPreflopImport(JSON.stringify(file)), /Duplicate decision/)
  file = input()
  file.decisions[2].history[1].actor = 'BB'
  assert.throws(() => readPreflopImport(JSON.stringify(file)), /History expected MP/)
  file = input()
  file.decisions[2].actions[0].move.toBb = 2.6
  assert.throws(() => readPreflopImport(JSON.stringify(file)), /unavailable/)
  file = input()
  file.decisions[2].actions[1].move.toBb = 3
  assert.throws(() => readPreflopImport(JSON.stringify(file)), /does not match/)
  file = input()
  file.decisions[3].actions[1].range = 'AA:51'
  assert.throws(() => readPreflopImport(JSON.stringify(file)), /Action totals exceed 100%/)
  file = input()
  file.decisions[4].actions[0].move.toBb = 100
  assert.throws(() => readPreflopImport(JSON.stringify(file)), /does not match/)
  assert.throws(() => parseHistoryLines('UTG raise 2.505'), /increments of 0.01/)
  assert.deepEqual(parseHistoryLines('UTG raise to 2.2 bb\nMP fold'), [
    { actor: 'UTG', move: { kind: 'raise', toBb: 2.2 } }, { actor: 'MP', move: { kind: 'fold' } },
  ])
})

test('incomplete settings stay unspecified and still catch known betting violations', () => {
  const metadata = readPresetMetadata({ name: 'Partial' })
  assert.equal(metadata.config.stackBb, null)
  assert.equal(metadata.config.anteBb, null)
  assert.equal(presetGameConfig(metadata.config, 'partial'), null)
  const partial = example()
  partial.metadata = metadata
  validatePreset(partial)
  assert.equal(makeCustomGtoStudy(saved(partial)), null)
  partial.decisions[2].actions[0] = buildEditableAction({ kind: 'raise', toBb: 3 }, parseWeightedPreflopRange('AA'))
  assert.throws(() => validatePreset(partial), /minimum/)
})

test('every supplied TSV preset duplicates with exact vectors and keeps combined labels and unknown coverage', () => {
  const text = readStudySnapshot('preflop-ranges.tsv')
  const builtins = parsePreflopPresets(text)
  const imported = readPreflopImport(text)
  assert.equal(imported.length, 4)
  assert.deepEqual(imported.map(document => document.decisions.length), [35, 20, 35, 32])
  for (const [index, preset] of builtins.entries()) {
    const document = imported[index]
    assert.equal(document.metadata.name, preset.name)
    assert.equal(document.metadata.config.stackBb, null)
    assert.deepEqual(document, fromLegacyPreset(preset))
    for (const decision of document.decisions) {
      const original = preset.ranges.get(decision.legacy.spot)
      assert.deepEqual(decision.actions.map(a => a.comboFrequencies), original.map(a => a.comboFrequencies))
      assert.equal(decision.basis, 'unknown')
    }
  }
  assert.ok(imported[0].decisions.some(hasOverlappingSource))
  assert.ok(imported[3].decisions.some(d => d.actions.some(a => a.move.kind === 'source')))
  const rfi = imported[0].decisions.find(d => d.actor === 'UTG' && d.history?.length === 0)
  assert.equal(rfi.actions.some(action => action.move.kind === 'fold'), false)
  assert.ok(mixForHand(rfi.actions, preflopHands.indexOf('72o')).some(action => action.label === 'Unlisted'))
})

test('GTO uses complete histories, exposes recorded multiway raises, and computes conditional reach', () => {
  const document = example()
  const study = makeCustomGtoStudy(saved(document))
  const root = createGtoRoot(study)
  assert.equal(root.game.pot, 210)
  assert.equal(gtoPlayer(root.game, 'SB').stack, 9940)
  const [opening, , squeeze, response, fourBet] = document.decisions
  assert.equal(root.strategy.spot, opening.label)
  assert.equal(root.strategy.basis, 'conditional')
  const multiway = currentGtoNode(traceGtoHistory(study, squeeze.history))
  assert.equal(multiway.strategy.spot, squeeze.label)
  assert.equal(multiway.game.actor, 'CO')
  assert.equal(multiway.game.pot, 710)
  const responseNode = currentGtoNode(traceGtoHistory(study, response.history))
  assert.equal(responseNode.strategy.spot, response.label)
  assert.equal(responseNode.incomingRanges.UTG.weights[asAh], .5)
  const called = followGtoBranch(responseNode, responseNode.branches.find(branch => branch.move.kind === 'call').childId, study)
  assert.equal(called.incomingRanges.UTG.weights[asAh], .2)
  assert.equal(called.strategy.status, 'missing')
  const final = currentGtoNode(traceGtoHistory(study, fourBet.history))
  assert.equal(final.strategy.spot, fourBet.label)
  assert.equal(final.branches.find(branch => branch.move.kind === 'all-in').sourceAction.move.toBb, 99.9)
  const oneBbDifferent = structuredClone(document)
  oneBbDifferent.decisions[2].history[0].move.toBb = 3.5
  assert.notEqual(decisionKey(squeeze), decisionKey(oneBbDifferent.decisions[2]))
})

test('absolute weights are used directly and revision identities cannot borrow the built-in catalog', () => {
  const document = example()
  const [,,, response] = document.decisions
  response.basis = 'absolute'
  const replacement = buildEditableAction({ kind: 'call', toBb: 11 }, parseWeightedPreflopRange('AsAh:30'))
  response.actions = [replacement]
  const study = makeCustomGtoStudy(saved(document))
  const node = currentGtoNode(traceGtoHistory(study, response.history))
  const called = followGtoBranch(node, node.branches.find(branch => branch.move.kind === 'call').childId, study)
  assert.equal(called.incomingRanges.UTG.weights[asAh], .3)
  response.actions = [buildEditableAction({ kind: 'call', toBb: 11 }, parseWeightedPreflopRange('AsAh:70'))]
  const update = makeCustomGtoStudy(saved(document, 2, 'c'.repeat(64)))
  const invalid = currentGtoNode(traceGtoHistory(update, response.history))
  assert.equal(invalid.strategy.overlapping, true)
  assert.equal(followGtoBranch(invalid, invalid.branches.find(branch => branch.move.kind === 'call').childId, update).incomingRanges.UTG, null)
  assert.equal(update.source.presetId, study.source.presetId)
  assert.notEqual(update.source.revision, study.source.revision)
  assert.notEqual(update.source.fingerprint, study.source.fingerprint)
  assert.equal(update.kind, 'custom')
  assert.equal('libraryKey' in update, false)
})
