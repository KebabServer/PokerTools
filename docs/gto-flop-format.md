# GTO Library flop archives

After signing in, follow a verified heads-up preflop line in **GTO Library** and set a flop. Choose **Open in solver** to load the selected flop, weighted ranges, pot, effective stack, and preflop aggressor. Configure the remaining betting options and run a solve. After completion, open the solver’s **Files** menu and select **Save to GTO Library**. It exports the flop, downloads a portable file, and saves it in the browser if the cache has space. Reopen the library to browse it. The browser checks the original ranges, pot, stack, board, and preset identity when saving and loading.

Click a flop action to advance, then use the history buttons to revisit decisions. The matrix weights each hand class by the current compatible range mass. The table shows exact physical combinations, each legal action’s frequency and EV, and EV lost relative to that combo’s best action. EVs use the solver’s fold-zero convention. A dash means there is no compatible opponent reach for the displayed aggregate. An unavailable combo EV stays unavailable. Both pot and effective remaining stacks are shown in big blinds. The saved line ends at a fold, the turn, or an all-in runout.

The **Saved flops** list uses catalog metadata. Each selection fetches at most one archive. A cached copy is reused if its SHA-256 matches. **Import flop file** validates a portable file against the current preflop history and opens its board. **Flop storage** reports local and cloud use. The per-account browser cache starts at 50 MB. Changing the cap immediately evicts the oldest entries as needed. Clearing the cache also removes imported and locally solved files, so keep downloaded copies. If the catalog is unreachable, previously cached versions can still be read by a signed-in user whose matching preflop source is loaded.

## PTF1 encoding

All fixed-width numbers are little endian. Files may be transferred as plain `.ptf` or gzip-compressed `.ptf.gz`.

1. The four ASCII magic bytes `PTF1`, followed by a uint32 header size in bytes.
2. The UTF-8 JSON header. This includes the preflop preset key, revision, source hash, configuration fingerprint, full preflop history, positions, board, pot, stack, unit size, sparse range counts, ordered flop decision nodes, betting and chance configuration, solver version, configuration fingerprint, and convergence diagnostics. Actions give exact totals, chips paid, and a forward child index or the strings `fold`, `turn`, and `runout`.
3. The OOP range and then IP range. Each nonzero entry is a uint16 combination ID and Float64 original incoming weight. IDs are ascending `cdhs-low-major-v1`. The 52 cards are `2c, 2d, 2h, 2s, …, Ac, Ad, Ah, As`. Sort the pair by numeric card ID and enumerate first by the lower card. Convert from the solver’s `shdc` order by XORing both card IDs with 3, then recomputing the combo ID.
4. For each node, iterate the acting player’s sorted range entries whose cards do not intersect the flop. For each combo, write the first `actions - 1` probabilities as uint16 units over 65,535, followed by one Float32 EV per action in solver chips. Recover the last probability by subtraction. A NaN means the conditional EV is unavailable. Rows with zero reach on this line remain present. Turn and river policies, checkpoint state, and numerical work buffers are absent.

The positive-probability floor preserves every positive action at one or more units. Zero remains zero, and each row sums to 65,535. Redistribution bounds error for a legal action by the node’s action count divided by 65,535. For the raw continuation weight of a combo, multiply that bound by its incoming weight and sum across the acting player’s preceding decisions. This follows from the bound on a difference of products with factors in [0, 1]. Reach and opponent blockers are recomputed from those archived policies. Float32 EV error follows its normal rounding bound. Compression does not change the solver’s precision or its recorded diagnostics. The configuration hash covers the preflop identity, both raw range vectors, flop, betting tree, solver configuration and solver version. The cloud catalog stores a separate SHA-256 of the entire compressed file.

An archive qualifies as **Verified full-game equilibrium** when its reported full-runout best-response exploitability meets the requested target and is at most 0.5% of the starting pot, after at least 20 iterations, in unrestricted GTO mode without frequency grids. The label refers to the recorded solver run and its configured betting abstraction. Fixed sampled archives and full-runout runs outside those criteria have their own labels. Use a physical board match first. Suit remapping is eligible only for a verified full-runout archive and only when a single suit permutation preserves the original exact weighted ranges for both players. It maps all three board cards and each reported private combo together. Suits remapped in this way are exact automorphisms of the archived game.

## Supabase setup

