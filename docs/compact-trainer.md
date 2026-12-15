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

## Hosted library: automatic indexing

Copy compact .gtoc saves into `public/trainer-library/` (create the folder if
necessary). Preserve any situation/preset subfolders. Run UpdateAndDeploy.bat.
Deployment scans recursively, generates trainer-library/index.json, and
publishes the saves with the compiled site. No manual index or source commit
is needed: deployment includes additions, edits and deletions of library
saves only, while still rejecting unrelated uncommitted changes. Non-save
sidecars are ignored; original full checkpoints must be stored elsewhere.
The trainer automatically loads the default hosted index when opened;
local file selection and custom manifest paths remain available.

Every hosted save is **publicly downloadable**, even though the app requires
sign-in. Use local selection for private or large libraries. The deployer
enforces 100 MiB per file, 900 MiB total trainer assets and 10,000 saves as
safety limits; GitHub Pages may have additional limits including the rest of
the website. The manifest fetches only the selected save on deal. Random
selects uniformly, not by subset weights. Removing a source save and deploying
removes its hosted copy, not its historical Git commits.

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

## Turn solver memory

The default worker memory budget is 1 GiB (previously 512 MiB). Options →
Turn solver memory offers 512 MiB and 1, 2, 3 or 4 GiB. The setting is saved
locally and captured on the next deal, controlling both peak preparation
and resident solver memory admission limits. Larger budgets do not reserve
that much RAM upfront and do not bypass the solver's independent tree and
WebAssembly limits. Only use higher settings on devices with enough free
memory. If a solve exceeds a limit the hand ends explicitly rather than
changing its betting tree or strategy. No automatic reduction of sizings.
