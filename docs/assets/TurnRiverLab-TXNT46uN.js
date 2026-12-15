import{n as e,t}from"./jsx-runtime-Wy9s6hX0.js";import{Q as n,R as r}from"./index-ByCA0pyP.js";import{decodeCompactFlop as i,encodeCompactFlop as a,flopBoardKey as o,flopSha256 as s,gzipFlop as c,verifiedFlop as l}from"./gtoFlopFormat-Ch7zcSAs.js";import{i as u,r as d,t as f}from"./gtoFlopResolve-DWqFZM0y.js";var p=e(),m=`<!doctype html>\r
<html lang="en">\r
<head>\r
  <meta charset="utf-8">\r
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src LAB_ASSET_BASE 'wasm-unsafe-eval'; style-src LAB_ASSET_BASE 'unsafe-inline'; worker-src blob:; base-uri LAB_ASSET_BASE; form-action 'none'">\r
  <base href="LAB_ASSET_BASE">\r
  <meta name="viewport" content="width=device-width,initial-scale=1">\r
  <meta name="theme-color" content="#212121">\r
  <meta name="description" content="A local heads-up Texas Hold'em flop, turn and river solver.">\r
  <title>TurnRiverLab — Poker Solver</title>\r
  <link rel="stylesheet" href="style.css?v=heuristic-multi">\r
</head>\r
<body>\r
  <div class="solver-shell">\r
    <header class="workspace-header">\r
      <div class="workspace-toolbar">\r
        <h1 class="sr-only">TurnRiverLab</h1>\r
        <div class="workspace-tabs" id="solver-tabs" role="tablist" aria-label="Solver views">\r
          <button type="button" id="tab-solve" role="tab" aria-selected="true" aria-controls="solve-view library-view">Setup</button>\r
          <button type="button" id="tab-tree" role="tab" aria-selected="false" aria-controls="tree" tabindex="-1">Strategy</button>\r
        </div>\r
        <details class="files-menu" id="solver-files">\r
          <summary>Files</summary>\r
          <div class="files-content">\r
            <div class="saved-row" id="saved-row" hidden><select id="saved-select" aria-label="Saved solutions"></select><button id="load-local" class="secondary small" type="button">Load</button><button id="delete-local" class="secondary small" type="button">Delete</button></div>\r
            <div class="file-actions">\r
              <button type="button" class="secondary" id="save-local" disabled>Save solution</button>\r
              <button type="button" class="secondary" id="save-gto-flop" disabled>Save to GTO Library</button>\r
              <button type="button" class="secondary" id="export" disabled>Export JSON</button>\r
              <label class="secondary file-button">Open solution<input type="file" id="open-solution" accept=".json,application/json"></label>\r
              <button type="button" class="secondary" id="save-checkpoint" disabled>Save checkpoint</button>\r
              <label class="secondary file-button">Resume checkpoint<input type="file" id="open-checkpoint" accept=".trlc,application/octet-stream"></label>\r
            </div>\r
          </div>\r
        </details>\r
      </div>\r
      <div class="notice" id="notice" role="status" aria-live="polite" hidden><span id="notice-text"></span><button type="button" id="dismiss-notice" aria-label="Dismiss message">×</button></div>\r
    </header>\r
    <main class="solver-scroll" id="solver-scroll">\r
      <div class="page" id="top">\r
        <section id="solve-view" class="setup-grid" role="tabpanel" aria-labelledby="tab-solve">\r
          <div class="setup-column">\r
            <section id="configuration" aria-label="Game setup">\r
              <div class="setup-start">\r
                <label for="street-mode">Start from<select id="street-mode"><option value="flop">Flop</option><option value="turn" selected>Turn</option><option value="river">River</option></select></label>\r
                <button class="secondary" type="button" id="tab-library">Flop library</button>\r
              </div>\r
              <p id="continuation-source" class="subtle-note" hidden></p>\r
              <div class="board-title"><span>Board</span><span class="board-mode" id="street-chip">Turn + river</span></div>\r
              <div class="board-cards" id="board-cards" aria-label="Community cards"></div>\r
              <section class="deck-wrap" id="card-picker" aria-label="Card picker" hidden>\r
                <div class="deck-header"><strong id="card-picker-title">Choose a card</strong><button class="secondary small" type="button" id="close-card-picker">Close</button></div>\r
                <div class="picker-suits" id="picker-suits" role="group" aria-label="Suit">\r
                  <button type="button" class="s-s" data-picker-suit="s" aria-label="Spades">♠</button>\r
                  <button type="button" class="s-h" data-picker-suit="h" aria-label="Hearts">♥</button>\r
                  <button type="button" class="s-d" data-picker-suit="d" aria-label="Diamonds">♦</button>\r
                  <button type="button" class="s-c" data-picker-suit="c" aria-label="Clubs">♣</button>\r
                </div>\r
                <div class="deck" id="deck" aria-label="Cards in selected suit"></div>\r
              </section>\r
              <div class="field-row"><label>Pot <span class="field-unit">chips</span><input id="pot" type="number" min="1" max="1000000" step="1" value="100"></label><label>Effective stack <span class="field-unit">chips</span><input id="stack" type="number" min="1" max="1000000" step="1" value="300"></label></div>\r
            </section>\r
            <section id="ranges" aria-label="Ranges">\r
              <div class="range-tabs" id="range-tabs" role="group" aria-label="Range editors">\r
                <button type="button" class="secondary" data-player="0" aria-controls="range-editor" aria-expanded="false"><strong>OOP range</strong><span class="range-summary"></span></button>\r
                <button type="button" class="secondary" data-player="1" aria-controls="range-editor" aria-expanded="false"><strong>IP range</strong><span class="range-summary"></span></button>\r
              </div>\r
              <div id="range-editor" class="range-editor" hidden>\r
                <div class="preset-row"><label class="sr-only" for="preset">Range preset</label><select id="preset"><option value="example">Example</option><option value="tight">Tight</option><option value="wide">All hands</option><option value="clear">Clear</option></select><button type="button" class="secondary small" id="apply-preset">Apply</button></div>\r
                <div class="matrix-range" id="range-matrix" aria-label="Editable 13 by 13 hand range"></div>\r
                <div class="range-edit"><div class="edit-title"><strong id="range-cat">AKs</strong><span id="range-cat-count" class="muted"></span></div><label class="freq-label" for="range-freq">Frequency <output id="range-freq-label">0%</output></label><input type="range" id="range-freq" min="0" max="100" step="1" value="0"><details class="advanced exact-range"><summary>Exact combos</summary><div id="range-combos" class="range-combos"></div></details></div>\r
              </div>\r
            </section>\r
          </div>\r
          <div class="setup-settings">\r
            <details class="advanced section-disclosure" id="bet-sizes-toggle">\r
              <summary><span>Bet sizes</span><span class="setting-summary" id="bet-sizes-summary"></span></summary>\r
              <div class="disclosure-body">\r
                <p class="subtle-note field-help">Percent of pot. Separate sizes with commas. Leave a field blank to skip that bet.</p>\r
                <div class="betting-street"><h3>Flop</h3>\r
                  <div class="field-row"><label>OOP<input id="flop-sizes0" type="text" value="50" placeholder="None" spellcheck="false"></label><label>IP<input id="flop-sizes1" type="text" value="50" placeholder="None" spellcheck="false"></label></div>\r
                </div>\r
                <div class="betting-street"><h3>Turn</h3>\r
                  <div class="field-row"><label>OOP<input id="turn-sizes0" type="text" value="" placeholder="None" spellcheck="false"></label><label>IP<input id="turn-sizes1" type="text" value="75,150" placeholder="None" spellcheck="false"></label></div>\r
                </div>\r
                <div class="betting-street"><h3>River</h3>\r
                  <div class="field-row"><label>OOP<input id="sizes0" type="text" value="33,75,150" placeholder="None" spellcheck="false"></label><label>IP<input id="sizes1" type="text" value="75,150" placeholder="None" spellcheck="false"></label></div>\r
                </div>\r
              </div>\r
            </details>\r
            <details class="advanced section-disclosure" id="betting-toggle">\r
              <summary><span>Betting tree</span><span class="setting-summary" id="betting-tree-summary"></span></summary>\r
              <div class="disclosure-body">\r
                <div class="field-row tree-limits"><label><span class="inline-field-label">Max raises </span><select id="raises"><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3" selected>3</option></select></label><label class="toggle-row"><input id="allin" type="checkbox" checked> Include all-in actions</label></div>\r
                <p class="subtle-note">Donks are OOP leads after IP was the last aggressor. Raises add the chosen share of the pot after calling. Leave a size blank to skip it.</p>\r
                <div class="betting-street"><h3>Flop</h3>\r
                  <div class="field-row"><label><span class="inline-field-label">OOP raise <span class="field-unit">% pot after call</span></span><input id="flop-raise-sizes0" type="text" value="50" placeholder="None" spellcheck="false"></label><label><span class="inline-field-label">IP raise <span class="field-unit">% pot after call</span></span><input id="flop-raise-sizes1" type="text" value="50" placeholder="None" spellcheck="false"></label></div>\r
                  <div class="field-row"><label><span class="inline-field-label">OOP donk bet <span class="field-unit">% pot</span></span><input id="flop-donk-sizes0" type="text" value="50" placeholder="None" spellcheck="false"></label></div>\r
                  <div class="field-row" id="flop-entry-row"><label><span class="inline-field-label">Preflop aggressor</span><select id="flop-entry-mode"><option value="ip-aggressor" selected>IP raised preflop (donk possible)</option><option value="normal">OOP raised / no IP aggression (normal)</option></select></label></div>\r
                </div>\r
                <div class="betting-street"><h3>Turn</h3>\r
                  <div class="field-row"><label><span class="inline-field-label">OOP raise <span class="field-unit">% pot after call</span></span><input id="turn-raise-sizes0" type="text" value="50,100" placeholder="None" spellcheck="false"></label><label><span class="inline-field-label">IP raise <span class="field-unit">% pot after call</span></span><input id="turn-raise-sizes1" type="text" value="50,100" placeholder="None" spellcheck="false"></label></div>\r
                  <div class="field-row"><label><span class="inline-field-label">OOP donk bet <span class="field-unit">% pot</span></span><input id="turn-donk-sizes0" type="text" value="" placeholder="None" spellcheck="false"></label></div>\r
                  <div class="field-row" id="turn-entry-row"><label><span class="inline-field-label">Prior flop action</span><select id="turn-entry-mode"><option value="ip-aggressor" selected>IP bet; OOP called (donk possible)</option><option value="normal">Checked through / OOP bet (normal)</option></select></label></div>\r
                </div>\r
                <div class="betting-street"><h3>River</h3>\r
                  <div class="field-row"><label><span class="inline-field-label">OOP raise <span class="field-unit">% pot after call</span></span><input id="raise-sizes0" type="text" value="75" placeholder="None" spellcheck="false"></label><label><span class="inline-field-label">IP raise <span class="field-unit">% pot after call</span></span><input id="raise-sizes1" type="text" value="75" placeholder="None" spellcheck="false"></label></div>\r
                  <div class="field-row"><label><span class="inline-field-label">OOP donk bet <span class="field-unit">% pot</span></span><input id="river-donk-sizes0" type="text" value="" placeholder="None" spellcheck="false"></label></div>\r
                  <div class="field-row" id="river-entry-row"><label><span class="inline-field-label">Prior turn action</span><select id="river-entry-mode"><option value="ip-aggressor">IP bet; OOP called (donk possible)</option><option value="normal" selected>Checked through / OOP bet (normal)</option></select></label></div>\r
                </div>\r
              </div>\r
            </details>\r
            <details class="advanced section-disclosure" id="frequency-increments-toggle">\r
              <summary><span>Frequency increments</span><span class="setting-summary" id="frequency-increments-summary">Unrestricted</span></summary>\r
              <div class="disclosure-body">\r
                <fieldset id="frequency-increments-fields" aria-describedby="frequency-increments-note">\r
                  <legend class="sr-only">Frequency increments by street and player</legend>\r
                  <span>Street</span><span>OOP %</span><span>IP %</span>\r
                  <span>Flop</span><input id="frequency-flop-0" type="number" min="0" max="100" step="0.01" value="0" aria-label="Flop OOP frequency increment"><input id="frequency-flop-1" type="number" min="0" max="100" step="0.01" value="0" aria-label="Flop IP frequency increment">\r
                  <span>Turn</span><input id="frequency-turn-0" type="number" min="0" max="100" step="0.01" value="0" aria-label="Turn OOP frequency increment"><input id="frequency-turn-1" type="number" min="0" max="100" step="0.01" value="0" aria-label="Turn IP frequency increment">\r
                  <span>River</span><input id="frequency-river-0" type="number" min="0" max="100" step="0.01" value="0" aria-label="River OOP frequency increment"><input id="frequency-river-1" type="number" min="0" max="100" step="0.01" value="0" aria-label="River IP frequency increment">\r
                </fieldset>\r
                <p class="subtle-note" id="frequency-increments-note">Nash / GTO only. Enter a step that divides 100, or 0 for unrestricted. A 25% step limits each exact hand to 0%, 25%, 50%, 75%, or 100% per action.</p>\r
              </div>\r
            </details>\r
            <details class="advanced section-disclosure" id="advanced-toggle">\r
              <summary><span>Advanced</span><span class="setting-summary" id="advanced-summary"></span></summary>\r
              <div class="disclosure-body">\r
                <div class="solver-fields solver-method-fields">\r
                  <label>Solution method<select id="solver-method"><option value="gto" selected>Nash / GTO</option><option value="qre">Near-GTO QRE</option></select></label>\r
                  <label id="gto-algorithm-field">GTO algorithm<select id="gto-algorithm">\r
                    <optgroup label="Recommended / benchmark candidates">\r
                      <option value="dcfr" selected>DCFR · established</option>\r
                      <option value="dcfr-scheduled">Scheduled DCFR · experimental</option>\r
                      <option value="dcfr-scheduled-cubic">Scheduled DCFR + Cubic · experimental</option>\r
                      <option value="dcfr-cubic">DCFR cubic averaging · experimental</option>\r
                    </optgroup>\r
                    <optgroup label="Legacy algorithms">\r
                      <option value="cfrplus">CFR+ · verified baseline</option>\r
                    </optgroup>\r
                    <optgroup label="Additional experimental methods" id="gto-experimental-options" hidden>\r
                      <option value="dcfr-adaptive">Adaptive DCFR</option>\r
                      <option value="dcfr-predictive">Predictive DCFR</option>\r
                      <option value="optimistic">Optimistic CFR+</option>\r
                      <option value="lcfr">Linear CFR</option>\r
                      <option value="dcfr-2-0.5-2">DCFR α=2 β=0.5 γ=2 (corrected)</option>\r
                    </optgroup>\r
                  </select></label>\r
                  <label id="qre-temp-field" hidden>QRE temperature <span class="field-unit">% of pot</span><input id="qre-temperature" type="number" min="0.005" max="50" step="0.005" value="0.05"></label>\r
                </div>\r
                <div id="hybrid-parameters" class="algorithm-controls" hidden>\r
                  <div class="solver-fields">\r
                    <label>Alpha start<input id="scheduled-alpha-start" type="number" min="0.5" max="2" step="0.1" value="1"></label>\r
                    <label>Alpha gain<input id="scheduled-alpha-gain" type="number" min="0" max="1" step="0.1" value="0.5"></label>\r
                    <label>Ramp length<input id="scheduled-ramp-length" type="number" min="2" max="256" step="1" value="16"></label>\r
                    <label>Averaging power<input id="scheduled-averaging-power" type="number" min="1" max="4" step="0.5" value="3"></label>\r
                  </div>\r
                  <p class="subtle-note">Experimental hybrid schedule: α(t) = start + gain × t/(t+ramp). Discount positive regrets using t^α/(t^α+1); average strategies with t^power. Defaults reproduce the researched hybrid.</p>\r
                </div>\r
                <div id="gto-experiment-controls" class="algorithm-controls"><label class="algorithm-toggle"><input type="checkbox" id="show-experimental-algorithms"><span>Show additional experimental GTO algorithms</span></label><a class="algorithm-benchmark-link" href="algorithm-leaderboard.html" target="_blank" rel="noopener noreferrer">Historical v16.2 leaderboard</a></div>\r
                <p class="subtle-note" id="gto-algorithm-note">DCFR is the default. Each GTO algorithm uses the same best-response exploitability check.</p>\r
                <p class="subtle-note" id="qre-mode-note" hidden>QRE favors mixed play. Both Nash exploitability and the regularized gap must reach the target.</p>\r
                <label class="algorithm-toggle"><input type="checkbox" id="adaptive-convergence"><span>Adaptive exact convergence-check cadence (optional)</span></label>\r
\r
                <div class="solver-fields"><label>Iterations<input id="iterations" type="number" min="1" max="10000000" step="100" value="1000"></label><label><span id="tolerance-title">Target exploitability</span> <span class="field-unit" id="tolerance-unit">% of pot</span><input id="tolerance" type="number" min="0" step="any" value="0.35" title="Percent of the pot at the start of this solve"></label><label>Memory <span class="field-unit">MiB</span><input id="memory-limit" type="number" min="2" max="8192" step="1" value="128" title="Peak solver preparation budget, subject to this browser’s memory limits"></label></div>\r
                <div class="field-row"><label><span class="inline-field-label">Max tree records </span><input id="max-nodes" type="number" min="20" max="1000000" step="1" value="1000000"></label></div>\r
                <details class="advanced" id="optimization-settings"><summary>Runouts &amp; optimizations</summary>\r
                  <div class="field-row"><label>Numerical storage<select id="storage-layout"><option value="auto">Auto</option><option value="dense">Dense</option><option value="compact">Compact</option></select></label></div>\r
                  <label>Storage precision<select id="storage-precision">\r
                    <option value="float64">Float64 reference</option>\r
                    <option value="f32-regrets">Float32 regrets</option>\r
                    <option value="f32-regrets-averages">Float32 regrets + averages</option>\r
                    <option value="f32-all">Float32 regrets + averages + strategy</option>\r
                    <option value="f32-scaled-averages">Float32 regrets + scaled averages</option>\r
                  </select></label>\r
                  <p class="subtle-note">All modes keep payoff and best-response calculations in Float64.</p>\r
                  <label id="flop-chance-mode-field" hidden>Flop chance training<select id="flop-chance-mode">\r
                    <option value="fixed">Fixed runout tree</option><option value="dynamic">Dynamic sampling (experimental)</option>\r
                  </select></label>\r
                  <div id="flop-dynamic-settings" hidden>\r
                    <label>Sampling method<select id="flop-sampling-method"><option value="stratified">Stratified</option><option value="uniform">Uniform without replacement</option></select></label>\r
                    <p class="subtle-note">Uses the full flop tree and exact best-response checks. Choose standard DCFR with action culling off. Budgets are per chance decision and count suit representatives when available.</p>\r
                  </div>\r
                  <div class="field-row" id="flop-runout-row" hidden><label><span class="inline-field-label"><span id="flop-turn-label">Turn cards sampled</span> <span class="field-unit">of 49</span></span><input id="flop-turn-samples" type="number" min="1" max="49" step="1" value="8"></label><label><span class="inline-field-label"><span id="flop-river-label">River cards sampled</span> <span class="field-unit">of 48 per turn</span></span><input id="flop-river-samples" type="number" min="1" max="48" step="1" value="6"></label></div>\r
                  <div class="field-row" id="flop-seed-row" hidden><label>Sampling seed <span class="field-unit">0–2147483647</span><input id="flop-sampling-seed" type="number" min="0" max="2147483647" step="1" value="0"></label><button type="button" id="sample-study-start" class="secondary small">Compare 3 seeds</button></div><div class="study-results" id="sample-study-results" hidden aria-live="polite"></div>\r
                  <label class="toggle-row"><input id="suit-isomorphism" type="checkbox" checked> Exact flop and turn suit isomorphism</label>\r
                  <label class="toggle-row"><input id="river-hand-symmetry" type="checkbox"> Exact river private-hand suit symmetry</label>\r
                  <p class="subtle-note">Exact suit mappings respect both weighted ranges, node locks, and the selected runouts.</p>\r
                  <div class="advanced" id="frequency-prune-controls">\r
                    <label class="toggle-row"><input id="action-frequency-pruning" type="checkbox"> Cull low-frequency bet/raise sizes across the full range <strong>(approximate GTO; opt-in)</strong></label>\r
                    <div class="field-row"><label>Frequency cutoff <span class="field-unit">% (0.5–5)</span><input id="action-prune-threshold" type="number" min="0.5" max="5" step="0.5" value="1"></label><label>Warm-up <span class="field-unit">% of planned iterations</span><input id="action-prune-warmup" type="number" min="10" max="50" step="5" value="20"></label></div>\r
                    <div class="field-row"><label>Full reevaluation every <span class="field-unit">iterations</span><select id="action-prune-recheck"><option value="50">50</option><option value="100" selected>100</option><option value="250">250</option></select></label></div>\r
                    <p class="subtle-note">Culling can change the strategy. The reported exploitability still checks all legal sizes.</p>\r
                  </div>\r
                  <label class="toggle-row"><input id="zero-reach-pruning" type="checkbox"> Skip provably zero-reach subtrees (experimental native optimization)</label>\r
                  <label class="toggle-row"><input id="regret-pruning" type="checkbox"> One-step bounded negative-regret pruning (experimental; native DCFR, river/turn only)</label>\r
                  <label class="toggle-row"><input id="enable-profile" type="checkbox"> Record per-phase solving times</label>\r
                </details>\r
                <div class="control-actions"><button type="button" class="secondary" id="benchmark-all">Benchmark algorithms</button><button type="button" class="secondary" id="reset">Reset results</button></div>\r
                <details class="solve-console benchmark-console" id="benchmark-console" aria-label="Algorithm benchmark results" hidden>\r
                  <summary>Algorithm benchmark <span class="solve-console-hint" id="benchmark-status">Sequential algorithm timing comparison</span></summary>\r
                  <div class="solve-console-body">\r
                    <p class="subtle-note" id="benchmark-context">Each algorithm uses the same board, ranges, betting tree, iteration limit, and Nash exploitability target. QRE optimizes a different objective and is shown separately.</p>\r
                    <canvas id="benchmark-convergence-chart" width="720" height="220" style="max-width:100%;height:auto" aria-label="Algorithm convergence curves; iterations versus exploitability"></canvas>\r
                    <div class="benchmark-tools"><label class="secondary small file-button">Compare saved benchmark<input id="benchmark-compare-file" type="file" accept=".json,application/json"></label></div>\r
                    <div id="benchmark-compare-summary" class="study-results" hidden></div>\r
                    <div class="benchmark-table-wrap"><table class="benchmark-table" id="benchmark-table" aria-label="Algorithm runtime comparison">\r
                      <thead><tr><th>Algorithm</th><th>Result</th><th>Iterations</th><th>Wall time</th><th>Iter/s</th><th>Nash exploit. % pot</th><th>QRE gap</th></tr></thead>\r
                      <tbody id="benchmark-rows"></tbody>\r
                    </table></div>\r
                    <div class="solve-console-toolbar"><span id="benchmark-progress" role="status" aria-live="polite">No runs yet.</span><div class="benchmark-tools"><button id="benchmark-copy" class="secondary small" type="button" disabled>Copy benchmark</button><button id="benchmark-csv" class="secondary small" type="button" disabled>Export CSV</button><button id="benchmark-json" class="secondary small" type="button" disabled>Save benchmark JSON</button></div></div>\r
                    <details class="benchmark-details"><summary>Full individual solver logs</summary><pre id="benchmark-output" role="log" aria-label="Sequential algorithm benchmark logs"></pre></details>\r
                  </div>\r
                </details>\r
                <section id="pre-solve-quality" class="study-results" aria-label="Game estimate" aria-live="polite"></section>\r
              </div>\r
            </details>\r
            <details class="advanced section-disclosure" id="heuristic-tester" hidden>\r
              <summary>Heuristic Tester</summary>\r
              <div class="disclosure-body heuristic-controls">\r
                <label>Study<select id="heuristic-mode"><option value="single">Single flop</option><option value="multi">Multiple flops</option></select></label>\r
                <label>Hero decision<select id="heuristic-decision"></select></label>\r
                <p id="heuristic-action-labels" class="subtle-note"></p>\r
                <div class="field-row">\r
                  <label>Evaluation game<select id="heuristic-scope"><option value="full">Full game (49 × 48)</option><option value="fixed">Setup’s fixed runouts</option></select></label>\r
                  <label>Target loss interval <span class="field-unit">% of pot</span><input id="heuristic-target" type="number" min="0" step="any" value="0.1"></label>\r
                </div>\r
                <label>Heuristic candidates (JSON)<textarea id="heuristic-input" rows="7" spellcheck="false"></textarea></label>\r
                <div class="heuristic-buttons">\r
                  <button type="button" class="secondary small" id="heuristic-example">Load example</button>\r
                  <label class="secondary small file-button">Import JSON<input id="heuristic-import" type="file" accept=".json,application/json"></label>\r
                  <button type="button" class="secondary small" id="heuristic-preview">Preview combos</button>\r
                </div>\r
                <p class="subtle-note">Rules use the first match, then the default. The tester uses Float64 DCFR and the iteration limit in Advanced. Only the selected Hero decision is locked.</p>\r
                <section id="heuristic-multi-settings" class="heuristic-multi-section" aria-label="Flop collection" hidden>\r
                  <div class="field-row">\r
                    <label>Flop collection<select id="heuristic-collection"><option value="selected">Selected flops</option><option value="all">All valid flop classes</option></select></label>\r
                    <label>Blocked exact combos<select id="heuristic-exact-policy"><option value="strict">Report the board as failed</option><option value="skip-blocked">Skip with a warning</option></select></label>\r
                  </div>\r
                  <div id="heuristic-listed-boards">\r
                    <label>Flops, one per line<textarea id="heuristic-board-list" rows="4" spellcheck="false" placeholder="As 8h 3d"></textarea></label>\r
                    <div class="heuristic-buttons">\r
                      <button type="button" class="secondary small" id="heuristic-default-boards">Load representative flops</button>\r
                      <label class="secondary small file-button">Import flops<input id="heuristic-board-import" type="file" accept=".json,application/json"></label>\r
                    </div>\r
                  </div>\r
                  <label class="toggle-row"><input id="heuristic-collapse" type="checkbox" checked> Combine verified suit-equivalent flops</label>\r
                  <label>Loss thresholds <span class="field-unit">% of pot, comma separated</span><input id="heuristic-thresholds" type="text" value="0.1, 0.5, 1"></label>\r
                  <div class="heuristic-buttons">\r
                    <label class="secondary small file-button">Import original ranges<input id="heuristic-range-import" type="file" accept=".json,application/json"></label>\r
                    <button type="button" class="secondary small" id="heuristic-clear-ranges" hidden>Use Setup ranges</button>\r
                  </div>\r
                  <p id="heuristic-range-note" class="subtle-note">Using the range weights from Setup.</p>\r
                  <p class="subtle-note">Supply preflop weights before removing any flop blockers. Preview the solve count before running all valid classes.</p>\r
                  <div class="heuristic-buttons">\r
                    <button type="button" class="secondary small" id="heuristic-plan-button">Preview collection</button>\r
                    <label class="secondary small file-button">Resume JSON<input id="heuristic-resume" type="file" accept=".json,application/json"></label>\r
                    <button type="button" class="secondary small" id="heuristic-clear-resume" hidden>Clear saved run</button>\r
                  </div>\r
                  <p id="heuristic-plan" class="subtle-note"></p>\r
                  <p id="heuristic-resume-note" class="subtle-note" hidden></p>\r
                </section>\r
                <details id="heuristic-combos" hidden>\r
                  <summary>Compiled combo strategies</summary>\r
                  <label>Candidate<select id="heuristic-preview-candidate"></select></label>\r
                  <p class="subtle-note" id="heuristic-coverage"></p>\r
                  <div id="heuristic-preview-table" class="heuristic-scroll"></div>\r
                </details>\r
                <div class="heuristic-buttons">\r
                  <button type="button" id="heuristic-run">Run comparison</button>\r
                  <button type="button" class="secondary" id="heuristic-cancel" hidden>Cancel</button>\r
                  <button type="button" class="secondary" id="heuristic-export" disabled>Export JSON</button>\r
                  <button type="button" class="secondary" id="heuristic-export-csv" hidden disabled>Export CSV</button>\r
                </div>\r
                <p id="heuristic-status" class="subtle-note" role="status"></p>\r
                <p id="heuristic-multi-progress" class="subtle-note" hidden></p>\r
                <section id="heuristic-results" aria-label="Heuristic Tester results" hidden>\r
                  <p id="heuristic-baseline" class="subtle-note"></p>\r
                  <p id="heuristic-summary" class="subtle-note"></p>\r
                  <table class="heuristic-table" aria-label="Candidate EV loss">\r
                    <thead><tr><th scope="col">Candidate</th><th scope="col">Loss (chips)</th><th scope="col">Loss (% pot)</th></tr></thead>\r
                    <tbody id="heuristic-result-rows"></tbody>\r
                  </table>\r
                </section>\r
                <section id="heuristic-multi-results" class="heuristic-multi-section" aria-label="Multi-flop results" hidden>\r
                  <p id="heuristic-multi-summary" class="subtle-note"></p>\r
                  <p id="heuristic-ranking-note" class="subtle-note" hidden>Aggregates use completed boards. Rankings use interval midpoints. Overlapping intervals are inconclusive.</p>\r
                  <table class="heuristic-table" id="heuristic-aggregate-table" aria-label="Aggregate candidate results" hidden>\r
                    <thead><tr><th scope="col">Candidate</th><th scope="col">Weighted loss</th><th scope="col">Below thresholds</th></tr></thead>\r
                    <tbody id="heuristic-aggregate-rows"></tbody>\r
                  </table>\r
                  <div id="heuristic-per-flop" hidden>\r
                    <div class="field-row">\r
                      <label>Candidate<select id="heuristic-board-candidate"></select></label>\r
                      <label>Sort flops<select id="heuristic-board-sort"><option value="worst">Highest loss</option><option value="best">Lowest loss</option><option value="mass">Highest probability</option><option value="board">Flop cards</option></select></label>\r
                    </div>\r
                    <table class="heuristic-table" aria-label="Per-flop results">\r
                      <thead><tr><th scope="col">Flop</th><th scope="col">Probability</th><th scope="col">Loss (% pot)</th></tr></thead>\r
                      <tbody id="heuristic-board-rows"></tbody>\r
                    </table>\r
                    <div class="heuristic-buttons" id="heuristic-board-pagination" hidden>\r
                      <button type="button" class="secondary small" id="heuristic-prev-page">Previous</button>\r
                      <span id="heuristic-board-page"></span>\r
                      <button type="button" class="secondary small" id="heuristic-next-page">Next</button>\r
                    </div>\r
                  </div>\r
                  <details id="heuristic-issues" hidden>\r
                    <summary id="heuristic-issue-count"></summary>\r
                    <ul id="heuristic-issue-list" class="heuristic-scroll"></ul>\r
                  </details>\r
                </section>\r
              </div>\r
            </details>\r
          </div>\r
        </section>\r
        <section class="solver-tree" id="tree" role="tabpanel" aria-labelledby="tab-tree" tabindex="0" hidden>\r
          <div class="decision-header">\r
            <div class="decision-board" id="strategy-board" aria-label="Current board"></div>\r
            <div class="decision-info"><strong id="node-actor">OOP to act</strong><div class="node-subtitle" id="node-subtitle"></div></div>\r
            <div class="strategy-ev"><span>Range EV</span><strong id="node-ev">—</strong></div>\r
          </div>\r
          <div class="tree-breadcrumb" id="tree-breadcrumb" aria-label="Betting path"></div>\r
          <div id="tree-actions" class="tree-actions" aria-label="Actions"></div>\r
          <button id="continue-street" type="button" class="primary" hidden>Solve from this street</button>\r
          <section class="combined-strategy" id="strategy" aria-label="Hand strategy">\r
            <div class="strategy-layout decision-strategy">\r
              <div class="matrix-strategy" id="strategy-matrix" aria-label="Solved 13 by 13 strategy"></div>\r
              <aside class="strategy-sidebar combo-inspector" id="combo-inspector" aria-label="Exact combos" hidden>\r
                <div class="subsection-head"><strong id="combo-cat"></strong><span id="combo-count" class="muted"></span><button id="close-combos" class="secondary small" type="button">Close</button></div>\r
                <div id="combo-details" class="combo-details"></div>\r
              </aside>\r
            </div>\r
            <details id="strategy-options" class="advanced section-disclosure" hidden>\r
              <summary>Filters &amp; hand classes<span class="setting-summary" id="strategy-filter-summary"></span></summary>\r
              <div class="disclosure-body">\r
                <div class="strategy-view-controls" id="strategy-view-controls" hidden><label for="frequency-view">View</label><select id="frequency-view"><option value="remaining" selected>Remaining combos</option><option value="full">Full frequency</option></select><span id="frequency-note" class="muted"></span></div><div class="strategy-filters" id="strategy-filters" role="group" aria-label="Strategy filters" hidden>\r
                <span class="filter-label">Suits</span><div class="suit-filter-buttons" role="group" aria-label="Hole card suits"><button type="button" data-suit="all" aria-pressed="true">All</button><button type="button" class="s-s" data-suit="s" aria-label="Spades" title="Spades" aria-pressed="false">Spades</button><button type="button" class="s-h" data-suit="h" aria-label="Hearts" title="Hearts" aria-pressed="false">Hearts</button><button type="button" class="s-d" data-suit="d" aria-label="Diamonds" title="Diamonds" aria-pressed="false">Diamonds</button><button type="button" class="s-c" data-suit="c" aria-label="Clubs" title="Clubs" aria-pressed="false">Clubs</button></div><label class="suit-both"><input type="checkbox" id="suit-both"> Both cards</label><button type="button" class="filter-clear" id="clear-filters" hidden>Clear filters</button></div>\r
                <aside class="strategy-sidebar hand-class-sidebar" id="hand-classes" aria-label="Hand classes" hidden></aside>\r
              </div>\r
            </details>\r
          </section>\r
          <details class="advanced section-disclosure" id="node-lock-editor">\r
            <summary><span>Lock strategy</span><span class="setting-summary" id="decision-lock-state"></span></summary>\r
            <div class="disclosure-body">\r
            <h3 id="node-lock-title">Lock decision</h3>\r
            <p class="subtle-note" id="node-lock-help">Set the whole-range action frequencies for this node.</p>\r
            <div class="node-lock-inputs" id="node-lock-inputs"></div>\r
            <div class="control-actions"><button type="button" id="study-capture" class="secondary">Capture comparison baseline</button><button type="button" id="study-save-baseline" class="secondary small">Export baseline</button><label class="secondary small file-button">Load baseline<input type="file" id="study-load-baseline" accept=".json,application/json"></label><button type="button" id="study-lock-solved" class="secondary">Lock current solved strategy</button><button type="button" id="node-lock-apply" class="primary">Lock whole node</button><button type="button" id="node-lock-remove" class="secondary" hidden>Unlock this node</button></div>\r
            <details class="advanced node-combo-lock-editor" id="node-combo-lock-editor" hidden>\r
              <summary>Lock exact combos</summary>\r
              <p class="subtle-note" id="node-lock-combo-summary">Choose a hand class, then lock individual suit combinations.</p>\r
              <div class="node-lock-category-grid" id="node-lock-category-grid" aria-label="Hand classes for node combo locking"></div>\r
              <div class="subsection-head"><strong id="node-lock-combo-title">Hand combinations</strong></div>\r
              <div class="node-lock-combo-list" id="node-lock-combo-list"></div><div class="control-actions"><button type="button" class="secondary small" id="node-lock-select-all">Select all visible</button><button type="button" class="secondary small" id="node-lock-fill-selected">Copy first selected mix to selected</button><button type="button" class="secondary small" id="node-lock-apply-selected">Lock selected combos</button><button type="button" class="secondary small" id="node-lock-unlock-selected">Unlock selected combos</button></div>\r
              <div class="control-actions"><button type="button" class="secondary small" id="node-lock-class-preset">Copy whole-node mix into class fields</button><button type="button" class="secondary small" id="node-lock-class-apply">Lock all in this class</button><button type="button" class="secondary small" id="node-lock-class-clear">Unlock this class</button></div>\r
              <p class="subtle-note">Individual combo locks hold their percentages for that exact hand only. Unlocked combos at the same node continue solving normally. Locking the whole node replaces individual locks.</p>\r
            </details>\r
            <section id="study-comparison" class="study-results" hidden aria-live="polite"></section>\r
            </div>\r
          </details>\r
          <div class="lock-management" id="lock-management" hidden>\r
            <span id="node-lock-count"></span><button id="clear-all-node-locks" type="button" class="secondary small">Clear all locks</button>\r
          </div>\r
          <details class="advanced diagnostics section-disclosure" id="diagnostics-toggle"><summary><span>Diagnostics</span></summary><div class="disclosure-body">\r
            <div class="diagnostic-metrics"><span>Speed: <strong id="stat-speed">—</strong> iter/s</span><span>Memory: <strong id="stat-memory">—</strong></span><span>Backend: <strong id="stat-backend">—</strong></span></div>\r
            <p id="chance-profile" class="subtle-note" aria-live="polite" hidden></p>\r
            <p id="phase-profile" class="subtle-note" hidden></p><canvas id="chart" height="160" aria-label="Exploitability versus iterations"></canvas>\r
            <div class="chart-foot"><span id="stat-qre-gap" hidden>Regularized QRE gap: —</span><span id="stat-tpwl">Tree PWL: —</span><span id="stat-nash">NashConv: —</span><span id="stat-ev">OOP EV: —</span><span id="stat-zero">Pot accounting error: —</span></div>\r
            <details class="solve-console" id="solve-console" aria-label="Completed solve console" hidden>\r
              <summary>Completed solve console <span class="solve-console-hint">Algorithm · time · iterations · results</span></summary>\r
              <div class="solve-console-body">\r
                <div class="solve-console-toolbar"><span>Run report (also printed to browser developer console)</span><button id="solve-console-copy" class="secondary small" type="button" disabled>Copy log</button></div>\r
                <pre id="solve-console-output" role="log" aria-label="Completed solver settings and statistics"></pre>\r
              </div>\r
            </details>\r
          </div></details>\r
        </section>\r
        <section id="library-view" hidden aria-labelledby="library-title">\r
          <div class="section-head library-heading">\r
            <h2 id="library-title">Flop library</h2><button class="secondary small" type="button" id="lib-back">Back to Setup</button>\r
          </div>\r
          <div class="library-layout">\r
          <section class="panel library-controls">\r
            <div class="section-head"><h3>Choose a line</h3><span id="lib-count" class="small-chip"></span><button type="button" class="secondary small" id="lib-retry" hidden>Retry</button></div>\r
            <label class="mode-selector">Configuration<select id="lib-config"></select></label>\r
            <label class="mode-selector">Flop<select id="lib-flop"></select></label>\r
            <div id="lib-board" class="board-cards"></div>\r
            <label class="mode-selector">Continue from flop line<select id="lib-line"></select></label>\r
            <p id="lib-line-note" class="subtle-note"></p>\r
            <div class="field-row"><label>Original flop pot <input id="lib-pot" type="number" min="1" step="1" placeholder="Enter chips"></label><label>Flop effective stack<input id="lib-stack" type="number" min="1" step="1" placeholder="Enter chips"></label></div>\r
            <label class="mode-selector" id="lib-bet-field">Flop bet amount <span class="field-unit">chips · editable</span><input id="lib-bet" type="number" min="1" step="1" placeholder="Calculated from pot"></label>\r
            <label class="mode-selector">Turn card<select id="lib-turn"></select></label>\r
            <div id="lib-preview" class="library-preview"></div>\r
            <button id="lib-continue" class="primary" type="button" disabled>Continue to turn solver</button>\r
            <p class="subtle-note">Uses the saved flop strategy, then solves a fresh turn/river game. Pot and stack load from the TSV when available; they can be edited in whole chips. Bet amount is rounded to whole chips and can be corrected to match the source.</p>\r
            <details class="advanced"><summary>Import another FlopViewer TSV</summary><input id="lib-file" type="file" accept=".tsv,.txt,text/tab-separated-values"><p class="subtle-note">Uses the original FlopViewer combo order. Optional OriginalFlopPot and FlopEffectiveStack columns load per spot. Only recognized, complete action paths can be continued.</p></details>\r
          </section>\r
          <section class="panel library-strategy">\r
            <div class="section-head"><h2>Saved flop strategy</h2><span class="small-chip" id="lib-node-actor"></span></div>\r
            <label class="mode-selector">Decision<select id="lib-node"></select></label>\r
            <div id="lib-legend" class="legend"></div>\r
            <div class="strategy-view-controls"><label for="lib-frequency-view">View</label><select id="lib-frequency-view"><option value="remaining">Remaining combos</option><option value="full">Full frequency</option></select><span id="lib-frequency-note" class="muted"></span></div><div class="strategy-filters" id="lib-strategy-filters" role="group" aria-label="Strategy filters">\r
              <span class="filter-label">Suits</span><div class="suit-filter-buttons" role="group" aria-label="Hole card suits"><button type="button" data-suit="all" aria-pressed="true">All</button><button type="button" class="s-s" data-suit="s" aria-label="Spades" title="Spades" aria-pressed="false">Spades</button><button type="button" class="s-h" data-suit="h" aria-label="Hearts" title="Hearts" aria-pressed="false">Hearts</button><button type="button" class="s-d" data-suit="d" aria-label="Diamonds" title="Diamonds" aria-pressed="false">Diamonds</button><button type="button" class="s-c" data-suit="c" aria-label="Clubs" title="Clubs" aria-pressed="false">Clubs</button></div><label class="suit-both"><input type="checkbox" id="lib-suit-both"> Both cards</label><button type="button" class="filter-clear" id="lib-clear-filters" hidden>Clear filters</button></div>\r
            <div class="strategy-layout strategy-with-classes"><div id="lib-matrix" class="matrix-strategy" aria-label="Imported flop strategy"></div><aside class="strategy-sidebar hand-class-sidebar" id="lib-hand-classes" aria-label="Hand classes"></aside><div class="strategy-sidebar combo-inspector"><div class="subsection-head"><strong id="lib-combo-cat">AKs</strong></div><div id="lib-combos" class="combo-details"></div></div></div>\r
            <p class="subtle-note">Action frequencies and source EVs are imported as exported. Source EV units/baseline are not specified; solver EVs use fold = 0. Raise sizes not included in the TSV are shown without invented amounts.</p>\r
          </section>\r
          </div>\r
        </section>\r
      </div>\r
    </main>\r
    <footer class="run-bar" id="solver-run-bar">\r
      <div class="run-content">\r
        <div class="run-action"><button type="button" class="primary" id="solve">Solve</button><button type="button" class="secondary" id="stop" disabled hidden>Stop</button></div>\r
        <div class="run-readout">\r
          <div class="run-state"><strong class="status-tag" id="solver-status" aria-live="polite">READY</strong><span id="run-scope">Turn + river</span><span id="progress-percent" hidden>0%</span></div>\r
          <div class="run-stats"><span><strong id="stat-iterations">0</strong> iter</span><span><span id="stat-main-label" title="Nash exploitability in chips per player">Exploitability</span> <strong id="stat-exploit">—</strong></span><span class="run-time" id="stat-time">—</span></div>\r
          <span class="sr-only" id="progress-text">Ready to solve</span>\r
        </div>\r
      </div>\r
      <div class="progress-track" aria-hidden="true"><div id="progress-bar"></div></div>\r
    </footer>\r
  </div>\r
  <script src="pokertools-host.js?v=solver-layout"><\/script>\r
  <script src="flop-combo-order.js"><\/script>\r
  <script src="core.js?v=gto-flop-v2"><\/script><script src="checkpoint-format.js?v=public-chance"><\/script><script src="wasm-kernel-data.js"><\/script><script src="source-kernel-data.js?v=public-chance"><\/script><script src="compiled-traversal.js?v=solver-capacity"><\/script><script src="flop-library.js"><\/script><script src="strategy-view.js"><\/script><script src="heuristic-tester.js?v=2"><\/script><script src="heuristic-multi.js?v=1"><\/script><script src="heuristic-multi-panel.js?v=1"><\/script><script src="heuristic-panel.js?v=2"><\/script><script src="ui.js?v=gto-flop-v2"><\/script>\r
</body>\r
</html>\r
`,h=t(),g=new URL(`/PokerTools/turn-river-lab/`,window.location.origin).href,_=m.replaceAll(`LAB_ASSET_BASE`,g),v=`poker-tools-turn-river-lab`;function y(e){return typeof e==`string`&&e.length>0&&e.length<=80}function b(e){if(!e||typeof e!=`object`)return!1;let t=e;return y(t.id)&&typeof t.label==`string`&&t.label.length<=256&&!!t.data&&typeof t.data==`object`}function x({userId:e,flopLaunch:t}){let m=(0,p.useRef)(null),g=(0,p.useRef)(t),x=(0,p.useRef)(0);function S(){g.current&&m.current?.contentWindow?.postMessage({scope:v,type:`gto-flop-launch`,launch:g.current,sequence:x.current},`*`)}return(0,p.useLayoutEffect)(()=>{g.current=t,x.current++,S()},[t]),(0,p.useLayoutEffect)(()=>{let t=new AbortController,p=n(e);async function h(n,m){switch(n){case`flop-library`:return r(`turn-river-lab/flop-library.tsv`,t.signal).catch(()=>{throw Error(`Couldn’t load the flop library.`)});case`list-solutions`:return p.list();case`load-solution`:if(y(m))return p.load(m);break;case`save-solution`:if(b(m))return p.save(m);break;case`delete-solution`:if(y(m))return p.remove(m);break;case`save-gto-flop`:{let n=g.current,r=m;if(!n||r?.sequence!==x.current||!r.capture||!r.config||!r.diagnostics||o(n.board)!==o(r.capture.board))throw Error(`Load this matchup and board from the GTO Library again.`);let p=await a(n.match,r.capture,r.config,r.diagnostics,`TurnRiverLab PTF1`),[h,_]=await Promise.all([c(p),i(p)]),v=await s(h);if(t.signal.aborted||r.sequence!==x.current)throw Error(`The linked flop changed before the file was ready.`);let y=new Blob([h],{type:`application/gzip`});f(y,o(n.board));try{if(!await u(e).save(d(_,y,v,`local`,l(_.header))))throw Error(`Cache limit exceeded.`);return window.dispatchEvent(new Event(`gto-flop-files`)),`Flop saved in this browser and downloaded. Open GTO Library to browse it.`}catch{return`Flop downloaded. Increase the GTO Library cache limit to import it in this browser.`}}}throw Error(`Invalid solver request.`)}function _(e){let t=m.current,n=e.data;if(!t||e.source!==t.contentWindow||e.origin!==`null`||n?.scope!==v)return;let r=e.ports[0];r&&h(n.action,n.value).then(e=>r.postMessage({ok:!0,value:e})).catch(e=>r.postMessage({ok:!1,error:e instanceof Error?e.message:`Solver request failed.`})).finally(()=>r.close())}return window.addEventListener(`message`,_),()=>{t.abort(),window.removeEventListener(`message`,_)}},[e]),(0,h.jsx)(`iframe`,{ref:m,className:`turn-river-lab-frame`,title:`TurnRiverLab solver`,srcDoc:_,referrerPolicy:`no-referrer`,onLoad:S,sandbox:`allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox`,allow:`clipboard-write *`})}export{x as default};