Apply the [v1 catalog migration](../supabase/migrations/20261128101152_gto_library_v1.sql) and then the [flop archive migration](../supabase/migrations/20261128212935_gto_flop_assets.sql) with all earlier PokerTools migrations installed. The migrations require the verified private preflop study file. Check that the pilot matchup exists. Its path is `preflop/UTG-fold/MP-fold/CO-fold/BTN-raise-250/SB-fold/BB-call` under `gtow-simple-100bb` revision 1. This is the first cloud-enabled scope. Other verified, compatible matchups can be saved and imported locally. Register additional scopes explicitly before publishing them.

Authenticated PokerTools members can browse published files. To enable publishing, a project administrator inserts the approved existing member’s UUID into `pokertools_private.gto_publishers(user_id)` using the SQL editor. The browser uses the project’s publishable key and the member’s session. Treat publisher access as authorization to curate the shared catalog. Quality labels are checked against the file diagnostics on download. Publishing does not rerun the solver on the server.

From the library, use **Publish flop** on a locally saved or imported archive. The database reserves an immutable object path and accounts for its size. The browser checks the uploaded object’s size and digest before the database activates it. Publication checks that the prior catalog digest has not changed. Retrying a failed upload reuses its reservation, and an activated file remains available until its replacement is ready. **Clean outdated cloud files** removes retired objects and abandoned reservations older than one day. Reserve and publish separate files to resume future incremental generation. The 500 MB library cap is also limited by an estimate of the project’s remaining 1 GB Storage allowance. Organization-wide quotas, egress, and external object changes still follow the limits shown in Supabase.

## Measured storage and accuracy

The benchmark used the original weighted BTN and BB ranges on A♠ T♥ 2♦, a 5.5 bb starting pot, 97.5 bb behind, and WASM SIMD128 DCFR. The complete exact benchmark allowed IP flop bets of 33% and 75%, with check-through turns and rivers. It evaluated every legal runout across 49 × 48 public branches. The second run used the same ranges and flop choices, one 75% later-street bet size, and a fixed 3 × 4 sample. Each run used 20 iterations.

| Measurement | Exact full-runout game | Fixed sampled game |
| --- | ---: | ---: |
| Complete solver report JSON | 506,916,509 B | 26,938,288 B |
| Flop-only extraction JSON | 170,232 B | 167,195 B |
| PTF1 before gzip | 34,495 B | 34,509 B |
| PTF1 gzip | 18,686 B | 20,521 B |
| Flop extraction | 5.73 s | 106 ms |
| Binary encoding | 62 ms | 37 ms |
| Gzip compression | 60 ms | 34 ms |
| Binary decoding | 2.35 ms | 2.17 ms |
| Maximum action-frequency change | 0.000965 percentage points | 0.001004 percentage points |
| Maximum action EV change | 0.0000304 chips | 0.0000608 chips |
| Maximum raw continuation-weight change | 0.00000965 | 0.00001004 |

Both flop captures matched the full strategy report at solver precision before quantization. The full-runout solve had 0.0205% starting-pot exploitability and an OOP interval from 198.0283 to 198.2535 solver chips. The fixed sampled result describes its sampled game only.

The ten-board pilot used the same full-runout abstraction at 75 iterations each. The boards were 6♠ 5♥ 2♣, 8♠ 8♥ 3♦, 9♠ 7♥ 5♦, A♠ 6♠ 2♦, A♠ T♥ 2♦, J♥ T♥ 9♠, K♦ T♦ 4♦, K♠ 7♥ 2♣, Q♠ J♥ 9♦, and Q♠ Q♥ Q♣. Their gzip archives totaled 152,679 B. The largest measured exploitability was 0.00161% of the starting pot. The pilot files are portable imports. They were generated locally and have no production catalog entries.

At the measured 18,686 B per board, the following are storage estimates. Size scales with the number of flop decisions, actions, exact combos, and data compressibility. Spots with raises and wider action menus need a new benchmark before capacity planning.

| Boards per spot | One spot | Ten spots | Fifty spots |
| ---: | ---: | ---: | ---: |
| 10 | 0.19 MB | 1.87 MB | 9.34 MB |
| 50 | 0.93 MB | 9.34 MB | 46.72 MB |
| 100 | 1.87 MB | 18.69 MB | 93.43 MB |

To reproduce, point `node scripts/solver/benchmark-flop-archive.mjs` at the original TSV followed by `AsTh2d 20 49 48 checks` or `AsTh2d 20 3 4 single-size`. An optional final output path writes an archive without generating the full report. The benchmark and browser use the same solver and exporter. Run `npm test`, `npm run build`, and the rolled-back SQL fixtures in `supabase/tests` on a test database with the verified study file.
