// 306. toy: one Mixtral decoder layer in the post window. A toy model built to
// Mixtral's recipe at d = 8 runs in the browser. The pane on the left plays one token's
// pass through the layer as the pane is scrolled, with the tensors as cubes or each step
// as matrices of numbers; the pane on the right is the current step's maths, a page of a
// textbook in that token's numbers. Prose and TeX come from _data/toy.yml via the JSON
// script in the post; KaTeX typesets them. The desktop re-creates a post's scripts when it
// swaps the window in, so this runs once per window and claims it with data-ready.
(function () {
	const root = document.querySelector('.toy:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const win = root.closest('.content');
	const $ = (sel, from) => (from || root).querySelector(sel);
	const $$ = (sel, from) => [...(from || root).querySelectorAll(sel)];
	const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	const range = n => [...Array(n).keys()];
	const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const DATA = JSON.parse($('script[type="application/json"]', win).textContent);

	// ---- the toy model --------------------------------------------------------
	// Mixtral's recipe at d = 8: four query heads of 4 sharing two key-value heads,
	// RoPE, RMSNorm with gain 1 and no biases, and for the FFN eight SwiGLU experts
	// 8 → 3 → 8, of which a router runs two a token. A 16-token vocabulary. Layer 1,
	// so x is the embedding. Weights are random and rounded to one decimal.
	const D = 8, NH = 4, NKV = 2, DH = 4, NE = 8, TOPK = 2, FE = 3, EPS = 1e-5;
	const GRP = NH / NKV, NN = NE * FE; // query heads a key-value head serves; the experts' neurons, all told
	const kvOf = n => Math.floor(n / GRP); // the key-value head query head n reads
	const WORDS = ['the', 'cat', 'sat', 'on', 'the', 'mat'], T = WORDS.length;
	const VOCAB = ['.', 'a', 'and', 'cat', 'dog', 'in', 'it', 'mat', 'on', 'ran', 'rug', 'sat', 'the', 'was', '<s>', '</s>'], NV = VOCAB.length;
	const THETA = [1, 0.001]; // RoPE, 1,000,000^(-2i/d_h) for the two pairs of a head

	function makeToy(seed, seedE) {
		let state = seed >>> 0;
		const rnd = () => {
			state = (state + 0x6D2B79F5) >>> 0;
			let t = state;
			t = Math.imul(t ^ t >>> 15, t | 1);
			t ^= t + Math.imul(t ^ t >>> 7, t | 61);
			return ((t ^ t >>> 14) >>> 0) / 4294967296;
		};
		const gauss = () => {
			let u = 0;
			while (!u) u = rnd();
			return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
		};
		const round1 = v => Math.round(v * 10) / 10;
		const matrix = (rows, cols, sd) => Array.from({ length: rows }, () => Array.from({ length: cols }, () => round1(gauss() * sd)));
		// drawn in this order from seed 187, so the embedding is the one the toy had as a LLaMA layer
		const E = {};
		[...new Set(WORDS)].forEach(w => { E[w] = matrix(1, D, 1)[0]; });
		const Wq = matrix(D, NH * DH, 0.6), Wk = matrix(D, NKV * DH, 0.6), Wv = matrix(D, NKV * DH, 0.5), Wo = matrix(NH * DH, D, 0.5);
		const Wg = matrix(D, NE, 0.6);
		// the experts draw from a seed of their own, picked so that every token's two experts fire. An expert has 3
		// neurons where one dense FFN would have 22, so W2 is drawn wider than that FFN's 0.3, at 0.3 · √(22/3) ≈ 0.8,
		// and f comes out as large
		state = seedE >>> 0;
		const EX = range(NE).map(() => ({ W1: matrix(D, FE, 0.5), W3: matrix(D, FE, 0.5), W2: matrix(FE, D, 0.8) }));
		const WU = matrix(D, NV, 0.6);
		// the rest of the vocabulary's rows, which no token reads, are drawn last so that they move nothing above
		VOCAB.forEach(w => { E[w] ??= matrix(1, D, 1)[0]; });

		const mul = (u, W) => W[0].map((_, j) => u.reduce((acc, ui, i) => acc + ui * W[i][j], 0)); // row vector × matrix
		const add = (a, b) => a.map((v, i) => v + b[i]);
		const rms = u => Math.sqrt(u.reduce((acc, v) => acc + v * v, 0) / D + EPS);
		const softmax = z => {
			const top = Math.max(...z), e = z.map(v => Math.exp(v - top)), Z = e.reduce((a, b) => a + b, 0);
			return e.map(v => v / Z);
		};
		const head = (v, n) => v.slice(n * DH, n * DH + DH);
		// pair i of every head of q or k turns by θᵢ a position
		const rope = (v, pos) => {
			const out = v.slice();
			for (let i = 0; i < v.length; i += 2) {
				const a = v[i], b = v[i + 1], ang = pos * THETA[(i % DH) / 2];
				out[i] = a * Math.cos(ang) - b * Math.sin(ang);
				out[i + 1] = a * Math.sin(ang) + b * Math.cos(ang);
			}
			return out;
		};

		// one record per token, with every intermediate the drawings and the maths show
		const tok = WORDS.map((w, t) => {
			const x = E[w], r = rms(x), xn = x.map(v => v / r);
			const q = mul(xn, Wq), k = mul(xn, Wk), v = mul(xn, Wv);
			return { t, x, rms: r, xn, q, k, v, qr: rope(q, t), kr: rope(k, t) };
		});
		tok.forEach(a => {
			// attention: each query head scores the cached keys of its key-value head up to this position,
			// softmaxes, and blends that head's values
			a.heads = range(NH).map(n => {
				const q = head(a.qr, n), g = kvOf(n);
				const sc = tok.slice(0, a.t + 1).map(b => head(b.kr, g).reduce((acc, kv, i) => acc + kv * q[i], 0) / Math.sqrt(DH));
				const w = softmax(sc);
				const o = range(DH).map(i => w.reduce((acc, wj, j) => acc + wj * head(tok[j].v, g)[i], 0));
				return { sc, w, o };
			});
			a.cat = a.heads.flatMap(hd => hd.o);
			a.att = mul(a.cat, Wo);
			a.out = add(a.x, a.att);
			// the experts: the router scores all eight, the top two run, and the softmax of their two scores mixes
			// their outputs
			a.hrms = rms(a.out);
			a.hn = a.out.map(v => v / a.hrms);
			a.r = mul(a.hn, Wg);
			a.top = range(NE).sort((i, j) => a.r[j] - a.r[i]).slice(0, TOPK);
			a.G = softmax(a.top.map(e => a.r[e]));
			a.ex = a.top.map(e => {
				const g = mul(a.hn, EX[e].W1), u = mul(a.hn, EX[e].W3), sg = g.map(z => z / (1 + Math.exp(-z)));
				const m = sg.map((z, i) => z * u[i]);
				return { e, g, u, sg, m, f: mul(m, EX[e].W2) };
			});
			a.f = range(D).map(j => a.ex.reduce((acc, x, n) => acc + a.G[n] * x.f[j], 0));
			a.y = add(a.out, a.f);
			// the LM head
			a.zrms = rms(a.y);
			a.zn = a.y.map(v => v / a.zrms);
			a.logits = mul(a.zn, WU);
			a.probs = softmax(a.logits);
			a.pick = a.probs.indexOf(Math.max(...a.probs));
			a.nextReal = a.t + 1 < T ? VOCAB.indexOf(WORDS[a.t + 1]) : -1;
		});
		return { E, Wq, Wk, Wv, Wo, Wg, EX, WU, tok };
	}
	const model = makeToy(187, 66611), TOK = model.tok;

	const heads = (v, n) => range(n).map(h => v.slice(h * DH, h * DH + DH)); // a row, folded into n heads

	const IDS = WORDS.map(w => VOCAB.indexOf(w)); // the tokens' indices

	// ---- colours and formatting -------------------------------------------------
	const NAVY = [0, 0, 128], RED = [176, 0, 0], INK = [17, 17, 17], WHITE = [255, 255, 255];
	let PAPER = [251, 250, 251]; // System Properties' paper; readPaper keeps it and C.paper current
	const C = { ink: '#000000', navy: '#000080', red: '#b00000', mute: '#55505a', dim: '#9a949f', faint: '#b0aab4', paper: '#fbfafb', gold: '#c8a000' };
	const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
	const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
	const tint = (c, k) => c.map(v => Math.round(255 + (v - 255) * k)); // k of the colour over white
	const fade = (c, k) => c.map((v, i) => Math.round(v + (PAPER[i] - v) * k)); // k of the way back to paper
	const strength = (v, max) => Math.min(1, Math.abs(v) / max) * 0.92;
	const between = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k); // k of the way from one colour or rectangle to another
	const valueColour = (v, max = 3) => tint(v >= 0 ? NAVY : RED, strength(v, max)); // a signed value: navy up, red down
	const weightColour = w => tint(NAVY, Math.min(1, w) * 0.92); // an attention weight in [0, 1]
	const textOn = k => k > 0.5 ? '#ffffff' : '#000000';
	const sign = v => v >= 0 ? C.navy : C.red;
	const LIT = 0.5; // an edge while the sweep crosses it: plain over the faint ones, not solid
	const fmt = (v, d = 2) => { const s = Math.abs(v).toFixed(d); return (v < 0 && +s !== 0 ? '−' : '') + s; };
	const SUB = '₀₁₂₃₄₅';
	const tokName = j => WORDS[j] + SUB[j];
	const tokHtml = j => `<i>${WORDS[j]}</i><sub>${j}</sub>`;
	const ease = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
	const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
	const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

	// ---- the twenty steps -------------------------------------------------------
	// One row a step: its name in the code, the walls lit (the others fade back), where the camera
	// looks, in units down the page, and, if not 1, how many steps of scroll the move into it takes.
	// _plugins/check_toy.rb counts these rows against toy.yml.
	const STEPS = [
		['arrive', ['x'], 0, 0.5],
		['norm', ['x'], 0],
		['qkv', ['x', 'q', 'k', 'v'], 26, 2],
		['rope', ['q', 'k'], 27],
		['cache', ['k', 'v'], 28],
		['repeat', ['k', 'v', 'kc', 'vc'], 29],
		['scores', ['q', 'k', 'kc', 'a'], 34.4],
		['softmax', ['a'], 35.4],
		['blend', ['a', 'v', 'vc', 'o'], 35.4],
		['wo', ['o', 'h'], 40, 2],
		['add', ['x', 'h'], 40],
		['norm2', ['h'], 47],
		['route', ['h'], 61],
		['gateUp', [], 66],
		['swiglu', [], 69],
		['down', [], 74],
		['add2', ['h', 'y'], 80],
		['finalNorm', ['y'], 92],
		['logits', [], 100],
		['pick', [], 104],
	];
	const ST = Object.fromEntries(STEPS.map(([name], s) => [name, s]));
	const SETUP = -1; // the stop before step 1
	const FOCUS = STEPS.map(r => r[1]), FOCUS_Y = STEPS.map(r => r[2]), MOVE = STEPS.map(r => r[3] ?? 1), NST = STEPS.length;

	// ---- geometry -----------------------------------------------------------------
	// Scene units: a cube of the residual stream is one unit; x runs right, y runs down
	// the page (stored negative, so up is up for the camera), z toward the viewer. A
	// wall holds one row per token and a layer of depth per query head: head 0 in
	// front, each next one HZ further back and SX further right, so the stack fans out
	// and a layer behind shows beside the one in front. Key-value head g sits in the
	// layer of its group's first query head; the group's other layers hold, empty, the
	// heads multi-head attention would keep. Attention's walls are drawn at u of a
	// unit, smaller than the stream's and with air between them.
	const HS = 0.42, HZ = 2.2, SX = 1.1, SMALL = 0.85, HOLD = 0.18, PEND = HZ / 2, RAILX = -1.7;
	const SUM_X = -0.85; // the two ⊕, between the rail and the walls
	const FX = 2, NETW = 22; // the networks' left edge and width: the experts', and the LM head's
	const PANEL = { x0: 0.8, x1: FX + NETW + 7.2, z: -HZ - 0.7 }; // the boards: one column, behind the front walls
	const WALLS = {
		x: { x: 0, top: 0, w: 8, u: 1 },
		q: { x: 2.4, top: 19.4, w: DH, u: SMALL },
		k: { x: 13.5, top: 19.4, w: DH, u: SMALL },
		v: { x: 24.5, top: 19.4, w: DH, u: SMALL },
		a: { x: 4, top: 33.8, w: T, u: SMALL },
		o: { x: 20.5, top: 33.8, w: DH, u: SMALL },
		h: { x: 0, top: 45.8, w: 8, u: 1 },
		y: { x: 0, top: 82, w: 8, u: 1 },
	};
	// the copies of a key or value head, kc and vc, go in the layer of its group's second query head; until Repeat
	// and after the blend that layer holds kd and vd, empty cubes for the head multi-head attention would keep there
	const COPY = { kc: 'k', vc: 'v', kd: 'k', vd: 'v' }, LAYER = { k: 0, v: 0, kc: 1, vc: 1, kd: 1, vd: 1 };
	// h is a query head in q, a and o, a key-value head in k and v and their copies
	const layerOf = (b, h) => b in LAYER ? h * GRP + LAYER[b] : h;
	const wallOf = b => WALLS[COPY[b] ?? b];
	const cellPos = (b, h, t, i) => { const { x, top, u } = wallOf(b), n = layerOf(b, h); return [x + (i + 0.5 + n * SX) * u, -(top + (t + 0.5) * u), -n * HZ]; };
	// x̂ → q, k, v in two beats, as q_proj(x̂).view(H, dh) has it. First the projection: the sweep crosses each
	// weight's columns in SWEEP of the move, and a column's edges land on its cube in the weight's one flat row,
	// q's 16 with k's 8 and v's 8 beside it. The rows then hold, so that the projection is over well before the
	// split. Then the split: each head's d_h cubes fold back into its layer in FOLD, and the layers drop into the
	// token's row in DROP. Attention ends the other way round: o's layers unfold into one flat row of 16 in UNFOLD,
	// the row holds, and Wo's sweep reads it in MIX. A column lights for COL_LIT
	const SWEEP = [0.04, 0.32], FOLD = [0.68, 0.88], DROP = [0.9, 1], UNFOLD = [0.04, 0.24], MIX = [0.48, 0.86], COL_LIT = 0.05;
	// the flat rows in the front plane, side by side with a gap of RGAP cubes between two, so that each reads as a
	// row of its own. o's is 1.6 under its wall, inside the board, and starts a cube past a's front layer, nearer h
	// than o's own place, so that Wo's edges fan down to h as Wq's fan down from x; its heads drop out of their wall,
	// then slide left. Turned, q, k and v's are 1.8 above their walls. Seen head-on, the walls' labels sit right on
	// the walls, where those rows would cover them, so they go under their walls as o's does, and the cubes rise into
	// their row
	const RGAP = 2;
	const under = b => -(WALLS[b].top + T * WALLS[b].u + 1.6);
	const FLAT = {
		q: { x: WALLS.q.x, y: -(WALLS.q.top - 1.8) },
		k: { x: WALLS.q.x + (NH * DH + RGAP) * SMALL, y: -(WALLS.k.top - 1.8) },
		v: { x: WALLS.q.x + (NH * DH + NKV * DH + 2 * RGAP) * SMALL, y: -(WALLS.v.top - 1.8) },
		o: { x: WALLS.a.x + T * WALLS.a.u + 1, y: under('o') },
	};
	let headOn = false; // whether the cubes are dragged nearly head-on; draw keeps it, and the scenes, up to date
	const flatPos = (b, c) => [FLAT[b].x + (c + 0.5) * WALLS[b].u, headOn ? under(b) : FLAT[b].y, 0];
	const colWin = (c, n, [a, b]) => { const k = a + (b - a) * c / n; return [k, k + COL_LIT]; }; // column c of n, in window [a, b]
	const sweepWin = (c, n) => colWin(c, n, SWEEP);
	const mixWin = f => colWin(f, D, MIX);
	// a projected cube's way in to `end`, its place: it shows on its flat row once its column's sweep is past, folds
	// over `end` (turned, into its layer), then drops (head-on, rises) to it
	const foldPath = (b, c, n, end) => {
		const flat = flatPos(b, c), over = [end[0], flat[1], end[2]], shown = sweepWin(c, n)[1];
		return { path: [[shown, flat], [FOLD[0], flat], [FOLD[1], over], [DROP[0], over], [1, end]] };
	};
	// RoPE as R_t's edges. A copy of each q and k row in its values before the turn steps ROPE_DROP below the row in
	// EMERGE; then pair 0's edges light in TURN[0] and pair 1's in TURN[1], and each pair's two cubes take their
	// turned values as their edges light. R_t is block-diagonal, so an entry has edges from its own pair only. The
	// copies are ghosts: they fade once the turn is done, so the step itself holds only the turned rows
	const EMERGE = [0, 0.2], TURN = [[0.25, 0.55], [0.55, 0.85]], ROPE_DROP = 3 * SMALL;
	// the experts as networks: 8 inputs, the router's score for each expert, each expert's 3 neurons in a box of its
	// own (a gate node fed by W1, a value node fed by W3, their product), 8 outputs. Neuron n is neuron n mod 3 of
	// expert ⌊n/3⌋
	const NY = { in: 59.2, r: 62.8, g: 67.0, u: 68.8, m: 71.6, out: 77.4 };
	const SLOT = 0.75, EW = FE * SLOT, EGAP = (NETW - NE * EW) / (NE - 1); // a neuron's width, an expert's, the gap between two
	const EX0 = e => FX + e * (EW + EGAP); // expert e's left edge
	const nx = (n, at) => EX0(Math.floor(n / FE)) + (n % FE + at) * SLOT;
	const NX = { in: f => FX + (f + 0.5) * NETW / D, r: e => EX0(e) + EW / 2, g: n => nx(n, 0.27), u: n => nx(n, 0.73), m: n => nx(n, 0.5), out: f => FX + (f + 0.5) * NETW / D };
	const NR = { in: 0.42, out: 0.42, r: 0.36, g: 0.24, u: 0.24, m: 0.27 }; // node radii, in units
	const netPos = (kind, i) => [NX[kind](i), -NY[kind], 0];
	// the LM head: z, a node per vocabulary token, then the probability bars and their labels
	const HY = { in: 96.4, voc: 102.0, bar: 103.2, lab: 109.8 };
	const HXv = j => FX + (j + 0.5) * NETW / NV;
	const headPos = (kind, i) => kind === 'in' ? [NX.in(i), -HY.in, 0] : [HXv(i), -HY.voc, 0];
	// the components: a board each, lit while the token is inside it, on a plane at depth z; attention's sits behind
	// its four layers and reaches wide to the right. top and bottom are its edges, which placeBoards stretches into
	// y0 and y1 for the view
	const CASES = [
		{ name: 'Attention', sub: '4 query heads on 2 key-value heads here; 32 on 8, 42 M weights in Mixtral', top: 15.0, bottom: 41.5, z: -(NH - 1) * HZ - 0.7, wide: 3, steps: [ST.norm, ST.wo] },
		{ name: 'Mixture of experts · SwiGLU', sub: '8 experts of 3, 2 run a token; 8 of 14,336 in Mixtral, 1.4 B weights', top: 56.8, bottom: 79.0, z: PANEL.z, wide: 1.8, steps: [ST.norm2, ST.down] },
		{ name: 'LM head · next token', sub: '16 tokens here; 32,000 in Mixtral, 131 M weights', top: 93.0, bottom: 113.6, z: PANEL.z, wide: 1.8, steps: [ST.finalNorm, ST.pick] },
	];
	const LAST = CASES[CASES.length - 1];
	// a board sits under what it holds. The view pushes a plane at depth z sideways by push(z) and lifts it by lift(z),
	// in scene units; a board's edges were drawn for those of a board at PANEL.z seen from (-0.3, 0.3), so it reaches
	// out at the side the view pushes it from and at the bottom (or, looked at from below, the top) by what it gets
	// beyond them. A deeper board's far side moves back with it, so it lines up with the others there
	const push = (z, y) => z * Math.tan(y), lift = (z, y, p) => -z * Math.cos(y) * Math.sin(p);
	const PUSHED = push(PANEL.z, -0.3), DRAWN = lift(PANEL.z, -0.3, 0.3);
	function placeBoards() {
		CASES.forEach(c => {
			const dx = push(c.z, yaw), back = push(c.z - PANEL.z, yaw), dy = lift(c.z, yaw, pitch);
			c.x0 = PANEL.x0 - Math.max(0, dx - PUSHED) - Math.max(0, -back);
			c.x1 = PANEL.x1 + c.wide + Math.max(0, -dx - PUSHED) - Math.max(0, back);
			c.y0 = c.top + Math.min(0, dy + DRAWN);
			c.y1 = c.bottom + Math.max(0, dy - DRAWN);
		});
	}
	const backAt = y => (CASES.find(c => -y >= c.y0 && -y <= c.y1) || PANEL).z; // the plane behind a point
	const AFTER_Y = 88.5; // where the rail ends and "then 31 more layers" begins
	const caseOn = (c, s) => s >= c.steps[0] && s <= c.steps[1];
	// two layers: the residual stream's walls (and its copies riding the rail) in front, the boards and everything on
	// them behind, a step paler
	const FRONT = ['x', 'h', 'y'], BACK_FADE = 0.35;

	// ---- scenes -----------------------------------------------------------------------
	// scene(p, s): every cube on show when token p is at step s, keyed wall|head|row|col.
	// Cached for the current token only; setTok clears it.
	// A cube carries its value, position, unit, colour and how far it fades back;
	// `from`, `win`, `grow` say how it enters. Ghosts are cubes in flight between two
	// scenes.
	const sceneCache = new Map();
	function scene(p, s) {
		const key = p + ':' + s;
		if (sceneCache.has(key)) return sceneCache.get(key);
		const cells = new Map(), lit = FOCUS[s];
		const put = (b, h, t, i, val, colour, extra = {}) => {
			const [x, y, z] = cellPos(b, h, t, i), live = t === p;
			// the cache's earlier rows stay strong while k and v are lit, except at q, k and v: that step makes only this
			// token's rows, and turned, their flat rows cross the cache's back layers
			const cached = lit.includes(b) && s !== ST.qkv ? 0 : 0.5;
			const back = live ? (lit.includes(b) ? 0 : 0.45) : (b === 'k' || b === 'v' || b in COPY) ? cached : 0.86;
			cells.set(`${b}|${h}|${t}|${i}`, { b, h, t, i, val, st: s, x, y, z, u: wallOf(b).u, base: colour, fade: back, op: 1, sc: 1, ...extra }); // st: the step whose value it holds
		};
		const ghost = (id, from, to, colour, extra = {}) => {
			cells.set(id, { ghost: true, peak: 1, from, x: to[0], y: to[1], z: to[2], u: 1, base: colour, fade: 0, op: 0, sc: 0.8, ...extra });
		};
		for (let t = 0; t <= p; t++) {
			const r = TOK[t], live = t === p, reached = step => !live || s >= step;
			for (let f = 0; f < D; f++) {
				const v = live && s === ST.norm ? r.xn[f] : r.x[f];
				put('x', 0, t, f, v, valueColour(v));
			}
			if (!reached(ST.qkv)) continue;
			const turn = i => live && s === ST.rope ? { tint: TURN[i >> 1] } : {}; // RoPE recolours entry i with its pair's edges
			for (let f = 0; f < NH * DH; f++) {
				const n = Math.floor(f / DH), i = f % DH, qv = live && s === ST.qkv ? r.q[f] : r.qr[f];
				put('q', n, t, i, qv, valueColour(qv), { ...(live ? foldPath('q', f, NH * DH, cellPos('q', n, t, i)) : {}), ...turn(i) });
			}
			for (let f = 0; f < NKV * DH; f++) {
				const h = Math.floor(f / DH), i = f % DH, kv = live && s === ST.qkv ? r.k[f] : r.kr[f];
				// k and v wait in front of the cache until it takes them, PEND in front of their layer, half the way to
				// the next one so as not to sit at its depth. They fold over that spot and drop to it
				const enter = b => {
					const [x, y, z] = cellPos(b, h, t, i), end = [x, y, live && s < ST.cache ? z + PEND : z];
					return { z: end[2], ...(live ? foldPath(b, f, NKV * DH, end) : {}) };
				};
				put('k', h, t, i, kv, valueColour(kv), { ...enter('k'), ...turn(i) });
				put('v', h, t, i, r.v[f], valueColour(r.v[f]), enter('v'));
			}
			// RoPE's move: under each q and k row, its copy before the turn steps out of it, for R_t's edges (drawTurns)
			if (live && s === ST.rope) {
				const before = (b, h, i, val, dz) => {
					const [x, y, z] = cellPos(b, h, t, i), at = [x, y, z + dz];
					ghost(`${b}b|${h}|${t}|${i}`, at, [x, y - ROPE_DROP, at[2]], valueColour(val), { win: EMERGE, life: TURN[1][1], peak: 0.8, sz: 1, u: SMALL });
				};
				for (let f = 0; f < NH * DH; f++) before('q', Math.floor(f / DH), f % DH, r.q[f], 0);
				for (let f = 0; f < NKV * DH; f++) before('k', Math.floor(f / DH), f % DH, r.k[f], PEND); // k waits in front of the cache
			}
			// the layer of each group's second query head, for every cached row: from Repeat to the blend, the row's
			// copy; otherwise empty cubes
			if (!live || s >= ST.cache) {
				const copied = s >= ST.repeat && s <= ST.blend;
				for (let f = 0; f < NKV * DH; f++) {
					const h = Math.floor(f / DH), i = f % DH, fly = b => s === ST.repeat ? { from: cellPos(b, h, t, i) } : {};
					if (copied) {
						put('kc', h, t, i, r.kr[f], valueColour(r.kr[f]), fly('k'));
						put('vc', h, t, i, r.v[f], valueColour(r.v[f]), fly('v'));
					} else {
						put('kd', h, t, i, 0, PAPER, { hollow: true });
						put('vd', h, t, i, 0, PAPER, { hollow: true });
					}
				}
			}
			if (!reached(ST.scores)) continue;
			for (let h = 0; h < NH; h++) {
				for (let j = 0; j <= t; j++) {
					const hd = r.heads[h], raw = live && s === ST.scores, v = raw ? hd.sc[j] : hd.w[j];
					// the new scores grow in one key at a time, as their query and key rows arrive (below)
					const arrive = live && s === ST.scores ? { win: [0.4 + 0.06 * j, 0.7 + 0.06 * j] } : {};
					put('a', h, t, j, v, raw ? valueColour(v, 4) : weightColour(v), live ? { grow: true, ...arrive } : {});
				}
			}
			if (!reached(ST.blend)) continue;
			for (let h = 0; h < NH; h++) {
				for (let i = 0; i < DH; i++) put('o', h, t, i, r.heads[h].o[i], valueColour(r.heads[h].o[i]), live ? { grow: true, win: [0.6, 1] } : {});
			}
			if (!reached(ST.wo)) continue;
			for (let f = 0; f < D; f++) {
				const v = live && s === ST.wo ? r.att[f] : live && s === ST.norm2 ? r.hn[f] : r.out[f];
				put('h', 0, t, f, v, valueColour(v), live ? { grow: true, win: mixWin(f) } : {});
			}
			if (!live) for (let f = 0; f < D; f++) put('y', 0, t, f, r.y[f], valueColour(r.y[f])); // earlier tokens' outputs
		}
		const r = TOK[p];
		if (s === ST.wo) for (let c = 0; c < NH * DH; c++) {
			const n = Math.floor(c / DH), i = c % DH, v = r.cat[c];
			const at = cellPos('o', n, p, i), to = flatPos('o', c);
			ghost(`go|${c}`, at, to, valueColour(v), { via: [at[0], to[1], at[2]], win: UNFOLD, life: MIX[1], peak: 1, sz: 1, u: SMALL });
		}
		// the experts and the LM head are drawn as networks; the cubes only enter and leave them
		if (s === ST.route) for (let f = 0; f < D; f++) ghost(`gi|${f}`, cellPos('h', 0, p, f), netPos('in', f), valueColour(r.hn[f]), { win: [0, 0.3] });
		if (s === ST.finalNorm) for (let f = 0; f < D; f++) ghost(`gz|${f}`, cellPos('y', 0, p, f), headPos('in', f), valueColour(r.y[f]), { win: [0, 0.4] });
		if (s >= ST.add2) for (let f = 0; f < D; f++) put('y', 0, p, f, r.y[f], valueColour(r.y[f]), { from: netPos('out', f), win: [0, 0.55] });
		// the scores: for each cached key, the query row and that key's row converge on their score, a dot product a
		// cell. The second query head of each group reads the copies
		if (s === ST.scores) {
			for (let h = 0; h < NH; h++) {
				const g = kvOf(h);
				for (let j = 0; j <= p; j++) {
					const to = cellPos('a', h, p, j), win = [0.05 + 0.06 * j, 0.55 + 0.06 * j];
					for (let i = 0; i < DH; i++) {
						ghost(`gq|${h}|${j}|${i}`, cellPos('q', h, p, i), to, valueColour(r.qr[h * DH + i]), { peak: 0.85, sz: 0.6, win, u: SMALL });
						ghost(`gk|${h}|${j}|${i}`, cellPos(h % GRP ? 'kc' : 'k', g, j, i), to, valueColour(TOK[j].kr[g * DH + i]), { peak: 0.85, sz: 0.6, win, u: SMALL });
					}
				}
			}
		}
		// the blend: each head's weights and its value rows (the copies, for a group's second head) converge on the new
		// row of o. Every cached row is read, so the cache stays lit; how much of a row arrives is its weight, in the
		// size and strength of its cubes
		if (s === ST.blend) {
			for (let h = 0; h < NH; h++) {
				const ws = r.heads[h].w, top = Math.max(...ws), g = kvOf(h);
				for (let j = 0; j <= p; j++) {
					for (let i = 0; i < DH; i++) {
						ghost(`g7|${h}|${j}|${i}`, cellPos(h % GRP ? 'vc' : 'v', g, j, i), cellPos('o', h, p, i), valueColour(TOK[j].v[g * DH + i]), { peak: 0.2 + 0.8 * ws[j] / top, sz: 0.3 + 0.6 * ws[j] / top, win: [0.3, 1], u: SMALL });
					}
					const [ox, oy, oz] = cellPos('o', h, p, 0), beside = [ox - 1.6 * SMALL - 0.12 * j, oy + 0.1 * j, oz];
					ghost(`ga|${h}|${j}`, cellPos('a', h, p, j), beside, weightColour(ws[j]), { life: 0.8, sz: 0.85, win: [0, 0.5], sc: 0.85, u: SMALL });
				}
			}
		}
		// the residual: a copy of the row comes down the rail and joins the sum
		const railGhosts = (src, dst, vals) => {
			for (let f = 0; f < D; f++) ghost(`r${s}|${f}`, cellPos(src, 0, p, f), cellPos(dst, 0, p, f), valueColour(vals[f]), { rail: true, ri: f, peak: 0.9, sc: 0.85 });
		};
		if (s === ST.add) railGhosts('x', 'h', r.x);
		if (s === ST.add2) railGhosts('h', 'y', r.out);
		if (s === ST.swiglu) r.ex.forEach(x => x.u.forEach((u, c) => { const n = x.e * FE + c; ghost(`g12|${n}`, netPos('u', n), netPos('m', n), valueColour(u), { peak: 0.8 }); }));
		cells.forEach(c => { c.col = fade(c.base, c.fade); });
		sceneCache.set(key, cells);
		return cells;
	}

	// a ghost part-way through its flight: `win` is the part of the move it flies in,
	// `life` keeps it at full strength until then; rail ghosts go out to the rail and back
	function ghostAt(g, k) {
		if (g.win) {
			// with `via`, the flight turns there, as far into the window as it is into the way
			const kg = clamp((k - g.win[0]) / (g.win[1] - g.win[0])), end = [g.x, g.y, g.z], v = g.via;
			const q = v ? along([[0, g.from], [dist3(g.from, v) / (dist3(g.from, v) + dist3(v, end)), v], [1, end]], kg) : lerp3(g.from, end, kg);
			const op = g.life ? g.peak * (k < g.life ? 1 : clamp(1 - (k - g.life) / 0.14)) : g.peak * Math.sin(Math.PI * kg);
			return { ...g, x: q[0], y: q[1], z: q[2], op, sc: g.life ? g.sz : (g.sz ?? 0.8) * (1 - 0.5 * kg) };
		}
		let q;
		if (g.rail) {
			const a0 = g.from, dy = (3.5 - g.ri) * 0.9, a1 = [RAILX, a0[1] + dy, 0], a2 = [RAILX, g.y + dy, 0], a3 = [g.x, g.y, g.z];
			q = k < 0.2 ? lerp3(a0, a1, k / 0.2) : k < 0.8 ? lerp3(a1, a2, (k - 0.2) / 0.6) : lerp3(a2, a3, (k - 0.8) / 0.2);
		} else {
			q = lerp3(g.from, [g.x, g.y, g.z], k);
		}
		return { ...g, x: q[0], y: q[1], z: q[2], op: g.peak * Math.sin(Math.PI * k) };
	}

	// a point along a path of [k, position] stops, held before the first and after the last
	function along(stops, k) {
		if (k <= stops[0][0]) return stops[0][1];
		const j = stops.findIndex(([kj]) => kj >= k);
		if (j < 0) return stops[stops.length - 1][1];
		const [k0, a] = stops[j - 1], [k1, b] = stops[j];
		return lerp3(a, b, k1 > k0 ? (k - k0) / (k1 - k0) : 1);
	}

	// a scroll position as [s, k]: scene s held for a while, k = 0, then eased into scene s + 1. A long move rests as
	// long as any other at each end, so its hold is a smaller part of it
	function moveAt(tau) {
		const s = Math.min(NST - 1, Math.floor(tau));
		if (s === NST - 1) return [s, 0];
		const hold = HOLD / MOVE[s + 1];
		return [s, ease(clamp((tau - s - hold) / (1 - 2 * hold)))];
	}
	// the cubes there. Held, the scene as it is: its ghosts wait at op 0, which drawCubes passes by
	function cellsAt(p, s, k) {
		const A = scene(p, s);
		if (!k) return A;
		const B = scene(p, s + 1), L = (u, v) => u + (v - u) * k, out = new Map();
		B.forEach((to, id) => {
			if (to.ghost) { out.set(id, ghostAt(to, k)); return; }
			const from = A.get(id), kk = to.win ? clamp((k - to.win[0]) / (to.win[1] - to.win[0])) : k;
			if (from && !from.ghost) {
				// `tint`, if any, is the part of the move its colour changes in
				const kc = to.tint ? clamp((k - to.tint[0]) / (to.tint[1] - to.tint[0])) : k;
				out.set(id, { ...to, x: L(from.x, to.x), y: L(from.y, to.y), z: L(from.z, to.z), col: from.col.map((c, i) => Math.round(c + (to.col[i] - c) * kc)), op: 1, sc: 1 });
			} else if (to.path) {
				const q = along(to.path, k);
				out.set(id, { ...to, x: q[0], y: q[1], z: q[2], op: k < to.path[0][0] ? 0 : 1 });
			} else if (to.from) {
				const q = lerp3(to.from, [to.x, to.y, to.z], kk);
				out.set(id, { ...to, x: q[0], y: q[1], z: q[2], op: to.win && kk <= 0 ? 0 : 1 });
			} else if (to.grow) {
				out.set(id, { ...to, sc: kk });
			} else {
				out.set(id, { ...to, op: kk });
			}
		});
		A.forEach((from, id) => { if (!from.ghost && !B.has(id)) out.set(id, { ...from, op: 1 - k }); });
		return out;
	}

	// ---- the camera -----------------------------------------------------------------
	const TURNED = [-0.6, 0.3]; // yaw and pitch, radians: turned enough that four layers open up sideways, from a little above
	const CX = 10.5; // the scene turns about this x
	let [yaw, pitch] = TURNED;
	let W = 0, H = 0, S = 18, OX = 0, OY = 0, camY = -15; // canvas size, pixels a unit, origin, camera height
	let dpr = 1; // canvas pixels a CSS pixel, the toy's scale included, so the scene stays sharp
	const rotate = (x, y, z) => {
		const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
		const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
		return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
	};
	const project = (x, y, z) => {
		const r = rotate(x - CX, y - camY, z + 1);
		return [OX + S * r[0], OY - S * r[1], r[2]];
	};
	const scroller = $('.toy-scroll'), stage = $('.toy-stage'), spacer = $('.toy-spacer');
	const canvas = $('.toy-cube'), tip = $('.toy-tip'), nameBox = $('.toy-names'), workBox = $('.toy-work');
	let ctx = canvas.getContext('2d'); // drawn on: the cubes', or a picture's while it is painted
	let matrices = false; // whether the pane shows the matrices in place of the cubes
	// the paper the canvas sits on, as a #rrggbb in --paper: its background, the halos, and what cells fade to
	function readPaper() {
		const hex = getComputedStyle(canvas).getPropertyValue('--paper').trim();
		if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
		PAPER = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
		C.paper = hex;
	}
	readPaper();

	// pixels a unit: the scene's full width at the turned view has to fit the pane
	function fit() {
		W = Math.max(200, stage.clientWidth);
		H = Math.max(200, stage.clientHeight);
		const saved = [yaw, pitch];
		[yaw, pitch] = TURNED;
		let lo = Infinity, hi = -Infinity;
		placeBoards();
		// the boards as the turned view places them, and the stacked walls' labels, which ride over their back layers
		const labels = Object.keys(WALLS).filter(b => !FRONT.includes(b)).map(b => { const w = WALLS[b]; return [w.x + (NH - 1) * SX * w.u + 6.5, HS * w.u - (NH - 1) * HZ]; });
		[[RAILX - 1.2, 0], [PANEL.x1 + 0.4, 0.8], ...CASES.map(c => [c.x1 + 0.4, c.z]), ...labels].forEach(([x, z]) => {
			const r = rotate(x - CX, 0, z + 1);
			lo = Math.min(lo, r[0]);
			hi = Math.max(hi, r[0]);
		});
		[yaw, pitch] = saved;
		S = Math.min((W - 24) / (hi - lo), H / 30, 24);
		OX = W / 2 - S * (hi + lo) / 2;
		OY = H / 2;
		dpr = (window.devicePixelRatio || 1) * stage.getBoundingClientRect().width / stage.clientWidth;
		canvas.width = Math.round(W * dpr);
		canvas.height = Math.round(H * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	}
	// the camera follows the step, kept between the top labels and the last panel. With
	// yaw, the left of the scene rises and the right drops by |sin yaw|·tan pitch a unit of x
	function placeCamera(s, k) {
		const half = H / 2 / (S * Math.cos(pitch));
		const want = FOCUS_Y[s] + (s < NST - 1 ? (FOCUS_Y[s + 1] - FOCUS_Y[s]) * k : 0);
		const lift = Math.abs(Math.sin(yaw)) * Math.tan(pitch);
		const topM = 48 / (S * Math.cos(pitch)) + CX * lift, botM = 1.2 + (PANEL.x1 + 0.4 - CX) * lift;
		camY = -Math.max(half - topM, Math.min(LAST.y1 + botM - half, want));
	}

	// ---- drawing ---------------------------------------------------------------------
	const FACE = 'KaTeX_Main, "Times New Roman", serif'; // the page's own face, so the drawing reads as one of its figures
	let cur = 0, tau = SETUP, lastStep = null, ended = false, explainTimer = 0, hoverKey = null, faces = [], nodeHits = [];

	// text with a paper-coloured halo, so it reads over edges and cubes
	function write(str, x, y, font, colour, align = 'left', baseline = 'middle', halo = true) {
		str = String(str).replace(/′/g, '’'); // KaTeX's prime is drawn to be a superscript
		ctx.font = font;
		ctx.fillStyle = colour;
		ctx.textAlign = align;
		ctx.textBaseline = baseline;
		if (halo) {
			ctx.lineWidth = 3;
			ctx.strokeStyle = rgba(PAPER, 0.92);
			ctx.lineJoin = 'round';
			ctx.strokeText(str, x, y);
		}
		ctx.fillText(str, x, y);
	}
	const measure = (str, font) => { ctx.font = font; return ctx.measureText(str).width; };
	function line(a, b, colour, alpha, width) {
		ctx.strokeStyle = colour;
		ctx.globalAlpha = Math.min(1, alpha);
		ctx.lineWidth = width;
		ctx.beginPath();
		ctx.moveTo(a[0], a[1]);
		ctx.lineTo(b[0], b[1]);
		ctx.stroke();
	}
	// draw with a shadow, in CSS pixels; the shadow ends with the drawing, so none leaks into the next one
	function shadowed(colour, blur, dx, dy, draw) {
		ctx.save();
		ctx.shadowColor = colour;
		ctx.shadowBlur = blur * dpr;
		ctx.shadowOffsetX = dx * dpr;
		ctx.shadowOffsetY = dy * dpr;
		draw();
		ctx.restore();
	}
	// Lifted things, the lit edges and the networks' nodes, cast soft shadows. A blur a drawing is the costly part
	// of a frame, so they are collected and their shadows cast in one pass: their outlines as one path, drawn off
	// the canvas so only the blurred shadow lands (as drawShadows does), then the drawings themselves over it.
	const OFF = 10000;
	let liftedEdges = [], liftedNodes = [];
	// a weight edge; while the sweep lights it, it stands off the board, so the products being summed show
	function edge(a, b, colour, alpha, width, lit) {
		if (lit) liftedEdges.push([a, b, colour, alpha, width]);
		else line(a, b, colour, alpha, width);
	}
	// a weight w's edge in a bundle, x the input it multiplies: lit, plain and thick; unlit, faint at rest, then as
	// strong as its product against the bundle's top, by on, how far the sweep has come and how lit the board is
	function weightEdge(a, b, w, x, lit, on, top, rest = 0.05, gain = 0.4, litWidth = 2.2) {
		edge(a, b, sign(w), lit ? LIT : rest + on * gain * Math.abs(x * w) / top, lit ? litWidth : 0.8, lit);
	}
	// ends a bundle of edges: the lit ones over their shadows, and the alpha back to 1
	function flushEdges() {
		if (liftedEdges.length) {
			ctx.beginPath();
			liftedEdges.forEach(([a, b]) => { ctx.moveTo(a[0] - OFF, a[1]); ctx.lineTo(b[0] - OFF, b[1]); });
			ctx.globalAlpha = LIT;
			ctx.strokeStyle = '#000000';
			ctx.lineWidth = 2.2;
			shadowed('rgba(20,20,50,0.45)', 4, OFF + 1.5, 2.5, () => ctx.stroke());
			liftedEdges.forEach(e => line(...e));
			liftedEdges = [];
		}
		ctx.globalAlpha = 1;
	}
	function poly(pts, fill, stroke, width) {
		ctx.beginPath();
		pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
		ctx.closePath();
		if (fill) { ctx.fillStyle = fill; ctx.fill(); }
		if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
	}
	const onScreen = (p, margin = 30) => p[1] > -margin && p[1] < H + margin;
	// how far a sweep inside a step has come: `at` is its progress over the window [a, b]
	// of the move into that step, `live` whether it is lighting up right now
	const sweep = (s, k) => ({
		at: (step, a, b) => s >= step ? 1 : s === step - 1 ? clamp((k - a) / (b - a)) : 0,
		live: (step, a, b) => s === step - 1 && k >= a && k <= b + 0.04,
	});

	function draw() {
		if (!W) return;
		ctx.fillStyle = C.paper;
		ctx.fillRect(0, 0, W, H);
		const [stop, u] = stopAt(tau);
		let step = stop;
		if (!matrices) step = Math.min(stop, drawScene(...moveAt(Math.max(0, tau))));
		else if (stop > 0) drawMatrices(stop, u);
		else drawLookup(stop === SETUP ? 0 : u);
		if (tau < SETUP + 0.1) {
			ctx.globalAlpha = 1 - (tau - SETUP) * 10;
			write('scroll in this pane, or press Run ▾', W / 2, H - 10, `bold 11px ${FACE}`, C.navy, 'center', 'bottom');
			ctx.globalAlpha = 1;
		}
		// the seek field filled as far through the pass as the token is
		place.style.setProperty('--at', Math.round(shareOf(tau) * place.clientWidth) + 'px');
		// the side pane is rebuilt after the frame, not in it, and once for a scroll that crosses several steps
		if (step !== lastStep) {
			lastStep = step;
			clearTimeout(explainTimer);
			explainTimer = setTimeout(() => explain(lastStep), 60);
		}
		if (atEnd() !== ended) { ended = !ended; tell(); }
	}
	// the cubes; returns the step its labels follow, the nearer one
	function drawScene(s, k) {
		placeBoards();
		const on = pitch < TURNED[1] / 2;
		if (on !== headOn) { headOn = on; sceneCache.clear(); } // the flat rows move (see FLAT)
		const cells = cellsAt(cur, s, k), SL = k > 0.5 ? s + 1 : s;
		placeCamera(s, k);
		drawRail();
		drawPanels(SL);
		drawOutlines();
		drawShadows(cells);
		drawNet(s, k, SL);
		drawProjections(s, k, SL);
		drawTurns(cells, s, k);
		drawMask(SL);
		drawAfterLayer();
		drawHead(s, k, SL);
		drawVeil();
		const hovered = drawCubes(cells);
		drawPanelHeadings(SL);
		if (hovered) hovered.forEach(q => poly(q, null, C.gold, 2.4));
		drawNames();
		drawWallLabels(SL);
		return SL;
	}

	// the residual stream: a rail down the left, a tick into x, h and y, a ⊕ where a sum lands
	function drawRail() {
		const top = project(RAILX, 0.5, 0), end = project(RAILX, -AFTER_Y, 0);
		line(top, end, '#c9c4cc', 1, 3);
		['x', 'h', 'y'].forEach(b => line(project(RAILX, -(WALLS[b].top + 3), 0), project(-0.1, -(WALLS[b].top + 3), 0), '#c9c4cc', 1, 1.5));
		['h', 'y'].forEach(b => {
			const c = project(SUM_X, -(WALLS[b].top + 3), 0);
			ctx.beginPath(); ctx.arc(c[0], c[1], 7, 0, 2 * Math.PI);
			ctx.fillStyle = '#ffffff'; ctx.fill();
			ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.stroke();
			ctx.beginPath(); ctx.moveTo(c[0] - 4, c[1]); ctx.lineTo(c[0] + 4, c[1]); ctx.moveTo(c[0], c[1] - 4); ctx.lineTo(c[0], c[1] + 4); ctx.stroke();
		});
		const at = project(RAILX, -(WALLS.h.top - 4), 0);
		ctx.save();
		ctx.translate(at[0] - 7, at[1]);
		ctx.rotate(-Math.PI / 2);
		write('residual stream', 0, 0, `10px ${FACE}`, '#8a848f', 'center', 'alphabetic', false);
		ctx.restore();
	}
	// after the layer: the rail turns into the LM head's input
	function drawAfterLayer() {
		const a = project(RAILX, -AFTER_Y, 0), b = project(RAILX, -HY.in, 0), c = project(NX.in(0) - 0.6, -HY.in, 0);
		ctx.setLineDash([4, 4]);
		ctx.strokeStyle = '#b8b3bc'; ctx.lineWidth = 2;
		ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
		ctx.setLineDash([]);
		// beside y's last rows, where the next layer would take y as its x
		const y = WALLS.y;
		[[T - 2, 'then 31 more layers in Mixtral;'], [T - 1, 'this toy has one']].forEach(([row, str]) => {
			const p = project(y.x + y.w + 0.7, -(y.top + row + 0.5), 0);
			write(str, p[0], p[1], `italic 11px ${FACE}`, '#8a848f');
		});
	}
	// dashed outlines: each wall's room for six tokens
	function drawOutlines() {
		ctx.setLineDash([3, 3]);
		Object.values(WALLS).forEach(w => {
			const q = [[0.08, 0.08], [w.w - 0.08, 0.08], [w.w - 0.08, T - 0.08], [0.08, T - 0.08]].map(([i, t]) => project(w.x + i * w.u, -(w.top + t * w.u), HS * w.u));
			if (q.every(p => p[1] < -40) || q.every(p => p[1] > H + 40)) return;
			poly(q, null, 'rgba(0,0,0,0.15)', 0.8);
		});
		ctx.setLineDash([]);
	}
	// a rounded rectangle, added to the current path
	const roundRect = (x, y, w, h, r) => { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
	// draw flat on the plane z. The projection is orthographic, so a plane reaches the screen through one affine
	// transform; under it, coordinates are pixels of the plane (u() turns scene units into them), y down
	function onPlane(z, fn) {
		const o = project(0, 0, z), ex = project(1, 0, z), ey = project(0, -1, z);
		ctx.save();
		ctx.transform((ex[0] - o[0]) / S, (ex[1] - o[1]) / S, (ey[0] - o[0]) / S, (ey[1] - o[1]) / S, o[0], o[1]);
		fn(v => v * S);
		ctx.restore();
	}
	// text on the board behind the scene point (x, y), in the board's own plane, so it turns with the board as its
	// heading does; lines is [str, dy in the plane's pixels, font, colour], each from the point
	function onBoard(x, y, lines) {
		onPlane(backAt(y), u => lines.forEach(([str, dy, font, colour]) => write(str, u(x), u(-y) + dy, font, colour)));
	}
	// a board's rectangle, on its plane (u turns scene units into the plane's pixels), and whether it is on screen
	const board = (c, u) => [u(c.x0), u(c.y0), u(c.x1 - c.x0), u(c.y1 - c.y0)];
	const boardOnScreen = c => project(c.x1, -c.y1, c.z)[1] >= -20 && project(c.x0, -c.y0, c.z)[1] <= H + 40;
	// each component is a white board on the back plane, with a hairline and a little shadow, a touch more while the
	// token is inside it
	function drawPanels(SL) {
		CASES.filter(boardOnScreen).forEach(c => onPlane(c.z, u => {
			const on = caseOn(c, SL);
			ctx.fillStyle = rgb(fade(WHITE, on ? 0.15 : 0.6));
			shadowed(on ? 'rgba(30,40,80,0.15)' : 'rgba(30,40,80,0.10)', on ? 14 : 10, 0, on ? 5 : 3, () => ctx.fillRect(...board(c, u)));
			ctx.strokeStyle = rgba(INK, on ? 0.45 : 0.2);
			ctx.lineWidth = 1.2;
			ctx.strokeRect(...board(c, u));
		}));
	}
	// the back layer steps back: a veil of paper over each board and what is drawn on it so far (edges, nodes, the
	// mask); drawCubes pales the back layer's cubes the same way, and the front walls stay at full colour
	function drawVeil() {
		CASES.filter(boardOnScreen).forEach(c => onPlane(c.z, u => {
			ctx.fillStyle = rgba(PAPER, 0.42);
			ctx.fillRect(...board(c, u));
		}));
	}
	// each board's heading, over its top edge and in its plane, so it turns with the board: its name, then its sizes
	function drawPanelHeadings(SL) {
		CASES.forEach(c => {
			const on = caseOn(c, SL), p = project(c.x0, -c.y0, c.z), font = `bold 13px ${FACE}`;
			if (p[1] < -10 || p[1] > H + 40) return;
			onPlane(c.z, u => {
				write(c.name, u(c.x0), u(c.y0) - 10, font, on ? C.ink : C.dim);
				write(c.sub, u(c.x0) + measure(c.name, font) + 12, u(c.y0) - 9.5, `10px ${FACE}`, on ? C.mute : C.faint);
			});
		});
	}

	// soft shadows, never much: each cube's footprint cast down and right onto the back plane, a little farther for
	// the nearer head layer. One path for all of them, drawn off the canvas so only its blurred shadow lands
	const SHADOW = 'rgba(30,30,60,0.14)';
	function drawShadows(cells) {
		ctx.beginPath();
		cells.forEach(c => {
			if (c.ghost || c.hollow || c.op < 0.5 || c.sc < 0.5) return;
			const z = backAt(c.y), d = 0.15 + 0.08 * (c.z - z), x = c.x + d, y = c.y - d, h = HS * c.sc * c.u;
			const q = [project(x - h, y + h, z), project(x + h, y + h, z), project(x + h, y - h, z), project(x - h, y - h, z)];
			if (!onScreen(q[0], 60)) return;
			q.forEach((pt, i) => (i ? ctx.lineTo(pt[0] - OFF, pt[1]) : ctx.moveTo(pt[0] - OFF, pt[1])));
			ctx.closePath();
		});
		ctx.fillStyle = '#000000';
		shadowed(SHADOW, 6, OFF, 0, () => ctx.fill());
	}

	// the cubes, far to near; faces take their shade from one light. Returns the hovered cube's faces.
	const CORNERS = range(8).map(k => [(k & 1) ? 1 : -1, (k & 2) ? 1 : -1, (k & 4) ? 1 : -1]);
	const FACES = [[[1, 0, 0], [1, 3, 7, 5]], [[-1, 0, 0], [0, 4, 6, 2]], [[0, 1, 0], [2, 6, 7, 3]], [[0, -1, 0], [0, 1, 5, 4]], [[0, 0, 1], [4, 5, 7, 6]], [[0, 0, -1], [0, 2, 3, 1]]];
	const LIGHT = (() => { const l = [-0.35, 0.75, 0.6], n = Math.hypot(...l); return l.map(v => v / n); })();
	function drawCubes(cells) {
		// a cube's corners on screen, by its half-size; cubes at rest share two sizes
		const corners = new Map();
		const offsets = h => { if (!corners.has(h)) corners.set(h, CORNERS.map(q => { const r = rotate(q[0] * h, q[1] * h, q[2] * h); return [S * r[0], -S * r[1]]; })); return corners.get(h); };
		const visible = FACES.map(([n, idx]) => {
			const r = rotate(...n);
			return { idx, front: r[2] > 0.002, shade: 0.66 + 0.34 * Math.max(0, r[0] * LIGHT[0] + r[1] * LIGHT[1] + r[2] * LIGHT[2]) };
		}).filter(f => f.front);
		const list = [];
		cells.forEach((c, id) => {
			if (c.op <= 0.01 || c.sc <= 0.02) return;
			const p = project(c.x, c.y, c.z);
			if (onScreen(p)) list.push({ id, c, p });
		});
		list.sort((a, b) => a.p[2] - b.p[2]);
		faces = [];
		let hovered = null;
		list.forEach(({ id, c, p }) => {
			const off = offsets(HS * c.sc * c.u);
			const quads = visible.map(f => f.idx.map(i => [p[0] + off[i][0], p[1] + off[i][1]]));
			const strong = c.fade < 0.3;
			ctx.globalAlpha = Math.min(1, c.op);
			if (c.hollow) {
				ctx.setLineDash([2, 2]);
				visible.forEach((f, n) => poly(quads[n], null, `rgba(0,0,0,${c.fade < 0.3 ? 0.45 : 0.22})`, 0.7));
				ctx.setLineDash([]);
			} else {
				const col = FRONT.includes(c.b) || c.rail ? c.col : fade(c.col, BACK_FADE);
				visible.forEach((f, n) => poly(quads[n], rgb(col.map(v => Math.round(v * f.shade))), strong ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.1)', strong ? 0.8 : 0.6));
			}
			ctx.globalAlpha = 1;
			if (!c.ghost) {
				faces.push({ id, c, pts: quads });
				if (id === hoverKey) hovered = quads;
			}
		});
		return hovered;
	}

	// a node of a network: white until the sweep reaches it, then its value's colour. Drawn by flushNodes; one
	// that nothing goes through fades back by op and casts no shadow
	function drawNode(p, r, val, max, fill, id, on, hit, op = 1) {
		liftedNodes.push({ p, r, id, op, fill: fill > 0 ? rgb(fade(valueColour(val, max), 1 - fill)) : '#ffffff', stroke: on || fill > 0 ? C.ink : C.dim });
		nodeHits.push({ id, ...hit, val, fill, x: p[0], y: p[1], r: Math.max(r, 6) });
	}
	function flushNodes() {
		const disc = (n, r) => { ctx.beginPath(); ctx.arc(n.p[0], n.p[1], r, 0, 2 * Math.PI); };
		ctx.beginPath();
		liftedNodes.forEach(n => { if (n.op === 1) { ctx.moveTo(n.p[0] - OFF + n.r, n.p[1]); ctx.arc(n.p[0] - OFF, n.p[1], n.r, 0, 2 * Math.PI); } });
		ctx.fillStyle = '#000000';
		shadowed('rgba(30,30,60,0.30)', 6, OFF + 1, 3, () => ctx.fill()); // lifted clearly off the board
		liftedNodes.forEach(n => {
			ctx.globalAlpha = n.op;
			disc(n, n.r);
			ctx.fillStyle = n.fill; ctx.fill();
			ctx.lineWidth = 1; ctx.strokeStyle = n.stroke; ctx.stroke();
			ctx.globalAlpha = 1;
			if (n.id === hoverKey) { disc(n, n.r + 2.5); ctx.strokeStyle = C.gold; ctx.lineWidth = 2.4; ctx.stroke(); }
		});
		liftedNodes = [];
	}
	// a label to the right of the experts or the LM head, on its board: a name over its Mixtral size
	function sideLabel(y, name, sub, on) {
		onBoard(FX + NETW + 0.9, -y, [[name, sub ? -7 : 0, `bold 12.5px ${FACE}`, on ? C.ink : C.dim],
			...(sub ? [[sub, 7, `10px ${FACE}`, on ? C.mute : C.faint]] : [])]);
	}
	// the largest |input × weight| over a bundle, so brightness is relative
	const brightest = (u, Wm) => { let m = 1e-9; u.forEach((ui, i) => Wm[i].forEach(w => { m = Math.max(m, Math.abs(ui * w)); })); return m; };

	// the experts, drawn as the networks they are: every weight an edge, lit by input × weight as the sweep passes.
	// The router's edges come first, into a score for each expert; then only the two experts it picks are run. The
	// other six keep their weights, but nothing goes through them
	function drawNet(s, k, SL) {
		nodeHits = [];
		const t = TOK[cur], { at, live } = sweep(s, k);
		const on = SL >= ST.norm2 && SL <= ST.down, fm = on ? 1 : 0.5;
		const P = (kind, i) => project(...netPos(kind, i));
		if (P('out', 0)[1] < -30 || P('in', 0)[1] > H + 30) return;
		const pin = range(D).map(f => P('in', f)), pout = range(D).map(f => P('out', f)), pr = range(NE).map(e => P('r', e));
		const pg = range(NN).map(n => P('g', n)), pu = range(NN).map(n => P('u', n)), pm = range(NN).map(n => P('m', n));
		// the pick, as far as it has come; the neurons of the two picked experts, in their order; what each one holds
		const picked = at(ST.route, 0.8, 0.95), slot = n => t.top.indexOf(Math.floor(n / FE));
		const run = range(NN).filter(n => slot(n) >= 0), rec = n => t.ex[slot(n)];
		const rest = n => slot(n) < 0 ? 0.05 - 0.03 * picked : 0.05; // an unlit edge; a passed-over expert's fades back
		const cr = brightest(t.hn, model.Wg), mm = Math.max(1e-9, ...t.ex.flatMap(x => x.m.map(Math.abs)));
		const most = f => Math.max(...t.ex.map(f));
		const c1 = most(x => brightest(t.hn, model.EX[x.e].W1)), c3 = most(x => brightest(t.hn, model.EX[x.e].W3));
		const c2 = most((x, n) => brightest(x.m.map(v => v * t.G[n]), model.EX[x.e].W2));
		const hovE = [];
		// each expert's box, on the front plane; the two the router opens are shaded
		onPlane(0, u => range(NE).forEach(e => {
			const open = t.top.includes(e) ? picked : 0;
			ctx.beginPath();
			roundRect(u(EX0(e) - 0.14), u(NY.g - 0.75), u(EW + 0.28), u(NY.m - NY.g + 1.4), u(0.3));
			if (open) { ctx.fillStyle = rgba(INK, 0.1 * open); ctx.fill(); }
			ctx.setLineDash(open ? [] : [3, 3]);
			ctx.strokeStyle = open ? rgba(INK, (0.3 + 0.4 * fm) * open) : 'rgba(0,0,0,0.16)';
			ctx.lineWidth = 1;
			ctx.stroke();
			ctx.setLineDash([]);
		}));
		// the router: W_g's edges into a score for each expert
		for (let e = 0; e < NE; e++) {
			const a0 = 0.32 + 0.4 * e / NE, done = at(ST.route, a0, a0 + 0.05), lit = live(ST.route, a0, a0 + 0.05);
			for (let f = 0; f < D; f++) {
				const w = model.Wg[f][e], id = `wg|0|${f}|${e}`;
				if (id === hoverKey) hovE.push([pin[f], pr[e]]);
				weightEdge(pin[f], pr[e], w, t.hn[f], lit, done * fm, cr);
			}
		}
		// W3 edges into the value nodes, then W1 edges into the gate nodes
		[['w3', 1, 'W3', pu, c3], ['w1', 0, 'W1', pg, c1]].forEach(([b, h, Wn, dst, cm]) => {
			for (let n = 0; n < NN; n++) {
				const ri = run.indexOf(n), a0 = 0.3 + 0.6 * Math.max(0, ri) / run.length;
				const done = ri < 0 ? 0 : at(ST.gateUp, a0, a0 + 0.07), lit = ri >= 0 && live(ST.gateUp, a0, a0 + 0.07);
				for (let f = 0; f < D; f++) {
					const w = model.EX[Math.floor(n / FE)][Wn][f][n % FE], id = `${b}|${h}|${f}|${n}`;
					if (id === hoverKey) hovE.push([pin[f], dst[n]]);
					weightEdge(pin[f], dst[n], w, t.hn[f], lit, done * fm, cm, rest(n));
				}
			}
		});
		// each neuron: gate and value meet in the product node
		for (let n = 0; n < NN; n++) {
			const ri = run.indexOf(n), a0 = 0.15 + 0.7 * Math.max(0, ri) / run.length;
			const done = ri < 0 ? 0 : at(ST.swiglu, a0, a0 + 0.12), lit = ri >= 0 && live(ST.swiglu, a0, a0 + 0.12);
			const alpha = lit ? 0.95 : (ri < 0 ? 0.14 - 0.08 * picked : 0.14) + done * fm * 0.75 * Math.abs(rec(n)?.m[n % FE] ?? 0) / mm;
			line(pg[n], pm[n], '#45404a', alpha, lit ? 1.6 : 1);
			line(pu[n], pm[n], '#45404a', alpha, lit ? 1.6 : 1);
		}
		// W2 edges into the outputs, each picked expert's scaled by its weight from the router
		for (let j = 0; j < D; j++) {
			const a0 = 0.1 + 0.75 * j / D, done = at(ST.down, a0, a0 + 0.08), lit = live(ST.down, a0, a0 + 0.08);
			for (let n = 0; n < NN; n++) {
				const w = model.EX[Math.floor(n / FE)].W2[n % FE][j], id = `w2|0|${j}|${n}`, x = rec(n);
				if (id === hoverKey) hovE.push([pm[n], pout[j]]);
				if (!x) { line(pm[n], pout[j], sign(w), rest(n), 0.8); continue; }
				weightEdge(pm[n], pout[j], w, t.G[slot(n)] * x.m[n % FE], lit, done * fm, c2);
			}
		}
		flushEdges();
		hovE.forEach(([a, b]) => line(a, b, C.gold, 1, 2.6));
		// the router opens the two boxes
		t.top.forEach(e => line(pr[e], project(NX.r(e), -(NY.g - 0.75), 0), rgb(INK), picked, 2));
		ctx.globalAlpha = 1;
		// the nodes fill as the sweep reaches them
		const node = (kind, i, p, val, fill, id, op) => drawNode(p, NR[kind] * S, val, 3, fill, id, on, { kind, i }, op);
		const inDone = at(ST.route, 0.18, 0.3);
		for (let f = 0; f < D; f++) node('in', f, pin[f], t.hn[f], inDone, `hc|0|${cur}|${f}`);
		for (let e = 0; e < NE; e++) { const a0 = 0.32 + 0.4 * e / NE; node('r', e, pr[e], t.r[e], at(ST.route, a0 + 0.02, a0 + 0.07), `r|0|${cur}|${e}`); }
		for (let n = 0; n < NN; n++) {
			const ri = run.indexOf(n), c = n % FE, x = rec(n);
			if (!x) { ['g', 'u', 'm'].forEach(kind => node(kind, n, P(kind, n), 0, 0, `${kind}|${kind === 'u' ? 1 : 0}|${cur}|${n}`, 1 - 0.55 * picked)); continue; }
			const a0 = 0.3 + 0.6 * ri / run.length, d = at(ST.gateUp, a0 + 0.02, a0 + 0.07), b0 = 0.15 + 0.7 * ri / run.length;
			node('g', n, pg[n], x.g[c], d, `g|0|${cur}|${n}`);
			node('u', n, pu[n], x.u[c], d, `u|1|${cur}|${n}`);
			node('m', n, pm[n], x.m[c], at(ST.swiglu, b0, b0 + 0.12), `m|0|${cur}|${n}`);
		}
		for (let j = 0; j < D; j++) { const a0 = 0.1 + 0.75 * j / D; node('out', j, pout[j], t.f[j], at(ST.down, a0, a0 + 0.08), `fc|0|${cur}|${j}`); }
		flushNodes();
		// the two picked: a ring and the weight each one gets
		if (picked > 0) {
			ctx.globalAlpha = picked;
			t.top.forEach((e, n) => {
				ctx.beginPath();
				ctx.arc(pr[e][0], pr[e][1], NR.r * S + 3, 0, 2 * Math.PI);
				ctx.strokeStyle = rgb(INK);
				ctx.lineWidth = 2;
				ctx.stroke();
				write(`× ${t.G[n].toFixed(2)}`, pr[e][0], pr[e][1] - NR.r * S - 5, `bold 10.5px ${FACE}`, C.ink, 'center', 'bottom');
			});
			ctx.globalAlpha = 1;
		}
		range(NE).forEach(e => {
			const p = project(NX.r(e), -(NY.m + 1.25), 0), open = picked > 0 && t.top.includes(e);
			write(`expert ${e}`, p[0], p[1], `${open ? 'bold ' : ''}9px ${FACE}`, open ? C.ink : on ? C.mute : C.faint, 'center');
		});
		sideLabel(NY.in, 'ĥ · 8 inputs', '4,096 in Mixtral', on);
		sideLabel(NY.r - 0.4, 'r · router scores', 'W_g, 8 × 8 edges', on);
		sideLabel((NY.r + NY.g) / 2 - 0.2, 'W1 and W3', '8 × 3 edges an expert', on);
		sideLabel(NY.g, 'g · gates', 'fed by W1', on);
		sideLabel(NY.u + 0.3, 'u · values', 'fed by W3', on);
		sideLabel(NY.m, 'm = SiLU(g) ⊙ u', '14,336 each in Mixtral', on);
		sideLabel((NY.m + NY.out) / 2 + 0.4, 'W2, then × G', '3 × 8 edges an expert', on);
		sideLabel(NY.out, 'f · 8 outputs', '4,096 in Mixtral', on);
	}

	// attention's weights, drawn as the experts' are: every entry of Wq, Wk, Wv and Wo an edge between the walls
	function drawProjections(s, k, SL) {
		const t = TOK[cur], { at, live } = sweep(s, k);
		const bundleLabel = (x, y, name, sub, on) => {
			const p = project(x, y, 0);
			write(name, p[0], p[1], `bold 11px ${FACE}`, on ? C.ink : C.dim, 'center');
			write(sub, p[0], p[1] + 11, `9.5px ${FACE}`, on ? C.mute : C.faint, 'center');
		};
		const mid = b => { const w = WALLS[b]; return w.x + w.w * w.u / 2; }; // the middle of a wall's front layer
		// x̂ → q, k, v: from the token's row of x to each weight's flat row, which then folds into heads
		{
			const yt = -(WALLS.x.top + T), yb = -WALLS.q.top;
			if (project(0, yb, 0)[1] > -30 && project(0, yt, 0)[1] < H + 30) {
				const fm = SL === ST.qkv ? 1 : SL < ST.qkv ? 0 : 0.35, done = at(ST.qkv, ...SWEEP);
				const cm = Math.max(brightest(t.xn, model.Wq), brightest(t.xn, model.Wk), brightest(t.xn, model.Wv));
				const src = range(D).map(f => project(WALLS.x.x + f + 0.5, -(WALLS.x.top + cur + 1), 0));
				// each column lands on its cube of the weight's one flat row, before the row folds into heads
				[['q', model.Wq], ['k', model.Wk], ['v', model.Wv]].forEach(([b, Wm]) => {
					const n = Wm[0].length;
					for (let c = 0; c < n; c++) {
						const [fx, fy, fz] = flatPos(b, c), dst = project(fx, fy + WALLS[b].u / 2, fz), lit = live(ST.qkv, ...sweepWin(c, n));
						for (let f = 0; f < D; f++) {
							const w = Wm[f][c];
							weightEdge(src[f], dst, w, t.xn[f], lit, done * fm, cm, 0.04, 0.45, 2);
						}
					}
				});
				flushEdges();
				// each over its wall, so turned the three step down to the right as the walls' labels do
				[['Wq', 'q', '8 × 16 edges'], ['Wk', 'k', '8 × 8 edges'], ['Wv', 'v', '8 × 8 edges']].forEach(([name, b, sub]) => bundleLabel(mid(b), yt - 0.75, name, sub, SL === ST.qkv));
			}
		}
		// o → o Wo: from o's flat row to the top of h's columns
		{
			const yt = -(WALLS.o.top + T * WALLS.o.u), yb = -WALLS.h.top;
			if (project(0, yb, 0)[1] > -30 && project(0, yt, 0)[1] < H + 30) {
				const fm = SL === ST.wo ? 1 : SL < ST.wo ? 0 : 0.35, done = at(ST.wo, ...MIX), cm = brightest(t.cat, model.Wo);
				// from o's flat row, the heads unfolded into one row of 16
				const src = range(NH * DH).map(c => { const [fx, fy, fz] = flatPos('o', c); return project(fx, fy - WALLS.o.u / 2, fz); });
				for (let f = 0; f < D; f++) {
					const dst = project(WALLS.h.x + f + 0.5, yb + 0.05, 0), lit = live(ST.wo, ...mixWin(f));
					for (let c = 0; c < NH * DH; c++) {
						const w = model.Wo[c][f];
						weightEdge(src[c], dst, w, t.cat[c], lit, done * fm, cm, 0.04, 0.45, 2);
					}
				}
				flushEdges();
				// under the flat row's right end, clear of the edges, which all run down and left from it to h
				bundleLabel(FLAT.o.x + NH * DH * WALLS.o.u + 1.5, FLAT.o.y - 1.4, 'Wo', '16 × 8 edges · the heads mix', SL === ST.wo);
			}
		}
	}

	// RoPE as R_t's edges, in the move into RoPE, from each pair of the copies before the turn (qb, kb) up to the same
	// pair of q and k: old entry e to new entry e2 with weight R[e][e2], so the straight edges are cos tθⱼ and the
	// crossing ones ±sin tθⱼ. An edge is as strong as its weight, so at position 0 only the straight ones show, and
	// pair 1 hardly crosses
	function drawTurns(cells, s, k) {
		if (s !== ST.qkv) return;
		const { at, live } = sweep(s, k), top = c => project(c.x, c.y + c.u / 2, c.z), bottom = c => project(c.x, c.y - c.u / 2, c.z);
		[['q', NH], ['k', NKV]].forEach(([b, nh]) => {
			for (let h = 0; h < nh; h++) for (let j = 0; j < DH / 2; j++) {
				const pair = id => [0, 1].map(e => cells.get(`${id}|${h}|${cur}|${2 * j + e}`)), before = pair(b + 'b'), after = pair(b);
				if (before.some(c => !c || !c.op) || after.some(c => !c)) continue;
				const ang = cur * THETA[j], cs = Math.cos(ang), sn = Math.sin(ang), R = [[cs, sn], [-sn, cs]];
				const lit = live(ST.rope, ...TURN[j]), done = at(ST.rope, ...TURN[j]) >= 1;
				if (!lit && !done) continue;
				before.forEach((o, e) => after.forEach((n, e2) => {
					const w = R[e][e2];
					edge(top(o), bottom(n), sign(w), (lit ? LIT : 0.35) * Math.abs(w) * o.op, lit ? 2 : 1, lit);
				}));
			}
		});
		flushEdges();
	}

	// the mask: the cells of a that no token reads, hatched, so the staircase of weights and the grey make the full
	// square. It is the same for every head, so it is drawn once, on the back layer, which nothing lies behind
	function drawMask(SL) {
		const { x, top, w: n, u } = WALLS.a, x0 = x + (NH - 1) * SX * u, z = HS * u - (NH - 1) * HZ;
		if (project(x0, -top, z)[1] < -40 || project(x0, -(top + T * u), z)[1] > H + 40) return;
		const on = SL === ST.scores || SL === ST.softmax;
		for (let t = 0; t < T; t++) {
			for (let j = t + 1; j < n; j++) {
				const q = [[j + 0.1, t + 0.1], [j + 0.9, t + 0.1], [j + 0.9, t + 0.9], [j + 0.1, t + 0.9]].map(([i, r]) => project(x0 + i * u, -(top + r * u), z));
				poly(q, on ? 'rgba(0,0,0,0.09)' : 'rgba(0,0,0,0.05)', on ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.14)', 0.6);
				ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); ctx.lineTo(q[2][0], q[2][1]); ctx.stroke();
			}
		}
		onBoard(x0 + (n + 0.6) * u, -(top + u), [['mask', 0, `bold 10px ${FACE}`, on ? C.ink : C.dim],
			['row t reads keys ≤ t', 11, `9px ${FACE}`, on ? C.mute : C.faint], ['grey is never read', 21, `9px ${FACE}`, on ? C.mute : C.faint]]);
	}

	// the LM head: z → logits → probabilities → one token
	function drawHead(s, k, SL) {
		const t = TOK[cur], { at, live } = sweep(s, k);
		const on = SL >= ST.finalNorm, fm = on ? 1 : 0.5;
		const P = (kind, i) => project(...headPos(kind, i));
		if (project(0, -HY.lab - 2, 0)[1] < -30 || project(0, -HY.in + 3, 0)[1] > H + 30) return;
		const pin = range(D).map(f => P('in', f)), pv = range(NV).map(j => P('voc', j));
		const cm = brightest(t.zn, model.WU), hovE = [];
		for (let j = 0; j < NV; j++) {
			const a0 = 0.1 + 0.75 * j / NV, done = at(ST.logits, a0, a0 + 0.04), lit = live(ST.logits, a0, a0 + 0.04);
			for (let f = 0; f < D; f++) {
				const w = model.WU[f][j], id = `wu|0|${f}|${j}`;
				if (id === hoverKey) hovE.push([pin[f], pv[j]]);
				weightEdge(pin[f], pv[j], w, t.zn[f], lit, done * fm, cm);
			}
		}
		flushEdges();
		hovE.forEach(([a, b]) => line(a, b, C.gold, 1, 2.6));
		const zDone = at(ST.finalNorm, 0.3, 0.45);
		for (let f = 0; f < D; f++) drawNode(pin[f], 0.42 * S, t.zn[f], 3, zDone, `z|0|${cur}|${f}`, on, { kind: 'zin', i: f });
		for (let j = 0; j < NV; j++) {
			const a0 = 0.1 + 0.75 * j / NV;
			drawNode(pv[j], 0.36 * S, t.logits[j], 4, at(ST.logits, a0 + 0.02, a0 + 0.06), `lg|0|${cur}|${j}`, on, { kind: 'voc', i: j });
		}
		flushNodes();
		// the probability bars, then the pick
		const grow = at(ST.pick, 0.05, 0.55), pick = at(ST.pick, 0.6, 0.78), pmax = Math.max(...t.probs);
		// a word over its p, every other one a line lower, so that neighbours never run into each other
		const ROW = 22;
		for (let j = 0; j < NV; j++) {
			const hgt = Math.max(0.04, 5.2 * t.probs[j] / pmax * grow), x = HXv(j);
			const q = [project(x - 0.32, -HY.bar, 0), project(x + 0.32, -HY.bar, 0), project(x + 0.32, -HY.bar - hgt, 0), project(x - 0.32, -HY.bar - hgt, 0)];
			const chosen = j === t.pick && pick > 0;
			poly(q, chosen ? C.navy : `rgba(0,0,128,${0.25 + 0.45 * fm})`, chosen ? `rgba(200,160,0,${pick})` : null, 2.4);
			const lp = project(x, -HY.lab, 0);
			lp[1] += (j % 2) * ROW;
			write(VOCAB[j], lp[0], lp[1], `${chosen ? 'bold ' : ''}10px ${FACE}`, chosen ? C.navy : on ? C.ink : C.dim, 'center');
			if (grow > 0.6) write(t.probs[j] >= 0.005 ? t.probs[j].toFixed(2) : '0', lp[0], lp[1] + 11, `8.5px ${FACE}`, C.mute, 'center');
			const bc = project(x, -HY.bar - Math.max(0.5, hgt) / 2, 0);
			nodeHits.push({ id: `lg|0|${cur}|${j}`, kind: 'bar', i: j, val: t.probs[j], fill: grow, x: bc[0], y: bc[1], r: Math.max(6, 0.32 * S) });
		}
		// the word that really comes next, marked under both lines of words, running right from it along their slope
		if (t.nextReal >= 0 && grow > 0) {
			onPlane(0, u => write('▲ next in the sentence', u(HXv(t.nextReal)) - 4, u(HY.lab) + 2 * ROW + 2, `8.5px ${FACE}`, C.red));
		}
		if (pick > 0) {
			const p = project(FX + NETW + 0.9, -(HY.bar + 2.4), 0);
			ctx.globalAlpha = pick;
			write(`next: “${VOCAB[t.pick]}”`, p[0], p[1], `bold 13px ${FACE}`, C.navy);
			write(`greedy, p = ${t.probs[t.pick].toFixed(2)}`, p[0], p[1] + 14, `10px ${FACE}`, C.mute);
			ctx.globalAlpha = 1;
		}
		sideLabel(HY.in, 'z · final RMSNorm', '4,096 in Mixtral', on);
		sideLabel((HY.in + HY.voc) / 2 + 0.2, 'W_U', '8 × 16 edges', on);
		sideLabel(HY.voc, 'logits', '32,000 in Mixtral', on);
	}

	// token names: to the right of x's rows, and to the left of a's rows, which are the queries
	function drawNames() {
		const small = `8.5px ${FACE}`;
		for (let t = 0; t < T; t++) {
			const colour = t === cur ? C.navy : t < cur ? C.mute : '#b8b3bc';
			const font = `${t === cur ? 'bold ' : t > cur ? 'italic ' : ''}12px ${FACE}`;
			const wordW = measure(WORDS[t], font), numW = measure(String(t), small);
			const px = project(WALLS.x.x + WALLS.x.w + 0.7, -(WALLS.x.top + t + 0.5), 0);
			if (onScreen(px, 10)) {
				write(WORDS[t], px[0], px[1], font, colour);
				write(String(t), px[0] + wordW + 1, px[1] + 3, small, colour);
			}
			const a = WALLS.a, pa = project(a.x - 0.35, -(a.top + (t + 0.5) * a.u), HS * a.u);
			if (onScreen(pa, 10)) {
				write(String(t), pa[0] - numW, pa[1] + 3, small, colour);
				write(WORDS[t], pa[0] - numW - 1 - wordW, pa[1], font, colour);
			}
		}
	}
	// the name over each wall, with its formula and its Mixtral size; some change with the step
	const wallLabel = (b, s) => ({
		x: s === ST.norm ? ['x̂', 'RMSNorm(x), this step', '4,096'] : ['x · input', 'the residual stream, into the layer', '4,096 a token'],
		q: s === ST.qkv ? ['q', 'x̂ Wq', '32 × 128'] : ['q′', 'RoPE(x̂ Wq)', '32 × 128'],
		k: s === ST.qkv ? ['k', 'x̂ Wk', '8 × 128'] : ['K′ cache', 'RoPE(x̂ Wk)', '8 × (t+1) × 128'],
		v: ['V cache', 'x̂ Wv', '8 × (t+1) × 128'],
		a: s === ST.scores ? ['scores', 'q′K′ᵀ ÷ √dₕ', '32 × (t+1)'] : ['a', 'softmax(q′K′ᵀ ÷ √dₕ)', '32 × (t+1)'],
		o: ['o', 'a V', '32 × 128'],
		h: s === ST.wo ? ['o Wo', 'concat(o) Wo, leaving attention', '4,096'] : s === ST.norm2 ? ['ĥ', 'RMSNorm(h), this step', '4,096'] : ['h · intermediate', 'x + attention', '4,096'],
		y: ['y · output', 'h + f, to layer 2', '4,096'],
	}[b]);
	// the residual stream's walls (in front) have their names facing the reader; the walls on the attention board
	// have theirs on the board, turned with it
	function drawWallLabels(SL) {
		Object.keys(WALLS).forEach(b => {
			const [name, formula, size] = wallLabel(b, SL), on = FOCUS[SL].includes(b), w = WALLS[b], front = FRONT.includes(b);
			const back = front ? 0 : NH - 1, x = w.x + back * SX * w.u, y = -w.top + 0.3, p = project(x, y, HS * w.u - back * HZ);
			if (p[1] < -10 || p[1] > H + 60) return;
			// k and v count the heads GQA keeps against multi-head attention's, whose empty layers show the rest
			const heads = b === 'k' || b === 'v' ? `${NKV} of MHA’s ${NH} heads` : '', up = heads ? 12 : 0;
			const lines = [[name, -32 - up, `bold 13px ${FACE}`, on ? C.ink : C.dim], [formula, -18 - up, `10.5px ${FACE}`, on ? C.ink : C.dim],
				['Mixtral ' + size, -5 - up, `10.5px ${FACE}`, on ? C.mute : C.faint], ...(heads ? [[heads, -5, `9px ${FACE}`, on ? C.mute : C.faint]] : [])];
			// on the board, from over the front layer's left end, so that the names stay clear of its right edge
			if (front) lines.forEach(([str, dy, font, colour]) => write(str, p[0], p[1] + dy, font, colour));
			else onBoard(w.x, y, lines);
		});
	}

	// ---- the maths: TeX helpers ---------------------------------------------------------
	const R = String.raw;
	let macros = {}; // the sizes and the token's values, by name (setMacros)
	const tex = (src, display) => window.katex
		? katex.renderToString(src, { displayMode: !!display, fleqn: true, throwOnError: false, strict: false, macros })
		: `<code>${esc(src)}</code>`;
	const mx = (src, cls) => `<div class="toy-mx${cls ? ' ' + cls : ''}">${tex(src, true)}</div>`;
	const note = html => `<p class="toy-mnote">${html}</p>`;
	// prose from the data file: $…$ is TeX
	const typeset = html => html.replace(/\$([^$]+?)\$/g, (_, t) => tex(t));
	// with **bold**
	const md = s => typeset(s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'));
	const points = list => `<ul class="toy-pts">${list.map(s => `<li>${md(s)}</li>`).join('')}</ul>`;
	// the toy against Mixtral 8x7B, a row a quantity
	const scale = rows => `<table class="toy-scale"><thead><tr><th></th><th>toy</th><th>Mixtral 8x7B</th></tr></thead><tbody>`
		+ rows.map(r => `<tr>${r.map(c => `<td>${typeset(c)}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
	const num = (v, d = 2) => { const s = Math.abs(v).toFixed(d); return (v < 0 && +s !== 0 ? '-' : '') + s; };
	const par = (v, d = 2) => num(v, d)[0] === '-' ? `(${num(v, d)})` : num(v, d);
	const rowv = (vals, d = 2, split = 0) => R`\bigl(` + vals.map((v, i) => (i === 0 ? '' : split && i % split === 0 ? R`\;\big|\;` : R`,\,`) + num(v, d)).join('') + R`\bigr)`;
	const prods = (a, b, da = 2, db = 1) => a.map((v, i) => R`${par(v, da)}\cdot ${par(b[i], db)}`);
	const chunk = (terms, per) => { const L = []; for (let i = 0; i < terms.length; i += per) L.push(terms.slice(i, i + per).join(' + ')); return L; };
	const aligned = rows => R`\begin{aligned}` + rows.map(([l, r]) => `${l} &${r}`).join(R` \\[2pt] `) + R`\end{aligned}`;
	// a sum written out: its definition, the terms `per` to a line, then the value
	const sumRows = (lhs, def, terms, per, res, d = 2) => [[lhs, `= ${def}`], ...chunk(terms, per).map((l, i) => ['', (i ? R`\quad + ` : '= ') + l]), ['', R`\approx ` + num(res, d)]];
	const word = w => w[0] === '<' ? R`\texttt{` + w.replace('<', R`\textless{}`).replace('>', R`\textgreater{}`) + '}' : R`\text{` + w + '}';
	const argmax = a => a.indexOf(Math.max(...a));
	const argabs = a => a.reduce((best, v, i) => Math.abs(v) > Math.abs(a[best]) ? i : best, 0);
	const repeatKV = v => range(NH).flatMap(n => v.slice(kvOf(n) * DH, kvOf(n) * DH + DH)); // a key-value row, a copy for each query head
	// RMSNorm: the sum of squares, the rms, the division
	const rmsRows = (b, p, u, d, rms, out, gain) => {
		const sq = u.map(v => `${par(v, d)}^2`), sum = u.reduce((a, v) => a + v * v, 0), rel = d === 1 ? '=' : R`\approx`;
		return mx(aligned([
			[R`\textstyle\sum_i ${b}_{${p},i}^2`, '= ' + sq.slice(0, 4).join(' + ')],
			['', R`\quad + ` + sq.slice(4).join(' + ') + ` ${rel} ${num(sum)}`],
			[R`\operatorname{rms}(${b}_{${p}})`, R`= \sqrt{${num(sum)}/8 + 10^{-5}} \approx ${num(rms, 3)}`],
			[`${out}_{${p}}`, R`= ${b}_{${p}} / ${num(rms, 3)} \odot ${gain}`],
		])) + note(`${tex(gain + ' = 1')} in the toy, so ${tex(R`\operatorname{rms}(${out}_{${p}}) = 1`)} afterwards, up to ${tex(R`\varepsilon`)}.`);
	};
	// column addition for the residual: two rows and their sum, entries lined up
	const colAdd = (a, b, c) => mx(R`\begin{array}{rrc` + 'r'.repeat(D) + '}'
		+ [[' ', ...a], ['+', ...b]].map(([sg, l, rel, v, d]) => `${sg} & ${l} & ${rel} & ` + v.map(x => num(x, d)).join(' & ')).join(R` \\ `)
		+ R` \\ \hline & ${c[0]} & ${c[1]} & ` + c[2].map(x => num(x, 2)).join(' & ') + R`\end{array}`, 'tight');
	// the head and key the derivation follows: a repeated word if there is one (it shows RoPE at work), else the strongest key
	const focusKey = p => {
		let j1 = -1, j2 = -1;
		for (let j = p; j >= 0 && j1 < 0; j--) { const i = WORDS.indexOf(WORDS[j]); if (i < j) { j1 = i; j2 = j; } }
		const most = f => argmax(range(NH).map(f));
		if (j1 >= 0) return { nh: most(h => Math.abs(TOK[p].heads[h].sc[j2] - TOK[p].heads[h].sc[j1])), j: j2, j1 };
		const nh = most(h => Math.max(...TOK[p].heads[h].w));
		return { nh, j: argmax(TOK[p].heads[nh].w), j1: -1 };
	};

	// ---- the example: one entry of the current step, worked in the token's values --------------
	function numbers(p, s) {
		const t = TOK[p], V = VOCAB;
		const by = {
			[ST.arrive]: () => {
				const i = WORDS.indexOf(WORDS[p]);
				return mx(aligned([[`x_{${p}}`, R`= E_{${word(WORDS[p])}}`], ['', '= ' + rowv(t.x, 1)]]))
					+ (i < p ? note(`${tex(`x_{${p}} = x_{${i}}`)}: same word, same row. The embedding knows the word, not the position; position enters later, through RoPE, in step (4).`) : '');
			},
			[ST.norm]: () => rmsRows('x', p, t.x, 1, t.rms, R`\hat x`, R`\gamma_1`),
			[ST.qkv]: () => {
				const c = argabs(t.q);
				return mx(aligned(sumRows(`q_{${p},${c}}`, R`\textstyle\sum_i \hat x_{${p},i}\,(W_q)_{i,${c}}`, prods(t.xn, model.Wq.map(r => r[c])), 3, t.q[c])))
					+ note(`Entry ${c} of ${tex(`q_{${p}}`)}, its largest in magnitude. Every entry of ${tex('q')}, ${tex('k')} and ${tex('v')} is such a sum over all 8 entries of ${tex(R`\hat x`)}, 32 sums in all. The fold then puts entry ${c} in head ${Math.floor(c / DH)}, as its entry ${c % DH}.`);
			},
			[ST.rope]: () => {
				const c = Math.cos(p), sn = Math.sin(p), [a, b] = t.q, [a2, b2] = t.qr, slow = p * THETA[1];
				return mx(aligned([
					[R`t\,\theta`, R`= ${p}\cdot(1,\ 0.001) = (${p},\ ${num(slow, 3)})\ \text{rad}`],
					[R`(q'_{${p},0},\ q'_{${p},1})`, R`= (q_{${p},0},\ q_{${p},1})\; R(${p})`],
					['', R`= (${num(a)},\ ${num(b)}) \begin{pmatrix} ${num(c)} & ${num(sn)} \\ ${num(-sn)} & ${num(c)} \end{pmatrix}`],
					['', R`\approx (${num(a2)},\ ${num(b2)})`],
				])) + note(`Pair 0 of head 0. A turn keeps length: ${tex(R`\lVert(q_{${p},0},\, q_{${p},1})\rVert = \lVert(q'_{${p},0},\, q'_{${p},1})\rVert \approx ${num(Math.hypot(a, b))}`)}. ${p ? `Pair 1 turns by only ${num(slow, 3)} rad: Mixtral’s base of 1,000,000 makes it ten times slower than LLaMA’s 10,000 would, ${num(p * 0.01)}.` : `At position 0 nothing turns: ${tex('R(0)')} is the identity.`}`);
			},
			[ST.cache]: () => {
				const stack = (M, r) => p ? R`\begin{bmatrix} ${M}_{<${p}} \\ ${r}_{${p}} \end{bmatrix}` : `${r}_{0}`;
				return mx(aligned([
					[R`K'_{\le ${p}}`, R`= ${stack("K'", "k'")},\quad V_{\le ${p}} = ${stack('V', 'v')}`],
					[`k'_{${p}}`, R`\approx ` + rowv(t.kr, 2, 4)],
					[`v_{${p}}`, R`\approx ` + rowv(t.v, 2, 4)],
				])) + note(p ? `Rows ${tex(R`0, \dots, ${p - 1}`)} came from earlier passes. Row ${p} is new, and stays for every later token.` : 'The cache was empty: row 0 is its first.');
			},
			[ST.repeat]: () => mx(aligned([
				[`k'_{${p}}`, R`\approx ` + rowv(t.kr, 2, 4)],
				[`k'_{${p}}C`, R`= \big[\,k'^{(0)}_{${p}},\ k'^{(0)}_{${p}},\ k'^{(1)}_{${p}},\ k'^{(1)}_{${p}}\,\big]`],
			])) + note(`Each block row of ${tex('C')} copies one key-value head into the places of its group’s two query heads, and ${tex(`v_{${p}}C`)} alike.`),
			[ST.scores]: () => {
				const { nh, j, j1 } = focusKey(p), g = kvOf(nh), hd = t.heads[nh], hs = `^{(${nh})}`, gs = `^{(${g})}`;
				const pr = prods(t.qr.slice(nh * DH, nh * DH + DH), TOK[j].kr.slice(g * DH, g * DH + DH), 2, 2);
				return mx(aligned([
					[`s${hs}_{${p},${j}}`, R`= \tfrac{1}{\sqrt{4}}\; q'${hs}_{${p}} \cdot k'${gs}_{${j}}`],
					['', R`= \tfrac12\big(` + pr.slice(0, 2).join(' + ')],
					['', R`\quad + ` + pr.slice(2).join(' + ') + R`\big)`],
					['', R`\approx ${num(hd.sc[j])}`],
					...(j1 >= 0 ? [[`s${hs}_{${p},${j1}}`, R`\approx ${num(hd.sc[j1])}`]] : []),
				])) + note(`Query heads ${g * GRP} and ${g * GRP + 1} both read key head ${g}.`
					+ (j1 >= 0 ? ` ${tokHtml(j1)} and ${tokHtml(j)} are one word, so ${tex(`k_{${j1}} = k_{${j}}`)} before RoPE. Their scores differ only through the offsets, ${tex(`${p} - ${j1} = ${p - j1}`)} and ${tex(`${p} - ${j} = ${p - j}`)}.` : ''));
			},
			[ST.softmax]: () => {
				const { nh, j } = focusKey(p), hd = t.heads[nh], hs = `^{(${nh})}`, e = hd.sc.map(Math.exp);
				return mx(aligned([
					[`a${hs}_{${p},${j}}`, R`= \dfrac{e^{s${hs}_{${p},${j}}}}{\sum_{i=0}^{${p}} e^{s${hs}_{${p},i}}}`],
					['', R`= \dfrac{${num(e[j])}}{${e.map(v => num(v)).join(' + ')}}`],
					['', R`\approx ${num(hd.w[j])}`],
				])) + note(`Head ${nh}, key ${tokHtml(j)}. The row of ${tex(`a${hs}_{${p}}`)} sums to 1.`);
			},
			[ST.blend]: () => {
				const { nh } = focusKey(p), g = kvOf(nh), hd = t.heads[nh], hs = `^{(${nh})}`, i = argabs(hd.o);
				return mx(aligned(sumRows(`o${hs}_{${p},${i}}`, R`\textstyle\sum_{j=0}^{${p}} a${hs}_{${p},j}\; v^{(${g})}_{j,${i}}`, prods(hd.w, TOK.slice(0, p + 1).map(r => r.v[g * DH + i]), 2, 2), 3, hd.o[i])))
					+ note(`Every weight of ${tex(`a${hs}_{${p}}`)} meets its own row of ${tex(`V^{(${g})}`)}, the value head that heads ${g * GRP} and ${g * GRP + 1} share.`);
			},
			[ST.wo]: () => {
				const c = argabs(t.att);
				return mx(aligned(sumRows(`(o_{${p}}W_o)_{${c}}`, R`\textstyle\sum_i o_{${p},i}\,(W_o)_{i,${c}}`, prods(t.cat, model.Wo.map(r => r[c])), 3, t.att[c])))
					+ note(`Entry ${c}, the largest in magnitude. Every entry is a sum of 16 products, four from each head.`);
			},
			[ST.add]: () => colAdd([`x_{${p}}`, '=', t.x, 2], [`o_{${p}}W_o`, R`\approx`, t.att, 2], [`h_{${p}}`, R`\approx`, t.out]),
			[ST.norm2]: () => rmsRows('h', p, t.out, 2, t.hrms, R`\hat h`, R`\gamma_2`),
			[ST.route]: () => {
				const [e1, e2] = t.top, [G1, G2] = t.G, ex = e => R`^{[${e}]}`;
				return mx(aligned(sumRows(`r_{${p},${e1}}`, R`\textstyle\sum_i \hat h_{${p},i}\,(W_g)_{i,${e1}}`, prods(t.hn, model.Wg.map(r => r[e1])), 3, t.r[e1])))
					+ mx(aligned([
						[R`\operatorname{top}_2(r_{${p}})`, R`= \{${e1},\ ${e2}\}`],
						[R`(G${ex(e1)},\ G${ex(e2)})`, R`= \operatorname{softmax}(${num(t.r[e1])},\ ${num(t.r[e2])})`],
						['', R`= \Big(\tfrac{1}{1 + e^{${num(t.r[e2] - t.r[e1])}}},\ \tfrac{1}{1 + e^{${num(t.r[e1] - t.r[e2])}}}\Big) \approx (${num(G1)},\ ${num(G2)})`],
					])) + note(`Expert ${e1} has the top score and expert ${e2} the next. The other six get no weight and are never run for this token.`);
			},
			[ST.gateUp]: () => {
				const x = t.ex[0], c = argabs(x.g), ex = R`^{[${x.e}]}`;
				return mx(aligned([
					...sumRows(`g${ex}_{${p},${c}}`, R`\textstyle\sum_i \hat h_{${p},i}\,(W${ex}_1)_{i,${c}}`, prods(t.hn, model.EX[x.e].W1.map(r => r[c])), 3, x.g[c]),
					[`u${ex}_{${p},${c}}`, R`= \textstyle\sum_i \hat h_{${p},i}\,(W${ex}_3)_{i,${c}} \approx ${num(x.u[c])}`],
				])) + note(`Expert ${x.e}’s neuron ${c}, the one with its largest gate in magnitude. The 18 neurons of the other six experts stay idle.`);
			},
			[ST.swiglu]: () => {
				const x = t.ex[0], c = argabs(x.g), ex = R`^{[${x.e}]}`, all = t.ex.flatMap(y => y.g.map((g, i) => [g, y, i]));
				const [g2, y, c2] = all.reduce((lo, a) => a[0] < lo[0] ? a : lo), ey = R`^{[${y.e}]}`;
				return mx(aligned([
					[`m${ex}_{${p},${c}}`, R`= \operatorname{SiLU}(g${ex}_{${p},${c}})\; u${ex}_{${p},${c}}`],
					['', R`= \dfrac{${num(x.g[c])}}{1 + e^{${num(-x.g[c])}}} \cdot ${par(x.u[c])}`],
					['', R`\approx ${num(x.sg[c])} \cdot ${par(x.u[c])} \approx ${num(x.m[c])}`],
					[R`\operatorname{SiLU}(g${ey}_{${p},${c2}})`, R`= \operatorname{SiLU}(${num(g2)}) \approx ${num(y.sg[c2])}`],
				])) + note('The last line is the lowest of the six gates. SiLU never falls below −0.28.');
			},
			[ST.down]: () => {
				const i = argabs(t.f), [a, b] = t.ex, [Ga, Gb] = t.G, ea = R`^{[${a.e}]}`, eb = R`^{[${b.e}]}`;
				return mx(aligned([
					...sumRows(R`(m${ea}_{${p}} W${ea}_2)_{${i}}`, R`\textstyle\sum_{c=0}^{2} m${ea}_{${p},c}\,(W${ea}_2)_{c,${i}}`, prods(a.m, model.EX[a.e].W2.map(r => r[i]), 2, 1), 3, a.f[i]),
					[R`(m${eb}_{${p}} W${eb}_2)_{${i}}`, R`\approx ${num(b.f[i])}`],
					[`f_{${p},${i}}`, R`= G${ea}\,(m${ea}_{${p}} W${ea}_2)_{${i}} + G${eb}\,(m${eb}_{${p}} W${eb}_2)_{${i}}`],
					['', R`= ${num(Ga)}\cdot ${par(a.f[i])} + ${num(Gb)}\cdot ${par(b.f[i])} \approx ${num(t.f[i])}`],
				])) + note(`Entry ${i}, the largest of ${tex(`f_{${p}}`)} in magnitude. Each expert’s output is scaled by its weight before the two are added.`);
			},
			[ST.add2]: () => colAdd([`h_{${p}}`, R`\approx`, t.out, 2], [`f_{${p}}`, R`\approx`, t.f, 2], [`y_{${p}}`, R`\approx`, t.y]),
			[ST.finalNorm]: () => rmsRows('y', p, t.y, 2, t.zrms, 'z', R`\gamma_f`),
			[ST.logits]: () => {
				const js = argmax(t.logits), wj = word(V[js]);
				return mx(aligned(sumRows(R`\ell_{${p},${wj}}`, R`z_{${p}} \cdot (W_U)_{:,${wj}}`, prods(t.zn, model.WU.map(r => r[js])), 3, t.logits[js])))
					+ note('The largest logit. There is one such dot product for every token in the vocabulary: 16 here, 32,000 in Mixtral.');
			},
			[ST.pick]: () => {
				const Z = t.logits.reduce((a, l) => a + Math.exp(l), 0), wp = word(V[t.pick]), nr = t.nextReal, wn = nr >= 0 ? word(V[nr]) : '';
				const losses = TOK.slice(0, T - 1).map(r => -Math.log(r.probs[r.nextReal])), mean = losses.reduce((a, b) => a + b, 0) / losses.length;
				return mx(aligned([
					[`p_{${p},${wp}}`, R`= e^{\ell_{${p},${wp}}} \big/ \textstyle\sum_{w} e^{\ell_{${p},w}}`],
					['', R`= ${num(Math.exp(t.logits[t.pick]))} / ${num(Z)} \approx ${num(t.probs[t.pick], 3)}`],
					[R`\hat w_{${p + 1}}`, R`= \arg\max_w\, p_{${p},w} = ${wp}`],
					...(nr >= 0 ? [[R`\mathcal{L}_{${p}}`, R`= -\log p_{${p},${wn}} = -\log ${t.probs[nr].toPrecision(4)} \approx ${num(-Math.log(t.probs[nr]))}`]] : []),
				])) + (nr >= 0 ? '' : note(`The sentence ends here; in generation <i>${esc(V[t.pick])}</i> would become position ${p + 1}.`))
					+ mx(R`\mathcal{L} = \tfrac{1}{5}\textstyle\sum_{t=0}^{4} \mathcal{L}_t \approx ${num(mean)}`)
					+ note(`The loss over the sentence: one prediction per position, all from one prefill. Guessing uniformly gives ${tex(R`\log 16 \approx 2.77`)}${mean > Math.log(16) ? ', so the random toy does worse than guessing' : ''}.`);
			},
		};
		return by[s]();
	}

	// ---- the matrices view: a step worked as matrices ------------------------------------------
	// A step's matrices, each on a grid of cells with its corner at (x, y), and its entries, each with the cells it
	// reads and its working in TeX. A cell is tinted by its kind, as the cubes are: a 'value', or an attention 'share'
	// in navy. A 'weight', set to the one decimal it has, and a 'plain' number on the way to another are not.
	// A product is worked by rows, as a GPU's lanes work it: a row of the matrix, scaled by one number, is added to
	// every column of the result at once. So what multiplies stands on end beside the matrix, each number level with
	// the row it scales, and the result lies under the matrix
	const box = (m, r, c, h = 1, w = 1) => ({ m, r, c, h, w });
	class Working {
		constructor() { this.mats = []; this.entries = []; this.shown = -1; }
		mat(name, x, y, rows, o) {
			const m = { name, x, y, rows, h: rows.length, w: rows[0].length, kind: 'value', ...o };
			[m.across, m.down] = m.onEnd ? [m.h, m.w] : [m.w, m.h];
			this.mats.push(m);
			return m;
		}
		stood(name, x, y, rows, o) { return this.mat(name, x, y, rows, { onEnd: true, ...o }); }
		// a matrix the step makes; `at` holds the entry each of its cells waits for, -1 for none
		made(name, x, y, rows, o) { return this.mat(name, x, y, rows, { at: rows.map(r => r.map(() => -1)), ...o }); }
		// the entry (r, c) of m, or the h entries down from it, from the boxes it reads
		entry(m, r, c, reads, work, h = 1) {
			range(h).forEach(i => { m.at[r + i][c] = this.entries.length; });
			this.entries.push({ ...box(m, r, c, h), reads, work });
		}
		// the entry to rest on, the one the page's example works; if none is asked for, the largest in the last one's row
		rest(m, r, c) { this.shown = m.at[r][c]; }
		// C = A B, with A stood already and B at x; scaled, for the scores' 1/√4. A C of token by token is made in its `row`
		product(A, x, [bName, b, bLook], [cName, c, cLook], lhs, def, scale = 1) {
			const B = this.mat(bName, x, A.y, b, bLook), C = this.made(cName, x, A.y + B.h + (cLook?.colNames ? 1.5 : 0.6), c, { beside: true, row: 0, ...cLook });
			C.from = { A, B, scale };
			A.rows.forEach((_, r) => b[0].forEach((_, j) => this.entry(C, C.row + r, j, [box(A, r, 0, 1, A.w), box(B, 0, j, B.h)],
				() => R`${lhs(r, j)} = ${def(r, j)} \approx ${num(c[C.row + r][j])}`)));
			return C;
		}
		// u over its root mean square: the squares, their root mean, the quotients
		rmsNorm(name, u, rms, made, un) {
			const U = this.mat(name, 0, 1, [u]), Q = this.made(R`${name} \odot ${name}`, 0, 4, [u.map(v => v * v)]);
			const M = this.made(R`\operatorname{rms}`, 0, 7, [[rms]], { kind: 'plain' }), N = this.made(made, 0, 10, [un]);
			u.forEach((v, c) => this.entry(Q, 0, c, [box(U, 0, c)], () => R`${par(v)}^2 \approx ${num(v * v)}`));
			this.entry(M, 0, 0, [box(Q, 0, 0, 1, D)], () => R`\sqrt{\tfrac{1}{8}(${u.map(v => num(v * v)).join(' + ')}) + \varepsilon} \approx ${num(rms)}`);
			u.forEach((v, c) => this.entry(N, 0, c, [box(U, 0, c), box(M, 0, 0)], () => R`${num(v)} \,/\, ${num(rms)} \approx ${num(un[c])}`));
		}
		// a + b = c, one over the other
		sum([an, a], [bn, b], [cn, c]) {
			const A = this.mat(an, 0, 1, [a]), B = this.mat(bn, 0, 4, [b], { sign: '+' }), S = this.made(cn, 0, 7, [c], { sign: '=' });
			c.forEach((v, i) => this.entry(S, 0, i, [box(A, 0, i), box(B, 0, i)], () => R`${num(a[i])} + ${par(b[i])} \approx ${num(v)}`));
		}
		// once all are in: their size in cells, and the beats they are worked in. The products run together, a row a
		// beat; then each other matrix is made in one, with those before it that it does not wait for
		close() {
			if (this.shown < 0) { const { m, r } = this.entries.at(-1); this.rest(m, r, argabs(m.rows[r])); }
			this.across = Math.max(...this.mats.map(m => m.x + m.across));
			this.down = Math.max(...this.mats.map(m => m.y + m.down + (m.under ? 1 : 0) + (m.bars || 0)));
			this.beats = range(this.mats.find(m => m.from)?.from.A.w ?? 0).map(row => ({ row }));
			this.mats.filter(m => m.at && !m.from).sort((a, b) => a.y - b.y).forEach(m => {
				const level = this.beats.at(-1)?.mats, reads = this.entries.filter(e => e.m === m).flatMap(e => e.reads.map(b => b.m));
				if (level && !level.some(l => reads.includes(l))) level.push(m);
				else this.beats.push({ mats: [m] });
			});
			return this;
		}
	}
	const transpose = m => m[0].map((_, j) => m.map(r => r[j]));
	const headNames = range(NH).map(n => `head ${n}`);
	// what head n has of the tokens up to p, a row a query and a column a key, with null where there is nothing: a key
	// after its query, or a token to come
	const table = (p, n, key) => TOK.map((t, i) => TOK.map((_, j) => i <= p && j <= i ? t.heads[n][key][j] : null));
	const tokenTable = p => ({ row: p, rowNames: range(T).map(tokName), colNames: range(T).map(tokName), beside: true });
	// one entry a step: its matrices for token p, whose values are t
	const WORKS = {
		// the lookup is drawn on its own, by drawLookup; its entries are x's
		arrive(w, t, p) {
			const X = w.made(`x_{${p}}`, 0, 0, [t.x]), id = IDS[p];
			t.x.forEach((v, c) => w.entry(X, 0, c, [], () => R`x_{${p}} = \mathbf{1}_{${id}} E = 1 \cdot E_{${id}} + 0 \cdot (\text{every other row}), \qquad x_{${p},${c}} = ${num(v, 1)}`));
		},
		norm(w, t, p) { w.rmsNorm(`x_{${p}}`, t.x, t.rms, R`\hat{x}_{${p}}`, t.xn); },
		qkv(w, t, p) {
			const forQ = w.stood(R`\hat{x}_{${p}}`, 0, 1.4, [t.xn]), forKV = w.stood(R`\hat{x}_{${p}}`, 0, 12.8, [t.xn]);
			[['q', forQ, 1.7, model.Wq, t.q], ['k', forKV, 1.7, model.Wk, t.k], ['v', forKV, 11.4, model.Wv, t.v]].forEach(([n, X, x, W, out]) => {
				const made = w.product(X, x, [`W_${n}`, W, { kind: 'weight', cols: DH }], [`${n}_{${p}}`, [out], { cols: DH }],
					(r, c) => `${n}_{${p},${c}}`, (r, c) => R`\textstyle\sum_i \hat{x}_{${p},i}\,(W_${n})_{i,${c}}`);
				if (n === 'q') w.rest(made, 0, argabs(out));
			});
		},
		rope(w, t, p) {
			const angle = i => p * THETA[i >> 1];
			const turn = range(DH).map(i => range(DH).map(j => i >> 1 !== j >> 1 ? 0 : i === j ? Math.cos(angle(i)) : Math.sign(j - i) * Math.sin(angle(i))));
			[['q', 0, NH, t.q, t.qr], ['k', 11.3, NKV, t.k, t.kr]].forEach(([n, x, H, u, out]) => {
				const turned = w.product(w.stood(`${n}_{${p}}`, x, 1.4, heads(u, H)), x + H + 0.7, [`R_{${p}}`, turn, { kind: 'plain', cols: 2 }], [`${n}'_{${p}}`, heads(out, H)],
					(r, c) => R`${n}'^{(${r})}_{${p},${c}}`, (r, c) => R`\textstyle\sum_i ${n}^{(${r})}_{${p},i}\,(R_{${p}})_{i,${c}}`);
				if (n === 'q') w.rest(turned, 0, 0); // of the first pair, as the second hardly turns
			});
		},
		cache(w, t, p) {
			[["k'", "K'", 1, 'kr'], ['v', 'V', 10, 'v']].forEach(([n, N, x, key]) => {
				const row = w.mat(`${n}_{${p}}`, x, 1, [t[key]], { cols: DH });
				const all = w.made(N, x, 4, TOK.slice(0, p + 1).map(b => b[key]), { cols: DH, rowNames: n === 'v' ? [] : range(p + 1).map(tokName) });
				t[key].forEach((v, c) => w.entry(all, p, c, [box(row, 0, c)], () => R`${N}_{${p},${c}} = ${n}_{${p},${c}} \approx ${num(v)}`));
			});
		},
		repeat(w, t, p) {
			const rowNames = range(p + 1).map(tokName);
			[["K'", 1, 'kr'], ['V', 10, 'v']].forEach(([N, x, key], n) => {
				const rows = TOK.slice(0, p + 1).map(b => b[key]), kept = w.mat(N, x, 1, rows, { cols: DH, rowNames: n ? [] : rowNames });
				const copied = w.made(R`${N} \text{ repeated}`, 1, p + 4 + n * (p + 3), rows.map(repeatKV), { cols: DH, rowNames });
				range(NH * DH).forEach(c => {
					const h = Math.floor(c / DH);
					w.entry(copied, 0, c, [box(kept, 0, kvOf(h) * DH + c % DH, p + 1)], () => R`\text{head ${h} reads key-value head } \lfloor ${h}/2 \rfloor = ${kvOf(h)}`, p + 1);
				});
				if (!n) w.rest(copied, 0, DH); // the first copy, for head 1
			});
		},
		scores(w, t, p) {
			const key = focusKey(p);
			t.heads.forEach((hd, n) => {
				const x = (n % 2) * 9.6, g = kvOf(n), q = w.stood(`q'^{(${n})}_{${p}}`, x, 1.4 + (n >> 1) * 13.1, [heads(t.qr, NH)[n]]);
				const S = w.product(q, x + 1.9, [R`K'^{(${g})\top}`, transpose(TOK.slice(0, p + 1).map(b => heads(b.kr, NKV)[g]))], [`S^{(${n})}`, table(p, n, 'sc'), tokenTable(p)],
					(r, c) => `s^{(${n})}_{${p},${c}}`, (r, c) => R`\tfrac{1}{\sqrt{4}}\, q'^{(${n})}_{${p}} \cdot k'^{(${g})}_{${c}}`, 0.5);
				if (n === key.nh) w.rest(S, p, key.j);
			});
		},
		softmax(w, t, p) {
			const key = focusKey(p), exps = t.heads.map(hd => hd.sc.map(Math.exp)), sums = exps.map(r => [r.reduce((a, b) => a + b, 0)]), colNames = range(p + 1).map(tokName);
			const S = w.mat(`s_{${p}}`, 1.7, 2, t.heads.map(hd => hd.sc), { rowNames: headNames, colNames });
			const X = w.made(`e^{s_{${p}}}`, 8.5, 2, exps, { kind: 'plain', colNames }), Z = w.made(R`\Sigma`, p + 10.2, 2, sums, { kind: 'plain' });
			t.heads.forEach((hd, n) => {
				hd.sc.forEach((v, j) => w.entry(X, n, j, [box(S, n, j)], () => R`e^{${num(v)}} \approx ${num(exps[n][j])}`));
				w.entry(Z, n, 0, [box(X, n, 0, 1, p + 1)], () => R`${exps[n].map(v => num(v)).join(' + ')} \approx ${num(sums[n][0])}`);
				const A = w.made(`A^{(${n})}`, 1.7 + (n % 2) * 8.5, 8.2 + (n >> 1) * 7.8, table(p, n, 'w'), { kind: 'share', head: n, ...tokenTable(p) });
				hd.w.forEach((v, j) => w.entry(A, p, j, [box(X, n, j), box(Z, n, 0)], () => R`a^{(${n})}_{${p},${j}} = ${num(exps[n][j])} \,/\, ${num(sums[n][0])} \approx ${num(v)}`));
				if (n === key.nh) w.rest(A, p, key.j);
			});
		},
		blend(w, t, p) {
			const rowNames = range(p + 1).map(tokName);
			t.heads.forEach((hd, n) => {
				const x = 1.3 + (n % 2) * 9.4, g = kvOf(n), a = w.stood(`a^{(${n})}_{${p}}`, x, 1.4 + (n >> 1) * (p + 3.9), [hd.w], { kind: 'share', rowNames });
				const O = w.product(a, x + 1.7, [`V^{(${g})}`, TOK.slice(0, p + 1).map(b => heads(b.v, NKV)[g])], [`o^{(${n})}_{${p}}`, [hd.o]],
					(r, c) => `o^{(${n})}_{${p},${c}}`, (r, c) => R`\textstyle\sum_j a^{(${n})}_{${p},j}\, v^{(${g})}_{j,${c}}`);
				if (n === focusKey(p).nh) w.rest(O, 0, argabs(hd.o));
			});
		},
		wo(w, t, p) {
			w.product(w.stood(`o_{${p}}`, 0, 1.4, [t.cat], { cols: DH }), 1.7, ['W_o', model.Wo, { kind: 'weight', rows4: true }], [`o_{${p}} W_o`, [t.att]],
				(r, c) => `(o_{${p}} W_o)_{${c}}`, (r, c) => R`\textstyle\sum_i o_{${p},i}\,(W_o)_{i,${c}}`);
		},
		add(w, t, p) { w.sum([`x_{${p}}`, t.x], [`o_{${p}} W_o`, t.att], [`h_{${p}}`, t.out]); },
		norm2(w, t, p) { w.rmsNorm(`h_{${p}}`, t.out, t.hrms, R`\hat{h}_{${p}}`, t.hn); },
		route(w, t, p) {
			const e = i => `e^{${num(t.r[i])}}`;
			const r = w.product(w.stood(R`\hat{h}_{${p}}`, 0, 2.3, [t.hn]), 1.7, ['W_g', model.Wg, { kind: 'weight', colNames: range(NE).map(i => `e${i}`) }], [`r_{${p}}`, [t.r], { boxed: t.top }],
				(_, c) => `r_{${p},${c}}`, (_, c) => R`\textstyle\sum_i \hat{h}_{${p},i}\,(W_g)_{i,${c}}`);
			// each weight stands under its expert's score
			t.top.forEach((i, n) => w.entry(w.made(`G_{${p},${i}}`, 1.7 + i, 12.8, [[t.G[n]]], { kind: 'share', under: true }), 0, 0, t.top.map(j => box(r, 0, j)),
				() => R`G_{${p},${i}} = \frac{${e(i)}}{${t.top.map(e).join(' + ')}} \approx ${num(t.G[n])}`));
			w.rest(r, 0, t.top[0]);
		},
		gateUp(w, t, p) {
			const X = w.stood(R`\hat{h}_{${p}}`, 0, 1.4, [t.hn]);
			t.ex.forEach((x, n) => [['g', 1], ['u', 3]].forEach(([out, d], i) => {
				const ex = `^{[${x.e}]}`;
				const made = w.product(X, 1.7 + (n * 2 + i) * 4.7, [`W_${d}${ex}`, model.EX[x.e][`W${d}`], { kind: 'weight' }], [out + ex, [x[out]]],
					(r, c) => `${out}${ex}_{${c}}`, (r, c) => R`\textstyle\sum_i \hat{h}_{${p},i}\,(W_${d}${ex})_{i,${c}}`);
				if (!n && !i) w.rest(made, 0, argabs(x.g));
			}));
		},
		swiglu(w, t) {
			t.ex.forEach((x, n) => {
				const cx = n * 4, ex = `^{[${x.e}]}`;
				const G = w.mat(`g${ex}`, cx, 1, [x.g]), S = w.made(R`\operatorname{SiLU}(g${ex})`, cx, 4, [x.sg]), U = w.mat(`u${ex}`, cx, 7, [x.u]), M = w.made(`m${ex}`, cx, 10, [x.m]);
				x.g.forEach((v, c) => w.entry(S, 0, c, [box(G, 0, c)], () => R`\operatorname{SiLU}(${num(v)}) = \frac{${num(v)}}{1 + e^{${num(-v)}}} \approx ${num(x.sg[c])}`));
				x.m.forEach((v, c) => w.entry(M, 0, c, [box(S, 0, c), box(U, 0, c)], () => R`${par(x.sg[c])} \cdot ${par(x.u[c])} \approx ${num(v)}`));
				if (!n) w.rest(M, 0, argabs(x.g));
			});
		},
		down(w, t, p) {
			const parts = t.ex.map((x, n) => {
				const y = 1.4 + n * 6.2, ex = `^{[${x.e}]}`;
				const F = w.product(w.stood(`m${ex}`, 0, y, [x.m]), 1.7, [`W_2${ex}`, model.EX[x.e].W2, { kind: 'weight' }], [`f${ex}`, [x.f]],
					(r, c) => `f${ex}_{${c}}`, (r, c) => R`\textstyle\sum_i m${ex}_{i}\,(W_2${ex})_{i,${c}}`);
				return [F, w.mat(`G_{${p},${x.e}}`, 11.4, F.y, [[t.G[n]]], { kind: 'share' })];
			});
			const f = w.made(`f_{${p}}`, 1.7, 13.4, [t.f], { beside: true });
			t.f.forEach((v, c) => w.entry(f, 0, c, parts.flatMap(([F, G]) => [box(F, 0, c), box(G, 0, 0)]),
				() => R`f_{${p},${c}} = ${t.ex.map((x, n) => R`${num(t.G[n])} \cdot ${par(x.f[c])}`).join(' + ')} \approx ${num(v)}`));
		},
		add2(w, t, p) { w.sum([`h_{${p}}`, t.out], [`f_{${p}}`, t.f], [`y_{${p}}`, t.y]); },
		finalNorm(w, t, p) { w.rmsNorm(`y_{${p}}`, t.y, t.zrms, `z_{${p}}`, t.zn); },
		logits(w, t, p) {
			const L = w.product(w.stood(`z_{${p}}`, 0, 2.3, [t.zn]), 1.7, ['W_U', model.WU, { kind: 'weight', colNames: VOCAB }], [R`\ell_{${p}}`, [t.logits]],
				(r, c) => R`\ell_{${p},${word(VOCAB[c])}}`, (r, c) => R`\textstyle\sum_i z_{${p},i}\,(W_U)_{i,${c}}`);
			w.rest(L, 0, t.pick);
		},
		pick(w, t, p) {
			const exps = t.logits.map(Math.exp), sum = exps.reduce((a, b) => a + b, 0);
			const L = w.mat(R`\ell_{${p}}`, 0, 2, [t.logits], { colNames: VOCAB }), X = w.made(R`e^{\ell_{${p}}}`, 0, 5, [exps], { kind: 'plain' });
			const Z = w.made(R`\Sigma`, 17, 5, [[sum]], { kind: 'plain' }), P = w.made(`p_{${p}}`, 0, 8, [t.probs], { kind: 'share', boxed: [t.pick], bars: 6 });
			exps.forEach((v, c) => w.entry(X, 0, c, [box(L, 0, c)], () => R`e^{${num(t.logits[c])}} \approx ${num(v)}`));
			w.entry(Z, 0, 0, [box(X, 0, 0, 1, NV)], () => R`\textstyle\sum_w e^{\ell_{${p},w}} \approx ${num(sum)}`);
			t.probs.forEach((v, c) => w.entry(P, 0, c, [box(X, 0, c), box(Z, 0, 0)], () => R`p_{${p},${word(VOCAB[c])}} = ${num(exps[c])} \,/\, ${num(sum)} \approx ${num(v)}`));
		},
	};
	const workings = new Map();
	function workingOf(p, s) {
		const key = `${p}|${s}`;
		if (!workings.has(key)) {
			const w = new Working();
			WORKS[STEPS[s][0]](w, TOK[p], p);
			workings.set(key, w.close());
		}
		return workings.get(key);
	}

	const FOOT = 40, FILL = 0.9; // the strip under the matrices, for a line of working, and how much of the pane they take
	const AMBER = '#ffe9a3', EMPTY = '#e4e1e8', MASKED = '#efedf2';
	const part = (f, a, b) => ease(clamp((f - a) / (b - a))); // how far f has come from a to b
	function outline([x, y, w, h], colour, width, alpha = 1) {
		ctx.globalAlpha = alpha;
		ctx.strokeStyle = colour;
		ctx.lineWidth = width;
		ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
		ctx.globalAlpha = 1;
	}
	// a cell: its fill and its edge, if it has them, and what is written in it
	function tile([x, y, w, h], fill, str, font, ink = C.ink, alpha = 1, edge) {
		ctx.globalAlpha = alpha;
		if (fill) { ctx.fillStyle = fill; ctx.fillRect(x + 0.5, y + 0.5, w - 1, h - 1); }
		write(str, x + w / 2, y + h / 2 + 0.5, font, ink, 'center', 'middle', false);
		if (edge) outline([x, y, w, h], edge, 1, alpha);
		ctx.globalAlpha = 1;
	}
	const jot = (str, x, y, align = 'left', colour = C.mute, size = 11.5) => write(str, x, y, `italic ${size}px ${FACE}`, colour, align, 'middle', false);

	// The names of the matrices and the line of working are KaTeX's, over the canvas: the names set again only for
	// another step, the working for another entry or beat, which the page's picture follows
	let laid = null, pointed = null; // the working on the pane and its cells, the entry pointed at
	let named = '', said = null, worked = null; // what the names are of, what the line says, the entry it is about
	function setNames(key, names) {
		if (key === named) return;
		named = key;
		said = worked = null;
		nameBox.innerHTML = names();
		workBox.innerHTML = '';
	}
	function setWork(key, work, entry) {
		if (key !== said) { said = key; workBox.innerHTML = mx(work()); }
		if (entry !== worked) { worked = entry; follow(); }
	}
	const nameAt = (place, name, size = '') => `<div class="toy-name" style="${place}">${tex(name)}${size && `<small>${size}</small>`}</div>`;

	// The lookup, u of the way: the token's index goes to its row of E, where the one-hot row has its 1, the others
	// fade, and the row is brought down to be x
	function drawLookup(u) {
		const w = workingOf(cur, 0), { x } = TOK[cur], id = IDS[cur], cw = clamp(FILL * (W - 220) / D, 26, 56), ch = clamp(FILL * (H - FOOT - 180) / NV, 11, 23);
		const x0 = (W + 120 - D * cw) / 2, y0 = 80, yx = y0 + NV * ch + 34, hot = x0 - 50;
		const find = part(u, 0, 0.3), dim = part(u, 0.25, 0.5), fall = part(u, 0.55, 1), found = find === 1, now = pointed?.w === w ? pointed.i : w.shown;
		const place = j => [x0 + j * D * cw / T, 11, 26, 21], bold = `bold 13px ${FACE}`;
		laid = { w, step: 0, x0, y0: yx, cw, ch: 24 };
		jot('w', x0 - 18, 22, 'right', C.ink, 15);
		IDS.forEach((q, j) => {
			tile(place(j), j === cur ? AMBER : '#ffffff', q, bold, C.ink, 1, j === cur ? C.gold : C.dim);
			jot(tokName(j), place(j)[0] + 30, 22, 'left', j === cur ? C.navy : C.mute, 12);
		});
		VOCAB.forEach((v, r) => {
			const me = r === id, y = y0 + r * ch, alpha = me ? 1 : 1 - 0.72 * dim, one = me && found;
			ctx.globalAlpha = alpha;
			jot(v, x0 - 66, y + ch / 2, 'right', one ? C.navy : C.mute, 12);
			model.E[v].forEach((e, c) => tile([x0 + c * cw, y, cw, ch], rgb(valueColour(e)), fmt(e, 1), `11.5px ${FACE}`, textOn(strength(e, 3) * (me ? 1 : 1 - dim)), alpha));
			tile([hot, y, 30, ch], one ? AMBER : null, +one, `${one ? 'bold ' : ''}12px ${FACE}`, me ? C.ink : C.dim, alpha);
		});
		outline([hot, y0, 30, NV * ch], C.dim, 1);
		outline([x0, y0, D * cw, NV * ch], C.dim, 1);
		write('×', x0 - 10, y0 - 14, `15px ${FACE}`, C.ink, 'center', 'middle', false);
		if (found) outline([hot, y0 + id * ch, D * cw + 50, ch], C.gold, 2);
		else tile(between(place(cur), [hot, y0 + id * ch, 30, ch], find), AMBER, id, bold, C.ink, 1, C.gold);
		outline([x0, yx, D * cw, 24], EMPTY, 1);
		if (fall) x.forEach((v, c) => tile(between([x0 + c * cw, y0 + id * ch, cw, ch], [x0 + c * cw, yx, cw, 24], fall), rgb(valueColour(v)), fmt(v, fall === 1 ? 2 : 1), `12.5px ${FACE}`, textOn(strength(v, 3))));
		if (u === 1) {
			const { c } = w.entries[now];
			outline([x0 + c * cw, y0 + id * ch, cw, ch], C.gold, 2.2);
			outline([x0 + c * cw, yx, cw, 24], C.navy, 2);
		}
		line([20, H - FOOT], [W - 20, H - FOOT], C.ink, 1, 0.8);
		setNames(`lookup${cur},${W},${H}`, () => nameAt(`left:${x0}px;top:${y0 - 21}px`, 'E', `${NV} × ${D}, a row a word`) + nameAt(`left:${hot}px;top:${y0 - 22}px`, R`\mathbf{1}_w`)
			+ nameAt(`right:${W - x0 + 9}px;top:${yx + 3}px`, `x_{${cur}}`, `1 × ${D}`));
		setWork(u < 1 ? 'index' : now, u < 1 ? () => `w_{${cur}} = ${id}` : w.entries[now].work, w.entries[now]);
	}

	// how strongly a cell of a kind is tinted, and its colour, if it has one
	const depth = (kind, v) => kind === 'share' ? Math.min(1, v) * 0.92 : kind === 'value' ? strength(v, 3) : 0;
	const cellColour = (kind, v) => kind === 'share' ? weightColour(v) : kind === 'value' ? valueColour(v) : null;
	// A step u of the way through its beats, then at rest on an entry: what it reads in gold, itself in navy, and its
	// working in the strip under the matrices. The pointer takes the strip to another entry and a click leaves it there
	function drawMatrices(step, u) {
		const w = workingOf(cur, step), { beats } = w, running = u < 1, b = running ? Math.floor(u * beats.length) : beats.length, f = running ? u * beats.length - b : 1, beat = beats[b] ?? {};
		const cw = Math.min(48, FILL * (W - 44) / w.across), ch = clamp(FILL * (H - FOOT - 14) / (w.down + 0.4), 11, 23);
		const x0 = (W - w.across * cw) / 2, y0 = Math.max(2, (H - FOOT - 4 - w.down * ch) / 2), X = c => x0 + c * cw, Y = r => y0 + r * ch;
		const font = `${Math.min(13, cw * 0.36, ch * 0.74)}px ${FACE}`, small = `italic ${clamp(ch * 0.7, 10, 12)}px ${FACE}`, places = cw >= 27 ? 2 : 1;
		const cellOf = (m, r, c) => m.onEnd ? [X(m.x + r), Y(m.y + c), cw, ch] : [X(m.x + c), Y(m.y + r), cw, ch];
		const frame = ({ m, r, c, h, w }, colour, width, alpha) => {
			const [x, y] = cellOf(m, r, c), [right, foot] = cellOf(m, r + h - 1, c + w - 1);
			outline([x, y, right + cw - x, foot + ch - y], colour, width, alpha);
		};
		const digits = m => m.kind === 'weight' ? 1 : places;
		const show = (m, v, z, alpha) => { const colour = cellColour(m.kind, v); tile(z, colour && rgb(colour), fmt(v, digits(m)), font, textOn(depth(m.kind, v)), alpha); };
		const products = w.mats.filter(m => m.from), isMade = m => b > beats.findIndex(q => q.mats?.includes(m));
		const now = pointed?.w === w && !running ? pointed.i : w.shown, at = w.entries[now], alpha = b === 0 ? part(f, 0, 0.25) : 1;
		laid = { w, step, x0, y0, cw, ch };

		w.mats.forEach(m => {
			const into = products.find(P => P.from.B === m), lit = part(f, 0.1, 0.25) * (1 - part(f, 0.85, 1));
			m.rows.forEach((row, r) => row.forEach((v, c) => {
				const z = cellOf(m, r, c);
				if (v === null) {
					tile(z, c > r ? MASKED : null, '', font, C.ink, alpha, EMPTY);
				} else if (m.from && m.at[r][c] >= 0) { // a product's entry, as far as the rows poured into it have summed it
					const { A, B, scale } = m.from, terms = A.rows[r - m.row].map((a, i) => scale * a * B.rows[i][c]), done = beat.row ?? A.w, land = done < A.w ? part(f, 0.78, 1) : 1;
					tile(z, null, '', font, C.ink, alpha, EMPTY);
					if (done || land) show(m, terms.slice(0, done).reduce((a, t) => a + t, 0) + (terms[done] ?? 0) * land, z, done ? 1 : land);
				} else if (into && beat.row === r) { // the row being poured, shaded by what it adds
					const term = into.from.scale * into.from.A.rows[0][r] * v;
					tile(z, rgb(between(PAPER, valueColour(term, 1.6), lit)), fmt(v, digits(m)), font, textOn(lit * strength(term, 1.6)), alpha);
				} else if (into) {
					tile(z, m.kind === 'value' ? rgb(tint(v < 0 ? RED : NAVY, strength(v, 3) * 0.28)) : null, fmt(v, digits(m)), font, C.ink, alpha);
				} else if (!m.at || m.at[r][c] < 0 || isMade(m)) {
					show(m, v, z, alpha);
				} else {
					tile(z, null, '', font, C.ink, alpha, EMPTY);
				}
			}));
			// its brackets, then hairlines between the heads
			const x = X(m.x), y = Y(m.y), right = X(m.x + m.across), foot = Y(m.y + m.down);
			ctx.globalAlpha = alpha;
			ctx.strokeStyle = C.ink;
			ctx.lineWidth = 1.1;
			ctx.beginPath();
			[[x - 2, 4], [right + 2, -4]].forEach(([bx, lip]) => { ctx.moveTo(bx + lip, y - 2); ctx.lineTo(bx, y - 2); ctx.lineTo(bx, foot + 2); ctx.lineTo(bx + lip, foot + 2); });
			ctx.stroke();
			for (let c = m.cols; c < m.w; c += m.cols) m.onEnd ? line([x, y + c * ch], [right, y + c * ch], C.ink, 0.5, 0.8) : line([x + c * cw, y], [x + c * cw, foot], C.ink, 0.5, 0.8);
			if (m.rows4) for (let r = DH; r < m.h; r += DH) line([x, y + r * ch], [right, y + r * ch], C.ink, 0.5, 0.8);
			ctx.globalAlpha = alpha;
			(m.rowNames || []).forEach((name, r) => write(name, x - 8, y + (r + 0.5) * ch, small, r === m.row ? C.navy : C.mute, 'right', 'middle', false));
			(m.colNames || []).forEach((name, c) => write(name, x + (c + 0.5) * cw, y - 9, small, C.mute, 'center', 'middle', false));
			if (m.sign) write(m.sign, x - 20, (y + foot) / 2, `15px ${FACE}`, C.ink, 'center', 'middle', false);
			ctx.globalAlpha = 1;
			if (m.bars && isMade(m)) m.rows[0].forEach((v, c) => {
				const tall = v * (m.bars - 1) * ch;
				ctx.fillStyle = m.boxed.includes(c) ? C.navy : rgb(tint(NAVY, 0.4));
				ctx.fillRect(x + c * cw + 4, foot + (m.bars - 0.5) * ch - tall, cw - 8, tall);
			});
		});

		if (beat.row !== undefined) products.forEach(P => { // the row, and the number that scales it; then its cells on their way
			const { A, B, scale } = P.from, lit = 1 - part(f, 0.85, 1), g = part(f, 0.32, 0.86);
			A.rows.forEach((_, r) => frame(box(A, r, beat.row), C.gold, 2, lit));
			frame(box(B, beat.row, 0, 1, B.w), C.gold, 2, lit);
			if (g > 0 && g < 1) A.rows.forEach((_, r) => B.rows[beat.row].forEach((v, c) => {
				const term = scale * A.rows[r][beat.row] * v;
				tile(between(cellOf(B, beat.row, c), cellOf(P, P.row + r, c), g), rgb(valueColour(term, 1.6)), fmt(term, places), font, textOn(strength(term, 1.6)), 0.94);
			}));
		});
		const working = w.entries.filter(e => beat.mats?.includes(e.m)), g = part(f, 0.05, 0.62);
		working.forEach(e => { // what each entry reads, carried over to it
			if (g === 1) range(e.h).forEach(r => show(e.m, e.m.rows[e.r + r][e.c], cellOf(e.m, e.r + r, e.c)));
			else if (g > 0) e.reads.forEach(q => range(q.h).forEach(r => range(q.w).forEach(c => {
				show(q.m, q.m.rows[q.r + r][q.c + c], between(cellOf(q.m, q.r + r, q.c + c), cellOf(e.m, e.r + (e.h === q.h ? r : 0), e.c), g), 0.92);
			})));
		});
		w.mats.forEach(m => { if (m.boxed && (m.from ? beat.row === undefined : isMade(m))) m.boxed.forEach(c => frame(box(m, 0, c), C.navy, 2)); });
		if (!running) {
			at.reads.forEach(q => frame(q, C.gold, 1.8));
			frame(at, C.navy, 2.2);
		}
		line([20, H - FOOT], [W - 20, H - FOOT], C.ink, 1, 0.8);

		setNames([cur, step, W, H].join(), () => w.mats.map(m => {
			const x = X(m.x), y = Y(m.y);
			if (m.beside) return nameAt(`right:${W - x + 7}px;top:${m.colNames ? y - 20 : y + m.down * ch / 2 - 9}px`, m.name);
			if (m.under) return nameAt(`left:${x}px;top:${y + ch + 4}px`, m.name);
			return nameAt(`left:${m.onEnd ? x - 3 : x}px;top:${y - (m.colNames ? 33 : 21)}px`, m.name, m.onEnd || m.h * m.w === 1 ? '' : `${m.h} × ${m.w}`);
		}).join(''));
		if (working.length) { // the largest of the entries being made
			const e = working.reduce((most, q) => Math.abs(q.m.rows[q.r][q.c]) > Math.abs(most.m.rows[most.r][most.c]) ? q : most);
			setWork(`beat ${b}`, e.work, e);
		} else if (running) {
			const { A } = products[0].from, one = A.h === 1 && products.every(P => P.from.A.name === A.name);
			setWork(`beat ${b}`, () => R`\text{row ${b + 1} of ${A.w}${one ? '' : ' in each matrix'}}${one ? R` \times ${par(A.rows[0][b])}` : ''}\text{, every column at once}`, at);
		} else {
			setWork(now, at.work, at);
		}
	}
	// the entry under the pointer
	function entryAt(e) {
		if (!laid) return null;
		const { w, x0, y0, cw, ch } = laid, c = (e.offsetX - x0) / cw, r = (e.offsetY - y0) / ch;
		const m = w.mats.find(q => q.at && c >= q.x && c < q.x + q.w && r >= q.y && r < q.y + q.h), i = m ? m.at[Math.floor(r - m.y)][Math.floor(c - m.x)] : -1;
		return i < 0 ? null : { w, i };
	}

	// ---- the side pane: the map, and the current step as a page of a textbook --------------
	// Prerequisites are numbered as the posts number their sections, 2.4 for the attention chapter's fourth.
	const side = $('.toy-side'), map = $('.toy-map'), page = $('.toy-page');
	// the window's status bar: whether Run plays, then the step and its words; the toolbar's seek field holds the
	// token and how far through the pass it is. The layout draws the bar after the post, so the post defers this script
	const status = $('.post_total', win), place = $('[data-out="at"]');
	const PRE = {}, NOTE = {}, COMP_OF = [];
	DATA.prerequisites.forEach(it => { PRE[it.id] = { ...it, usedIn: [] }; });
	DATA.components.forEach(c => {
		c.pre.forEach((id, k) => { PRE[id].tag = `${c.n}.${k + 1}`; });
		c.steps.forEach(s => { COMP_OF[s] = c; });
	});
	DATA.steps.forEach((st, s) => st.uses.forEach(id => PRE[id].usedIn.push(s)));
	DATA.notation.forEach(g => g.rows.forEach(n => { NOTE[n.id] = { ...n, value: g.values }; }));
	let shown = SETUP, mixtral = false; // the step on the page, or Setup, and whose sizes

	// the map: the steps left to right on the lanes they work in. Lanes 1 to 3 are q, k and v, then the router, the
	// gate and the value; lane 4 is the residual stream. One row a step, its cells as [first lane, last, what it makes]
	const LANES = [
		[[1, 4, 'x']],
		[[1, 3, R`\hat x`]], [[1, 1, 'q'], [2, 2, 'k'], [3, 3, 'v']], [[1, 1, "q'"], [2, 2, "k'"]], [[2, 2, "K'"], [3, 3, 'V']], [[2, 3, R`{\times}2`]],
		[[1, 2, 's']], [[1, 2, 'a']], [[1, 3, 'o']], [[1, 3, 'oW_o']], [[1, 4, 'h']],
		[[1, 3, R`\hat h`]], [[1, 1, 'r']], [[2, 2, 'g'], [3, 3, 'u']], [[2, 3, 'm']], [[1, 3, 'f']], [[1, 4, 'y']],
		[[1, 4, 'z']], [[1, 4, R`\ell`]], [[1, 4, 'p']],
	];
	// what a lane carries past the steps that leave it alone: [lane, first step, last]
	const PASSES = [[4, 1, 9], [3, 3, 3], [1, 4, 5], [3, 6, 7], [4, 11, 15], [2, 12, 12], [3, 12, 12], [1, 13, 14]];
	function buildMap() {
		const groups = DATA.components.filter(c => c.steps.length);
		const col = s => s + 1 + groups.indexOf(COMP_OF[s]) + 1; // after Setup, with a gutter between groups
		map.style.gridTemplateColumns = `38px ${groups.map(c => `repeat(${c.steps.length}, minmax(min-content, 1fr))`).join(' 5px ')}`;
		map.innerHTML = `<button type="button" class="setup" data-step="${SETUP}">Setup</button>`
			+ groups.filter(c => c.steps.length > 1).map(c => `<span class="grp" style="grid-column: ${col(c.steps[0])} / span ${c.steps.length}">${c.nav}</span>`).join('')
			+ PASSES.map(([lane, a, b]) => `<i style="grid-area: ${lane + 1} / ${col(a)} / auto / ${col(b) + 1}"></i>`).join('')
			+ LANES.map((cells, s) => cells.map(([a, b, name]) => `<button type="button" data-step="${s}" style="grid-area: ${a + 1} / ${col(s)} / ${b + 2}"`
				+ ` title="${s + 1}. ${DATA.steps[s].title}" aria-label="Step ${s + 1}: ${DATA.steps[s].title}${cells.length > 1 ? ', ' + name : ''}">${tex(name)}</button>`).join('')).join('');
	}

	// TeX's names for the sizes, the toy's or Mixtral's, for the sentence's indices and for what this token picks.
	// \sz{x}{1 \times \nd} sets a size under a symbol
	function setMacros() {
		const t = TOK[cur], sizes = { ...DATA.sizes, nt: [cur + 1, 't{+}1'] };
		macros = { '\\sz': R`\underset{\textcolor{5b6b95}{#2}}{#1}`, '\\ids': IDS.join(', '), '\\picks': t.top.join(R`,\ `), '\\pick': word(VOCAB[t.pick]) };
		Object.keys(sizes).forEach(k => { macros['\\' + k] = String(sizes[k][+mixtral]).replace(',', '{,}'); });
	}
	const stepRef = s => `<button type="button" class="toy-ref" data-step="${s}">(${s + 1})</button>`;
	// a symbol's meaning, and the step that computes it unless that is this one
	const meaning = (n, s) => md(n.means) + (n.step === undefined || n.step === s ? '' : ' ' + stepRef(n.step));
	// the notation a step opens with: each symbol and its meaning, and its value if it is a number
	function glossary(s) {
		const symbol = n => n.id === 't' && !mixtral ? `t = ${cur}` : n.value ? `${n.sym} = ${n[mixtral ? 'mixtral' : 'toy'].replace(',', '{,}')}` : n.sym;
		const size = (key, name) => `<button type="button" data-size="${key}" aria-pressed="${mixtral === (key === 'mixtral')}">${name}</button>`;
		return `<div class="toy-nh"><b>Notation</b><span>sizes in ${size('toy', 'the toy')} | ${size('mixtral', 'Mixtral')}</span></div>`
			+ `<div class="toy-nt">${DATA.steps[s].notation.map(id => `<div>${tex(symbol(NOTE[id]))}<span>${meaning(NOTE[id], s)}</span></div>`).join('')}</div>`;
	}
	// a prerequisite folds to its title and defining line; open, its points and table
	const prerequisite = id => {
		const it = PRE[id];
		return `<details class="toy-pre" data-id="${id}"><summary><span class="toy-preh" role="heading" aria-level="4"><span class="num">${it.tag}</span><span>${it.title}${it.cite ? ` <em>${it.cite}</em>` : ''}</span></span>${it.def ? mx(it.def) : ''}</summary>`
			+ points(it.points) + (it.scale ? scale(it.scale) : '')
			+ (it.usedIn.length ? `<div class="toy-used">used in ${it.usedIn.map(stepRef).join(' ')}</div>` : '') + '</details>';
	};
	function stepPage(s) {
		const st = DATA.steps[s], c = COMP_OF[s], many = st.lines.length > 1;
		return `<header><span>Chapter ${c.n}</span><span>${c.name}</span></header>${c.eq && s === c.steps[0] ? mx(c.eq) : ''}`
			+ `<h3><span>${s + 1}</span>${st.name}</h3><div class="toy-pres"><b>Prerequisites</b>${st.uses.map(prerequisite).join('')}</div>${glossary(s)}`
			+ st.lines.map((l, i) => `<p>${md(l.say)}</p><div class="toy-eq">${mx(l.eq)}<span>(${s + 1}${many ? 'abc'[i] : ''})</span></div>`).join('')
			+ `<div class="toy-ex"><p><b>Example ${s + 1}.</b> Let the token be <i>${WORDS[cur]}</i>, at ${tex(`t = ${cur}`)}.</p>${numbers(cur, s)}</div>`
			+ (st.picture ? `<div class="toy-pic"><p class="toy-cap"><b>Figure ${s + 1}.</b> ${md(st.picture)}</p></div>` : '')
			+ st.remarks.map((r, i, all) => `<p><b>Remark ${s + 1}${all.length > 1 ? `.${i + 1}` : ''}.</b> ${md(r)}</p>`).join('')
			+ (st.aside ? `<p class="toy-aside"><b>Aside.</b> ${md(st.aside)}</p>` : '')
			+ (s === NST - 1 ? `<button type="button" class="lit-btn" data-act="nexttok">${cur < T - 1 ? `Run the next token: ${tokName(cur + 1)} →` : 'Back to the first token'}</button>` : '');
	}
	function setupPage() {
		const c = DATA.components[0];
		return `<h3>Notation</h3><p>${md(c.intro)}</p><table class="toy-all"><thead><tr><th colspan="2">Symbol</th><th>Toy</th><th>Mixtral</th></tr></thead>`
			+ DATA.notation.map(g => `<tbody><tr><th colspan="4">${g.group}</th></tr>`
				+ g.rows.map(n => `<tr><td>${tex(n.sym)}</td><td>${meaning(n)}</td><td>${md(n.toy)}</td><td>${md(n.mixtral)}</td></tr>`).join('') + '</tbody>').join('')
			+ `</table><h4>The model</h4>${c.pre.map(prerequisite).join('')}`;
	}
	// an equation too wide for the page is set smaller, to fit; one inside a fold, once that opens
	function fitMaths(from) {
		const all = $$('.toy-mx', from);
		all.forEach(e => { e.style.fontSize = ''; });
		const room = all.map(e => e.clientWidth / e.scrollWidth);
		all.forEach((e, i) => { if (room[i] < 1) e.style.fontSize = `${0.96 * room[i]}em`; });
	}
	page.addEventListener('toggle', e => { if (e.target.open) fitMaths(e.target); }, true);
	function explain(s) {
		const moved = s !== shown;
		shown = s;
		setMacros();
		// the same step in another token or size keeps its place and its open folds
		const open = $$('details[open]', page).map(d => d.dataset.id);
		const focused = page.contains(document.activeElement) && document.activeElement;
		page.innerHTML = s === SETUP ? setupPage() : stepPage(s);
		if (moved) side.scrollTop = 0;
		else $$('details', page).forEach(d => { d.open = open.includes(d.dataset.id); });
		// the button pressed went with the old page: the focus goes to the same size's, or else back to the pass
		if (focused) ($(`[data-size="${focused.dataset.size}"]`, page) ?? scroller).focus({ preventScroll: true });
		fitMaths(page);
		follow();
		$$('[data-step]', map).forEach(b => {
			b.classList.toggle('on', +b.dataset.step === s);
			b.setAttribute('aria-current', +b.dataset.step === s ? 'step' : 'false');
			b.classList.toggle('done', +b.dataset.step < s);
		});
		place.textContent = s === SETUP ? 'setup' : `step ${s + 1} of ${NST} · ${WORDS[cur]}`;
		tell();
	}
	side.addEventListener('click', e => {
		const b = e.target.closest('button');
		if (!b) return;
		if (b.dataset.size) { mixtral = b.dataset.size === 'mixtral'; explain(shown); return; }
		stopPlay();
		stopGlide();
		if (b.dataset.act === 'nexttok') { setTok(cur < T - 1 ? cur + 1 : 0); scrollToTau(0, false); return; }
		if (b.dataset.step) scrollToTau(+b.dataset.step, Math.abs(b.dataset.step - tau) <= 1); // a longer way would flash by
	});

	// ---- the figures: a picture of the entry worked --------------------------------------------
	// The steps with a `picture` in toy.yml have one, drawn to scale: of the entry worked on the left, or beside the
	// cubes, of the entry the matrices rest on. A picture is a list of marks, each a pen and the numbers it draws with.
	// A step's pictures have the same marks for every entry and one scale, so from one entry to the next each mark's
	// numbers ease over; a frame only moves numbers and paints, and none is asked for while the picture is still or out
	// of sight
	const PLUM = '#4a4b9e', RUST = '#b8403c', OCHRE = '#8a6d00', SOFT = '#dcd9e2';
	const PEN = {
		// a run of points, closed if it is filled
		path(p, { fill, colour, width = 1, dash = [] }) {
			ctx.beginPath();
			for (let i = 0; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
			if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
			if (!colour) return;
			ctx.setLineDash(dash);
			ctx.strokeStyle = colour;
			ctx.lineWidth = width;
			ctx.stroke();
			ctx.setLineDash([]);
		},
		arrow([x1, y1, x2, y2], { colour, width }) {
			const long = Math.hypot(x2 - x1, y2 - y1), head = Math.min(long, 4 + width * 2.2);
			if (long < 1) return;
			const ux = (x2 - x1) / long, uy = (y2 - y1) / long, bx = x2 - ux * head, by = y2 - uy * head;
			line([x1, y1], [bx, by], colour, 1, width);
			poly([[x2, y2], [bx - uy * head * 0.42, by + ux * head * 0.42], [bx + uy * head * 0.42, by - ux * head * 0.42]], colour);
		},
		dot([x, y, r], { fill, colour }) {
			ctx.beginPath();
			ctx.arc(x, y, Math.max(0, r), 0, 2 * Math.PI);
			ctx.fillStyle = fill;
			ctx.fill();
			if (colour) { ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.stroke(); }
		},
		text([x, y], { str, colour, size = 10, align = 'center', style = '', halo }) { write(str, x, y, `${style} ${size}px ${FACE}`, colour, align, 'middle', halo); },
		// a symbol of the page's in italic: its hats, and what follows a _ or a ^, or is in braces there, below or above
		symbol([x, y], { str, colour, size = 12.5, align = 'left' }) {
			const runs = [];
			let base = 0, end = 0;
			for (const [, script, body] of str.replace(/\\hat\{(\w)\}/g, '$1\u0302').matchAll(/([_^]?)(\{[^}]*\}|.\u0302?)/g)) {
				const text = body.replace(/[{}]/g, ''), font = `italic ${script ? size * 0.72 : size}px ${FACE}`;
				if (!script) base = end;
				runs.push([text, base, script === '_' ? size * 0.28 : script ? -size * 0.42 : 0, font]);
				end = Math.max(end, base + measure(text, font));
				if (!script) base = end;
			}
			const left = x - end * { left: 0, center: 0.5, right: 1 }[align];
			runs.forEach(([text, dx, dy, font]) => write(text, left + dx, y + dy, font, colour));
		},
	};
	class Picture {
		constructor(w, h) { this.w = w; this.h = h; this.marks = []; }
		add(pen, at, style) { this.marks.push({ pen, at, ...style }); }
		path(at, colour, width, o) { this.add('path', at, { colour, width, ...o }); }
		area(at, fill, colour) { this.add('path', at, { fill, colour }); }
		arrow(at, colour, width) { this.add('arrow', at, { colour, width }); }
		dot(x, y, r, fill, colour) { this.add('dot', [x, y, r], { fill, colour }); }
		text(str, x, y, colour, o) { this.add('text', [x, y], { str, colour, ...o }); }
		symbol(str, x, y, colour, align) { this.add('symbol', [x, y], { str, colour, align }); }
		drop(at) { this.path(at, C.navy, 1, { dash: [3, 3] }); }
		// a whole number at each tick of a level axis, between lo and hi
		ticks(lo, hi, y, X, by = 1) {
			for (let v = Math.ceil(lo / by) * by; v <= hi; v += by) {
				this.path([X(v), y, X(v), y + 4], C.dim);
				this.text(fmt(v, 0), X(v), y + 11, C.mute, { size: 9.5 });
			}
		}
		// the plane of two entries of a vector, `reach` from its middle to its edge; returns where a point falls
		plane(reach, i) {
			const half = this.h / 2 - 12, S = half / reach, ox = this.w / 2, oy = this.h / 2 + 6, wide = Math.min(ox - 46, half * 1.4);
			const X = v => ox + v * S, Y = v => oy - v * S;
			this.path([ox - wide, oy, ox + wide, oy], C.faint);
			this.path([ox, oy - half, ox, oy + half], C.faint);
			for (let v = 1; v <= reach; v++) [v, -v].forEach(q => {
				this.path([X(q), oy - 2.5, X(q), oy + 2.5], C.faint);
				this.path([ox - 2.5, Y(q), ox + 2.5, Y(q)], C.faint);
				this.text(fmt(q, 0), X(q), oy + 10, C.mute, { size: 9 });
			});
			this.text(`entry ${i}`, ox + wide + 5, oy, C.mute, { align: 'left', style: 'italic' });
			this.text(`entry ${i + 1}`, ox, oy - half - 7, C.mute, { style: 'italic' });
			return { X, Y, ox, oy };
		}
	}
	const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), norm = a => Math.sqrt(dot(a, a));
	const above = (len, x) => Math.sqrt(Math.max(0, len * len - x * x)); // how far off its axis a vector stands, at x along it
	const turn = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
	const arcOf = (x, y, r, from, to) => range(65).flatMap(i => { const a = from + (to - from) * i / 64; return [x + r * Math.cos(a), y - r * Math.sin(a)]; });
	const products = w => w.mats.filter(m => m.from);
	const silu = g => g / (1 + Math.exp(-g));
	// the corners of the shape a set of points spans, in order
	function hull(points) {
		const s = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		const side = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
		const half = q => q.reduce((h, z) => { while (h.length > 1 && side(h.at(-2), h.at(-1), z) <= 0) h.pop(); h.push(z); return h; }, []).slice(0, -1);
		return [...half(s), ...half(s.reverse())];
	}
	const SQUARER = ['rope', 'blend']; // the pictures of a plane, taller than the rest
	const PICTURES = {
		// the plane of the vector and the axis of the entry, the vector slid along itself to length √8
		norm(pic, w, e) {
			const [U, , rms, N] = w.mats, u = U.rows[0], c = e.m === rms ? argabs(u) : e.c, len = norm(u), to = Math.sqrt(D);
			const ox = pic.w / 2, oy = pic.h - 20, S = Math.min((oy - 18) / Math.max(to, len), (ox - 72) / to);
			const tip = l => { const x = u[c] / len * l; return [ox + x * S, oy - above(l, x) * S]; }, was = tip(len), now = tip(to), out = u[c] < 0 ? 'right' : 'left';
			pic.path(arcOf(ox, oy, to * S, 0, Math.PI), C.gold, 1.4);
			pic.arrow([ox - to * S - 24, oy, ox + to * S + 24, oy], C.ink, 1);
			pic.ticks(-2, 2, oy, v => ox + v * S);
			pic.text(`entry ${c}`, ox + to * S + 30, oy, C.mute, { align: 'left', style: 'italic' });
			pic.arrow([ox, oy, ...now], C.navy, 2.2);
			pic.arrow([ox, oy, ...was], C.gold, 2.4);
			pic.drop([...now, now[0], oy]);
			pic.dot(now[0], oy, 3.5, C.navy);
			pic.symbol(U.name, was[0] + (u[c] < 0 ? -7 : 7), was[1] + 3, OCHRE, out);
			pic.symbol(N.name, now[0] + (u[c] < 0 ? -7 : 7), now[1] - 6, C.navy, out);
			pic.text('√8', ox + to * S * 0.72 + 8, oy - to * S * 0.72 - 7, OCHRE, { size: 12, align: 'left' });
		},
		// a pair of a head's entries, turned
		rope(pic, w, e) {
			const pairs = products(w).flatMap(m => m.from.A.rows.flatMap(q => [[q[0], q[1]], [q[2], q[3]]])), i = e.c >> 1, row = e.m.from.A.rows[e.r];
			const { X, Y, ox, oy } = pic.plane(Math.max(...pairs.map(norm)), i * 2), pair = [row[i * 2], row[i * 2 + 1]], now = turn(pair, cur * THETA[i]);
			const from = Math.atan2(pair[1], pair[0]), r = X(norm(pair)) - ox;
			pic.path(arcOf(ox, oy, r, 0, 2 * Math.PI), SOFT);
			pic.path(arcOf(ox, oy, r * 0.45, from, from + cur * THETA[i]), C.gold, 1.5);
			pic.arrow([ox, oy, X(pair[0]), Y(pair[1])], C.gold, 2);
			pic.arrow([ox, oy, X(now[0]), Y(now[1])], C.navy, 2.2);
			const foot = e.c % 2 ? [ox, Y(now[1])] : [X(now[0]), oy];
			pic.drop([X(now[0]), Y(now[1]), ...foot]);
			pic.dot(...foot, 3.5, C.navy);
		},
		// a head's keys at their true angles to its query, folded into one half-plane, each as long as makes the
		// axis read its score
		scores(pic, w, e) {
			const tips = m => transpose(m.from.B.rows).map(k => { const q = m.from.A.rows[0], sc = dot(q, k) / 2; return [sc, above(norm(q) * norm(k) / 2, sc)]; });
			const all = products(w).flatMap(tips), keys = tips(e.m), ox = pic.w / 2, oy = pic.h - 20;
			const S = Math.min((ox - 34) / Math.max(1, ...all.map(q => Math.abs(q[0]))), (oy - 20) / Math.max(...all.map(q => q[1]))), reach = (ox - 24) / S, R0 = Math.min(oy - 18, ox - 30);
			pic.path(arcOf(ox, oy, R0, 0, Math.PI), SOFT);
			[30, 60, 90, 120, 150].forEach(d => { const a = d * Math.PI / 180; pic.text(`${d}°`, ox + (R0 + 10) * Math.cos(a), oy - (R0 + 9) * Math.sin(a), C.mute, { size: 9 }); });
			pic.arrow([ox - reach * S, oy, ox + reach * S, oy], C.ink, 1);
			pic.ticks(-reach, reach, oy, v => ox + v * S, reach > 6 ? 2 : 1);
			pic.symbol(`q′^{(${products(w).indexOf(e.m)})}_${cur}`, pic.w - 2, oy - 13, C.ink, 'right');
			const place = ([x, y]) => [ox + x * S, oy - y * S];
			keys.forEach(k => pic.arrow([ox, oy, ...place(k)], C.faint, 1.1));
			const [x, y] = place(keys[e.c]), a = Math.atan2(oy - y, x - ox), r = Math.min(30, Math.hypot(x - ox, y - oy) * 0.5);
			pic.path(arcOf(ox, oy, r, 0, a), C.gold, 1.5);
			pic.drop([x, y, x, oy]);
			pic.path([ox, oy, x, oy], C.navy, 4);
			pic.arrow([ox, oy, x, y], C.navy, 2.3);
			pic.text(`${Math.round(a * 180 / Math.PI)}°`, ox + (r + 13) * Math.cos(a / 2), oy - (r + 10) * Math.sin(a / 2), OCHRE, { size: 11 });
			keys.forEach((k, j) => {
				const [kx, ky] = place(k), far = Math.hypot(...k) || 1;
				pic.text(tokName(j), kx + k[0] / far * 13, ky - k[1] / far * 9, j === e.c ? C.navy : C.mute, { size: j === e.c ? 12 : 10 });
			});
		},
		// a row of scores: on the curve of e^s, their heights end to end, the whole shrunk to 1
		softmax(pic, w, e) {
			const [S0] = w.mats, s = S0.rows[e.m.head ?? e.r], ex = s.map(Math.exp), sum = ex.reduce((a, b) => a + b, 0), on = e.m.w > 1 ? e.c : argmax(s), all = S0.rows.flat();
			const lo = Math.min(...all) - 0.4, hi = Math.max(...all) + 0.2, x0 = 22, x1 = pic.w - 44, foot = pic.h * 0.47, X = v => x0 + (v - lo) / (hi - lo) * (x1 - x0), Y = v => foot - v / Math.exp(hi) * (foot - 8);
			const words = S0.colNames, tone = j => j === on ? C.navy : j % 2 ? '#c3c3dd' : '#a4a5cf';
			pic.path(range(49).flatMap(i => { const v = lo + (hi - lo) * i / 48; return [X(v), Y(Math.exp(v))]; }), C.gold, 1.5);
			pic.symbol('e^s', x1 + 6, 14, OCHRE);
			pic.path([x0, foot, x1, foot], C.ink);
			pic.ticks(lo, hi, foot, X);
			s.forEach((v, j) => pic.path([X(v), foot, X(v), Y(ex[j])], tone(j), j === on ? 5 : 3.5));
			pic.text(words[on], X(s[on]), Math.max(13, Y(ex[on]) - 8), C.navy, { size: 11.5 });
			// two strips, the sum and its 1, each a word's share wide
			const top = foot + 36, low = pic.h - 18, half = (x1 - x0) / 4, tall = 15;
			let at = 0;
			ex.forEach((v, j) => {
				const [a, b] = [at / sum, (at += v) / sum], A = [x0 + a * (x1 - x0), x0 + b * (x1 - x0)], B = A.map(x => x0 + half + (x - x0) / 2), light = j === on ? '#ffffff' : C.ink;
				pic.area([A[0], top + tall, B[0], low, B[1], low, A[1], top + tall], j === on ? 'rgba(0,0,128,0.15)' : 'rgba(74,75,158,0.05)');
				pic.area([A[0], top, A[1], top, A[1], top + tall, A[0], top + tall], tone(j), C.paper);
				pic.area([B[0], low, B[1], low, B[1], low + tall, B[0], low + tall], tone(j), C.paper);
				pic.text(A[1] - A[0] > 34 ? words[j] : '', (A[0] + A[1]) / 2, top + tall / 2, light, { halo: false });
				pic.text(B[1] - B[0] > 26 ? fmt(v / sum) : '', (B[0] + B[1]) / 2, low + tall / 2, light, { halo: false });
			});
			pic.text(fmt(sum), x1 + 5, top + tall / 2, C.ink, { align: 'left', size: 11 });
			pic.text('1', x1 - half + 5, low + tall / 2, C.ink, { align: 'left', size: 11 });
		},
		// the values as discs, as large as their weights, and the weighted sum of them, tip to tail
		blend(pic, w, e) {
			const pair = q => [q[i * 2], q[i * 2 + 1]], i = e.c >> 1, { A, B } = e.m.from, a = A.rows[0], points = B.rows.map(pair), out = pair(e.m.rows[0]);
			const { X, Y } = pic.plane(Math.max(...products(w).flatMap(m => m.from.B.rows.flat()).map(Math.abs)) + 0.3, i * 2), place = ([x, y]) => [X(x), Y(y)];
			const corners = hull(points), radius = j => Math.max(1.5, 16 * Math.sqrt(a[j]));
			pic.area(points.flatMap((_, j) => place(corners[Math.min(j, corners.length - 1)] || points[0])), 'rgba(0,0,128,0.05)', SOFT);
			points.forEach((q, j) => pic.dot(...place(q), radius(j), 'rgba(74,75,158,0.35)', PLUM));
			let from = [0, 0];
			points.forEach((q, j) => { const to = [from[0] + a[j] * q[0], from[1] + a[j] * q[1]]; pic.arrow([...place(from), ...place(to)], C.gold, 1.5); from = to; });
			// a word met twice has one value, so its second name goes over its first
			points.forEach((q, j) => {
				const same = range(T).filter(l => l <= cur && WORDS[l] === WORDS[j]), [x, y] = place(q);
				pic.text(`${tokName(j)} ${fmt(a[j])}`, x, Math.max(12, y - 8 - Math.max(...same.map(radius)) - same.indexOf(j) * 12), C.ink);
			});
			pic.dot(...place(out), 4.5, C.navy);
			pic.symbol(`o^{(${products(w).indexOf(e.m)})}_${cur}`, X(out[0]) + 8, Y(out[1]) + 11, C.navy);
		},
		// the two arrows in the plane they span
		add(pic, w) {
			const [a, b] = w.mats.map(m => m.rows[0]), len = norm(a), along = dot(a, b) / len, up = above(norm(b), along), xs = [0, len, along, len + along], lo = Math.min(...xs), hi = Math.max(...xs);
			const S = Math.min((pic.w - 90) / (hi - lo), (pic.h - 46) / up), ox = pic.w / 2 - (lo + hi) / 2 * S, oy = (pic.h + up * S) / 2, X = v => ox + v * S, top = oy - up * S;
			pic.path([X(along), top, X(len + along), top], SOFT);
			pic.arrow([ox, oy, X(along), top], SOFT, 1.4);
			pic.arrow([ox, oy, X(len), oy], C.gold, 2.2);
			pic.arrow([X(len), oy, X(len + along), top], RUST, 2.2);
			pic.arrow([ox, oy, X(len + along), top], C.navy, 2.5);
			pic.symbol(w.mats[0].name, X(len / 2), oy + 11, OCHRE, 'center');
			pic.symbol(w.mats[1].name, X(len + along / 2) + 9, oy - up * S / 2, RUST);
			pic.symbol(w.mats[2].name, X(len + along), top - 10, C.navy, 'center');
		},
		// an expert's three gates on SiLU's curve, then the one worked and its value as the sides of a rectangle
		swiglu(pic, w, e) {
			const [g, sg, u] = w.mats.slice(w.mats.indexOf(e.m) > 3 ? 4 : 0).map(m => m.rows[0]), c = e.c, REACH = 2.6, top = Math.max(REACH, ...g);
			const S = Math.min(pic.w * 0.095, (pic.h - 40) / 3.5), ox = pic.w * 0.27, bx = pic.w * 0.76, oy = pic.h / 2 + REACH * S * 0.6;
			pic.path([ox - REACH * S, oy, ox + REACH * S, oy], C.faint);
			pic.path([ox, oy - REACH * S, ox, oy + 0.6 * S], C.faint);
			pic.ticks(-2, 2, oy, v => ox + v * S, 2);
			pic.path(range(49).flatMap(i => { const v = -REACH + (REACH + top) * i / 48; return [ox + v * S, oy - silu(v) * S]; }), C.gold, 1.6);
			pic.symbol('SiLU(g)', ox, oy - top * S - 12, OCHRE, 'center');
			pic.drop([ox + g[c] * S, oy, ox + g[c] * S, oy - sg[c] * S]);
			g.forEach((v, j) => pic.dot(ox + v * S, oy - sg[j] * S, j === c ? 4.5 : 3, j === c ? C.navy : C.dim));
			const x = bx + u[c] * S * 0.8, y = oy - sg[c] * S;
			pic.path([bx - 2.2 * S, oy, bx + 2.2 * S, oy], C.faint);
			pic.path([bx, oy - 2.2 * S, bx, oy + S], C.faint);
			pic.area([bx, oy, x, oy, x, y, bx, y], sg[c] * u[c] < 0 ? 'rgba(200,70,65,0.4)' : 'rgba(74,75,158,0.4)', C.navy);
			pic.symbol('area = m', bx, oy - top * S - 12, C.navy, 'center');
			pic.text(`u = ${fmt(u[c])}`, (bx + x) / 2, oy + (sg[c] < 0 ? -9 : 10), C.ink, { size: 11 });
			pic.text(fmt(sg[c]), bx + (u[c] < 0 ? 5 : -5), (oy + y) / 2, C.ink, { size: 11, align: u[c] < 0 ? 'left' : 'right' });
		},
	};
	Object.assign(PICTURES, { norm2: PICTURES.norm, finalNorm: PICTURES.norm, add2: PICTURES.add, pick: PICTURES.softmax });

	// the canvas they are painted on, moved into each page that has one; the marks, where they are on their way
	// there, and the token, step and size they are for
	const plot = document.createElement('canvas'), EASE = 70;
	let marks = [], spots = [], drawnFor = '', easing = 0, easedAt = 0, seen = false;
	function paint() {
		const cubes = ctx, k = devicePixelRatio;
		ctx = plot.getContext('2d');
		ctx.setTransform(k, 0, 0, k, 0, 0);
		ctx.clearRect(0, 0, plot.clientWidth, plot.clientHeight);
		ctx.lineJoin = 'round';
		marks.forEach((m, i) => PEN[m.pen](spots[i], m));
		ctx = cubes;
	}
	const settle = () => { cancelAnimationFrame(easing); easing = 0; spots = marks.map(m => [...m.at]); };
	function easeOn(now) {
		const k = 1 - Math.exp(-clamp(now - easedAt, 0, 64) / EASE); // a frame can be stamped before the glide was asked for
		let left = 0;
		easedAt = now;
		marks.forEach(({ at }, i) => at.forEach((v, j) => { const d = v - spots[i][j]; spots[i][j] += d * k; left = Math.max(left, Math.abs(d)); }));
		easing = requestAnimationFrame(easeOn);
		if (left < 0.3) settle();
		paint();
	}
	const sighted = new IntersectionObserver(([io]) => {
		seen = io.isIntersecting;
		if (!seen) return settle();
		drawnFor = ''; // it was not kept up while out of sight
		follow();
	}, { root: side });
	sighted.observe(plot);
	// the page's picture follows the entry worked on the left
	function follow() {
		const slot = $('.toy-pic', page);
		if (!slot) return settle();
		if (matrices && (!worked || laid.step !== shown)) return; // the page is a moment behind
		const w = workingOf(cur, shown), at = matrices ? worked : w.entries[w.shown], name = STEPS[shown][0];
		if (plot.parentNode !== slot) slot.prepend(plot);
		plot.classList.toggle('plane', SQUARER.includes(name));
		const wide = plot.clientWidth, tall = plot.clientHeight, now = [cur, shown, wide, devicePixelRatio].join();
		if (!wide) return;
		const pic = new Picture(wide, tall);
		PICTURES[name](pic, w, at);
		marks = pic.marks;
		if (now !== drawnFor || !seen || REDUCED) {
			if (now !== drawnFor) { plot.width = wide * devicePixelRatio; plot.height = tall * devicePixelRatio; }
			drawnFor = now;
			settle();
			if (seen) paint();
		} else if (!easing) {
			easedAt = performance.now();
			easing = requestAnimationFrame(easeOn);
		}
	}

	// ---- scroll --------------------------------------------------------------------------
	// The scroll lives inside the pane: a sticky stage over a spacer as long as the moves. Its stops are Setup and
	// the steps. LONG[i] is how many STEPs of scroll the move into stop i takes, and MARK[i] where it ends. The cubes'
	// moves are as long as their MOVE; the matrices' as long as their beats for the last token, which has the most,
	// with the last stop held for LEAD before them and the new one for REST after
	const LEAD = 0.14, REST = 0.45;
	let STEP = 400, ticking = false, LONG = [], MARK = [];
	function layout() {
		const h = scroller.clientHeight, long = busy => LEAD + busy + REST;
		const works = s => long(workingOf(T - 1, s).beats.reduce((sum, b) => sum + (b.mats ? 0.6 : 0.3), 0));
		LONG = [0, ...(matrices ? [long(1.5), ...range(NST - 1).map(s => works(s + 1))] : MOVE)];
		MARK = LONG.map((_, i) => LONG.slice(0, i + 1).reduce((a, m) => a + m, 0));
		stage.style.height = h + 'px';
		STEP = Math.max(160, Math.round(h * 0.6));
		spacer.style.height = (MARK.at(-1) * STEP) + 'px';
	}
	// laid out again, with the token kept where it is in its pass, and a glide under way aimed again
	function relayout() {
		const at = tau;
		layout();
		scroller.scrollTop = topOf(at);
		readTau();
		if (navTarget !== null) navTo(navTarget);
	}
	// minimised, or resized and not laid out again yet, the pane's scroll says nothing of the token
	const unsettled = () => scroller.clientHeight + 'px' !== stage.style.height;
	const readTau = () => {
		const y = clamp(scroller.scrollTop / STEP, 0, MARK.at(-1)), i = MARK.findLastIndex(m => m <= y); // an overscroll can read below 0
		tau = SETUP + (i < MARK.length - 1 ? i + (y - MARK[i]) / LONG[i + 1] : i);
	};
	const topOf = t => { const i = Math.floor(t - SETUP), k = t - SETUP - i; return (MARK[i] + (k && k * LONG[i + 1])) * STEP; };
	// a scroll position as [stop, u]: the stop being worked towards, once LEAD is past, and how far its beats have come
	function stopAt(tau) {
		const i = Math.floor(tau - SETUP), k = tau - SETUP - i, long = LONG[i + 1], gone = k && k * long;
		return gone > LEAD ? [SETUP + i + 1, clamp((gone - LEAD) / (long - LEAD - REST))] : [SETUP + i, 1];
	}
	const atEnd = () => tau >= NST - 1.001;
	const shareOf = tau => (tau - SETUP) / (NST - 1 - SETUP);
	const scrollToTau = (t, smooth) => scroller.scrollTo({ top: topOf(t), behavior: smooth && !REDUCED ? 'smooth' : 'auto' });
	scroller.addEventListener('scroll', () => {
		if (ticking) return;
		ticking = true;
		requestAnimationFrame(() => {
			ticking = false;
			if (unsettled()) return;
			readTau();
			draw();
		});
	}, { passive: true });

	// ---- controls ------------------------------------------------------------------------
	const tool = $('.lit-tool'), playBtn = $('[data-act="run"]', tool), ends = exeEnds(root);
	$('.toy-toks', tool).innerHTML = WORDS.map((w, j) => `<button type="button" class="lit-btn" data-tok="${j}">${w}</button>`).join('');
	function setTok(p) {
		cur = p;
		lastStep = null;
		sceneCache.clear();
		$$('[data-tok]', tool).forEach(b => exePress(b, +b.dataset.tok === p));
		draw();
	}
	let playing = false, lastT = 0, holdT = 0, rafPlay = 0, speed = 1;
	exeSpeed($('[data-in="speed"]', tool), speed, v => { speed = v; });
	// the status bar: whether Run plays, Finished at the end of the last token's last step, then the step and its words;
	// told again when the play starts or stops, and the transport greyed at the run's two ends
	function tell() {
		const stop = lastStep ?? SETUP, s = Math.max(0, stop), last = cur >= T - 1 && atEnd();
		$('.left', status).textContent = `${exeState(playing, last)} · ${stop === SETUP ? 'setup' : `step ${s + 1} of ${NST} · ${COMP_OF[s].nav} · ${DATA.steps[s].title}`}`;
		ends(cur === 0 && stop === SETUP, last);
	}
	function stopPlay() {
		playing = false;
		cancelAnimationFrame(rafPlay);
		exeRunning(playBtn, false);
		tell();
	}
	// play: scroll the pane at a steady pace, pause at the end, then run the next token, all at the speed chosen
	function startPlay() {
		stopGlide();
		readTau();
		if (atEnd()) scrollToTau(0, false);
		playing = true;
		lastT = performance.now();
		holdT = 0;
		let at = scroller.scrollTop; // with its fraction, which a slow speed needs and the pane may round off
		exeRunning(playBtn, true);
		tell();
		const tick = now => {
			rafPlay = requestAnimationFrame(tick);
			const dt = Math.min(64, now - lastT);
			lastT = now;
			if (unsettled()) return;
			readTau();
			if (atEnd()) {
				holdT += dt;
				if (holdT > 1800 / speed) {
					if (cur >= T - 1) return stopPlay();
					setTok(cur + 1);
					scrollToTau(0, false);
					holdT = 0;
				}
			} else {
				if (Math.abs(scroller.scrollTop - at) > 1) at = scroller.scrollTop; // the next token, or another layout
				at += STEP * dt * speed / (REDUCED ? 3200 : 2100);
				scroller.scrollTop = at;
			}
		};
		rafPlay = requestAnimationFrame(tick);
	}
	// step buttons: each click glides to the next whole step at GLIDE ms a STEP of scroll, so the motion plays on the
	// way at a pace to follow, and a long move takes as long as its scroll. A smooth scroll would cross any move in
	// about the same short time. The matrices, whose numbers are read on the way, go slower. A wheel or a touch takes over
	const GLIDE = { cubes: 1000, matrices: 1700 };
	let navTarget = null, glideRaf = 0;
	const stopGlide = () => { cancelAnimationFrame(glideRaf); navTarget = null; };
	function navTo(t) {
		cancelAnimationFrame(glideRaf);
		if (REDUCED) { navTarget = null; scrollToTau(t, false); return; }
		navTarget = t;
		const from = scroller.scrollTop, to = topOf(t), ms = Math.max(1, Math.abs(to - from) / STEP * GLIDE[matrices ? 'matrices' : 'cubes']), t0 = performance.now();
		const tick = now => {
			const u = clamp((now - t0) / ms);
			scroller.scrollTop = from + (to - from) * u;
			if (u < 1) glideRaf = requestAnimationFrame(tick);
			else navTarget = null;
		};
		glideRaf = requestAnimationFrame(tick);
	}
	// the cubes, turned back if they were dragged, or the matrices; What's This? follows
	function setView(view) {
		matrices = view === 'matrices';
		[yaw, pitch] = TURNED;
		root.classList.toggle('matrices', matrices);
		$$('[data-view]', tool).forEach(b => exePress(b, b.dataset.view === view));
		$$('[data-note][data-for]').forEach(n => { n.hidden = n.dataset.for !== view; });
		relayout();
		draw();
		follow();
	}
	const ACTS = {
		start() { setTok(0); stopGlide(); scrollToTau(SETUP, false); },
		end() { setTok(T - 1); stopGlide(); scrollToTau(NST - 1, false); },
		back() {
			const base = navTarget ?? Math.ceil(tau - 0.02);
			if (base <= 0 && cur > 0) { setTok(cur - 1); stopGlide(); scrollToTau(NST - 1, false); }
			else if (base > SETUP) navTo(base - 1);
		},
		next() {
			const base = navTarget ?? Math.floor(tau + 0.02);
			if (base < NST - 1) navTo(base + 1);
			else if (cur < T - 1) { setTok(cur + 1); stopGlide(); scrollToTau(0, false); }
		},
		run() { if (playing) stopPlay(); else startPlay(); },
	};
	tool.addEventListener('click', e => {
		const b = e.target.closest('button');
		if (!b) return;
		if (b.dataset.tok != null) {
			setTok(+b.dataset.tok);
		} else if (b.dataset.view) {
			setView(b.dataset.view);
		} else if (ACTS[b.dataset.act]) {
			if (b.dataset.act !== 'run') stopPlay();
			ACTS[b.dataset.act]();
		}
	});
	['wheel', 'touchstart'].forEach(ev => scroller.addEventListener(ev, () => { if (playing) stopPlay(); stopGlide(); }, { passive: true }));
	scroller.addEventListener('keydown', e => { if (!KEYS[e.key]) { if (playing) stopPlay(); stopGlide(); } });
	// the seek field, as the programs' is: pressed or dragged, the token goes to that point of its pass
	exeSeekBar(place, share => { stopPlay(); stopGlide(); scrollToTau(SETUP + share * (NST - 1 - SETUP), false); });
	// the keys wherever the focus is in the toy but on a control or the maths, whose keys are their own, as the
	// programs': Space plays and pauses, the arrows step, Home and End go to the run's two ends
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	root.addEventListener('keydown', e => {
		if (e.target.closest('button, select, input, .toy-side') || !KEYS[e.key]) return;
		e.preventDefault();
		if (KEYS[e.key] !== 'run') stopPlay();
		ACTS[KEYS[e.key]]();
	});

	// ---- hover ---------------------------------------------------------------------------
	function setHover(k) { hoverKey = k; draw(); }
	const inside = (pt, q) => {
		let sg = 0;
		for (let i = 0; i < q.length; i++) {
			const a = q[i], b = q[(i + 1) % q.length], c = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]);
			if (c !== 0) { if (!sg) sg = Math.sign(c); else if (Math.sign(c) !== sg) return false; }
		}
		return true;
	};
	// the tooltip for a cube or a node
	function describe(c) {
		const t = TOK[cur];
		if (c.node) {
			const n = c.node, v = fmt(n.val, 3), wait = n.fill < 1 ? ' (not reached yet)' : '';
			if (n.kind === 'zin') return `z[${n.i}] = ${v}${wait}`;
			if (n.kind === 'voc' || n.kind === 'bar') return `“${VOCAB[n.i]}”: logit ${fmt(t.logits[n.i], 3)}, p = ${t.probs[n.i].toFixed(3)}${wait}`;
			if (n.kind === 'r') {
				const k = t.top.indexOf(n.i);
				return `router score, expert ${n.i} = ${v}` + (wait || (k < 0 ? ' · passed over' : ` · picked, G = ${t.G[k].toFixed(3)}`));
			}
			if (n.kind === 'in' || n.kind === 'out') return (n.kind === 'in' ? `input ĥ[${n.i}] = ` : `output f[${n.i}] = `) + v + wait;
			// a neuron: expert ⌊i/3⌋'s neuron i mod 3, run only if the router picked that expert
			const e = Math.floor(n.i / FE), j = n.i % FE, x = t.ex.find(y => y.e === e);
			if (!x) return `expert ${e}, neuron ${j}: not run for ${WORDS[cur]}`;
			return `expert ${e}, ` + { g: `gate g, neuron ${j} = ${v} · SiLU ${fmt(x.sg[j], 3)}`, u: `value u, neuron ${j} = ${v}`, m: `neuron ${j}: SiLU(g) × u = ${v}` }[n.kind] + wait;
		}
		// named for the step its value comes from: mid-move a carried cube already holds the next step's, and an
		// earlier token's were left by its whole pass
		if (c.hollow) return `empty: the ${c.b === 'kd' ? 'key' : 'value'} head multi-head attention would keep for head ${c.h * GRP + 1}, ${tokName(c.t)}, ${c.i}`;
		if (c.b in COPY) return `${c.b === 'kc' ? 'K′' : 'V'} copy[kv head ${c.h}, for head ${c.h * GRP + 1}, ${tokName(c.t)}, ${c.i}] = ${fmt(c.val, 3)} · not cached`;
		const s = c.t === cur ? c.st : NST - 1, name = wallLabel(c.b, s)[0], who = tokName(c.t);
		const past = c.t < cur ? ' · from an earlier pass' : '';
		const v = c.b === 'a' && s !== ST.scores ? c.val.toFixed(3) : fmt(c.val, 3);
		if (c.b === 'a') return `${name}[head ${c.h}, query ${who}, key ${tokName(c.i)}] = ${v}${past}`;
		if (c.b === 'k' || c.b === 'v') return `${name}[kv head ${c.h}, for heads ${c.h * GRP} and ${c.h * GRP + 1}, ${who}, ${c.i}] = ${v}`;
		if (c.b === 'q' || c.b === 'o') return `${name}[head ${c.h}, ${who}, ${c.i}] = ${v}${past}`;
		return `${name}[${who}, ${c.i}] = ${v}${past}`;
	}
	let drag = null;
	const local = e => [e.offsetX, e.offsetY];
	canvas.addEventListener('pointerdown', e => {
		if (matrices) {
			const hit = entryAt(e);
			if (hit) hit.w.shown = hit.i;
			return;
		}
		if (e.pointerType !== 'mouse') return;
		drag = { x: e.clientX, y: e.clientY, yaw, pitch };
		canvas.setPointerCapture(e.pointerId);
		canvas.classList.add('drag');
		tip.hidden = true;
	});
	canvas.addEventListener('pointermove', e => {
		if (matrices) {
			const hit = entryAt(e);
			if (hit?.w !== pointed?.w || hit?.i !== pointed?.i) { pointed = hit; draw(); }
			return;
		}
		if (drag) {
			yaw = drag.yaw + (e.clientX - drag.x) * 0.008;
			pitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.008, -0.2, 1.2);
			draw();
			return;
		}
		if (e.pointerType !== 'mouse') return;
		const pt = local(e);
		let hit = null;
		const nh = nodeHits.find(n => Math.hypot(n.x - pt[0], n.y - pt[1]) <= n.r + 2);
		if (nh) hit = { id: nh.id, c: { node: nh } };
		for (let i = faces.length - 1; i >= 0 && !hit; i--) if (faces[i].pts.some(q => inside(pt, q))) hit = faces[i];
		if (hit) {
			tip.hidden = false;
			tip.textContent = describe(hit.c);
			tip.style.left = Math.max(4, Math.min(pt[0] + 14, W - tip.offsetWidth - 4)) + 'px';
			tip.style.top = Math.min(pt[1] + 16, H - 24) + 'px';
		} else {
			tip.hidden = true;
		}
		const k = hit ? hit.id : null;
		if (k !== hoverKey) setHover(k);
	});
	const endDrag = () => { drag = null; canvas.classList.remove('drag'); };
	canvas.addEventListener('pointerup', endDrag);
	canvas.addEventListener('pointercancel', endDrag);
	canvas.addEventListener('pointerleave', () => { tip.hidden = true; pointed = null; if (matrices) draw(); else if (hoverKey) setHover(null); });

	// ---- start -----------------------------------------------------------------------------
	// The toy starts the first time its pane has a size, so never on a phone, where it is hidden.
	// Only then is KaTeX fetched, pinned by its hashes; the side is typeset once it has run, or
	// failed, which leaves the TeX as code.
	const KATEX = 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min';
	const SRI = { css: 'sha384-nB0miv6/jRmo5UMMR1wu3Gz6NLsoTkbqJghGIsx//Rlm+ZU03BU6SQNC66uf4l5+', js: 'sha384-7zkQWkzuo3B5mTepMUcHkMB5jZaolc2xDwL6VFqjFALcbeS9Ggm/Yr2r3Dy4lfFg' };
	let started = false;
	function start() {
		started = true;
		const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: KATEX + '.css', integrity: SRI.css, crossOrigin: 'anonymous' });
		// the canvas draws in KaTeX's face too, and has to be told when it is there
		css.onload = () => Promise.all(['', 'bold ', 'italic '].map(f => document.fonts.load(`${f}12px KaTeX_Main`))).then(() => { fitMaths(page); draw(); });
		root.append(css);
		const run = () => {
			buildMap();
			layout();
			readTau();
			fit();
			setTok(cur);
		};
		if (window.katex) return run();
		const js = Object.assign(document.createElement('script'), { src: KATEX + '.js', integrity: SRI.js, crossOrigin: 'anonymous', onload: run, onerror: run });
		root.append(js);
	}
	const resized = new ResizeObserver(() => {
		if (!scroller.clientHeight) return;
		if (!started) start();
		else if (W) { relayout(); fit(); draw(); fitMaths(page); follow(); }
	});
	resized.observe(scroller);
	// a new paper or text size from System Properties: the cached scenes faded to the old paper go
	const repaper = () => { readPaper(); sceneCache.clear(); draw(); fitMaths(page); if (seen) paint(); };
	document.addEventListener('settings:changed', repaper);
	// a closed window lets go of everything, so it can be freed
	document.addEventListener('content:swapped', function closed() {
		if (root.isConnected) return;
		resized.disconnect();
		sighted.disconnect();
		cancelAnimationFrame(easing);
		document.removeEventListener('settings:changed', repaper);
		stopPlay();
		stopGlide();
		clearTimeout(explainTimer);
		document.removeEventListener('content:swapped', closed);
	});
})();
