import { darkTokens, lightTokens } from '@finapp/ui/tokens';

const LIGHT = `
  color-scheme: light;
  --bg: ${lightTokens.background}; --panel: #f5f5f5; --panel2: #ebebeb;
  --text: ${lightTokens.foreground}; --muted: #595959;
  --line: ${lightTokens.border}; --line-control: ${lightTokens.borderControl};
  --grid: ${lightTokens.borderSubtle}; --track: #00000014;
  --income: ${lightTokens.income}; --expense: ${lightTokens.expense}; --warn: ${lightTokens.warning};`;

const DARK = `
  color-scheme: dark;
  --bg: ${darkTokens.background}; --panel: #101010; --panel2: #1c1c1c;
  --text: ${darkTokens.foreground}; --muted: #a3a3a3;
  --line: ${darkTokens.border}; --line-control: ${darkTokens.borderControl};
  --grid: ${darkTokens.borderSubtle}; --track: #ffffff14;
  --income: ${darkTokens.income}; --expense: ${darkTokens.expense}; --warn: ${darkTokens.warning};`;

// Interleave light and dark neutral marks so adjacent series do not step through similar shades.
const seriesVars = [84, 44, 68, 32, 76, 50, 60, 38]
  .map((alpha, index) => `--s${index + 1}: color-mix(in srgb, var(--text) ${alpha}%, transparent);`)
  .join(' ');

