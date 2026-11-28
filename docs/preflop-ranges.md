# Preflop range presets

The current Preflop Viewer shows the built-in presets in its read-only layout. Saved custom presets are available in **GTO Library → My presets** and in the Library backup. The editing steps below describe the earlier range manager. The file format still describes exported presets and the examples.

Open **Import / Manage Ranges** below the Preflop Viewer. Choose a preset in the viewer first when you want to manage it or append decisions. Built-in presets are read-only and can be duplicated or exported. Use **Edit preset details** to rename a copy and **Export preset** to download a lossless JSON file. Custom presets also appear under **My presets** in GTO Library and in the Library backup.

Use **Add decision** to enter the acting position and chronological actions from UTG up to that decision. Enter one action per line, such as `UTG raise 2.5` or `MP call 2.5`. An empty complete history is the first UTG decision. With **Complete history from UTG** cleared, the decision remains available to inspect in both tabs. Enter explicit folds, including those before an open and between players in a multiway line.

Select or add an action, then tap one or more hand classes in the matrix. Switch to **Exact combos** to select physical combinations from a class. **Apply frequency** changes the selected combinations for the active action. **Clear selected** sets them to zero and **Reset selected** restores their values from when the editor opened. **Copy / paste range** handles the selected action's complete vector. Save the decision to commit the edits together.

## Formats

| Input | What to select |
| --- | --- |
| Existing PokerTools preflop TSV | **Preset / decisions (JSON, TSV)**. Preview the recognized presets and select which to import. To append, select one source preset in the preview. |
| PokerTools JSON | **Preset / decisions (JSON, TSV)**. Use the complete preset or the decision-only format for appending. |
| 1,326 individual combo values | **Single action (text, vector)**. Choose a JSON number array or a text file with comma- or whitespace-separated values, then set its order. You can also paste the vector while editing an existing action. |
| Standard range notation | **Single action (text, vector)** for a new decision, or **Copy / paste range** for an existing action. |

Examples include a complete preset with a multiway squeeze and an all-in decision, and one decision to append to it. [Complete preset](preflop-preset.example.json) · [Decision-only import](preflop-decision.example.json)

### JSON fields

Use `format` equal to `PokerTools-preflop`, `version` equal to `1`, and an explicit `comboOrder`. The `preset` object holds `name`, `description`, `source`, and `config`. Name is required for a new preset. A decision-only file may omit `preset` when appending to an existing custom preset.

`config` describes six-player NLHE cash. The supported fields are `players` (6), `stackBb`, `smallBlind`, `bigBlind`, `anteBb`, `rakePercent`, `rakeCapBb`, and `betting`. Both blinds use the same stake units. History totals, stack, ante, and rake cap use bb. The ante is per player. Use `0` for a known game without an ante, and `null` or omission for unknown numeric values. `betting` is descriptive text. The history and action records carry the actual sizes used to browse the tree.

Each entry in `decisions` has a `label`, an `actor` in UTG, MP, CO, BTN, SB, or BB, a `history`, a `basis`, and an `actions` array. You can supply a UUID as `id`. Exports retain stable decision IDs. `history` is `null` if unavailable or an ordered array of `{ "actor": "UTG", "move": { "kind": "raise", "toBb": 2.5 } }` entries. An empty array describes the opening decision. Supported moves are `fold`, `check`, `call`, `raise`, and `all-in`. `raise` requires `toBb`. A call or jam can include its exact street total. When replayable, the app derives that total from the history and stacks and checks a supplied total against it. Encode an all-in call as `call`. Use 0.01 bb increments for action totals.

Each action has a `move`, an optional display `label`, and exactly one of `frequencies` or `range`. Supply 1,326 fractions from 0 to 1 for `frequencies`, or a string such as `AA, KK, AKs, A5s:50` for `range`. Use `kind` equal to `source` with an explicit `label` and basis `unknown` to retain a combined label, such as `R7.5bb/C`. These labels are visible in the grid and unavailable as individual tree actions. JSON exported by PokerTools includes action labels and the full exact vectors.

### Combo order

Card IDs run from 0 through 51, with ranks `23456789TJQKA` and suits `cdhs` within each rank. A combination is an unordered pair of distinct cards. For each pair, call its smaller ID `lo` and its larger ID `hi`.

| Format | Order | Zero-based index |
| --- | --- | --- |
| `cdhs-low-major-v1` | Lower card first, then higher card. Begins `2c2d`, `2c2h`, `2c2s`, `2c3c`. Default for JSON exports. | `lo * (103 - lo) / 2 + hi - lo - 1` |
| `cdhs-high-major-v1` | Higher card first, then lower card. Begins `2c2d`, `2c2h`, `2d2h`, `2c2s`. Fixed for the legacy TSV. | `hi * (hi - 1) / 2 + lo` |
| Notation | Assigns by physical card or class name. Vector order has no effect on notation. | `AsKs` means the exact two spades. `AKs` assigns all four suited combos. |

Notation also supports combinations such as `77+`, `A5s-A2s`, and `KQo`. A suffix such as `:50` assigns 50%. Unweighted tokens assign 100%. Unspecified combinations receive zero for that action. Overlapping tokens with different weights produce a validation error. Use JSON export to preserve the exact floating-point vector when frequencies need more precision than displayed percentages.

For decimal weights such as `2d2c: 0.079, 6d6c: 1.000`, select **Fractions (0–1)** under **Notation weights** in **Copy / paste range** or **Single action (text, vector)**. The example assigns 7.9% and 100% to those exact combos. An explicit `%` suffix still indicates a percentage. **Copy notation** uses the selected format. Numeric vectors and preset JSON keep their usual formats.

## Frequency basis and missing data

- **Conditional probabilities** describe each action for an exact hand at that decision. To get the outgoing range, the GTO browser multiplies the probability by the known incoming combo weight.
- **Absolute range weights** already incorporate reach. The GTO browser uses them directly. If the outgoing total exceeds a known incoming weight, it displays the source vector and leaves range roll-forward unavailable.
- **Source weights · basis unspecified** keeps the raw TSV or combined action values. It preserves any overlap with a warning and leaves range-wide frequencies unavailable. A TSV preset keeps its original investments and action labels. Histories are reconstructed only when the position and investment fields support the exported spot.

For known bases, total assigned weight may be below 100% for a combination. Gray is the unlisted share and never creates a fold action. The exact vectors carry all 1,326 combinations. The 13×13 matrix averages the combinations in each class. The reader also displays per-suit values under **Exact combinations**.

Tree replay uses the explicitly supplied stack, blind ratio, and per-player ante to check full action legality and render chip counts. It supports equally stacked players and a chip unit of 0.01 bb. With incomplete settings, the app validates the known history and sizes and shows the decisions directly. Rake and its cap are kept as metadata. The tree shows the gross pot.

## Storage and verification

Apply the custom preflop migration after the Settings and membership migrations. The preset headers, decision records, and packed combo vectors live in three tables in `pokertools_private`. Four invoker RPCs expose list, load, atomic save, and delete through the Data API. Policies require both ownership and PokerTools membership and deny anonymous sessions. Saving a stale revision reports a conflict. Reopen the latest revision before retrying. A configuration fingerprint and a separate strategy fingerprint record which inputs a revision contains.

The built-in Simple GTO tree keeps its original catalog identity and checksum. Custom presets and copies have their own identity and revision. In GTO Library, edited presets open the current revision, and the custom tree has no linked postflop solutions.

Run `npm test` for import, history, combo, and GTO regressions. `supabase/tests/preflop_presets_access.sql` verifies access, validation, and atomic revision behavior against Postgres in a rolled-back transaction.
