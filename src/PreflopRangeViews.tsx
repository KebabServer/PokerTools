import { useState } from 'react'
import { PreflopHandGrid } from './PreflopHandGrid.tsx'
import { mixForHand, preflopCombosByHand, preflopHands, type PreflopPreset } from './preflop.ts'
import { exactComboText, frequencyBases, historySummary, type EditableDecision, type PresetSummary } from './preflopCustom.ts'
import { hasOverlappingSource } from './preflopImport.ts'
import { builtinPresetKey } from './preflopRepository.tsx'
import './preflop-management.css'

export const preflopPercent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 2 })

export function PreflopPresetSelect({ builtins, custom, selected, onSelect, label = 'Range preset' }: {
  builtins: PreflopPreset[]; custom: PresetSummary[]; selected: string; onSelect: (key: string) => void; label?: string
}) {
  return <label className="preflop-preset-select">Preset
    <select aria-label={label} value={selected} onChange={event => onSelect(event.target.value)}>
      {!selected && <option value="">Choose a preset</option>}
      {!!builtins.length && <optgroup label="Built-in presets">
        {builtins.map(preset => <option key={preset.name} value={builtinPresetKey(preset.name)}>{preset.name}</option>)}
      </optgroup>}
      {!!custom.length && <optgroup label="My presets">
        {[...custom].sort((a, b) => a.metadata.name.localeCompare(b.metadata.name)).map(preset =>
          <option key={preset.id} value={preset.id}>{preset.metadata.name}</option>)}
      </optgroup>}
    </select>
  </label>
}

export const orderDecisions = (decisions: readonly EditableDecision[]) => [...decisions].sort((a, b) =>
  (a.history?.length ?? 10000) - (b.history?.length ?? 10000) || a.label.localeCompare(b.label))

export function DecisionSelect({ decisions, selected, onSelect, label = 'Decision' }: {
  decisions: readonly EditableDecision[]; selected: string; onSelect: (id: string) => void; label?: string
}) {
  return <label>{label}
    <select aria-label={label} value={selected} onChange={event => onSelect(event.target.value)}>
      {!selected && <option value="">Choose a decision</option>}
      {orderDecisions(decisions).map(item => <option key={item.id} value={item.id}>{item.label} · {item.actor}</option>)}
    </select>
  </label>
}

export function DecisionRangeView({ decision }: { decision: EditableDecision }) {
  const [hand, setHand] = useState(0)
  const mix = mixForHand(decision.actions, hand)
  return <div className="custom-decision-view">
    <section className="panel preflop-chart" aria-label="Preflop range chart">
      <PreflopHandGrid actions={decision.actions} hand={hand} onHandChange={setHand} />
    </section>
    <section className="panel review-panel">
      <h2>{decision.actor} · {preflopHands[hand]}</h2>
      <p>{frequencyBases[decision.basis]}</p>
      <ul className="preflop-actions preflop-details" aria-label="Action frequencies for selected hand">
        {mix.map(item => <li key={item.label}><span className="preflop-swatch" style={{ background: item.color }} />
          {item.label} <strong>{preflopPercent.format(item.frequency)}</strong></li>)}
      </ul>
      {hasOverlappingSource(decision) && <p>Some source values overlap. The matrix scales their colors to fit.</p>}
      <details className="preflop-decision-history">
        <summary>Betting history</summary>
        <p>{historySummary(decision.history)}</p>
        {decision.legacy?.investedBb && <p>Source investments in UTG–BB order: {decision.legacy.investedBb.join(' / ')} bb</p>}
      </details>
      <details className="preflop-decision-history">
        <summary>Exact combinations</summary>
        <ul className="preflop-combo-readout">{preflopCombosByHand[hand].map(index => <li key={index}>
          <strong>{exactComboText(index)}</strong>
          <span>{decision.actions.map(action => action.label + ' ' + preflopPercent.format(action.comboFrequencies[index])).join(' · ')}</span>
        </li>)}</ul>
      </details>
    </section>
  </div>
}

export function PresetDecisionBrowser({ decisions }: { decisions: readonly EditableDecision[] }) {
  const [selected, select] = useState('')
  const decision = decisions.find(item => item.id === selected) ?? orderDecisions(decisions)[0]
  if (!decision) return <p className="preflop-note">This preset has no saved decisions.</p>
  return <div className="preset-decision-browser">
    <DecisionSelect decisions={decisions} selected={decision.id} onSelect={select} />
    <DecisionRangeView decision={decision} />
  </div>
}