/** Theme tokens: light by default, dark from the host theme or `prefers-color-scheme`. */
export const widgetCss = `
:root {${LIGHT}
  --surface: var(--bg);
  --accent: var(--text); --accent-ink: var(--bg); --accent-soft: var(--track);
  --accent-label: color-mix(in srgb, var(--accent) 38%, var(--text));
  --other: color-mix(in srgb, var(--text) 24%, transparent); ${seriesVars}
  --radius: 14px;
  --font: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) {${DARK}} }
:root[data-theme='dark'] {${DARK}}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: var(--font); font-size: 14px; line-height: 1.45; -webkit-font-smoothing: antialiased; }
button, input, select { font: inherit; color: inherit; }
#app { padding: clamp(10px, 3vw, 20px); overflow-wrap: anywhere; }
.widget-preview { border: 0; margin: 0; min-width: 0; padding: 0; }
.w { display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(14px, 3vw, 22px); }
.eyebrow { font-size: 11px; font-weight: 600; letter-spacing: 0.07em; text-transform: uppercase; color: var(--muted); margin: 0; }
h2, h3 { margin: 0; font-weight: 650; letter-spacing: -0.02em; }
h2 { font-size: clamp(17px, 4.5vw, 22px); line-height: 1.2; } h3 { font-size: 14px; }
.hd { display: flex; align-items: center; justify-content: space-between; gap: 10px 14px; flex-wrap: wrap; }
.hd-main { display: flex; align-items: center; flex: 1 1 180px; min-width: 0; gap: 10px; }
.hd-t { min-width: 0; display: grid; gap: 2px; }
.hd-a { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; max-width: 100%; }
.brand-tile { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: 10px; background: var(--accent); color: var(--accent-ink); }
.brand-mark { display: block; }
.brand-word { color: var(--text); text-transform: none; font-family: 'Space Grotesk', var(--font); font-size: 13px; font-weight: 700; letter-spacing: -0.055em; }
.sec { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; min-width: 0; }
.sec-h { display: flex; align-items: baseline; justify-content: space-between; gap: 4px 8px; flex-wrap: wrap; }
.sec-a { font-size: 12px; color: var(--muted); }
.muted, .sub { color: var(--muted); } .sub { font-size: 12px; }
.pos { color: var(--income); } .neg { color: var(--expense); } .warn { color: var(--warn); } .acc { color: var(--accent-label); }
.right { text-align: right; }
.note { margin: 0; font-size: 12px; color: var(--muted); }
.grow { flex: 1; min-width: 0; }
.amount { font-variant-numeric: tabular-nums; font-weight: 600; overflow-wrap: anywhere; }
.ico { flex: none; vertical-align: -3px; }
.card { background: var(--panel); --surface: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: clamp(10px, 3vw, 16px); min-width: 0; position: relative; }
.card[style*='--edge'] { border-left: 3px solid var(--edge); }
.card.flush { padding: 0; overflow: hidden; }
.card.list { padding: 0 12px; }
.grid, .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(var(--min), 100%), 1fr)); gap: 10px; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(250px, 100%), 1fr)); gap: 14px; align-items: start; }
.hero { background: var(--panel); --surface: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: clamp(12px, 3.5vw, 20px); display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.hero-t { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px 14px; }
.hero-t > :first-child { flex: 1 1 112px; min-width: 0; }
.big { font-size: clamp(23px, 6.5vw, 36px); font-weight: 700; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; line-height: 1.12; }
.stat { background: var(--panel); --surface: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; display: grid; gap: 4px; align-content: start; min-width: 0; }
.stat strong { font-size: clamp(16px, 4vw, 20px); font-variant-numeric: tabular-nums; }
.stat-f { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.delta { display: inline-flex; align-items: center; gap: 2px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.pill { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); max-width: 100%; font-weight: 550; }
.pill.acc { background: var(--accent-soft); color: var(--accent-label); border-color: transparent; }
.pill.pos { color: var(--income); border-color: currentColor; } .pill.neg { color: var(--expense); border-color: currentColor; } .pill.warn { color: var(--warn); border-color: currentColor; }
.row { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--line); min-width: 0; }
.row:last-child { border-bottom: 0; }
.row.dim .title, .row.dim .amount { color: var(--muted); }
.row .title, .brow .title, .meter .title { font-weight: 600; }
.val { display: grid; justify-items: end; gap: 1px; min-width: 0; max-width: 48%; text-align: right; }
.tile { width: var(--sz); height: var(--sz); border-radius: 10px; display: grid; place-items: center; flex: none; font-weight: 650; font-size: calc(var(--sz) * 0.44); line-height: 1; color: var(--glyph-ink, var(--text)); background: var(--glyph-bg, var(--panel2)); }
.tile .emoji { white-space: nowrap; }
.av { width: var(--sz); height: var(--sz); border-radius: 50%; display: inline-grid; place-items: center; flex: none; position: relative; font-weight: 650; font-size: calc(var(--sz) * 0.37); line-height: 1; color: var(--accent-label); background: var(--accent-soft); border: 1px solid var(--line); }
.av.photo::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: var(--avatar-image) center / cover no-repeat; }
.av-more { color: var(--muted); background: var(--panel2); }
.stack { display: inline-flex; flex: none; } .stack .av { margin-left: -6px; border: 2px solid var(--surface); } .stack .av:first-child { margin-left: 0; }
.track { position: relative; height: 8px; border-radius: 0 4px 4px 0; background: var(--track); overflow: visible; }
.track > i { display: block; height: 100%; border-radius: 0 4px 4px 0; max-width: 100%; }
.track > b { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--text); border-radius: 1px; }
.track.thin { height: 6px; }
.meter { display: grid; gap: 6px; padding: 8px 0; }
.meter-h { display: flex; align-items: center; gap: 8px; min-width: 0; }
.meter-h > .sub { max-width: 52%; text-align: right; }
.bars { display: grid; gap: 10px; }
.brow { display: flex; align-items: center; gap: 10px; min-width: 0; }
.brow-h { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; margin-bottom: 4px; }
.hbar { height: 10px; background: var(--track); border-radius: 0 4px 4px 0; }
.hbar > i { display: block; height: 100%; border-radius: 0 4px 4px 0; }
.seg { display: flex; gap: 2px; height: 14px; border-radius: 0 4px 4px 0; overflow: hidden; }
.seg > i { display: block; min-width: 0; }
.seg > i:focus-visible { outline-offset: -2px; }
.seg > i:first-child { border-radius: 0; } .seg > i:last-child { border-radius: 0 4px 4px 0; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted); align-items: center; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 10px; height: 10px; flex: none; border-radius: 3px; background: var(--c); display: inline-block; }
.legend i.dash { height: 2px; border-radius: 0; background: repeating-linear-gradient(90deg, var(--c) 0 4px, transparent 4px 7px); width: 14px; }
.legend b { color: var(--text); font-weight: 600; }
.legend.scale { gap: 3px; } .legend.scale i { width: 12px; height: 12px; }
.fig { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; min-width: 0; }
.chart { display: block; max-width: 100%; overflow: visible; }
.chart .grid { stroke: var(--grid); stroke-width: 1; shape-rendering: crispEdges; }
.chart .grid.zero { stroke: var(--line-control); }
.chart .ref { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 4 4; vector-effect: non-scaling-stroke; }
.chart .ax { fill: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.chart .hit { fill: transparent; }
.chart .hit:hover, .chart .hit:focus-visible { fill: var(--text); fill-opacity: 0.07; }
.chart .hit:focus-visible { outline: none; stroke: var(--line-control); stroke-width: 2; vector-effect: non-scaling-stroke; }
.chart path[data-tip]:hover, .chart rect[data-tip]:not(.hit):hover { opacity: 0.8; }
.chart-scroll { overflow-x: auto; max-width: 100%; overscroll-behavior-x: contain; padding-block: 2px 4px; }
.chart-scroll .chart { max-width: none; }
.fig:has(> .chart) { overflow-x: auto; overscroll-behavior-x: contain; }
.fig > .chart { min-width: 500px; max-width: 600px; }
.plot-layout { padding-inline-start: var(--axis-width); }
.plot { position: relative; max-width: 600px; container-type: inline-size; }
.plot-svg { width: 100%; height: var(--chart-height); }
.plot-axes { position: absolute; inset: 0; pointer-events: none; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 1.2; }
.plot-y { position: absolute; right: calc(100% + 6px); top: var(--at); transform: translateY(-50%); text-align: right; white-space: nowrap; }
.plot-x { position: absolute; left: var(--at); bottom: 0; transform: translateX(-50%); max-width: 14%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plot-x.first { left: 0; transform: none; text-align: left; }
.plot-x.last { left: auto; right: 0; transform: none; text-align: right; }
.plot-ref { position: absolute; right: 4px; top: var(--at); max-width: 80%; padding-inline: 3px; background: var(--surface); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@container (max-width: 380px) {
  .plot-x:not(.compact) { display: none; }
  .plot-x { max-width: 30%; }
}
.spark { display: block; }
.sparkb { display: flex; align-items: flex-end; justify-content: space-between; gap: 4px; height: var(--h); }
.sparkb i { flex: 1; max-width: 24px; border-radius: 4px 4px 0 0; min-height: 2px; }
.donut { margin: 0; display: flex; flex-wrap: wrap; gap: 12px 16px; align-items: center; justify-content: center; }
.donut-c { position: relative; width: min(100%, var(--sz)); aspect-ratio: 1; flex: none; }
.donut-c svg { display: block; width: 100%; height: 100%; }
.donut-t { position: absolute; inset: 0 22%; display: grid; place-content: center; text-align: center; gap: 2px; pointer-events: none; }
.donut-t strong { font-size: clamp(14px, 4vw, 18px); font-variant-numeric: tabular-nums; }
.lg-t { flex: 1 1 190px; min-width: 0; border-collapse: collapse; font-size: 13px; }
.lg-t td { padding: 4px 0; border-bottom: 1px solid var(--line); }
.lg-t tr:last-child td { border-bottom: 0; }
.lg-t td:nth-child(2) { text-align: right; padding: 4px 8px; }
.lg-t i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; background: var(--c); margin-right: 8px; vertical-align: -1px; }
.ring { margin: 0; width: min(100%, var(--sz)); display: inline-grid; justify-items: center; gap: 6px; position: relative; }
.ring svg { display: block; width: 100%; height: auto; aspect-ratio: 1; }
.ring-c { position: absolute; top: 0; width: 100%; aspect-ratio: 1; display: grid; place-content: center; padding-inline: 17%; text-align: center; }
.ring-c strong { font-size: calc(var(--sz) * 0.2); font-variant-numeric: tabular-nums; }
.cal { margin: 0; }
.cal-g { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
.cal-w { font-size: 11px; color: var(--muted); text-align: center; padding-bottom: 2px; }
.cal-d { min-height: 30px; aspect-ratio: 1 / 0.82; border-radius: 6px; background: color-mix(in srgb, var(--text) calc(var(--a, 0) * 38%), var(--panel)); border: 1px solid var(--line); padding: 3px 4px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
.cal-d.pad { background: transparent; border-color: transparent; }
.cal-d.today { box-shadow: inset 0 0 0 2px var(--accent-label); }
.cal-n { font-size: 11px; font-variant-numeric: tabular-nums; }
.cal-m { display: flex; gap: 2px; flex-wrap: wrap; } .cal-m i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
.kv { margin: 0; display: grid; gap: 0; }
.kv > div { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--line); }
.kv > div:last-child { border-bottom: 0; }
.kv dt { color: var(--muted); min-width: 0; } .kv dd { margin: 0; text-align: right; font-weight: 600; min-width: 0; }
.tbl-wrap { overflow-x: auto; overscroll-behavior-x: contain; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 600; padding: 8px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.tbl td { padding: 8px 12px; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }
.tbl tr:last-child td { border-bottom: 0; }
.tbl .right { text-align: right; } .tbl .center { text-align: center; }
.tl { list-style: none; margin: 0; padding: 0; display: grid; }
.tl li { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; position: relative; }
.tl li:not(:last-child)::after { content: ''; position: absolute; left: 9px; top: 28px; bottom: -4px; width: 2px; background: var(--line); }
.tl-dot { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; flex: none; color: var(--c); background: color-mix(in srgb, var(--c) 18%, var(--panel)); border: 2px solid var(--c); }
.tl time { text-align: right; }
.steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.steps li { display: flex; gap: 10px; align-items: flex-start; }
.steps .dot { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--line); display: grid; place-items: center; flex: none; }
.steps li.done .dot { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
.msg { display: flex; gap: 8px; align-items: flex-end; min-width: 0; max-width: min(100%, max(280px, 86%)); }
.msg.mine { margin-left: auto; flex-direction: row-reverse; }
.bub { background: var(--panel); border: 1px solid var(--line); padding: 8px 11px; border-radius: 14px 14px 14px 4px; display: grid; gap: 2px; overflow-wrap: anywhere; }
.msg.mine .bub { background: var(--accent-soft); border-color: transparent; border-radius: 14px 14px 4px 14px; }
.thread { display: grid; gap: 8px; }
.rcpt { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; font-variant-numeric: tabular-nums; display: grid; gap: 10px; }
.rcpt-h { display: grid; gap: 2px; text-align: center; padding-bottom: 10px; border-bottom: 1px dashed var(--line); }
.rcpt-l, .rcpt-t { display: grid; gap: 6px; }
.rcpt-l > div, .rcpt-t > div { display: flex; justify-content: space-between; gap: 12px; }
.rcpt-l > div > span:first-child { display: grid; }
.rcpt-t { padding-top: 10px; border-top: 1px dashed var(--line); }
.rcpt-t .strong { font-weight: 700; font-size: 15px; }
.rcpt-f { text-align: center; }
.sw { width: 34px; height: 20px; border-radius: 999px; background: var(--track); position: relative; flex: none; border: 1px solid var(--line-control); }
.sw i { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--muted); }
.sw.on { background: var(--accent); } .sw.on i { left: 16px; background: var(--accent-ink); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.btn { border: 1px solid var(--line-control); background: var(--surface); border-radius: 999px; padding: 7px 12px; min-height: 36px; max-width: 100%; cursor: pointer; font-weight: 600; font-size: 13px; }
.btn:hover:not(:disabled) { border-color: var(--accent-label); }
.btn.primary { background: var(--accent); color: var(--accent-ink); border-color: transparent; }
.btn:disabled { opacity: 0.55; cursor: progress; }
:where(button, input, select, summary, [tabindex]):focus-visible { outline: 2px solid var(--accent-label); outline-offset: 2px; }
.field { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; font-size: 12px; color: var(--muted); }
.field input, .field select { background: var(--bg); border: 1px solid var(--line-control); border-radius: 10px; width: 100%; min-width: 0; min-height: 38px; padding: 8px 10px; font-size: 14px; color: var(--text); }
.choice { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--line); cursor: pointer; }
.choice:last-child { border-bottom: 0; }
.choice input { accent-color: var(--accent-label); flex: none; }
.notice { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel); }
.empty { text-align: center; padding: 26px 12px; color: var(--muted); display: grid; gap: 6px; justify-items: center; border: 1px dashed var(--line); border-radius: var(--radius); }
.empty strong { color: var(--text); font-weight: 600; }
.empty p { margin: 0; font-size: 13px; max-width: 36ch; }
.empty-i { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--panel2); color: var(--text); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.skeleton { height: 14px; border-radius: 6px; background: linear-gradient(90deg, var(--panel), var(--line), var(--panel)); background-size: 200% 100%; animation: shimmer 1.2s infinite; }
@keyframes shimmer { to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
#fa-tip { position: fixed; z-index: 10; pointer-events: auto; background: var(--text); color: var(--bg); font-size: 12px; line-height: 1.45; padding: 7px 10px; border-radius: 8px; white-space: pre-line; overflow-wrap: anywhere; max-width: min(280px, calc(100vw - 12px)); max-height: calc(100vh - 12px); overflow-y: auto; font-variant-numeric: tabular-nums; }
.items { margin: 0 0 10px clamp(10px, 7vw, 44px); padding: 8px 10px; border-left: 2px solid var(--line); display: grid; gap: 4px; font-size: 13px; }
.items > div { display: flex; justify-content: space-between; gap: 8px; }
details.tx > summary { list-style: none; cursor: pointer; }
details.tx > summary::-webkit-details-marker { display: none; }
details.tx:not(:last-child) { border-bottom: 1px solid var(--line); }
details.tx .row { border-bottom: 0; }
.card.list > details.tx + .row, .card.list > .row + details.tx { border-top: 0; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
`;
