# GTOSolver compact trainer

Open **Trainer** in the signed-in PokerTools workspace. Choose one or more local
`.gtoc` files or `.trainer.json` exports, select a solution or Random, then Deal.
Nothing is uploaded. Both engines use rank-major shdc cards and lexicographic
combo IDs; the app's cdhs evaluator is converted explicitly.

## Existing compact files

Build GTOSolver at the revision containing the trainer export and run:

```
gtosolver export-trainer As8h3d.gtoc --output As8h3d.trainer.json
```

This restores only the saved flop learner and exports its actual policies,
without solving. New v7/v8 compact saves include portable policies in the
checksummed EV payload, so can be opened directly. Old v5–v8 files require
the converter; old saves without EVs provide frequency-only feedback. Full
native learner checkpoints are not browser checkpoints.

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
- Options persist per user in localStorage. Statistics are session-only.
  This first version has a responsive table, history and last feedback,
  not the desktop sound/animation or Open Solution workflow.

Local checks: npm test, npm run build, then npm run dev. The existing Vite
base /PokerTools/ is used for worker URLs. No new backend service.
