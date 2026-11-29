import { useEffect, useId, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { deck, suits } from './cards.ts'
import { PlayingCard } from './PlayingCard.tsx'
import './flop-picker.css'

const flopSlots = ['First flop card', 'Second flop card', 'Third flop card']
const pickerRows = [...suits].reverse().map(suit => deck.filter(card => suits[card % suits.length] === suit).reverse())

export function FlopPicker({ board, onFlop, label }: {
  board: readonly number[]; onFlop: (cards: number[]) => void; label?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [draft, setDraft] = useState<number[]>([])
  const full = draft.length === flopSlots.length
  const canApply = full && draft.some(card => !board.includes(card))

  useEffect(() => {
    const dismiss = () => dialog.current?.close()
    window.addEventListener('hashchange', dismiss)
    return () => window.removeEventListener('hashchange', dismiss)
  }, [])

  function toggleCard(card: number) {
    setDraft(cards => {
      if (cards.includes(card)) return cards.filter(selected => selected !== card)
      return cards.length < flopSlots.length ? [...cards, card] : cards
    })
  }

  return <>
    <button type="button" className="button gto-flop-trigger" aria-haspopup="dialog" onClick={() => {
      setDraft([...board])
      dialog.current?.showModal()
    }}>{label ?? (board.length ? 'Change flop' : 'Choose flop')}</button>
    <dialog className="gto-flop-dialog" ref={dialog} aria-labelledby={title}>
      <form onSubmit={event => {
        event.preventDefault()
        if (!canApply) return
        dialog.current?.close()
        onFlop(draft)
      }}>
        <header className="gto-picker-head">
          <h2 id={title}>Set the flop</h2>
          <button type="button" className="icon-button" aria-label="Close flop picker" onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
        </header>
        <div className="gto-picker-preview" role="group" aria-label="Selected flop cards">
          {flopSlots.map((slot, index) => <span className="gto-picker-slot" key={slot}>
            <PlayingCard card={draft[index]} />
            {index === draft.length && <Plus size={15} aria-hidden="true" />}
          </span>)}
        </div>
        <div className="gto-picker-deck" role="group" aria-label="Deck">
          {pickerRows.map(row => <div key={row[0]} className="gto-picker-suit">
            {row.map(card => {
              const picked = draft.indexOf(card)
              return <button key={card} type="button" className="gto-picker-card" aria-pressed={picked !== -1}
                disabled={full && picked === -1} onClick={() => toggleCard(card)}>
                <PlayingCard card={card} />
                {picked !== -1 && <span className="gto-picker-order" aria-hidden="true">{picked + 1}</span>}
              </button>
            })}
          </div>)}
        </div>
        <footer className="gto-picker-footer">
          <p role="status">{full ? 'Tap a selected card to remove it.' : draft.length + ' of 3 selected'}</p>
          <div className="gto-picker-buttons">
            <button type="button" className="button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="button primary" disabled={!canApply}>Set flop</button>
          </div>
        </footer>
      </form>
    </dialog>
  </>
}
