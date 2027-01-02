// 305. mixtral: one Mixtral decoder layer in its window. A toy model built to
// Mixtral's recipe at d = 8 runs in the browser. The pane on the left plays one token's
// pass through the layer as the pane is scrolled, with the tensors as cubes or each step
// as matrices of numbers; the pane on the right is the current step's maths, a page of a
// textbook in that token's numbers. Prose and TeX come from _data/mixtral.yml via the JSON
// script in the page; KaTeX typesets them. The desktop re-creates a page's scripts when it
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
	const C = { ink: '#000000', navy: '#000080', red: '#b00000', mute: '#55505a', dim: '#85808a', faint: '#9b96a0', paper: '#fbfafb', gold: '#c8a000' };
	const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
	const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
	const tint = (c, k) => c.map(v => Math.round(255 + (v - 255) * k)); // k of the colour over white
	const fade = (c, k) => tint(c, 1 - k); // k of the way back to white
	const strength = (v, max) => Math.min(1, Math.abs(v) / max) * 0.92;
	const between = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k); // k of the way from one colour or rectangle to another
	const valueColour = (v, max = 3) => tint(v >= 0 ? NAVY : RED, strength(v, max)); // a signed value: navy up, red down
	const weightColour = w => tint(NAVY, Math.min(1, w) * 0.92); // an attention weight in [0, 1]
	const textOn = k => k > 0.5 ? '#ffffff' : '#000000';
	const EDGE = ['rgb(92,98,158)', 'rgb(184,104,104)'], edgeColour = w => EDGE[w >= 0 ? 0 : 1]; // a weight's edge: a muted navy up, red down
	const fmt = (v, d = 2) => { const s = Math.abs(v).toFixed(d); return (v < 0 && +s !== 0 ? '−' : '') + s; };
	const SUB = '₀₁₂₃₄₅';
	const tokName = j => WORDS[j] + SUB[j];
	const tokHtml = j => `<i>${WORDS[j]}</i><sub>${j}</sub>`;
	const ease = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
	// an even pace between two soft ends, SOFTEN long, so that what is made half way through a step goes no faster than the rest
	const SOFTEN = 0.14, pace = k => (k < SOFTEN ? k * k / (2 * SOFTEN) : k > 1 - SOFTEN ? 1 - SOFTEN - (1 - k) ** 2 / (2 * SOFTEN) : k - SOFTEN / 2) / (1 - SOFTEN);
	const stretch = (k, a, b) => ease(clamp((k - a) / (b - a))); // eased over the window [a, b]
	const lerp = (a, b, k) => a + (b - a) * k;
	const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
	const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

	// ---- the twenty steps -------------------------------------------------------
	// One row a step: its name in the code, the walls lit (the others fade back), where the camera
	// looks, in units down the page, and, if not 1, how many steps of scroll the move into it takes.
	// _plugins/check_mixtral.rb counts these rows against mixtral.yml.
	const STEPS = [
		['arrive', ['x'], 0, 0.5],
		['norm', ['x'], 0, 2.5],
		['qkv', ['x', 'q', 'k', 'v'], 21.9, 4],
		['rope', ['q', 'k'], 29.3, 2.5],
		['cache', ['k', 'v'], 29.3, 1.6],
		['repeat', ['k', 'v', 'kc', 'vc'], 29.3],
		['scores', ['q', 'k', 'kc'], 29.3, 2.5],
		['softmax', [], 29.3, 3],
		['blend', ['v', 'vc', 'o'], 29.3, 2.5],
		['wo', ['o', 'h'], 41.5, 2],
		['add', ['x', 'h'], 41.5],
		['norm2', ['h'], 51.1, 2.5],
		['route', ['h'], 66.8, 4],
		['gateUp', ['h'], 68.2, 6],
		['swiglu', [], 70.8, 4.5],
		['down', ['y'], 81.4, 3.5],
		['add2', ['h', 'y'], 81.4],
		['finalNorm', ['y', 'z'], 102.8, 3],
		['logits', ['z'], 106.8, 3],
		['pick', [], 106.8, 1.5],
	];
	const ST = Object.fromEntries(STEPS.map(([name], s) => [name, s]));
	const SETUP = -1; // the stop before step 1
	const FOCUS = STEPS.map(r => r[1]), FOCUS_Y = STEPS.map(r => r[2]), MOVE = STEPS.map(r => r[3] ?? 1), NST = STEPS.length;

	// ---- geometry -----------------------------------------------------------------
	// Scene units: a cube of the residual stream is one unit; x runs right, y runs down the page (stored negative, so up
	// is up for the camera), z toward the viewer. A wall holds one row per token. Attention's walls stand side by side in
	// its box in lanes, one a query head: q, k, the weights' heatmap, v and o, each at SMALL of a unit. A key-value head
	// sits in the lane of its group's first query head; the group's other lane holds, empty, the head multi-head
	// attention would keep
	const HS = 0.42, SMALL = 0.82, HOLD = 0.18, RAILX = -2.15; // RAILX: the residual stream's axis
	const LANE = { h: 5.9, z: -2.2 }; // a lane's height, and the plane attention's walls stand on
	const SUM_X = -0.85; // the two ⊕, between the axis and the walls
	const PANEL = { x1: 31.3, z: -2.9 }; // the boxes' backs: their right edge and their plane, behind the front walls
	const WALLS = {
		x: { x: 0, top: 0, w: 8, u: 1 },
		q: { x: 0.6, top: 16.9, w: DH, u: SMALL },
		k: { x: 5.2, top: 16.9, w: DH, u: SMALL },
		v: { x: 21.8, top: 16.9, w: DH, u: SMALL },
		o: { x: 26.9, top: 16.9, w: DH, u: SMALL },
		h: { x: 0, top: 47.3, w: 8, u: 1 },
		y: { x: 0, top: 87.3, w: 8, u: 1 },
	};
	const FRONT = ['x', 'h', 'y']; // the residual stream's walls, in front of the boxes
	// the copies of a key or value head, kc and vc, go in the lane of its group's second query head; until Repeat
	// and after the blend that lane holds kd and vd, empty cubes for the head multi-head attention would keep there
	const COPY = { kc: 'k', vc: 'v', kd: 'k', vd: 'v' }, SHIFT = { k: 0, v: 0, kc: 1, vc: 1, kd: 1, vd: 1 };
	// h is a query head in q and o, a key-value head in k and v and their copies
	const laneOf = (b, h) => b in SHIFT ? h * GRP + SHIFT[b] : h;
	const laneTop = n => WALLS.q.top + n * LANE.h;
	const wallOf = b => WALLS[COPY[b] ?? b];
	const cellPos = (b, h, t, i) => {
		const { x, top, u } = wallOf(b), front = FRONT.includes(b);
		return [x + (i + 0.5) * u, -((front ? top : laneTop(laneOf(b, h))) + (t + 0.5) * u), front ? 0 : LANE.z];
	};
	// column c of n, in window [a, b] of a move: when its edges light, for `lit` of the move
	const colWin = (c, n, [a, b], lit) => { const k = a + (b - a) * c / n; return [k, k + lit]; };
	// x̂ → q, k, v, a product at a time. First q_proj(x̂): the token's whole row, 16 wide for q and 8 for k and v, is made
	// in the gap over the box, a column of the weight after another, in `make`. Then .view(H, d_h): the row is cut and
	// wraps into a block over its wall, a row a head and the first a row up, in `cut`, and each head goes straight down
	// to its lane in `drop`
	const PROJ = [['q', model.Wq], ['k', model.Wk], ['v', model.Wv]], ROW = { x: WALLS.q.x, y: -8.1, z: 1.2 };
	const BEATS = Object.fromEntries(PROJ.map(([b], n) => {
		const at = 0.325 * n;
		return [b, { make: [at + 0.015, at + 0.13], cut: [at + 0.165, at + 0.215], drop: [at + 0.235, at + 0.325] }];
	}));
	const makeWin = (b, c, n) => colWin(c, n, BEATS[b].make, 0.025);
	const rowPos = c => [ROW.x + (c + 0.5) * SMALL, ROW.y, ROW.z];
	// the way of entry c of n to `end`, its place in the wall
	const madePath = (b, c, n, end) => {
		const { cut, drop } = BEATS[b], row = rowPos(c), h = Math.floor(c / DH);
		const block = [WALLS[b].x + (c % DH + 0.5) * SMALL, ROW.y + (1 - h) * SMALL * 1.12, ROW.z], over = [end[0], end[1], ROW.z];
		return { path: [[makeWin(b, c, n)[1], row], [cut[0], row], [cut[1], block], [drop[0], block], [lerp(...drop, 0.62), over], [drop[1], end]] };
	};
	// The gap over the experts works the same: a row is made in `make`, waits, and in `drop` goes along to its place over
	// the box and straight down. The router's scores land in its table as numbers; g and u, a product for each of the
	// token's two experts, on those experts' nodes
	const picks = name => () => range(D).map(f => TOK[cur].top.flatMap(e => model.EX[e][name][f]));
	const FEEDS = {
		r: { step: ST.route, y: -55.8, n: NE, make: [0.03, 0.36], drop: [0.44, 0.6], W: () => model.Wg },
		g: { step: ST.gateUp, y: -55.8, n: 2 * FE, part: FE, make: [0.02, 0.2], drop: [0.28, 0.46], W: picks('W1') },
		u: { step: ST.gateUp, y: -55.8, n: 2 * FE, part: FE, make: [0.52, 0.7], drop: [0.78, 0.96], W: picks('W3') },
	};
	const feedPos = (b, c) => [ROW.x + (c + 0.5) * SMALL + (FEEDS[b].part ? 0.7 * Math.floor(c / FEEDS[b].part) : 0), FEEDS[b].y, ROW.z];
	const feedWin = (b, c) => colWin(c, FEEDS[b].n, FEEDS[b].make, 0.03);
	const feedPath = (b, c, end) => {
		const { drop } = FEEDS[b], row = feedPos(b, c), over = [end[0], row[1], row[2]];
		return { path: [[feedWin(b, c)[1], row], [drop[0], row], [lerp(...drop, 0.36), over], [lerp(...drop, 0.76), [end[0], end[1], row[2]]], [drop[1], end]] };
	};
	// Attention ends the other way round: o's heads join into one flat row of 16 under the lanes in UNFOLD, the last lane
	// first, the row holds, and Wo's sweep reads it in MIX
	const UNFOLD = [0.04, 0.24], MIX = [0.48, 0.86], FLAT = { x: 9, y: -41.9 };
	const flatPos = c => [FLAT.x + (c + 0.5) * SMALL, FLAT.y, 0];
	// and so do the experts: each one's m, times its share G, comes under the box, and W2 takes the two rows to f
	const FLAT2 = { x: 12.5, y: -82.1 };
	const flat2Pos = c => [FLAT2.x + (c + 0.5) * SMALL + 0.7 * Math.floor(c / FE), FLAT2.y, 0];
	const gateBeat = c => [0.06 + 0.3 * c, 0.34 + 0.3 * c]; // when column c of g is squashed and meets u's
	const mixWin = f => colWin(f, D, MIX, 0.05);
	// The two dot products of a head. Into Scores, the query meets key j of the token's cur + 1 in keyBeat(j), and that
	// score is made; over ROOT they are all divided by √d_h. Into the blend, the weights meet column i of V in
	// colBeat(i), and that entry of o is made
	const ROOT = [0.88, 0.97];
	const keyBeat = j => { const long = 0.7 / (cur + 1); return [0.16 + j * long, 0.16 + (j + 1) * long]; };
	const colBeat = i => [0.36 + 0.15 * i, 0.51 + 0.15 * i];
	const beatAt = (k, beat, n) => range(n).findIndex(i => { const [a, b] = beat(i); return k >= a && k < b; }); // the one at k, or −1
	const MAP = { x: 11.3, w: 1.16 }; // the heatmaps' left edge and a cell's width; a cell is as high as a cube
	// RoPE as arrows: a pair of a head's entries is an arrow on a plane of its own, drawn in the place of its lane's
	// heatmap, which steps aside. The planes come in, the pairs turn over SPIN, their cubes recolouring as they go, and
	// the planes leave as the next move starts. `seen` is how far they are in, `spun` how far the pairs have come
	const SPIN = [0.18, 0.86];
	const turning = (s, k) => s === ST.qkv ? { seen: clamp(k / 0.14), spun: pace(clamp((k - SPIN[0]) / (SPIN[1] - SPIN[0]))) }
		: s === ST.rope ? { seen: 1 - clamp(k / 0.3), spun: 1 } : { seen: 0, spun: 0 };
	const HEADS = [['q', NH], ['k', NKV]].flatMap(([b, n]) => range(n).map(h => [b, h])); // the heads that turn
	const pairOf = (b, h, j) => TOK[cur][b].slice(h * DH + 2 * j, h * DH + 2 * j + 2); // pair j of one, before its turn
	// the router's table, a row a token and a column an expert
	const FX = 2.4, NETW = 19.6; // the left edge and width of the router's table and the experts under it
	const GATES = { x: FX, w: NETW / NE, n: NE, top: 63.7 };
	// the experts: a box each under the table, with its 3 neurons in it, a gate node fed by W1, a value node fed by W3 and
	// their product. The two the router picks open up, wide enough for their numbers, and the rest close to slips; o is
	// how far. Neuron n is neuron n mod 3 of expert ⌊n/3⌋
	const NY = { g: 72.1, u: 73.9, m: 78.7 }, NR = { g: 0.42, u: 0.42, m: 0.44 }, BOX = [NY.g - 0.85, NY.m + 0.8]; // the nodes' rows and radii, the boxes' top and bottom
	const EW = FE * 0.7, EGAP = (NETW - NE * EW) / (NE - 1), WIDE = 6.4, SLIP = 0.82, SLIP_GAP = (NETW - 2 * WIDE - (NE - 2) * SLIP) / (NE - 1); // a box's width and the gap between two, then once opened
	let opened = 0; // how far they are; drawScene keeps it
	const wideOf = (e, o) => lerp(EW, TOK[cur].top.includes(e) ? WIDE : SLIP, o);
	const EX0 = (e, o) => FX + range(e).reduce((x, i) => x + wideOf(i, o) + lerp(EGAP, SLIP_GAP, o), 0); // expert e's left edge
	const midOf = (e, o) => EX0(e, o) + wideOf(e, o) / 2;
	const NODE_AT = { g: 0.27, u: 0.73, m: 0.5 }; // across its neuron's share of the box
	const nodePos = (kind, n, o = 1) => { const e = Math.floor(n / FE); return [EX0(e, o) + (n % FE + NODE_AT[kind]) * wideOf(e, o) / FE, -NY[kind], LANE.z]; };
	const neuron = c => TOK[cur].top[Math.floor(c / FE)] * FE + c % FE; // entry c of the two experts' g, u or m
	// the components: a box each, lit while the token is inside it, from `top` down to `foot`
	const CASES = [
		{ name: 'Attention', sub: '4 query heads on 2 key-value heads here; 32 on 8, 42 M weights in Mixtral', top: 12.9, foot: 41.4, steps: [ST.norm, ST.wo] },
		{ name: 'Experts', sub: '8 experts of 3, 2 run a token; 8 of 14,336 in Mixtral, 1.4 B weights', top: 59.7, foot: 81.6, steps: [ST.norm2, ST.down] },
		{ name: 'LM head', sub: '16 tokens here; 32,000 in Mixtral, 131 M weights', top: 98.8, foot: 117.8, steps: [ST.finalNorm, ST.pick] },
	];
	const LAST = CASES[CASES.length - 1];
	// the LM head, left to right: z stood up, then a row a word, its logit, its name and its probability's bar. `z` is the
	// top of z's column and `top` of the words' rows; the rest are left edges. The final norm's
	// row lands in NORM.land, its entries' bars grow, their rms is marked, and all are divided by it
	const HEAD = { zx: 3.6, z: 106, top: 102.7, logit: 12, word: 14.65, bar: 17.35 }, LOGITW = 1.9, NORM = { land: [0.03, 0.36], grow: [0.38, 0.5], mark: [0.53, 0.6], divide: [0.68, 0.92] };
	const zPos = i => [HEAD.zx + SMALL / 2, -(HEAD.z + (i + 0.5) * SMALL), LANE.z];
	const wordY = j => HEAD.top + (j + 0.5) * SMALL; // the middle of word j's row
	const logitWin = j => colWin(j, NV, [0.06, 0.86], 0.09);
	const AFTER_Y = 93.8; // where the axis ends and "then 31 more layers" begins
	const caseOn = (c, s) => s >= c.steps[0] && s <= c.steps[1];
	const BACK_FADE = 0.35; // the cubes in the boxes are a step paler than the stream's walls, but for the token's own lit row

	// ---- the cache --------------------------------------------------------------------
	// the token's own key and value rows wait a little under the cached ones. The cache fades back as RoPE's planes
	// leave, the two rows go up into it in WRITE, and it lights again a row at a time from the new one up, all of it
	// there to be read, each row pushed up a little by the one under it as it does
	const WRITE = [0.3, 0.6], DIM = 0.6;
	const nudge = (k, a) => 0.13 * Math.sin(Math.PI * clamp((k - a) / 0.16));
	const waitPos = (b, h, i) => { const [x, y, z] = cellPos(b, h, cur, i); return [x, y - (cur ? 0.5 : 0), z]; };
	function written(cells, s, k) {
		if (s !== ST.cache - 1 || !k) return cells;
		const out = new Map(cells), before = scene(cur, s), up = stretch(k, ...WRITE);
		['k', 'v'].forEach(b => range(NKV).forEach(h => range(DH).forEach(i => {
			const own = `${b}|${h}|${cur}|${i}`;
			out.set(own, { ...cells.get(own), y: lerp(waitPos(b, h, i)[1], cellPos(b, h, cur, i)[1], up) + (cur ? nudge(k, WRITE[1] - 0.06) : 0) });
			range(cur).forEach(t => {
				const id = `${b}|${h}|${t}|${i}`, c = cells.get(id), a = WRITE[1] + 0.24 * (cur - 1 - t) / cur, lit = stretch(k, a, a + 0.12);
				const back = lit ? DIM * (1 - lit) : lerp(before.get(id).fade, DIM, clamp(k / WRITE[0]));
				out.set(id, { ...c, y: c.y + nudge(k, a - 0.02), fade: back, col: fade(c.base, back) });
			});
		})));
		return out;
	}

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
			// the cache's earlier rows stay strong while k and v are lit, except at q, k and v, which makes only this token's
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
			if (live) for (let f = 0; f < NH * DH; f++) { // an earlier token's queries are not kept (drawKept)
				const n = Math.floor(f / DH), i = f % DH, qv = s === ST.qkv ? r.q[f] : r.qr[f];
				put('q', n, t, i, qv, valueColour(qv), madePath('q', f, NH * DH, cellPos('q', n, t, i)));
			}
			for (let f = 0; f < NKV * DH; f++) {
				const h = Math.floor(f / DH), i = f % DH, kv = live && s === ST.qkv ? r.k[f] : r.kr[f];
				// k and v wait under the cache until it takes them (written)
				const enter = b => {
					const end = live && s < ST.cache ? waitPos(b, h, i) : cellPos(b, h, t, i);
					return { y: end[1], ...(live ? madePath(b, f, NKV * DH, end) : {}) };
				};
				put('k', h, t, i, kv, valueColour(kv), enter('k'));
				put('v', h, t, i, r.v[f], valueColour(r.v[f]), enter('v'));
			}
			// the lane of each group's second query head, for every cached row: from Repeat to the blend, the row's
			// copy; otherwise empty cubes
			if (!live || s >= ST.cache) {
				const copied = s >= ST.repeat && s <= ST.blend;
				for (let f = 0; f < NKV * DH; f++) {
					const h = Math.floor(f / DH), i = f % DH, fly = b => s === ST.repeat ? { from: cellPos(b, h, t, i) } : {};
					if (copied) {
						put('kc', h, t, i, r.kr[f], valueColour(r.kr[f]), fly('k'));
						put('vc', h, t, i, r.v[f], valueColour(r.v[f]), fly('v'));
					} else {
						put('kd', h, t, i, 0, WHITE, { hollow: true });
						put('vd', h, t, i, 0, WHITE, { hollow: true });
					}
				}
			}
			if (!reached(ST.blend)) continue;
			for (let h = 0; h < NH; h++) {
				for (let i = 0; i < DH; i++) put('o', h, t, i, r.heads[h].o[i], valueColour(r.heads[h].o[i]), live ? { grow: true, win: [colBeat(i)[0] + 0.05, colBeat(i)[1] - 0.02] } : {});
			}
			if (!reached(ST.wo)) continue;
			for (let f = 0; f < D; f++) {
				const v = live && s === ST.wo ? r.att[f] : live && s === ST.norm2 ? r.hn[f] : r.out[f];
				put('h', 0, t, f, v, valueColour(v), live ? { grow: true, win: mixWin(f) } : {});
			}
			if (reached(ST.down)) for (let f = 0; f < D; f++) {
				const v = live && s === ST.down ? r.f[f] : r.y[f];
				put('y', 0, t, f, v, valueColour(v), live ? { grow: true, win: mixWin(f) } : {});
			}
		}
		const r = TOK[p];
		if (s >= ST.finalNorm) r.zn.forEach((val, i) => { // only the token's own: the head reads no other
			const [x, y, z] = zPos(i);
			cells.set(`z|0|${p}|${i}`, { b: 'z', h: 0, t: p, i, val, st: s, x, y, z, u: SMALL, base: valueColour(val), fade: lit.includes('z') ? 0 : 0.45, op: 1, sc: 1 });
		});
		if (s === ST.wo) for (let c = 0; c < NH * DH; c++) {
			const n = Math.floor(c / DH), i = c % DH, v = r.cat[c];
			const at = cellPos('o', n, p, i), to = flatPos(c); // it leaves its box forward, then goes down before the wall
			ghost(`go|${c}`, at, to, valueColour(v), { via: [at[0], at[1], to[2]], win: UNFOLD.map(k => k + 0.07 * (NH - 1 - n)), life: MIX[1], u: SMALL });
		}
		if (s === ST.down) r.ex.forEach((x, h) => x.m.forEach((m, c) => {
			const at = nodePos('m', x.e * FE + c), to = flat2Pos(h * FE + c);
			ghost(`gm|${h}|${c}`, at, to, valueColour(m * r.G[h]), { via: [at[0], at[1], to[2]], win: UNFOLD.map(k => k + 0.07 * (1 - h)), life: MIX[1], u: SMALL });
		}));
		// the rows made as cubes that land as something else: the router's scores as numbers in its table, g and u as nodes
		const land = (b, vals, place, max) => vals.forEach((v, c) => {
			const end = place(c);
			cells.set(`${b}|${c}`, { b, h: 0, t: p, i: c, ghost: true, landed: FEEDS[b].drop[1], x: end[0], y: end[1], z: end[2], u: SMALL, base: valueColour(v, max), fade: 0, op: 0, sc: 1, ...feedPath(b, c, end) });
		});
		if (s === ST.route) land('r', r.r, c => [GATES.x + (c + 0.5) * GATES.w, -(GATES.top + (p + 0.5) * SMALL), LANE.z], 4);
		if (s === ST.gateUp) ['g', 'u'].forEach(b => land(b, r.ex.flatMap(x => x[b]), c => nodePos(b, neuron(c)), 3));
		// the residual: a copy of the row comes down the pipe and joins the sum
		const railGhosts = (src, dst, vals) => {
			for (let f = 0; f < D; f++) ghost(`r${s}|${f}`, cellPos(src, 0, p, f), cellPos(dst, 0, p, f), valueColour(vals[f]), { rail: true, ri: f, peak: 0.9, sc: 0.85 });
		};
		if (s === ST.add) railGhosts('x', 'h', r.x);
		if (s === ST.add2) railGhosts('h', 'y', r.out);
		cells.forEach(c => { c.col = fade(c.base, c.fade); });
		sceneCache.set(key, cells);
		return cells;
	}

	// a ghost part-way through its flight: `win` is the part of the move it flies in,
	// `life` keeps it at full strength until then; rail ghosts go out to the pipe, down it and back
	function ghostAt(g, k) {
		if (g.path) { const [x, y, z] = along(g.path, k); return { ...g, x, y, z, op: k < g.path[0][0] || k > g.landed ? 0 : 1 }; }
		if (g.win) {
			// with `via`, the flight turns there, as far into the window as it is into the way
			const kg = ease(clamp((k - g.win[0]) / (g.win[1] - g.win[0]))), end = [g.x, g.y, g.z], v = g.via;
			const q = v ? along([[0, g.from], [dist3(g.from, v) / (dist3(g.from, v) + dist3(v, end)), v], [1, end]], kg, t => t) : lerp3(g.from, end, kg);
			const op = g.life ? g.peak * (k < g.life ? 1 : clamp(1 - (k - g.life) / 0.14)) : g.peak * Math.sin(Math.PI * kg);
			return { ...g, x: q[0], y: q[1], z: q[2], op, sc: g.life ? 1 : 0.8 * (1 - 0.5 * kg) };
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

	// a point along a path of [k, position] stops, held before the first and after the last, and slowing into each
	function along(stops, k, soft = ease) {
		if (k <= stops[0][0]) return stops[0][1];
		const j = stops.findIndex(([kj]) => kj >= k);
		if (j < 0) return stops[stops.length - 1][1];
		const [k0, a] = stops[j - 1], [k1, b] = stops[j];
		return lerp3(a, b, k1 > k0 ? soft((k - k0) / (k1 - k0)) : 1);
	}

	// a scroll position as [s, k]: scene s held for a while, k = 0, then moved into scene s + 1. A long move rests as
	// long as any other at each end, so its hold is a smaller part of it
	function moveAt(tau) {
		const s = Math.min(NST - 1, Math.floor(tau));
		if (s === NST - 1) return [s, 0];
		const hold = HOLD / MOVE[s + 1];
		return [s, pace(clamp((tau - s - hold) / (1 - 2 * hold)))];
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
				out.set(id, { ...to, x: L(from.x, to.x), y: L(from.y, to.y), z: L(from.z, to.z), col: from.col.map((c, i) => Math.round(c + (to.col[i] - c) * k)), op: 1, sc: 1 });
			} else if (to.path) {
				const q = along(to.path, k);
				out.set(id, { ...to, x: q[0], y: q[1], z: q[2], op: k < to.path[0][0] ? 0 : 1 });
			} else if (to.from) {
				const q = lerp3(to.from, [to.x, to.y, to.z], kk); // a copy, over the rows it passes
				out.set(id, { ...to, x: q[0], y: q[1], z: q[2] + 1.1 * Math.sin(Math.PI * kk), op: to.win && kk <= 0 ? 0 : 1 });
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
	const TURNED = [-0.58, 0.25]; // yaw and pitch, radians: turned a little aside and seen from a little above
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
	// the paper the matrices are on, as a #rrggbb in --paper
	function readPaper() {
		const hex = getComputedStyle(canvas).getPropertyValue('--paper').trim();
		if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
		PAPER = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
		C.paper = hex;
	}
	readPaper();

	// pixels a unit: the scene's full width at the turned view has to fit the pane, and the four lanes its height
	function fit() {
		W = Math.max(200, stage.clientWidth);
		H = Math.max(200, stage.clientHeight);
		const saved = [yaw, pitch];
		[yaw, pitch] = TURNED;
		let lo = Infinity, hi = -Infinity;
		// the scene as the turned view places it
		[[RAILX - 1.2, 0], [PANEL.x1 + 0.4, PANEL.z]].forEach(([x, z]) => {
			const r = rotate(x - CX, 0, z + 1);
			lo = Math.min(lo, r[0]);
			hi = Math.max(hi, r[0]);
		});
		[yaw, pitch] = saved;
		S = Math.min((W - 24) / (hi - lo), H / 31, 24);
		OX = W / 2 - S * (hi + lo) / 2;
		OY = H / 2;
		dpr = (window.devicePixelRatio || 1) * stage.getBoundingClientRect().width / stage.clientWidth;
		canvas.width = Math.round(W * dpr);
		canvas.height = Math.round(H * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		gl?.size();
	}
	// the camera follows the step, kept between the top labels and the last box. With
	// yaw, the left of the scene rises and the right drops by |sin yaw|·tan pitch a unit of x
	function placeCamera(s, k) {
		const half = H / 2 / (S * Math.cos(pitch));
		const want = FOCUS_Y[s] + (s < NST - 1 ? (FOCUS_Y[s + 1] - FOCUS_Y[s]) * ease(k) : 0);
		const lift = Math.abs(Math.sin(yaw)) * Math.tan(pitch);
		const topM = 48 / (S * Math.cos(pitch)) + CX * lift, botM = 1.2 + (PANEL.x1 + 0.4 - CX) * lift;
		camY = -Math.max(half - topM, Math.min(LAST.foot + botM - half, want));
	}

	// ---- the solids ------------------------------------------------------------------
	// The cubes, cells, edges and nodes, and what they are set in, are drawn by three.js under the canvas, which holds
	// the words and thin lines; what stands behind a cube or a node is cut out of it there. The camera has no perspective
	// and places a point as `project` does, so what is written on a plane still lies on it.
	// They are set before a wall, just behind the stream's cubes, with a box let into it for each component, EDGE_X its left
	// edge; the residual stream is a pipe down the wall, clear of the boxes
	const FRONT_Z = -0.5, EDGE_X = RAILX + 1.3;
	const WALL = [247, 246, 249], BACK = [236, 238, 243], SIDE = [222, 220, 229], FLOOR = [232, 230, 238], PLASTER = '#dedbe4';
	const NAME = { size: 1.3, deep: 0.45, z: -1.7 }; // a box's name in solid letters, standing on its floor
	// where a thing d before a plane is seen on it, across and down
	const seenOn = d => [d * Math.tan(yaw), d * Math.tan(pitch) / Math.cos(yaw)];
	// a box's front on the wall, as [left, right, top, foot]: beyond its back by what the wall would hide of it at this turn
	function opening({ top, foot }) {
		const [aside, down] = seenOn(FRONT_Z - PANEL.z);
		return [EDGE_X, PANEL.x1 - Math.min(0, aside), top - Math.max(0, down), foot - Math.min(0, down)];
	}
	const DASH = { long: 0.6, every: 0.85, r: 0.1 }; // where the stream goes on in dashes
	let gl = null; // what draws them, once three.js is in
	const LAMP = { across: 46, deep: 89, wide: 0.2, blur: 0.75 }; // the box its light fills, its own width and the widest edge of a shadow
	// A face of the wall or a box: its tone, darker toward the corners `lo` and `hi` of what it is in, but along
	// `own`, the axis it faces, and under the shadows. A shadow is as a lamp of some width casts it: the further off what
	// casts it, the softer its edge
	const FACE_GLSL = `
	uniform vec3 tone, own, lo, hi;
	varying vec3 at;
	float grain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
	vec2 disc(int i, float n) { float r = sqrt((float(i) + 0.5) / n), a = float(i) * 2.39996 + 6.28318 * grain(); return r * vec2(cos(a), sin(a)); }
	float lit(sampler2D map, vec3 p) {
		// the face's own slope, so that it casts no shadow on itself
		vec3 dx = dFdx(p), dy = dFdy(p);
		vec2 slope = vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / (dx.x * dy.y - dx.y * dy.x);
		float off = 0.0, found = 0.0, open = 0.0;
		for (int i = 0; i < 20; i++) {
			vec2 o = disc(i, 20.0) * ${(LAMP.blur / LAMP.across).toFixed(6)};
			float gap = p.z + dot(o, slope) - 0.0012 - unpackRGBAToDepth(texture2D(map, p.xy + o));
			if (gap > 0.0) { off += gap; found += 1.0; }
		}
		if (found < 0.5) return 1.0;
		float wide = clamp(off / found * ${(LAMP.deep * LAMP.wide / LAMP.across).toFixed(6)}, ${(0.05 / LAMP.across).toFixed(6)}, ${(LAMP.blur / LAMP.across).toFixed(6)});
		for (int i = 0; i < 36; i++) {
			vec2 o = disc(i, 36.0) * wide;
			open += step(p.z + dot(o, slope) - 0.0012, unpackRGBAToDepth(texture2D(map, p.xy + o)));
		}
		return open / 36.0;
	}
	vec3 shaded() {
		vec3 near = (1.0 - 0.17 * exp(-max(at - lo, 0.0) / 1.7)) * (1.0 - 0.17 * exp(-max(hi - at, 0.0) / 1.7));
		near.z = 1.0 - 0.17 * exp(-max(at.z - lo.z, 0.0) / 1.7); // a box is open in front
		near = mix(near, vec3(1.0), own);
		return tone * near.x * near.y * near.z + (grain() - 0.5) / 255.0;
	}
`;
	function solids(T, { RoundedBoxGeometry, TextGeometry }, font) {
		const renderer = new T.WebGLRenderer({ canvas: $('.toy-solid'), antialias: true, powerPreference: 'high-performance' });
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = T.BasicShadowMap; // read by `lit`
		const world = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 200);
		const lamp = new T.DirectionalLight('#ffffff', 1.95), half = LAMP.across / 2;
		lamp.castShadow = true;
		lamp.shadow.mapSize.set(2048, 2048);
		Object.assign(lamp.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 1 + LAMP.deep });
		world.add(lamp, lamp.target, new T.AmbientLight('#ffffff', 1.32));

		// ---- what they are set in
		const RIGHT = Math.PI / 2, square = new T.PlaneGeometry(1, 1);
		const { shadowmap_pars_fragment: SHADOWS } = T.ShaderChunk;
		function face([ax, ay], tone, own, { lo, hi }, shape = square) {
			const material = new T.ShadowMaterial({ color: '#1e1e3c', opacity: 0.126, shadowSide: T.DoubleSide });
			material.onBeforeCompile = shader => {
				Object.assign(shader.uniforms, { tone: { value: tone.map(v => v / 255) }, own: { value: own }, lo: { value: lo }, hi: { value: hi } });
				shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 at;\nvoid main() {\nat = (modelMatrix * vec4(position, 1.0)).xyz;');
				shader.fragmentShader = shader.fragmentShader
					.replace('#include <shadowmap_pars_fragment>', FACE_GLSL + SHADOWS.replace('if ( frustumTest ) {', 'if ( frustumTest ) {\nreturn lit( shadowMap, shadowCoord.xyz );'))
					.replace(/gl_FragColor = [^;]*;[\s\S]*}/, 'gl_FragColor = vec4(mix(shaded(), color, opacity * (1.0 - getShadowMask())), 1.0);\n}');
			};
			const mesh = new T.Mesh(shape, material);
			mesh.rotation.set(ax, ay, 0);
			mesh.receiveShadow = true;
			world.add(mesh);
			return mesh;
		}
		// a box in the wall; the function given back puts its faces at its hole's edges
		function pit() {
			const box = { lo: new T.Vector3(), hi: new T.Vector3() };
			const sides = {
				back: face([0, 0], BACK, [0, 0, 1], box), floor: face([-RIGHT, 0], FLOOR, [0, 1, 0], box), roof: face([RIGHT, 0], SIDE, [0, 1, 0], box),
				left: face([0, RIGHT], SIDE, [1, 0, 0], box), right: face([0, -RIGHT], SIDE, [1, 0, 0], box),
			};
			return ([x0, x1, top, foot]) => {
				const z = PANEL.z, w = x1 - x0, h = foot - top, deep = FRONT_Z - z, x = (x0 + x1) / 2, y = -(top + foot) / 2, mid = (FRONT_Z + z) / 2;
				const put = (side, px, py, pz, sx, sy) => { sides[side].position.set(px, py, pz); sides[side].scale.set(sx, sy, 1); };
				box.lo.set(x0, -foot, z);
				box.hi.set(x1, -top, FRONT_Z);
				put('back', x, y, z, w, h);
				put('floor', x, -foot, mid, w, deep);
				put('roof', x, -top, mid, w, deep);
				put('left', x0, y, mid, deep, h);
				put('right', x1, y, mid, deep, h);
			};
		}
		// the wall, one sheet: cut along the edges of every hole, and only the pieces in none of them are kept
		const sheet = new T.BufferGeometry(), POINTS = 1200, FAR = 200;
		sheet.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * POINTS), 3).setUsage(T.DynamicDrawUsage));
		sheet.setAttribute('normal', new T.BufferAttribute(new Float32Array(3 * POINTS).map((_, i) => +(i % 3 === 2)), 3));
		const wall = face([0, 0], WALL, [1, 1, 1], { lo: new T.Vector3(), hi: new T.Vector3() }, sheet);
		wall.castShadow = true;
		wall.frustumCulled = false; // its bounds are never worked out
		wall.position.z = FRONT_Z;
		function cutWall(holes) {
			const points = sheet.attributes.position, cuts = (a, b) => [...new Set([-FAR, ...holes.flatMap(h => [h[a], h[b]]), FAR])].sort((p, q) => p - q);
			const xs = cuts(0, 1), ys = cuts(2, 3);
			let n = 0;
			for (let j = 1; j < ys.length; j++) for (let i = 1; i < xs.length; i++) {
				const [l, r, t, f] = [xs[i - 1], xs[i], ys[j - 1], ys[j]], x = (l + r) / 2, y = (t + f) / 2;
				if (holes.some(h => x > h[0] && x < h[1] && y > h[2] && y < h[3])) continue;
				[[l, f], [r, f], [r, t], [l, f], [r, t], [l, t]].forEach(([px, py]) => points.setXYZ(n++, px, -py, 0));
			}
			sheet.setDrawRange(0, n);
			points.needsUpdate = true;
		}
		const boxes = CASES.map(pit);
		// the residual stream: a pipe, with a way off to each of the stream's walls
		const plaster = new T.MeshStandardMaterial({ color: PLASTER, roughness: 0.7 }), UP = new T.Vector3(0, 1, 0), way = new T.Vector3();
		const heading3 = (a, b) => way.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); // the way from one point to another
		function pipe(a, b, r) {
			const mesh = new T.Mesh(new T.CapsuleGeometry(r, dist3(a, b), 6, 20), plaster);
			mesh.position.set(...lerp3(a, b, 0.5));
			mesh.quaternion.setFromUnitVectors(UP, heading3(a, b));
			mesh.castShadow = true;
			world.add(mesh);
		}
		pipe([RAILX, 0.5, 0], [RAILX, -AFTER_Y, 0], 0.21);
		FRONT.forEach(b => pipe([RAILX, -(WALLS[b].top + 3), 0], [-0.1, -(WALLS[b].top + 3), 0], 0.1));
		const letters = [new T.MeshStandardMaterial({ color: '#141414', roughness: 0.6 }), plaster]; // black in front only, or their sides would run into their faces
		const names = CASES.map(({ name }) => {
			const shape = new TextGeometry(name, { font, size: NAME.size, height: NAME.deep, curveSegments: 6, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.025, bevelSegments: 2 });
			shape.computeBoundingBox();
			const mesh = new T.Mesh(shape.translate(-shape.boundingBox.max.x, -shape.boundingBox.min.y, 0), letters);
			mesh.castShadow = true;
			world.add(mesh);
			return mesh;
		});

		// ---- the solids themselves, one draw a kind, each laid anew every frame
		const part = new T.Object3D(), colour = new T.Color(), over = new T.Color();
		function many(shape, most, material, casts = true) {
			const mesh = new T.InstancedMesh(shape, material, most);
			mesh.setColorAt(0, colour);
			[mesh.instanceMatrix, mesh.instanceColor].forEach(a => a.setUsage(T.DynamicDrawUsage));
			mesh.frustumCulled = false;
			mesh.castShadow = casts;
			mesh.count = 0;
			world.add(mesh);
			return mesh;
		}
		const matt = (roughness, more) => new T.MeshStandardMaterial({ roughness, ...more }), plain = more => new T.MeshBasicMaterial(more);
		const tube = new T.CylinderGeometry(1, 1, 1, 8, 1, true), ball = new T.SphereGeometry(1, 32, 20), cube = new RoundedBoxGeometry(1, 1, 1, 3, 0.1);
		const kinds = {
			cells: many(new T.BoxGeometry(1, 1, 1), 700, matt(0.75)),
			cubes: many(cube, 3000, matt(0.55, { color: '#f8f8fc' })),
			empties: many(cube, 200, matt(0.55, { transparent: true, opacity: 0.1, depthWrite: false }), false),
			nodes: many(ball, 100, matt(0.4)),
			dashes: many(new T.CapsuleGeometry(DASH.r, DASH.long - 2 * DASH.r, 6, 20).scale(1 / DASH.r, 1 / DASH.long, 1 / DASH.r), 60, matt(0.7)), // round once `rod` sizes it
			beads: many(ball, 300, matt(0.6), false),
			// edges: one at work casts a shadow, and a faint one tints what is behind it, whatever that is
			rods: many(tube, 900, plain()),
			threads: many(tube, 1800, plain({ blending: T.MultiplyBlending, transparent: true, depthWrite: false }), false),
			outlines: many(tube, 160, plain(), false),
		};
		// adds what `part` holds, in a colour as CSS or [r, g, b], `alpha` of it over `ground`
		function add(kind, paint, alpha = 1, ground = WHITE) {
			const mesh = kinds[kind], set = (c, v) => (typeof v === 'string' ? c.setStyle(v) : c.setRGB(...v.map(x => x / 255), T.SRGBColorSpace));
			if (mesh.count === mesh.instanceMatrix.count) return;
			part.updateMatrix();
			mesh.setMatrixAt(mesh.count, part.matrix);
			mesh.setColorAt(mesh.count++, set(colour, paint).lerp(set(over, ground), 1 - Math.min(1, alpha)));
		}
		return {
			ready: renderer.compileAsync(world, camera),
			begin() { Object.values(kinds).forEach(mesh => { mesh.count = 0; }); },
			// a cell y down the plane at work, `high` over it
			cell(x, y, w, h, high, paint, alpha, gap = high > 0 ? 0.02 : 0.03) {
				const back = Math.max(PANEL.z, planeZ - 0.7);
				part.position.set(x + w / 2, -(y + h / 2), (back + planeZ + high) / 2);
				part.quaternion.identity();
				part.scale.set(Math.max(0.01, w - 2 * gap), Math.max(0.01, h - 2 * gap), planeZ + high - back);
				add('cells', paint, alpha, BACK);
			},
			// a cube comes and goes by its size
			cube(c, paint) {
				part.position.set(c.x, c.y, c.z);
				part.quaternion.identity();
				part.scale.setScalar(2 * HS * c.sc * c.u * Math.sqrt(clamp(c.op)));
				add(c.hollow ? 'empties' : 'cubes', c.hollow ? '#6f6a78' : paint);
			},
			ball(kind, at, r, paint, alpha) {
				part.position.set(...at);
				part.quaternion.identity();
				part.scale.setScalar(r);
				add(kind, paint, alpha, BACK);
			},
			rod(kind, a, b, r, paint, alpha) {
				const long = dist3(a, b);
				if (long < 0.01) return;
				part.position.set(...lerp3(a, b, 0.5));
				part.quaternion.setFromUnitVectors(UP, heading3(a, b));
				part.scale.set(r, long, r);
				add(kind, paint, alpha, kind === 'threads' ? WHITE : BACK);
			},
			size() {
				renderer.setSize(canvas.width, canvas.height, false);
			},
			render() {
				const holes = CASES.map(opening), mid = CX + 3, away = 80;
				cutWall(holes);
				boxes.forEach((put, i) => put(holes[i]));
				names.forEach((mesh, i) => mesh.position.set(PANEL.x1 - 0.2, -holes[i][3], NAME.z));
				camera.position.set(CX - away * Math.sin(yaw) * Math.cos(pitch), camY + away * Math.sin(pitch), away * Math.cos(yaw) * Math.cos(pitch) - 1);
				camera.lookAt(CX, camY, -1);
				Object.assign(camera, { left: -OX / S, right: (W - OX) / S, top: OY / S, bottom: (OY - H) / S });
				camera.updateProjectionMatrix();
				lamp.target.position.set(mid, camY, -2);
				lamp.position.set(mid - 9, camY + 17, 36);
				Object.values(kinds).forEach(mesh => [mesh.instanceMatrix, mesh.instanceColor].forEach(a => {
					a.clearUpdateRanges();
					a.addUpdateRange(0, mesh.count * a.itemSize);
					a.needsUpdate = mesh.count > 0;
				}));
				renderer.render(world, camera);
			},
			gone() {
				world.traverse(o => { o.geometry?.dispose(); [o.material].flat().forEach(m => m?.dispose()); });
				renderer.dispose();
				renderer.forceContextLoss();
			},
		};
	}
	// without them, on a machine that cannot run WebGL or was offline, the toy keeps to its matrices
	async function loadSolids() {
		try {
			const [T, ...addons] = await exeThree('geometries/RoundedBoxGeometry.js', 'geometries/TextGeometry.js', 'loaders/FontLoader.js'), its = Object.assign({}, ...addons);
			const font = await new its.FontLoader().loadAsync('/d/mixtral-letters.json');
			if (!root.isConnected) return;
			const made = solids(T, its, font);
			await made.ready;
			if (!root.isConnected) return made.gone();
			gl = made;
			if (W) { gl.size(); draw(); }
		} catch (e) {
			$('[data-view="cubes"]').disabled = true;
			setView('matrices');
		}
	}

	// ---- drawing ---------------------------------------------------------------------
	const GREY = '#8a848f'; // what is said of the stream itself
	const FACE = 'KaTeX_Main, "Times New Roman", serif'; // the equations' face, so the drawing reads as one of the page's figures
	let cur = 0, tau = SETUP, lastStep = null, ended = false, explainTimer = 0, hoverKey = null, faces = [], nodeHits = [];

	// what is behind what is being written, which its halo takes the colour of: the matrices' paper, or, for the plane at
	// work, the wall or a box
	let planeZ = 0; // kept by onPlane
	const ground = () => (matrices ? PAPER : planeZ >= FRONT_Z ? WALL : BACK);
	// text with a halo, so it reads over edges and cubes
	function write(str, x, y, font, colour, align = 'left', baseline = 'middle', halo = true) {
		if (typeof str === 'string' && str.includes('$')) return writeMaths(str, x, y, font, colour, align, halo);
		str = String(str).replace(/′/g, '’'); // KaTeX's prime is drawn to be a superscript
		ctx.font = font;
		ctx.fillStyle = colour;
		ctx.textAlign = align;
		ctx.textBaseline = baseline;
		if (halo) {
			ctx.lineWidth = 3;
			ctx.strokeStyle = rgba(ground(), 0.92);
			ctx.lineJoin = 'round';
			ctx.strokeText(str, x, y);
		}
		ctx.fillText(str, x, y);
	}
	const face = (size, style = '') => `${style} ${size}px ${FACE}`;
	// A string with $…$ in it holds maths: letters italic, _ and ^ a script, of one letter or of {…}, and ℝ the
	// double-struck R. A ^ of its own stands lower than in print, or its rise would hide the lean of a short line in a
	// box. It is set once, as [string, font, x, y] and its width; the fonts' arrival clears the lines set
	const setLines = new Map();
	function setMaths(str, font) {
		const key = font + str;
		if (setLines.has(key)) return setLines.get(key);
		const size = parseFloat(font.match(/([\d.]+)px/)[1]), bold = font.includes('bold') ? 'bold ' : '', line = { runs: [], width: 0 };
		const add = (text, f, y) => {
			text = text.replace(/′/g, '’');
			line.runs.push([text, f, line.width, y]);
			line.width += measure(text, f);
		};
		const maths = (src, n, y) => {
			let under = null; // where a script just set began, for one that follows it to stand over it
			for (const [run, sign, group, one] of src.matchAll(/([_^])(?:\{([^}]*)\}|(.))|ℝ|[A-Za-zℓ]\u0302?|[^A-Za-zℓℝ_^]+/gu)) {
				if (sign) {
					const from = line.width, over = under !== null;
					if (over) line.width = under;
					maths(group ?? one, Math.max(7.6, n * 0.74), y + (sign === '_' ? 0.24 : over ? -0.38 : -0.27) * n);
					line.width = Math.max(line.width + n * 0.06, from);
					under = over ? null : from;
					continue;
				}
				under = null;
				if (run === 'ℝ') add('R', `${n}px KaTeX_AMS, ${FACE}`, y);
				else if (/[A-Za-zℓ]/.test(run)) add(run, `${bold}italic ${n}px KaTeX_Math, ${FACE}`, y);
				else add(run, `${bold}${n}px ${FACE}`, y);
			}
		};
		str.split('$').forEach((part, i) => {
			if (i % 2) maths(part, size, 0);
			else if (part) add(part, font, 0);
		});
		setLines.set(key, line);
		return line;
	}
	function writeMaths(str, x, y, font, colour, align, halo) {
		const { runs, width } = setMaths(str, font), left = x - (align === 'right' ? width : align === 'center' ? width / 2 : 0);
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		if (halo) {
			ctx.lineWidth = 3;
			ctx.strokeStyle = rgba(ground(), 0.92);
			ctx.lineJoin = 'round';
			runs.forEach(([text, f, dx, dy]) => { ctx.font = f; ctx.strokeText(text, left + dx, y + dy); });
		}
		ctx.fillStyle = colour;
		runs.forEach(([text, f, dx, dy]) => { ctx.font = f; ctx.fillText(text, left + dx, y + dy); });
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
	// a weight w's edge among a product's, x the input it multiplies, as strong as their product against `top`, the
	// product's largest: lit, thicker and plainer; unlit, by `on`, how far it has come, over a faint `rest`. While the
	// product is made, `go` of the way through, it runs along the edge as a bead
	function weightEdge(a, b, w, x, top, { lit, on, rest, go }) {
		const share = Math.min(1, Math.abs(x * w) / top), alpha = lit ? 0.12 + 0.6 * share : rest + on * 0.36 * share;
		if (alpha > 0.015) gl.rod(lit ? 'rods' : 'threads', a, b, (lit ? 0.4 + 1.2 * alpha : 0.32 + 0.9 * alpha) / S, edgeColour(w), alpha * (lit ? 1.35 : 1.15));
		if (go > 0 && go < 1 && share > 0.06) gl.ball('beads', lerp3(a, b, ease(go)), 0.07 + 0.13 * share, valueColour(x * w, 0.01));
	}
	function poly(pts, fill, stroke, width) {
		ctx.beginPath();
		pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
		ctx.closePath();
		if (fill) { ctx.fillStyle = fill; ctx.fill(); }
		if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
	}
	const onScreen = (p, margin = 30) => p[1] > -margin && p[1] < H + margin;
	// whether any of a band of the plane z, from top down to foot, is in the pane, whichever end of it is the higher
	const inView = (top, foot, z = LANE.z) => [0, PANEL.x1].some(x => project(x, -foot, z)[1] > -60) && [0, PANEL.x1].some(x => project(x, -top, z)[1] < H + 60);
	// how far a sweep inside a step has come: `at` is its progress over the window [a, b]
	// of the move into that step, `live` whether it is lighting up right now
	const sweep = (s, k) => ({
		at: (step, a, b) => s >= step ? 1 : s === step - 1 ? clamp((k - a) / (b - a)) : 0,
		live: (step, a, b) => s === step - 1 && k >= a && k <= b + 0.04,
	});

	function draw() {
		if (!W) return;
		ctx.clearRect(0, 0, W, H);
		const [stop, u] = stopAt(tau), [s, k] = moveAt(Math.max(0, tau)), nearer = k > 0.5 ? s + 1 : s;
		if (!matrices) gl && drawScene(s, k, nearer);
		else if (stop > 0) drawMatrices(stop, u);
		else drawLookup(stop === SETUP ? 0 : u);
		if (tau < SETUP + 0.1) {
			ctx.globalAlpha = 1 - (tau - SETUP) * 10;
			write('scroll in this pane, or press Run ▾', W / 2, H - 10, `bold 11px ${FACE}`, C.navy, 'center', 'bottom');
			ctx.globalAlpha = 1;
		}
		const step = matrices ? stop : Math.min(stop, nearer);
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
	const CHANGES = [written, turned, summed, scored, normed]; // what the moves do to the cubes beyond carrying them over
	// the cubes; the labels follow SL, the nearer step
	function drawScene(s, k, SL) {
		const { seen, spun } = turning(s, k);
		gl.begin();
		opened = s >= ST.route ? 1 : s === ST.route - 1 ? stretch(k, 0.78, 0.98) : 0;
		const cells = CHANGES.reduce((now, change) => change(now, s, k), cellsAt(cur, s, k));
		planesIn = seen;
		placeCamera(s, k);
		drawStream();
		drawOutlines();
		drawLanes();
		drawProducts(s, k);
		drawFeeds(s, k);
		drawMixes(s, k, SL);
		drawAfterLayer();
		drawKept();
		drawMaps(s, k);
		drawGates(s, k);
		drawBoxes(s, k, SL);
		drawHead(s, k);
		const hovered = drawCubes(cells);
		drawHeadings(SL);
		if (hovered) hovered.forEach(q => poly(q, null, C.gold, 2.4));
		drawPlanes(cells, spun);
		drawNames();
		drawRowNorms(s, k);
		drawWallLabels(SL);
		drawRows(s, k);
		drawDots(s, k);
		drawOpened(s, k);
		gl.render();
	}

	// the residual stream: its name beside the pipe, and a ⊕ where a sum lands
	function drawStream() {
		onPlane(0, u => {
			['h', 'y'].forEach(b => {
				const x = u(SUM_X), y = u(WALLS[b].top + 3);
				PEN.dot([x, y, 7], { fill: '#ffffff', colour: C.ink });
				PEN.path([x - 4, y, x + 4, y], { colour: C.ink });
				PEN.path([x, y - 4, x, y + 4], { colour: C.ink });
			});
			ctx.translate(u(RAILX) - 15, u(WALLS.h.top - 4));
			ctx.rotate(-Math.PI / 2);
			write('residual stream', 0, 0, face(10), GREY, 'center', 'alphabetic', false);
		});
	}
	// after the layer, past what this toy leaves out: the stream goes on in dashes, down and then level across to z. They
	// keep to the pipe's plane, before z's, and turn off where z is seen on it, so they meet z however the view is turned
	function drawAfterLayer() {
		const [zx, zy, zz] = zPos(0), [aside, down] = seenOn(-zz), x = zx - aside - 0.8, y = zy + down;
		const dashes = (from, to, at) => range(Math.floor((to - from) / DASH.every)).forEach(i => gl.rod('dashes', at(to - i * DASH.every), at(to - i * DASH.every - DASH.long), DASH.r, PLASTER));
		dashes(AFTER_Y + 0.4, -y, v => [RAILX, -v, 0]);
		dashes(RAILX, x, v => [v, y, 0]);
		// beside y's last rows, where the next layer would take y as its x
		const wall = WALLS.y;
		['then 31 more layers in Mixtral;', 'this toy has one'].forEach((str, i) => label(0, wall.x + wall.w + 0.7, -(wall.top + T - 1.5 + i), [[str, face(11, 'italic'), GREY]]));
	}
	// dashed outlines: the room for six tokens of each of the stream's walls
	function drawOutlines() {
		ctx.setLineDash([3, 3]);
		FRONT.forEach(b => {
			const w = WALLS[b], q = [[0.08, 0.08], [w.w - 0.08, 0.08], [w.w - 0.08, T - 0.08], [0.08, T - 0.08]].map(([i, t]) => project(w.x + i, -(w.top + t), HS));
			if (q.every(p => p[1] < -40) || q.every(p => p[1] > H + 40)) return;
			poly(q, null, 'rgba(0,0,0,0.15)', 0.8);
		});
		ctx.setLineDash([]);
	}
	// attention's lanes: a faint band under every other head
	function drawLanes() {
		onPlane(PANEL.z, u => range(NH).filter(n => n % 2 === 0).forEach(n => {
			ctx.fillStyle = 'rgba(0,0,60,0.028)';
			ctx.fillRect(u(EDGE_X + 0.4), u(laneTop(n) - 0.75), u(PANEL.x1 - EDGE_X - 0.8), u(LANE.h));
		}));
	}
	// an outline over each head's query where the earlier tokens' were: unlike the keys and values, none is kept
	function drawKept() {
		if (!cur) return;
		onPlane(LANE.z, u => {
			ctx.beginPath();
			range(NH).forEach(n => roundRect(u(WALLS.q.x + 0.06), u(laneTop(n)), u(DH * SMALL - 0.12), u(cur * SMALL - 0.1), u(0.15)));
			ctx.setLineDash([3, 3]);
			ctx.strokeStyle = 'rgba(0,0,0,0.2)';
			ctx.lineWidth = 1;
			ctx.stroke();
			ctx.setLineDash([]);
		});
	}
	// a rounded rectangle, added to the current path
	const roundRect = (x, y, w, h, r) => { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
	// draw flat on the plane z. The projection is orthographic, so a plane reaches the screen through one affine
	// transform; under it, coordinates are pixels of the plane (u() turns scene units into them), y down
	function onPlane(z, fn) {
		const o = project(0, 0, z), ex = project(1, 0, z), ey = project(0, -1, z), was = planeZ;
		planeZ = z;
		ctx.save();
		ctx.transform((ex[0] - o[0]) / S, (ex[1] - o[1]) / S, (ey[0] - o[0]) / S, (ey[1] - o[1]) / S, o[0], o[1]);
		fn(v => v * S);
		ctx.restore();
		planeZ = was;
	}
	// text in the scene, from the point (x, y) of the plane z and in that plane, so it leans and turns as the boxes do.
	// lines is [str, font, colour, dy, dx, align], the offsets in the plane's pixels
	function label(z, x, y, lines) {
		onPlane(z, u => lines.forEach(([str, font, colour, dy = 0, dx = 0, align]) => write(str, u(x) + dx, u(-y) + dy, font, colour, align)));
	}
	const inSight = c => inView(c.top, c.foot, PANEL.z); // whether a box is
	// over each box, its sizes; its name stands in it
	function drawHeadings(SL) {
		CASES.filter(inSight).forEach(c => {
			const on = caseOn(c, SL), over = opening(c)[2];
			onPlane(FRONT_Z, u => write(c.sub, u(EDGE_X), u(over) - 9.5, `10px ${FACE}`, on ? C.mute : C.faint));
		});
	}

	// takes an outline out of what is written so far: a solid stands before it
	function cutOut(alpha, outline) {
		ctx.globalCompositeOperation = 'destination-out';
		ctx.globalAlpha = alpha;
		ctx.beginPath();
		outline();
		ctx.fill();
		ctx.globalCompositeOperation = 'source-over';
		ctx.globalAlpha = 1;
	}
	// the cubes; `faces` is where they are on the canvas, far to near, for the pointer. Returns the hovered cube's faces
	const CORNERS = range(8).map(k => [(k & 1) ? 1 : -1, (k & 2) ? 1 : -1, (k & 4) ? 1 : -1]);
	const FACES = [[[1, 0, 0], [1, 3, 7, 5]], [[-1, 0, 0], [0, 4, 6, 2]], [[0, 1, 0], [2, 6, 7, 3]], [[0, -1, 0], [0, 1, 5, 4]], [[0, 0, 1], [4, 5, 7, 6]], [[0, 0, -1], [0, 2, 3, 1]]];
	function drawCubes(cells) {
		// a cube's corners on screen, by its half-size; cubes at rest share two sizes
		const corners = new Map();
		const offsets = h => { if (!corners.has(h)) corners.set(h, CORNERS.map(q => { const r = rotate(q[0] * h, q[1] * h, q[2] * h); return [S * r[0], -S * r[1]]; })); return corners.get(h); };
		const visible = FACES.filter(([n]) => rotate(...n)[2] > 0.002).map(([, corner]) => corner);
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
			const quads = visible.map(corner => corner.map(i => [p[0] + off[i][0], p[1] + off[i][1]]));
			gl.cube(c, FRONT.includes(c.b) || c.rail || (c.t === cur && c.fade < 0.3) ? c.col : fade(c.col, BACK_FADE));
			if (!c.hollow) cutOut(c.op, () => quads.forEach(q => { q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }));
			if (!c.ghost) {
				faces.push({ id, c, pts: quads });
				if (id === hoverKey) hovered = quads;
			}
		});
		return hovered;
	}

	// the edges of the product u W: from each entry of u, at src, to each column, at dst(c). how(c) says how a column's
	// are drawn, as weightEdge takes it, or false while there are none
	const largest = (u, W) => { let m = 1e-9; u.forEach((x, i) => W[i].forEach(w => { m = Math.max(m, Math.abs(x * w)); })); return m; };
	function drawWeights(u, W, src, dst, how, top = largest(u, W)) {
		W[0].forEach((_, c) => {
			const drawn = how(c), to = drawn && dst(c);
			if (drawn) u.forEach((x, i) => weightEdge(src[i], to, W[i][c], x, top, drawn));
		});
	}
	// while a row is made in a gap, `on` of its strength: a column's edges come in its window `win` and stay
	const making = (k, on, win) => c => {
		const [from, to] = win(c), go = (k - from + 0.05) / (to - from + 0.05); // its beads set out a little before it
		return go > 0 && { lit: k >= from && k <= to + 0.01, on: k >= from ? on : 0, rest: 0.05 * on, go };
	};
	const overRow = pos => c => { const [x, y, z] = pos(c); return [x, y + SMALL / 2, z]; }; // the top of a made row's cube
	const underWall = b => range(D).map(f => [f + 0.5, -(WALLS[b].top + cur + 1), 0]); // the foot of the token's row
	// beside a gap, its products, [the product, its weight's shape, whether it is at work], `wide` apart: that one alone dark
	function listProducts(b, wide, moving, rows) {
		label(0, 16.6, -(WALLS[b].top + 2.6), rows.flatMap(([product, weight, on], i) => {
			const font = face(12.5, on ? 'bold' : ''), colour = on ? C.ink : moving ? C.dim : C.mute;
			return [[product, font, colour, 19 * i], [weight, font, colour, 19 * i, wide]];
		}));
	}
	const rowLabel = (x, y, shape, sub) => label(ROW.z, x, y, [[shape, face(12.5, 'bold'), C.ink, -6], [sub, face(10.5), C.mute, 9]]);

	// ĥ → r, g, u: the rows made in the gap over the experts, and each one's shape while it is there
	const GATE_ROWS = [['r', 'W_g', '8×8', '1×8', 'a score an expert'], ['g', 'W_1^{[e]}', '8×3', '2×3'], ['u', 'W_3^{[e]}', '8×3', '2×3']];
	function drawFeeds(s, k) {
		if (!inView(WALLS.h.top, CASES[1].top, 0)) return;
		const { hn, top } = TOK[cur], moving = k > 0 && GATE_ROWS.some(([b]) => FEEDS[b].step - 1 === s);
		listProducts('h', 88, moving, GATE_ROWS.map(([b, W, size, made, sub = `experts ${top.join(' and ')}`]) => {
			const { step, y, n, make, drop, W: weights } = FEEDS[b], on = moving && step - 1 === s && k >= make[0] && k < drop[1], left = 1 - clamp((k - drop[0]) / 0.03);
			if (on && left) {
				drawWeights(hn, weights(), underWall('h'), overRow(c => feedPos(b, c)), making(k, clamp((k - make[0]) / (make[1] - make[0])) * left, c => feedWin(b, c)));
				ctx.globalAlpha = left;
				rowLabel(feedPos(b, n - 1)[0] + 0.9, y, `$${b}_t ∈ ℝ^{${made}}$`, sub);
				ctx.globalAlpha = 1;
			}
			return [`$${b}_t = ĥ_t${W}$`, `$${W} ∈ ℝ^{${size}}$`, on];
		}));
	}
	// o → o W_o and G m → f: the rows under the two boxes, mixed into the stream. The edges go from a row's cubes to the
	// top of the wall's columns, and the weight is named at the row's right end, clear of them
	function drawMixes(s, k, SL) {
		const t = TOK[cur], { at, live } = sweep(s, k);
		[
			{ step: ST.wo, b: 'h', u: t.cat, W: model.Wo, pos: flatPos, name: ['$W_o ∈ ℝ^{16×8}$', 'the heads mix'] },
			{ step: ST.down, b: 'y', u: t.ex.flatMap((x, h) => x.m.map(m => m * t.G[h])), W: t.top.flatMap(e => model.EX[e].W2), pos: flat2Pos, name: ['$W_2^{[e]} ∈ ℝ^{3×8}$', 'the two experts mix, by $G$'] },
		].forEach(({ step, b, u, W, pos, name }) => {
			const { top } = WALLS[b], on = SL === step;
			if (!inView(-pos(0)[1], top, 0)) return;
			const done = at(step, ...MIX) * (on ? 1 : SL < step ? 0 : 0.35), src = u.map((_, c) => { const [px, py, pz] = pos(c); return [px, py - SMALL / 2, pz]; });
			drawWeights(u, W, src, f => [f + 0.5, -top + 0.05, 0], f => {
				const [from, to] = mixWin(f);
				return { lit: live(step, from, to), on: done, rest: 0.04, go: s === step - 1 && (k - from + 0.08) / (to - from + 0.08) };
			});
			const [end, y] = pos(u.length - 1);
			label(0, end + SMALL / 2 + 0.8, y, [[name[0], face(11, 'bold'), on ? C.ink : C.dim], [name[1], face(9.5), on ? C.mute : C.faint, 12]]);
		});
	}

	// x̂ → q, k, v, in the gap over attention
	function drawProducts(s, k) {
		if (!inView(0, CASES[0].top, 0)) return;
		const { xn } = TOK[cur], moving = s === ST.qkv - 1 && k > 0, top = Math.max(...PROJ.map(([, W]) => largest(xn, W)));
		listProducts('x', 78, moving, PROJ.map(([b, W]) => {
			const n = W[0].length, { make, cut, drop } = BEATS[b], done = moving && clamp((k - make[0]) / (make[1] - make[0])) * (1 - clamp((k - cut[0] + 0.02) / 0.03));
			if (done) drawWeights(xn, W, underWall('x'), overRow(rowPos), making(k, done, c => makeWin(b, c, n)), top);
			return [`$${b}_t = x̂_tW_${b}$`, `$W_${b} ∈ ℝ^{${D}×${n}}$`, moving && k >= make[0] && k < drop[1]];
		}));
	}
	// the row being made, by its shape before and after the cut, and each head's name from the cut until it is home
	function drawRows(s, k) {
		if (s !== ST.qkv - 1 || !k) return;
		PROJ.forEach(([b, W]) => {
			const n = W[0].length, { make, cut, drop } = BEATS[b], whole = k < cut[0];
			const shown = clamp((k - make[0]) / 0.02) * (1 - clamp((k - drop[0]) / 0.03)), tagged = clamp((k - cut[0]) / 0.02) * (1 - clamp((k - drop[1] + 0.02) / 0.02));
			ctx.globalAlpha = shown;
			if (shown) rowLabel(lerp(ROW.x + n * SMALL, WALLS[b].x + DH * SMALL, stretch(k, ...cut)) + 0.7, ROW.y, `$${b}_t ∈ ℝ^{${whole ? `1×${n}` : `${n / DH}×${DH}`}}$`, whole ? 'one row' : `cut into ${n / DH} heads`);
			ctx.globalAlpha = tagged;
			if (tagged) range(n / DH).forEach(h => {
				const [x, y, z] = along(madePath(b, h * DH, n, cellPos(b, h, cur, 0)).path, k);
				onPlane(z, u => drawTag(b, h, u(x - SMALL / 2) - 14, u(-y)));
			});
		});
		ctx.globalAlpha = 1;
	}

	// ---- RoPE's planes, in each lane in the place of its heatmap: a column for q and one for k, a row a pair (see SPIN)
	let planesIn = 0; // how far they are in; drawScene keeps it
	// the cubes with the pairs of q and k spun of the way round. A pair comes forward by as much as it has to turn, and
	// the row before the turn stays under it, small
	function turned(cells, s, k) {
		const { seen, spun } = turning(s, k);
		if (!seen) return cells;
		const out = new Map(cells);
		HEADS.forEach(([b, h]) => THETA.forEach((rate, j) => {
			const before = pairOf(b, h, j), off = Math.sin(Math.PI * spun) * clamp(cur * rate);
			turn(before, spun * cur * rate).forEach((v, e) => {
				const id = `${b}|${h}|${cur}|${2 * j + e}`, c = out.get(id);
				out.set(id + '|was', { ...c, ghost: true, y: c.y - 1.02 * SMALL * seen, col: valueColour(before[e]), sc: 0.56, op: seen });
				out.set(id, { ...c, y: c.y + 0.35 * off, z: c.z + 1.1 * off, sc: 1 + 0.12 * off, col: valueColour(v) });
			});
		}));
		return out;
	}
	// where on the plane z the foot of a head's row shows, under its second pair
	function footOn(cells, b, h, z) {
		const [m, n] = [2, 3].map(i => cells.get(`${b}|${h}|${cur}|${i}`)), p = project((m.x + n.x) / 2, m.y - m.u / 2, m.z + m.u / 2);
		const o = project(0, 0, z), ex = project(1, 0, z), ey = project(0, -1, z), x = (p[0] - o[0]) / (ex[0] - o[0]);
		return [x, (p[1] - o[1] - x * (ex[1] - o[1])) / (ey[1] - o[1])];
	}
	const HUE = { q: [48, 112, 108], k: [128, 80, 126], v: [84, 92, 140] }; // the tags' teal, plum and slate
	function drawTag(b, h, x, y) {
		ctx.beginPath();
		roundRect(x - 10.5, y - 7.5, 21, 15, 4);
		ctx.fillStyle = rgb(tint(HUE[b], 0.13));
		ctx.fill();
		ctx.strokeStyle = rgb(tint(HUE[b], 0.45));
		ctx.lineWidth = 0.8;
		ctx.stroke();
		write(b + h, x, y + 0.5, `bold 11px ${FACE}`, rgb(HUE[b]), 'center', 'middle', false);
	}
	function drawPlanes(cells, spun) {
		if (!planesIn) return;
		const left = MAP.x + 1.6, colX = b => left + (b === 'q' ? 1.5 : 3.9), rowY = j => 1.85 + j * 2.25;
		onPlane(LANE.z, u => {
			HEADS.forEach(([b, h]) => {
				const top = laneTop(laneOf(b, h)), [x, foot] = footOn(cells, b, h, LANE.z);
				THETA.forEach((rate, j) => drawPlane(u(colX(b)), u(top + rowY(j)), u(0.78), pairOf(b, h, j), spun * cur * rate, planesIn));
				drawTag(b, h, u(colX(b)), u(top + 0.3));
				drawTag(b, h, u(x + 1.75), u(foot - 0.5));
			});
			range(NH).forEach(n => THETA.forEach((rate, j) => {
				const y = u(laneTop(n) + rowY(j));
				write(`pair ${j}`, u(left), y - 6, face(11, 'bold'), C.ink, 'right');
				write(`${fmt(spun * cur * rate, j ? 3 : 1)} rad`, u(left), y + 7, face(10), C.mute, 'right');
			}));
			const y = u(WALLS.q.top) - 18, font = face(11);
			write('before', u(left), y, font, OCHRE);
			write('after', u(left) + measure('before', font) + 6, y, font, C.navy);
			if (!cur) write('$t = 0$, so nothing turns', u(left), y - 16, font, C.navy);
			ctx.globalAlpha = 1;
		});
	}
	// a pair's plane, r about (x, y): the pair in gold, the angle it has turned through, and where that takes it in
	// navy. The turn keeps its length, so every plane is drawn to its own pair's; it leaves the alpha set
	function drawPlane(x, y, r, pair, angle, alpha = 1) {
		const from = Math.atan2(pair[1], pair[0]), arrow = (a, colour, width) => PEN.arrow([x, y, x + r * Math.cos(a), y - r * Math.sin(a)], { colour, width, alpha });
		ctx.globalAlpha = alpha;
		PEN.path(arcOf(x, y, r, 0, 2 * Math.PI), { colour: '#b4b0bd' });
		PEN.path(arcOf(x, y, r / 2, from, from + angle), { colour: C.gold, width: 1.3 });
		arrow(from, C.gold, 1.6);
		arrow(from + angle, C.navy, 1.9);
	}

	// ---- the weights as heatmaps, one a lane at every step: a row the token that reads, a column the token it reads, and
	// in each cell its number. The token's own row fills with its scores, a key at a time, which are divided by √d_h, and
	// the softmax turns them into weights: each to its exponential, then each of those over their sum
	const SOFTMAX = { exp: [0.08, 0.34], sum: [0.4, 0.48], divide: [0.6, 0.88], leave: [0.92, 1] };
	// an empty cell of a table, y down it; one that is never read is grey, and set back
	const blank = (x, y, w, never, alpha) => gl.cell(x, y, w, SMALL, never ? -0.05 : 0, never ? '#e4e6ec' : '#ffffff', alpha);
	// an outline round cells, a little over the plane at work
	function ring(x, y, w, h, colour, width, alpha) {
		const at = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => [a, -b, planeZ + 0.15]);
		at.forEach((p, i) => gl.rod('outlines', p, at[(i + 1) % 4], width * 0.55 / S, colour, alpha));
	}
	// a cell with its number on it, a weight or a score, and how `dark` it is, by which it is a little higher; a longer
	// number is smaller
	function numberSquare(u, x, y, v, alpha, { weight, bold, w = MAP.w, max = 4, fill = weight ? weightColour(v) : valueColour(v, max), dark = weight ? v + 0.05 : strength(v, max) } = {}) {
		const str = fmt(v), long = str.length > 4, high = 0.04 + 0.1 * dark * alpha, [aside, down] = seenOn(high);
		gl.cell(x, y, w, SMALL, high, fill, alpha);
		write(str, u(x + w / 2 + aside), u(y + SMALL / 2 + down) + 0.5, face(clamp(S * (long ? 0.39 : 0.45), 6, 11), bold && !long ? 'bold' : ''), textOn(dark), 'center', 'middle', false);
	}
	// a formula in parts, [text, whether it is at work]: those are dark, or all of them if none is
	function formula(x, y, parts) {
		const some = parts.some(p => p[1]);
		parts.forEach(([str, on]) => {
			const font = face(10.5, on ? 'bold' : '');
			write(str, x, y, font, on || !some ? C.ink : C.dim);
			x += setMaths(str, font).width;
		});
	}
	const look = t => t === cur ? [face(10.5, 'bold'), C.navy] : t < cur ? [face(10.5), C.ink] : [face(10.5, 'italic'), C.dim]; // a token's name
	// head n's row at k of the softmax, on its way from scores to weights, and the sum in the corner no key is read from
	function drawSoftmax(u, n, k) {
		const { sc, w } = TOK[cur].heads[n], top = laneTop(n), exps = sc.map(Math.exp), sum = exps.reduce((a, v) => a + v);
		const raised = stretch(k, ...SOFTMAX.exp), divided = stretch(k, ...SOFTMAX.divide);
		sc.forEach((v, j) => numberSquare(u, MAP.x + j * MAP.w, top + cur * SMALL, lerp(lerp(v, exps[j], raised), w[j], divided), 1, {
			bold: true, fill: between(valueColour(v, 4), weightColour(w[j]), raised).map(Math.round), dark: lerp(strength(v, 4), w[j] + 0.05, raised),
		}));
		ctx.globalAlpha = stretch(k, ...SOFTMAX.sum) * (1 - stretch(k, ...SOFTMAX.leave));
		write(`sum ${fmt(lerp(sum, 1, divided))}`, u(MAP.x + T * MAP.w) - 4, u(top + 1.5 * SMALL), face(10.5, 'bold'), C.ink, 'right', 'middle', false);
	}
	function drawMaps(s, k) {
		const strong = i => [ST.scores, ST.softmax, ST.blend].includes(i) ? 1 : 0.42, alpha = (1 - planesIn) * lerp(strong(s), strong(Math.min(NST - 1, s + 1)), k);
		if (alpha < 0.02) return;
		const scoring = s === ST.scores - 1, mixing = s === ST.scores && k > 0, soft = s > ST.scores; // the token's row holds weights
		onPlane(LANE.z, u => {
			ctx.globalAlpha = alpha;
			// one heading for every step, the part of its formula at work dark
			const rest = s === ST.scores && !k, over = scoring && k > ROOT[0], root = scoring ? lerp(Math.sqrt(DH), 1, stretch(k, ...ROOT)) : 1;
			const left = u(MAP.x), y0 = u(WALLS.q.top) - 50, outer = mixing || (s === ST.softmax && !k);
			write(`$A ∈ ℝ^{${NH}×${T}×${T}}$`, left, y0, face(13, 'bold'), C.ink);
			formula(left, y0 + 14, [['softmax(', outer], ['$q′K′^⊤$', rest || (scoring && k > 0 && !over)], ['$ / √d_h$', rest || over], [')', outer]]);
			range(T).forEach(t => {
				ctx.save();
				ctx.translate(u(MAP.x + (t + 0.5) * MAP.w), u(WALLS.q.top) - 6.5);
				ctx.rotate(-Math.PI / 5);
				write(`${WORDS[t]}$_${t}$`, 0, 0, ...look(t));
				ctx.restore();
			});
			range(NH).forEach(n => {
				const top = laneTop(n), hd = TOK[cur].heads[n];
				range(T).forEach(t => {
					const y = top + t * SMALL, row = t < cur ? TOK[t].heads[n].w : soft ? hd.w : hd.sc;
					ctx.globalAlpha = alpha;
					write(`${WORDS[t]}$_${t}$`, left - 5, u(y + SMALL / 2), ...look(t), 'right');
					range(T).forEach(j => {
						const x = MAP.x + j * MAP.w, [a, b] = keyBeat(j);
						const made = j > t || t > cur ? 0 : t < cur || s >= ST.scores ? 1 : scoring ? stretch(k, lerp(a, b, 0.45), lerp(a, b, 0.8)) : 0;
						if (made < 1) blank(x, y, MAP.w, j > t, alpha);
						if (made && !(mixing && t === cur)) numberSquare(u, x, y, t === cur ? row[j] * root : row[j], alpha * made, { weight: t < cur || soft, bold: t === cur });
					});
				});
				if (mixing) drawSoftmax(u, n, k);
				ctx.globalAlpha = alpha;
				write(`head ${n}, $A^{(${n})}$`, u(MAP.x + T * MAP.w) - 4, u(top + SMALL / 2), face(10.5), C.ink, 'right', 'middle', false);
				if (s >= ST.scores || (scoring && k > keyBeat(0)[0])) ring(MAP.x, top + cur * SMALL, (cur + 1) * MAP.w, SMALL, C.navy, 1.6, alpha);
			});
			ctx.globalAlpha = 1;
		});
	}
	// the router: the token's eight scores land in its row, the two largest stay and their softmax is their experts' shares
	function drawGates(s, k) {
		if (!inView(GATES.top - 3, GATES.top + T * SMALL)) return;
		const t = TOK[cur], p = s >= ST.route ? 1 : s === ST.route - 1 ? k : 0, on = s >= ST.route - 1 && s < ST.down, alpha = on ? 1 : 0.42;
		const there = clamp((p - FEEDS.r.drop[1]) / 0.02), kept = stretch(p, 0.74, 0.82), mixed = p > 0.88;
		// token i's cell for expert e: a number and how far it is in, or null for one it does not run
		const cell = (i, e) => {
			const r = TOK[i], n = r.top.indexOf(e);
			if (i > cur) return;
			if (i < cur || mixed) return n < 0 ? null : { v: r.G[n], op: 1, weight: true };
			return { v: r.r[e], op: there * (n < 0 ? 1 - kept : 1) };
		};
		onPlane(LANE.z, u => {
			ctx.globalAlpha = alpha;
			const left = u(GATES.x), y0 = u(GATES.top) - 50, working = p > 0 && p < 1;
			write(`$G ∈ ℝ^{${T}×${NE}}$`, left, y0, face(13, 'bold'), on ? C.ink : C.dim);
			formula(left, y0 + 14, [['softmax(top$_2$(', working && p > 0.7], ['$ĥW_g$', working && p <= 0.7], ['))', working && p > 0.7]]);
			range(NE).forEach(e => {
				const picked = p > 0.78 && t.top.includes(e);
				write(e, u(GATES.x + (e + 0.5) * GATES.w), u(GATES.top) - 11, face(10.5, picked ? 'bold' : ''), picked ? C.navy : C.mute, 'center');
			});
			write('expert', left - 5, u(GATES.top) - 11, face(10.5, 'italic'), C.mute, 'right');
			range(T).forEach(i => {
				const y = GATES.top + i * SMALL;
				ctx.globalAlpha = alpha;
				write(`${WORDS[i]}$_${i}$`, left - 5, u(y + SMALL / 2), ...look(i), 'right');
				range(NE).forEach(e => {
					const c = cell(i, e), x = GATES.x + e * GATES.w;
					blank(x, y, GATES.w, c === null, alpha);
					if (c?.op) numberSquare(u, x, y, c.v, alpha * c.op, { weight: c.weight, bold: i === cur, w: GATES.w });
				});
			});
			if (there) ring(GATES.x, GATES.top + cur * SMALL, NE * GATES.w, SMALL, C.navy, 1.6, alpha);
			if (s === ST.route - 1 && kept) t.top.forEach(e => ring(GATES.x + e * GATES.w, GATES.top + cur * SMALL, GATES.w, SMALL, C.gold, 2, kept));
			ctx.globalAlpha = 1;
		});
	}
	// the LM head: W_U's edges run from z to each word in turn, making its logit; the softmax then draws a bar beside each
	// word, and the longest is the pick
	function drawHead(s, k) {
		if (!inSight(LAST)) return;
		const t = TOK[cur], { at } = sweep(s, k), on = s >= ST.finalNorm, logits = at(ST.logits, 0, 1), picking = at(ST.pick, 0, 1);
		const making = logits > 0 && logits < 1, soft = ease(at(ST.pick, 0.1, 0.75)), won = picking > 0.82, alpha = on ? 1 : 0.42;
		drawUnembed(logits, 1 - at(ST.pick, 0, 0.15));
		onPlane(LANE.z, u => {
			const heading = (x, y, name, sub, dark, working) => {
				write(name, u(x), y - 15, face(13, 'bold'), dark ? C.ink : C.dim);
				write(sub, u(x), y, face(10.5, working ? 'bold' : ''), working ? C.ink : C.dim);
			};
			const top = u(HEAD.top) - 12, landed = at(ST.finalNorm, ...NORM.grow) > 0, zMade = at(ST.finalNorm, ...NORM.divide) > 0.5;
			ctx.globalAlpha = on || landed ? 1 : alpha;
			heading(HEAD.zx, u(HEAD.z) - 14, landed && !zMade ? '$y_t ∈ ℝ^{1×8}$' : '$z_t ∈ ℝ^{1×8}$', landed ? `$y_t$ / rms($y_t$), rms = ${t.zrms.toFixed(2)}` : 'RMSNorm($y_t$)', landed, landed && s <= ST.finalNorm);
			if (!landed) {
				ctx.setLineDash([3, 3]);
				ctx.strokeStyle = 'rgba(0,0,0,0.18)';
				ctx.lineWidth = 1;
				ctx.strokeRect(u(HEAD.zx), u(HEAD.z), u(SMALL), u(D * SMALL));
				ctx.setLineDash([]);
			}
			drawNorm(u, at);
			ctx.globalAlpha = alpha;
			heading(HEAD.zx, u(HEAD.top + NV * SMALL) - 8, '$W_U ∈ ℝ^{8×16}$', 'a column a word', on, making);
			heading(HEAD.logit, top, '$ℓ_t ∈ ℝ^{1×16}$', '$z_tW_U$', logits > 0, making);
			heading(HEAD.bar, top, '$p_t ∈ ℝ^{1×16}$', 'softmax($ℓ_t$)', picking > 0, picking > 0 && picking < 1);
			VOCAB.forEach((w, j) => {
				const y = wordY(j), [from, to] = logitWin(j), made = ease(at(ST.logits, from + 0.03, to)), best = won && j === t.pick, next = won && j === t.nextReal;
				write(w, u(HEAD.word), u(y), face(11.5, best ? 'bold' : ''), best ? C.navy : C.ink);
				blank(HEAD.logit, y - SMALL / 2, LOGITW, false, alpha);
				if (made) numberSquare(u, HEAD.logit, y - SMALL / 2, t.logits[j], made, { w: LOGITW, max: 6 });
				ctx.globalAlpha = alpha;
				if (!soft) return;
				const long = Math.max(0.05, 7 * t.probs[j] / Math.max(t.probs[t.pick], 0.35)) * soft, high = SMALL - 0.24;
				gl.cell(HEAD.bar, y - high / 2, long, high, 0.1, best ? NAVY : tint(NAVY, 0.45), 1, 0);
				const tag = best ? `  ← picked${next ? ', and next' : ''}` : next ? '  ← next' : '';
				if (soft > 0.8) write(t.probs[j].toFixed(2) + tag, u(HEAD.bar + long) + 14, u(y), face(10, best ? 'bold' : ''), best ? C.navy : next ? C.red : C.mute);
			});
			ctx.globalAlpha = 1;
		});
	}
	// the final norm, beside z's column: each entry of y, a bar as long as its size, and their rms. All are divided by
	// that one number, so they shrink together until their rms is 1; the logits' edges then take the place
	function drawNorm(u, at) {
		const { y, zrms } = TOK[cur], grown = ease(at(ST.finalNorm, ...NORM.grow)), marked = ease(at(ST.finalNorm, ...NORM.mark)), left = 1 - at(ST.logits, 0, 0.07);
		if (!grown || !left) return;
		const by = lerp(1, 1 / zrms, ease(at(ST.finalNorm, ...NORM.divide))), x = HEAD.zx + SMALL + 2.2, UNIT = 0.9, foot = HEAD.z + D * SMALL, mark = u(x + zrms * by * UNIT);
		const long = v => Math.abs(v) * by * UNIT * grown;
		y.forEach((v, i) => gl.cell(x, HEAD.z + i * SMALL + 0.16, long(v), SMALL - 0.32, 0, tint(v < 0 ? RED : NAVY, 0.4), left, 0));
		ctx.globalAlpha = left * marked;
		PEN.path([mark, u(HEAD.z - 0.1), mark, u(foot + 0.15)], { colour: C.ink, width: 1.2, dash: [4, 3] });
		write(`rms ${fmt(zrms * by)}`, mark, u(foot) + 11, face(10.5, 'bold'), C.ink, 'center');
		ctx.globalAlpha = left * grown;
		y.forEach((v, i) => write(fmt(v * by), u(x) - 6, u(HEAD.z + (i + 0.5) * SMALL), face(10), C.mute, 'right'));
	}
	// W_U's edges at p of the move into Logits, a word's at a time, and at `left` of their strength after it
	function drawUnembed(p, left) {
		if (!p || !left) return;
		const src = range(D).map(f => { const [x, y, z] = zPos(f); return [x + SMALL / 2, y, z]; });
		drawWeights(TOK[cur].zn, model.WU, src, j => [HEAD.logit - 0.1, -wordY(j), LANE.z], j => {
			const [from, to] = logitWin(j), on = clamp((p - from) / 0.03) * left;
			return on > 0 && { lit: p < to && p < 1, on, rest: 0.07 * on, go: left === 1 && (p - from) / (to - from) };
		});
	}

	// a neuron's node: white until its value is there, then its colour; one that nothing goes through fades back by op
	function drawNode({ kind, n }, size, val, fill, op) {
		const id = `${kind}|${n}`, at = nodePos(kind, n, opened), [x, y] = project(...at), r = size * S;
		gl.ball('nodes', at, size, fade(valueColour(val), 1 - fill), op);
		cutOut(op, () => ctx.arc(x, y, r, 0, 2 * Math.PI));
		if (id === hoverKey) PEN.path(arcOf(x, y, r + 2.5, 0, 2 * Math.PI), { colour: C.gold, width: 2.4 });
		nodeHits.push({ id, kind, n, val, fill, x, y, r: Math.max(r, 6) });
	}
	// the experts, a box each: beams from the two cells the router keeps open their boxes, and only through those does
	// anything go
	function drawBoxes(s, k, SL) {
		const [top, floor] = BOX;
		nodeHits = [];
		if (!inView(top, floor)) return;
		const t = TOK[cur], { at } = sweep(s, k), on = SL >= ST.norm2 && SL <= ST.down, picked = at(ST.route, 0.8, 0.95), runs = e => t.top.includes(e);
		onPlane(LANE.z, u => {
			range(NE).forEach(e => {
				const open = runs(e) ? picked : 0;
				ctx.beginPath();
				roundRect(u(EX0(e, opened) - 0.05), u(top), u(wideOf(e, opened) + 0.1), u(floor - top), u(0.3));
				ctx.fillStyle = open ? rgba(INK, open * (on ? 0.055 : 0.033)) : 'rgba(255,255,255,0.7)';
				ctx.fill();
				ctx.setLineDash(open ? [] : [3, 3]);
				ctx.strokeStyle = open ? rgba(INK, open * (on ? 0.55 : 0.37)) : 'rgba(0,0,0,0.2)';
				ctx.lineWidth = 1;
				ctx.stroke();
				write(open && opened > 0.4 ? `expert ${e}` : e, u(midOf(e, opened)), u(floor) + 9, face(open ? 11 : 9.5, open ? 'bold' : ''), open ? (on ? C.navy : C.dim) : on ? C.mute : C.faint, 'center');
			});
			ctx.setLineDash([]);
			// a beam is as wide at its box as the expert's share
			ctx.fillStyle = rgba(NAVY, picked * (on ? 0.16 : 0.08));
			t.top.forEach((e, n) => {
				const x = u(GATES.x + (e + 0.5) * GATES.w), y = u(GATES.top + (cur + 1) * SMALL), to = u(midOf(e, opened)), half = Math.max(1.5, u(3.6) * t.G[n]) / 2, neck = Math.min(half, 4);
				ctx.beginPath();
				ctx.moveTo(x - neck, y); ctx.lineTo(x + neck, y); ctx.lineTo(to + half, u(top)); ctx.lineTo(to - half, u(top));
				ctx.fill();
			});
			[['g', 'gates'], ['u', 'values'], ['m', 'SiLU$(g_t) ⊙ u_t$']].forEach(([kind, sub]) => {
				write(`$${kind}_t ∈ ℝ^{2×3}$`, u(FX + NETW + 0.8), u(NY[kind]) - 7, face(12.5, 'bold'), on ? C.ink : C.dim);
				write(sub, u(FX + NETW + 0.8), u(NY[kind]) + 7, face(10), on ? C.mute : C.faint);
			});
		});
		// each neuron: gate and value meet in their product
		const P = (kind, n) => nodePos(kind, n, opened);
		range(NN).forEach(n => ['g', 'u'].forEach(kind => gl.rod('threads', P(kind, n), P('m', n), 0.7 / S, '#45404a', (runs(Math.floor(n / FE)) ? 0.5 : 0.19 - 0.11 * picked) * (on ? 1 : 0.5))));
		range(NN).forEach(n => {
			const e = Math.floor(n / FE), c = n % FE, x = t.ex[t.top.indexOf(e)], [a, b] = gateBeat(c), r = lerp(0.6, x ? 1 : 0.26, opened);
			const fed = { g: at(ST.gateUp, ...landing('g')), u: at(ST.gateUp, ...landing('u')), m: at(ST.swiglu, lerp(a, b, 0.6), b) };
			Object.keys(NY).forEach(kind => drawNode({ kind, n }, NR[kind] * r, x ? x[kind][c] : 0, x ? fed[kind] : 0, x ? 1 : 1 - 0.55 * picked));
		});
	}
	const landing = b => [FEEDS[b].drop[1] - 0.01, FEEDS[b].drop[1] + 0.01]; // as a cube of row b turns into its node
	// in the open boxes: the neurons' numbers, and SiLU's curve in each, its gate a dot on it and what it lets through
	function drawOpened(s, k) {
		if (!opened || !inView(...BOX)) return;
		const t = TOK[cur], { at } = sweep(s, k), p = at(ST.swiglu, 0, 1), UNIT = 0.35, END = 2.8, base = NY.m - 2.3; // of a curve: a unit of g, the last g drawn, its axis
		onPlane(LANE.z, u => t.ex.forEach(x => range(FE).forEach(c => {
			const n = x.e * FE + c, [cx] = nodePos('m', n, opened), [a, b] = gateBeat(c), come = stretch(p, a, lerp(a, b, 0.5));
			const number = kind => write(fmt(x[kind][c], 1), u(nodePos(kind, n, opened)[0]), u(NY[kind]) + 0.5, face(clamp(S * 0.42, 6.5, 8.5)), textOn(strength(x[kind][c], 3)), 'center', 'middle', false);
			const curve = g => [u(cx + g * UNIT), u(base - silu(g) * UNIT)];
			ctx.globalAlpha = opened * (s > ST.down ? 0.45 : 1);
			['g', 'u'].forEach(kind => { if (at(ST.gateUp, ...landing(kind)) === 1) number(kind); });
			PEN.path([cx - 0.98, base, cx + 0.98, base].map(u), { colour: C.faint, width: 0.8 });
			PEN.path(range(25).flatMap(q => curve(END * (q / 12 - 1))), { colour: rgb(tint([200, 160, 0], 0.8)), width: 1.4 });
			if (come) {
				PEN.dot([...curve(clamp(x.g[c], -END, END)), 3 * come], { fill: C.navy });
				write(`× ${fmt(x.sg[c])}`, u(cx), u(base) + 9, face(9), C.navy, 'center');
			}
			if (p >= b) number('m');
		})));
		ctx.globalAlpha = 1;
	}

	// the scores as the dot products they are: a small copy of the query goes to the first key and down them, each of its
	// cubes on the key's cube it multiplies
	function scored(cells, s, k) {
		if (s !== ST.scores - 1 || !k) return cells;
		const out = new Map(cells);
		range(NH).forEach(n => range(DH).forEach(i => {
			const q = cells.get(`q|${n}|${cur}|${i}`), onKey = j => [WALLS.k.x + (i + 0.5) * SMALL, -(laneTop(n) + (j + 0.5) * SMALL), LANE.z + 0.95];
			const stops = range(cur + 1).flatMap(j => { const [a, b] = keyBeat(j); return [[j ? lerp(a, b, 0.3) : a, onKey(j)], [b, onKey(j)]]; });
			const [x, y, z] = along([[0.02, [q.x, q.y, q.z + 0.6]], ...stops], k);
			out.set(`dot|${n}|${i}`, { ...q, ghost: true, x, y, z, col: valueColour(q.val), fade: 0, sc: 0.56, op: clamp(Math.min(k, ROOT[0] - k) / 0.04) });
		}));
		return out;
	}
	// rings in gold round what is being multiplied, and what it makes. The blend is the scores' other half: the token's
	// weights leave their row and stand beside V, one a value row, and are swept across its columns
	function drawDots(s, k) {
		const scoring = s === ST.scores - 1 && k > 0, blending = s === ST.blend - 1 && k > 0;
		const stood = blending ? clamp(k / 0.03) : s === ST.blend ? 1 - clamp(k / 0.2) : 0; // the weights beside V
		const j = scoring ? beatAt(k, keyBeat, cur + 1) : -1, i = blending ? beatAt(k, colBeat, DH) : -1;
		const left = WALLS.v.x - 0.8 - MAP.w, high = (cur + 1) * SMALL, over = LANE.z + SMALL / 2 + 0.05; // the plane of the cubes' faces
		if (j >= 0) onPlane(LANE.z, u => range(NH).forEach(n => ring(MAP.x + j * MAP.w, laneTop(n) + cur * SMALL, MAP.w, SMALL, C.gold, 2)));
		onPlane(over, u => range(NH).forEach(n => {
			const top = laneTop(n);
			if (j >= 0) ring(WALLS.k.x, top + j * SMALL, DH * SMALL, SMALL, C.gold, 2);
			if (stood) TOK[cur].heads[n].w.forEach((v, l) => {
				const g = blending ? stretch(k, 0.03 + 0.02 * l, 0.22 + 0.02 * l) : 1;
				numberSquare(u, lerp(MAP.x + l * MAP.w, left, g), top + lerp(cur, l, g) * SMALL, v, stood, { weight: true, bold: true });
			});
			ctx.globalAlpha = 1;
			if (i < 0) return;
			ring(left, top, MAP.w, high, C.gold, 2);
			ring(WALLS.v.x + i * SMALL, top, SMALL, high, C.gold, 2);
			ring(WALLS.o.x + i * SMALL, top + cur * SMALL, SMALL, SMALL, C.gold, 2);
		}));
	}

	// ---- the residual sums: a row holds what its branch made until the stream's copy lands on it
	const SUMS = [[ST.add, 'h', t => [t.att, t.out]], [ST.add2, 'y', t => [t.f, t.y]]];
	function summed(cells, s, k) {
		const sum = k && SUMS.find(([step]) => step === s + 1);
		if (!sum) return cells;
		const [step, wall, values] = sum, [branch, total] = values(TOK[cur]), out = new Map(cells);
		range(D).forEach(f => {
			const id = `${wall}|0|${cur}|${f}`, copy = `r${step}|${f}`;
			out.set(id, { ...cells.get(id), col: between(valueColour(branch[f]), valueColour(total[f]), stretch(k, 0.9, 1)).map(Math.round) });
			out.set(copy, { ...cells.get(copy), op: 0.95 * Math.min(1, k / 0.08, (1 - k) / 0.03) });
		});
		return out;
	}

	// ---- the norms. The first two are taken where the row stands: under it a bar for each entry, as long as its size, and
	// their rms, and all are divided by that one number until their rms is 1. `gap` is the room the row leaves above them
	const ROWNORM = { grow: [0.05, 0.22], mark: [0.28, 0.36], divide: [0.46, 0.88] };
	const ROWNORMS = [
		{ step: ST.norm, b: 'x', gap: 1.45, of: t => ({ from: t.x, to: t.xn, rms: t.rms }) },
		{ step: ST.norm2, b: 'h', gap: 0.85, of: t => ({ from: t.out, to: t.hn, rms: t.hrms }) },
	];
	function drawRowNorms(s, k) {
		const { at } = sweep(s, k), UNIT = 0.8;
		ROWNORMS.forEach(({ step, b, gap, of }) => {
			const { from, rms } = of(TOK[cur]), grown = ease(at(step, ...ROWNORM.grow)), left = 1 - at(step + 1, 0, 0.05);
			if (!grown || !left) return;
			const by = lerp(1, 1 / rms, ease(at(step, ...ROWNORM.divide))), top = WALLS[b].top + cur + 1 + gap;
			onPlane(HS, u => {
				const mark = u(top + rms * by * UNIT);
				from.forEach((v, i) => {
					gl.cell(i + 0.24, top, 0.52, Math.abs(v) * by * UNIT * grown, 0, tint(v < 0 ? RED : NAVY, 0.4), left, 0);
					ctx.globalAlpha = left * grown;
					write(fmt(v * by, 1).replace('−', '-'), u(i + 0.5), u(top) - 7, face(9.5), C.ink, 'center');
				});
				ctx.globalAlpha = left * ease(at(step, ...ROWNORM.mark));
				PEN.path([u(0.24), mark, u(D), mark], { colour: C.ink, width: 1.2, dash: [4, 3] });
				// at the line's left, or for h at its right, as the ⊕ stands at the left
				const [x, align] = b === 'h' ? [u(D) + 4, 'left'] : [u(0.14), 'right'];
				['rms', fmt(rms * by)].forEach((str, i) => write(str, x, mark - 5 + 10 * i, face(9, 'bold'), C.ink, align));
				ctx.globalAlpha = 1;
			});
		});
	}
	// what the norms do to the cubes: a row recolours as it is divided, and the last one's goes on into
	// the LM head's box first, stands up there, and turns into z
	function normed(cells, s, k) {
		const row = ROWNORMS.find(n => n.step === s + 1), last = s === ST.finalNorm - 1, t = TOK[cur];
		if (!k || !(row || last)) return cells;
		const out = new Map(cells), { from, to } = row ? row.of(t) : { from: t.y, to: t.zn };
		const go = stretch(k, ...NORM.land), divided = stretch(k, ...(row ? ROWNORM : NORM).divide);
		range(D).forEach(f => {
			const id = `${row ? row.b : 'z'}|0|${cur}|${f}`, col = between(valueColour(from[f]), valueColour(to[f]), divided).map(Math.round);
			if (row) return out.set(id, { ...cells.get(id), col });
			const [x, y, z] = lerp3(cellPos('y', 0, cur, f), zPos(f), go);
			out.set(id, { ...cells.get(id), x, y, z: z + 1.5 * Math.sin(Math.PI * go), sc: lerp(1 / SMALL, 1, go), op: 1, col });
		});
		return out;
	}

	// beside x's rows: the token's position t, its word, and the word's index w in the vocabulary; and under the token's
	// row, the index i of each entry
	function drawNames() {
		if (!inView(-1, T + 1, 0)) return;
		const [posX, wordX, indexX] = [1, 2, 5.4], head = face(11.5, 'italic'), beside = (dx, row, ...line) => label(0, WALLS.x.w + 1, -row, [[...line.slice(0, 3), 0, (dx - 1) * S, line[3]]]);
		[['t', posX], ['w', indexX]].forEach(([str, dx]) => beside(dx, -0.75, str, head, C.mute, 'center'));
		range(T).forEach(t => {
			const me = t === cur, colour = me ? C.navy : t < cur ? C.mute : '#a5a0aa', font = face(11.5, me ? 'bold' : '');
			beside(posX, t + 0.5, t, font, colour, 'center');
			beside(wordX, t + 0.5, WORDS[t], face(12.5, me ? 'bold' : t > cur ? 'italic' : ''), colour);
			beside(indexX, t + 0.5, IDS[t], font, me ? C.navy : C.dim, 'center');
		});
		const under = (x, ...line) => label(0.5, x, -(cur + 1), [[...line.slice(0, 3), 7, 0, line[3]]]);
		under(-0.35, 'i', head, C.navy, 'right');
		range(D).forEach(i => under(i + 0.5, i, face(9.5), C.navy, 'center'));
	}
	// a wall's symbol and shape, its formula and, for the stream's walls, its size in Mixtral; some change with the step
	const STREAM = '$ℝ^{1×4096}$ in Mixtral';
	const cached = s => s < ST.cache ? cur : cur + 1; // the rows in the cache
	const wallLabel = (b, s) => ({
		x: s === ST.norm ? ['x̂_t', '1×8', 'RMSNorm($x_t$), this step', STREAM] : ['x_t', '1×8', 'the residual stream, into the layer', STREAM],
		q: s === ST.qkv ? ['q_t', '4×4', '$x̂_tW_q$, in heads'] : ['q′_t', '4×4', s === ST.cache ? 'read once, not kept' : 'RoPE($x̂_tW_q$)'],
		k: s === ST.rope ? ['k′_t', '2×4', 'RoPE($x̂_tW_k$)'] : s === ST.qkv || !cached(s) ? ['k_t', '2×4', '$x̂_tW_k$, in heads'] : ['K′', `2×${cached(s)}×4`, 'RoPE($x̂W_k$), cached'],
		v: s === ST.qkv || s === ST.rope || !cached(s) ? ['v_t', '2×4', '$x̂_tW_v$, in heads'] : ['V', `2×${cached(s)}×4`, '$x̂W_v$, cached'],
		o: ['o_t', '4×4', '$a_tV$'],
		h: s === ST.wo ? ['o_tW_o', '1×8', 'the heads mixed, leaving attention', STREAM] : s === ST.norm2 ? ['ĥ_t', '1×8', 'RMSNorm($h_t$), this step', STREAM] : ['h_t', '1×8', '$x_t + o_tW_o$', STREAM],
		y: s === ST.down ? ['f_t', '1×8', 'the experts mixed, leaving the box', STREAM] : ['y_t', '1×8', '$h_t + f_t$, to layer 2', STREAM],
		z: ['z_t', '1×8', 'RMSNorm($y_t$)'],
	}[b]);
	// over each wall, its name: in front of the residual stream's, and on the box's back behind attention's
	function drawWallLabels(SL) {
		Object.entries(WALLS).forEach(([b, w]) => {
			if (!inView(w.top - 3, w.top)) return;
			const [symbol, shape, formula, size] = wallLabel(b, SL), on = FOCUS[SL].includes(b), ink = on ? C.ink : C.dim, high = size ? 32 : 23;
			const lines = [[`$${symbol} ∈ ℝ^{${shape}}$`, face(13, 'bold'), ink], [formula, face(10.5), ink], ...(size ? [[size, face(10.5), on ? C.mute : C.faint]] : [])];
			label(size ? HS : PANEL.z, w.x, -w.top + 0.3, lines.map((l, i) => [...l, (size ? 13.5 : 13) * i - high]));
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
				w.entry(Z, n, 0, [box(X, n, 0, 1, p + 1)], () => R`\Sigma = ${exps[n].map(v => num(v)).join(' + ')}` + (p ? R` \approx ${num(sums[n][0])}` : ''));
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

	// RoPE's planes in a row under its matrices, turning with the beats, and a box on the one of the entry at rest
	function pairRow() {
		const gap = 14, wide = (W - 40 - gap) / (HEADS.length * 2), r = Math.min(wide / 2 - 3, 34);
		return { gap, wide, r, tall: 2 * r + 46 };
	}
	function drawPairRow(u, at, products) {
		const { gap, wide, r } = pairRow(), y = H - FOOT - r - 20, on = at && (products.indexOf(at.m) ? NH : 0) + at.r;
		HEADS.forEach(([b, h], i) => {
			const x = j => 20 + (2 * i + j + 0.5) * wide + (i >= NH ? gap : 0);
			line([x(0) - r, y - r - 14], [x(1) + r, y - r - 14], rgb(tint(HUE[b], 0.45)), 1, 1);
			drawTag(b, h, (x(0) + x(1)) / 2, y - r - 14);
			THETA.forEach((rate, j) => {
				drawPlane(x(j), y, r, pairOf(b, h, j), clamp((u - 0.08) / 0.84) * cur * rate);
				write(`pair ${j}`, x(j), y + r + 9, `10px ${FACE}`, C.mute, 'center');
			});
			if (i === on) outline([x(at.c >> 1) - r - 3, y - r - 3, 2 * r + 6, 2 * r + 6], C.navy, 1.4);
		});
	}

	// how strongly a cell of a kind is tinted, and its colour, if it has one
	const depth = (kind, v) => kind === 'share' ? Math.min(1, v) * 0.92 : kind === 'value' ? strength(v, 3) : 0;
	const cellColour = (kind, v) => kind === 'share' ? weightColour(v) : kind === 'value' ? valueColour(v) : null;
	// A step u of the way through its beats, then at rest on an entry: what it reads in gold, itself in navy, and its
	// working in the strip under the matrices. The pointer takes the strip to another entry and a click leaves it there
	function drawMatrices(step, u) {
		const w = workingOf(cur, step), { beats } = w, running = u < 1, b = running ? Math.floor(u * beats.length) : beats.length, f = running ? u * beats.length - b : 1, beat = beats[b] ?? {};
		const cw = Math.min(48, FILL * (W - 44) / w.across), low = H - FOOT - (step === ST.rope ? pairRow().tall : 0), ch = clamp(FILL * (low - 14) / (w.down + 0.4), 11, 23);
		const x0 = (W - w.across * cw) / 2, y0 = Math.max(2, (low - 4 - w.down * ch) / 2), X = c => x0 + c * cw, Y = r => y0 + r * ch;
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
		if (step === ST.rope) drawPairRow(u, running ? null : at, products);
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
	// The steps with a `picture` in mixtral.yml have one, drawn to scale: of the entry worked on the left, or beside the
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
		arrow([x1, y1, x2, y2], { colour, width, alpha = 1 }) {
			const long = Math.hypot(x2 - x1, y2 - y1), head = Math.min(long, 4 + width * 2.2);
			if (long < 1) return;
			const ux = (x2 - x1) / long, uy = (y2 - y1) / long, bx = x2 - ux * head, by = y2 - uy * head;
			line([x1, y1], [bx, by], colour, alpha, width);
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
	const SQUARER = ['rope', 'blend']; // the pictures taller than the rest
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
		// five of Mixtral's pairs, each about ten times slower than the last, at positions ten times apart, whoever the
		// token: how far each has turned, and beside it, once it is round, how many times
		rope(pic) {
			const pairs = [0, 11, 21, 32, 43], x0 = 74, w = (pic.w - x0) / 5, y0 = 36, h = (pic.h - y0) / 5, r = Math.min(h / 2 - 3, w / 4);
			const X = c => x0 + c * w + r + 2, whole = v => v.toLocaleString('en');
			pic.text('pair', x0 - 12, 9, C.mute, { align: 'right' });
			pic.text('tokens a turn', x0 - 12, 23, C.mute, { align: 'right' });
			pairs.forEach((i, c) => {
				const rate = 1e6 ** (-i / 64);
				pic.text(i, X(c), 9, C.ink, { size: 11 });
				pic.text(whole(+(2 * Math.PI / rate).toPrecision(2)), X(c), 23, C.navy, { size: 11 });
				range(5).forEach(n => {
					const y = y0 + (n + 0.5) * h, angle = 10 ** n * rate, turns = angle / (2 * Math.PI), round = turns >= 1;
					pic.area([X(c), y, ...arcOf(X(c), y, r, 0, round ? 2 * Math.PI : angle)], round ? 'rgba(200,160,0,0.1)' : 'rgba(200,160,0,0.3)');
					pic.path(arcOf(X(c), y, r, 0, 2 * Math.PI), SOFT);
					pic.path([X(c), y, X(c) + r * Math.cos(angle), y - r * Math.sin(angle)], C.navy, 1.8);
					if (round) pic.text(turns < 10 ? fmt(turns, 1) : whole(Math.floor(turns)), X(c) + r + 3, y, OCHRE, { size: 9.5, align: 'left' });
				});
			});
			range(5).forEach(n => pic.text(`t = ${whole(10 ** n)}`, x0 - 12, y0 + (n + 0.5) * h, C.ink, { size: 11, align: 'right' }));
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
	const readTau = (top = scroller.scrollTop) => {
		const y = clamp(top / STEP, 0, MARK.at(-1)), i = MARK.findLastIndex(m => m <= y); // an overscroll can read below 0
		tau = SETUP + (i < MARK.length - 1 ? i + (y - MARK[i]) / LONG[i + 1] : i);
	};
	// Run and the step buttons draw from where they send the pane, as it rounds that to a pixel, by which a slow move would
	// shake; the scroll event that follows, with the pane still at `sent`, is their own
	let sent = null;
	function drive(top) {
		scroller.scrollTop = top;
		sent = scroller.scrollTop;
		readTau(top);
		draw();
	}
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
		if (ticking || scroller.scrollTop === sent) return;
		sent = null;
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
	exeSpeed($('[data-in="speed"]', tool), speed, v => { speed = v; }, [0.25, 0.5, 1, 2, 4]);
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
				if (holdT > 1000 / speed) {
					if (cur >= T - 1) return stopPlay();
					setTok(cur + 1);
					scrollToTau(0, false);
					holdT = 0;
				}
			} else {
				if (Math.abs(scroller.scrollTop - at) > 1) at = scroller.scrollTop; // the next token, or another layout
				at += STEP * dt * speed / (REDUCED ? 1780 : 1170);
				drive(at);
			}
		};
		rafPlay = requestAnimationFrame(tick);
	}
	// step buttons: each click glides to the next whole step at GLIDE ms a STEP of scroll, so the motion plays on the
	// way at a pace to follow, and a long move takes as long as its scroll. A smooth scroll would cross any move in
	// about the same short time. The matrices, whose numbers are read on the way, go slower. A press on the way ends the
	// glide where it was going and starts the next, and a wheel or a touch takes over
	const GLIDE = { cubes: 1000, matrices: 1700 };
	let navTarget = null, glideRaf = 0;
	const stopGlide = () => { cancelAnimationFrame(glideRaf); navTarget = null; };
	function navTo(t) {
		cancelAnimationFrame(glideRaf);
		if (REDUCED) { navTarget = null; scrollToTau(t, false); return; }
		if (navTarget !== null && t > navTarget === topOf(navTarget) > scroller.scrollTop) scrollToTau(navTarget, false);
		navTarget = t;
		const from = scroller.scrollTop, to = topOf(t), ms = Math.max(1, Math.abs(to - from) / STEP * GLIDE[matrices ? 'matrices' : 'cubes']), t0 = performance.now();
		const tick = now => {
			const u = clamp((now - t0) / ms);
			drive(from + (to - from) * u);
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
		if (c.node) { // neuron n mod 3 of expert ⌊n/3⌋, run only if the router picked that expert
			const { kind, n, val, fill } = c.node, e = Math.floor(n / FE), j = n % FE, x = TOK[cur].ex.find(y => y.e === e), v = fmt(val, 3);
			if (!x) return `expert ${e}, neuron ${j}: not run for ${WORDS[cur]}`;
			return `expert ${e}, ` + { g: `gate g, neuron ${j} = ${v} · SiLU ${fmt(x.sg[j], 3)}`, u: `value u, neuron ${j} = ${v}`, m: `neuron ${j}: SiLU(g) × u = ${v}` }[kind] + (fill < 1 ? ' (not reached yet)' : '');
		}
		// named for the step its value comes from: mid-move a carried cube already holds the next step's, and an
		// earlier token's were left by its whole pass
		if (c.hollow) return `empty: the ${c.b === 'kd' ? 'key' : 'value'} head multi-head attention would keep for head ${c.h * GRP + 1}, ${tokName(c.t)}, ${c.i}`;
		if (c.b in COPY) return `${c.b === 'kc' ? 'K′' : 'V'} copy[kv head ${c.h}, for head ${c.h * GRP + 1}, ${tokName(c.t)}, ${c.i}] = ${fmt(c.val, 3)} · not cached`;
		const s = c.t === cur ? c.st : NST - 1, name = wallLabel(c.b, s)[0].replace(/_t?/g, ''), who = tokName(c.t);
		const past = c.t < cur ? ' · from an earlier pass' : '';
		const v = fmt(c.val, 3);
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
			// no further round than the boxes' fronts let their backs be seen
			yaw = clamp(drag.yaw + (e.clientX - drag.x) * 0.008, -1, 1);
			pitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.008, -0.2, 0.9);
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
		loadSolids();
		const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: KATEX + '.css', integrity: SRI.css, crossOrigin: 'anonymous' });
		// the canvas draws in KaTeX's face too, and has to be told when it is there
		css.onload = () => Promise.all(['', 'bold ', 'italic '].map(f => document.fonts.load(`${f}12px KaTeX_Main`)).concat(
			['italic 12px KaTeX_Math', 'bold italic 12px KaTeX_Math', '12px KaTeX_AMS'].map(f => document.fonts.load(f)))).then(() => { setLines.clear(); fitMaths(page); draw(); });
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
	// a new paper or text size from System Properties
	const repaper = () => { readPaper(); draw(); fitMaths(page); if (seen) paint(); };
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
		gl?.gone();
		document.removeEventListener('content:swapped', closed);
	});
})();
