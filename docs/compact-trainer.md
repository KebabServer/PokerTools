# GTOSolver compact trainer

Open **Trainer** in the signed-in PokerTools workspace. Choose one or more local
`.gtoc` files or `.trainer.json` exports, select a solution or Random, then Deal.
Nothing is uploaded. Both engines use rank-major shdc cards and lexicographic
combo IDs; the app's cdhs evaluator is converted explicitly.

## Existing compact files

Open original GTOSolver compact flop saves directly: GTOC v5 and v6
(frequency-only) and v7 and v8 (saved per-action EVs). No export command,
conversion, re-solving the flop, or GTOSolver modifications are needed.

The browser rebuilds the native flop tree in depth-first decision order,
including forced opening modes, all-in conversion, numeric and formula
sizes, suit-orbit row compression, full and partial flop node locks,
then normalizes the action-major saved average plane. Zero-average rows
fall back to positive regret matching. The rules/EV checksums, learner
length, and (where present) saved EV action labels and physical combo IDs
must agree. Unsupported or inconsistent files fail rather than invent a
strategy. Older portable .trainer.json files and compact files containing
the optional portable payload remain readable. Full native checkpoints
are not supported.

Later-street locks are included in the suit-orbit reconstruction but are
not yet supported by the conditional turn/river worker. Frequency-only
files cannot provide original flop action EVs.

For a static library on Pages, copy the files into a folder under Vite
`public/` and create an index.json such as:
```json
{"files":[{"name":"BTN vs BB · As8h3d","path":"As8h3d.gtoc"},{"name":"BTN vs BB · Ks7h2c","path":"Ks7h2c.trainer.json"}]}
```
Enter e.g. trainer-library/index.json in Hosted library. The files are public
static assets if committed to a public Pages site; use local files if they
are private. The manifest fetches the selected file on deal, not the whole
library. Random chooses uniformly among listed files (not subset weights).
No Supabase migration or API is required, and the existing sign-in gate
remains intact.

## Behavior

- Sample a compatible weighted joint deal and preserve both hole cards.
- Sample villain's own exact-combo policy, show 0–100 RNG for hero, grade
  the RNG choice and report saved/solved per-action EV and mean EV loss.
- Track actual commitments and return unmatched chips. Fold and called
  all-in need no further solve. Showdown deals legal physical cards.
- At turn, multiply each player's original weights by their own saved flop
  action probabilities, remove public blockers, and solve one conditional
  turn/river game in a dedicated worker. River follows that same tree.
- The opt-in trainer tree supports native numeric sizes, e/Ne, a, Nx raises,
  per-street Don't 3bet, donk lists, and the native cumulative all-in cutoff.
  The existing ordinary solver configuration path is unchanged.
- Raked continuations use the JavaScript reference engine, with matched-pot
  rake and the saved cap. Accuracy is half NashConv (actual deviation gains),
  not a zero-sum EV interval. General-sum CFR is heuristic; raked solves can
  be slower and are not guaranteed to reach the target. Later-street node
  locks are not silently dropped. A dealt combo with zero conditional range weight ends the
  exercise. Capacity errors end the exercise without invented payout.
- Default turn target 0.2% and 2000 iterations; a cap-limited result is
  labelled. Cancellation terminates the worker. Strategy/EVs are conditional,
  not the original full-tree continuation.
- The poker table separates the settled pot from current-street wagers and draws the desktop's exact seven chip denominations. Large piles are visually capped only; chip accounting remains exact. Bets/calls show paid chips, raises/jams show street-local raise-to totals and actual rounded post-call-pot percentages. The desktop action palette is shared by the action bar, history and RNG feedback. The dealer marker, active seat outline, reveal on end, returned wagers, and pot awards follow the same conventions.
- Options persist per user in localStorage. Statistics are session-only. Feedback duration defaults to five seconds; Last action keeps the latest strategy and RNG visible. Desktop sound, full chip/card animations, and Open Solution are not implemented.

Local checks: npm test, npm run build, then npm run dev. The existing Vite
base /PokerTools/ is used for worker URLs. No new backend service.

The trainer card faces use the desktop four-color suit backgrounds, white
corner rank/suit and large lower rank. Hidden cards have the desktop green
crosshatched back; only dealt community cards occupy the centered board.

## Reviewing decisions

Every completed hero decision retains its original board, hole cards, pot,
RNG, action amounts, strategy frequencies, EVs and grade until the next hand.
Click Review last decision under the action bar or in the sidebar, or click
any Hero action in betting history. Previous/next controls navigate the
saved decisions. Manual review remains open until closed, even while the
villain acts or a new hero decision is made. The normal automatic feedback
timeout still applies when not reviewing. Review works even with feedback
duration set to zero and after the hand ends. No solver rerun is needed.
