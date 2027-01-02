// optimiser.exe, for 305: SGD, Momentum, RMSProp, AdamW and Muon set off together
// down a loss surface over two parameters. The scene, drawn in 3D, is Local, a
// lane an optimiser, the ground round its θ stretched by what its step is
// divided by, with what it remembers of its gradients running back behind it;
// or Global, the whole surface with every run on it. A lane pressed is looked at
// by itself, its memory side on and the ground as it is beside it. Under the
// scene, a table has each optimiser's readings, its η and knobs, named as
// PyTorch's are. Down the right, a page of the maths with the numbers of the
// step opened, the loss, how far each run is above the surface's lowest point,
// L − L*, step by step on a log axis, and at its foot the sweep: where each ends
// after its budget of steps at every η the sliders have, which is how each
// optimiser's η is tuned. An η schedule acts on all. Each run follows its
// gradient, plus Gaussian noise of size σ when the noise is up, as a minibatch's
// gradient wobbles about the full one, clipped if clipping is on, and in bf16 or
// fp16 under AMP, and of the loss scaled up, if it is, as summing it over a
// batch rather than averaging would. An init can start 16 seeds at once, to show
// what the draw decides.
//
// From the top: the maths (the optimisers, schedules, mixed precision,
// surfaces and inits), the settings the controls change, the runs, the sweep,
// which runs them in the background, the race on screen and how it is told,
// then the charts, the step opened and the page, the table, the status bar and
// the controls, and last the scene, which joins once three.js 0.160 has come
// from jsDelivr, the rest of the window going on without it. The desktop runs a
// window's scripts each time it opens one, so this runs once per window and
// claims it with data-ready.
(async function () {
	const root = document.querySelector('.opt:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const pane = $('.opt-scene'), plot = $('.opt-loss'), rates = $('.opt-sweep');
	const say = exeStatus(root);
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
	// asked for at once, as the scene waits on it
	const loading = exeThree('environments/RoomEnvironment.js');

	// ---- numbers, as the window writes them ----
	const FLOOR = 1e-12; // gaps below this are drawn and read at it
	const decade = v => (v === 1 ? '1' : exePower(Math.round(Math.log10(v)))); // a power of 10 as an axis labels it
	const sci = v => (v < FLOOR ? '< ' + exePower(-12) : v >= 0.01 && v < 1000 ? v.toPrecision(3)
		: v.toExponential(1).replace(/e(.*)/, (_, e) => '×' + exePower(+e)));
	const median = vs => vs.slice().sort((a, b) => a - b)[vs.length >> 1];

	// ---- θ as weight matrices ----
	// Muon and the inits take θ for a network's weights, in the shape each
	// surface gives: a 1×2 row; a 2×2 diagonal; or two 1×1 layers, each its own.
	// A shape gives the inits their fan-in and fan-out, and Muon its
	// orthogonalisation: an update
	// USVᵀ made about UVᵀ by Jordan's five Newton–Schulz steps,
	// X → aX + (bA + cA²)X with A = XXᵀ, after X is scaled to norm 1, so that
	// each singular value goes s → as + bs³ + cs⁵, from 1 to near 0.7.
	// torch.optim.Muon runs them in bf16, each product rounded, and so do these
	// (PRECISIONS, below)
	const EPS = 1e-8;
	const NS = [3.4445, -4.775, 2.0315], NS_EPS = 1e-7;
	// One matrix's update orthogonalised, the matrix as its rows, no more of
	// them than its columns. Muon takes it at every step of every run, so in
	// loops over arrays made once: A = XXᵀ, B = bA + cA², then X → aX + BX,
	// each entry's sum from 0 in order and rounded once
	function newtonSchulz(X) {
		const r = PRECISIONS.bf16.round, [a, b, c] = NS, n = X.length, m = X[0].length;
		const grid = cols => Array.from({ length: n }, () => new Array(cols));
		const norm = Math.max(r(Math.hypot(...X.flat().map(r))), r(NS_EPS));
		let Y = grid(m), Z = grid(m);
		const A = grid(n), B = grid(n);
		for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) Y[i][j] = r(r(X[i][j]) / norm);
		for (let k = 0; k < 5; k++) {
			for (let i = 0; i < n; i++) {
				for (let j = 0; j < n; j++) {
					let sum = 0;
					for (let l = 0; l < m; l++) sum += Y[i][l] * Y[j][l];
					A[i][j] = r(sum);
				}
			}
			for (let i = 0; i < n; i++) {
				for (let j = 0; j < n; j++) {
					let sum = 0;
					for (let l = 0; l < n; l++) sum += A[i][l] * A[l][j];
					B[i][j] = r(b * A[i][j] + c * sum);
				}
			}
			for (let i = 0; i < n; i++) {
				for (let j = 0; j < m; j++) {
					let sum = 0;
					for (let l = 0; l < n; l++) sum += B[i][l] * Y[l][j];
					Z[i][j] = r(a * Y[i][j] + sum);
				}
			}
			[Y, Z] = [Z, Y];
		}
		return Y;
	}
	const SHAPES = {
		row: { fans: [2, 1], orthogonal: ([x, y]) => newtonSchulz([[x, y]])[0] },
		diagonal: { fans: [2, 2], orthogonal: ([x, y]) => newtonSchulz([[x, 0], [0, y]]).map((row, i) => row[i]) },
		layers: { fans: [1, 1], orthogonal: u => u.map(e => newtonSchulz([[e]])[0][0]) },
	};

	// ---- the optimisers ----
	// The step each takes, before η, from the gradient g: s keeps what it
	// remembers of past gradients, m and v for each coordinate; t counts the
	// steps it has taken; k holds its knobs' values; shape is θ's, and θ where
	// it is, for the weight decay. Its knobs: PyTorch's name for each, and for
	// AdamW's where its betas hold them, the symbol shown, the values its slider
	// steps through and PyTorch's default. Its lr, PyTorch's default η; its
	// class in torch.optim and the arguments it takes there. parts: what a step
	// makes on its way, once s has taken g, by the names the page has them under;
	// by, what the step goes by, and over, what each weight of that is divided by
	const BETAS = [0, 0.5, 0.9, 0.95, 0.99], DECAYS = [0.5, 0.9, 0.99, 0.999], SQUARES = [0.9, 0.99, 0.999, 0.9999];
	const WEIGHT_DECAYS = [0, 0.001, 0.01, 0.1, 1];
	// torch's lerp, as Muon's buffers take it: from s towards e by w
	const lerp = (s, e, w) => (w < 0.5 ? s + w * (e - s) : e - (e - s) * (1 - w));
	// weight decay, decoupled as AdamW's and Muon's are: θ shrinks by η·wd at
	// each step taken, beside the step the gradient gives
	const decayed = (d, k, θ) => d.map((dj, j) => dj + k.weight_decay * θ[j]);
	const OPTIMISERS = [
		{ name: 'SGD', colour: '#1a84e0', lr: 1e-3, knobs: [],
			cls: 'SGD', args: 'lr={lr}',
			step: g => g,
			parts: g => ({ by: g }) },
		{ name: 'Momentum', colour: '#c98a10', lr: 1e-3, knobs: [{ key: 'momentum', sym: 'β', values: BETAS, def: 0.9 }],
			cls: 'SGD', args: 'lr={lr}, momentum={momentum}',
			step: (g, s, t, k) => {
				s.m = s.m.map((m, j) => k.momentum * m + g[j]);
				return s.m;
			},
			parts: (g, s) => ({ b: s.m, by: s.m }) },
		// as PyTorch's, with no bias correction: v starts at 0, so the first
		// steps are up to 1/√(1 − α) times as long
		{ name: 'RMSProp', colour: '#dc559f', lr: 1e-2, knobs: [{ key: 'alpha', sym: 'α', values: DECAYS, def: 0.99 }],
			cls: 'RMSprop', args: 'lr={lr}, alpha={alpha}',
			step: (g, s, t, k) => {
				s.v = s.v.map((v, j) => k.alpha * v + (1 - k.alpha) * g[j] ** 2);
				return g.map((gj, j) => gj / (Math.sqrt(s.v[j]) + EPS));
			},
			parts: (g, s) => {
				const root = s.v.map(v => Math.sqrt(v) + EPS);
				return { root, unit: g.map((gj, j) => gj / root[j]), by: g, over: root };
			} },
		// Adam, its weight decay decoupled
		{ name: 'AdamW', colour: '#9a3412', lr: 1e-3,
			knobs: [{ key: 'beta1', arg: 'betas[0]', sym: 'β₁', values: BETAS, def: 0.9 }, { key: 'beta2', arg: 'betas[1]', sym: 'β₂', values: SQUARES, def: 0.999 },
				{ key: 'weight_decay', sym: 'wd', values: WEIGHT_DECAYS, def: 0.01 }],
			cls: 'AdamW', args: 'lr={lr}, betas=({beta1}, {beta2}), weight_decay={weight_decay}',
			step: (g, s, t, k, shape, θ) => {
				s.m = s.m.map((m, j) => k.beta1 * m + (1 - k.beta1) * g[j]);
				s.v = s.v.map((v, j) => k.beta2 * v + (1 - k.beta2) * g[j] ** 2);
				return decayed(s.m.map((m, j) => (m / (1 - k.beta1 ** t)) / (Math.sqrt(s.v[j] / (1 - k.beta2 ** t)) + EPS)), k, θ);
			},
			parts: (g, s, t, k) => {
				const mean = s.m.map(m => m / (1 - k.beta1 ** t)), root = s.v.map(v => Math.sqrt(v / (1 - k.beta2 ** t)) + EPS);
				return { m: s.m, mean, root, unit: mean.map((m, j) => m / root[j]), by: mean, over: root };
			} },
		// Nesterov momentum on a running average of the gradient, the update
		// made orthogonal, and the weight decay decoupled
		{ name: 'Muon', colour: '#137f64', lr: 1e-3,
			knobs: [{ key: 'momentum', sym: 'μ', values: BETAS, def: 0.95 }, { key: 'weight_decay', sym: 'wd', values: WEIGHT_DECAYS, def: 0.1 }],
			cls: 'Muon', args: 'lr={lr}, momentum={momentum}, weight_decay={weight_decay}',
			step: (g, s, t, k, shape, θ) => {
				s.m = s.m.map((m, j) => lerp(m, g[j], 1 - k.momentum));
				return decayed(shape.orthogonal(g.map((gj, j) => lerp(gj, s.m[j], k.momentum))), k, θ);
			},
			// orth divides each weight by however much its size changed
			parts: (g, s, t, k, shape) => {
				const ahead = g.map((gj, j) => lerp(gj, s.m[j], k.momentum)), orth = shape.orthogonal(ahead);
				return { b: s.m, ahead, orth, by: ahead, over: ahead.map((v, j) => (v && orth[j] ? Math.abs(v / orth[j]) : 1)) };
			} },
	];
	const knobOf = (i, key) => OPTIMISERS[i].knobs.find(n => n.key === key);
	// the learning rates the sliders step through and the sweep tries, 1-2-5 a decade
	const ETAS = [1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1];
	// an optimiser's η and knobs as PyTorch sets them
	const torchOf = o => ({ eta: ETAS.indexOf(o.lr), k: Object.fromEntries(o.knobs.map(n => [n.key, n.def])) });

	// ---- the η schedules: η's share at step t of T, and how PyTorch sets it ----
	// Step t runs at the scheduler's epoch t − 1, as scheduler.step() after
	// each optimiser.step() leaves it. Warmup is SequentialLR with its milestone
	// at the first tenth: LinearLR up from its default start_factor, ⅓, then
	// CosineAnnealingLR from its own epoch 0
	const WARM = 0.1, RAMP_FROM = 1 / 3;
	const SCHEDULES = {
		constant: { at: () => 1, call: () => '' },
		cosine: { at: (t, T) => 0.5 * (1 + Math.cos(Math.PI * (t - 1) / T)), call: T => ' · CosineAnnealingLR(T_max=' + T + ')' },
		warmup: {
			at: (t, T) => {
				const w = WARM * T, e = t - 1;
				return e < w ? RAMP_FROM + (1 - RAMP_FROM) * e / w : 0.5 * (1 + Math.cos(Math.PI * (e - w) / (T - w)));
			},
			call: T => ' · LinearLR(total_iters=' + WARM * T + ') then CosineAnnealingLR(T_max=' + (1 - WARM) * T + ')',
		},
	};

	// ---- mixed precision, as torch.autocast runs it ----
	// The forward and backward in a float of fewer bits, at the weights cast to
	// it, the gradient back in it; the weights and the optimiser's state stay
	// fp32. bf16 keeps fp32's range with 8 bits of significand; fp16 keeps 11
	// but ends at 65,504, so a GradScaler multiplies the loss, from 2¹⁶ at
	// first, to lift small gradients clear of 0, skips a step whose gradient
	// overflows and halves the multiple, and doubles it after GROWTH steps
	// without. A float: bits after the point, the lowest exponent before the
	// gaps stop shrinking, and the highest; a value rounds to the nearest it
	// holds, a tie to the even one, as torch's casts do, and from halfway past
	// the highest to ∞
	function float(bits, emin, emax) {
		const max = (2 - 2 ** -(bits + 1)) * 2 ** emax;
		return v => {
			const a = Math.abs(v);
			if (!a || !isFinite(a)) return v;
			if (a >= max) return Math.sign(v) * Infinity;
			let e = Math.floor(Math.log2(a));
			if (2 ** e > a) e--;
			const q = 2 ** (Math.max(e, emin) - bits), n = a / q, m = Math.round(n);
			return Math.sign(v) * (m - n === 0.5 && m % 2 ? m - 1 : m) * q;
		};
	}
	const SCALE = 2 ** 16, GROWTH = 2000;
	const PRECISIONS = {
		bf16: { round: float(7, -126, 127), dtype: 'torch.bfloat16', scaler: false },
		fp16: { round: float(10, -14, 15), dtype: 'torch.float16', scaler: true },
	};
	// clip_grad_norm_'s max_norm: a gradient longer than this is cut to it; and the eps it adds to the norm
	const CLIP = 1, CLIP_EPS = 1e-6;

	// ---- the surfaces ----
	// Each: the loss and the gradient each weight gets; the box drawn, x0 x1 y0
	// y1; where its lowest point is, or starts to be looked for; where runs
	// start unless an init draws the start; how many steps they take; σ at the
	// noise slider's top; how many decades of L − L* the shading spans; θ's
	// shape; where its lowest points run, when they make a line, from u = 0 to 1;
	// what else the scene reads of θ; and whether it is turned half round, its
	// wall to the viewer.
	// Two dips' wells: x, y, width, depth.
	const SHARP = [-0.9, 0.5, 0.15, 1], WIDE = [0.9, -0.4, 0.7, 0.9];
	const well = ([cx, cy, s, depth], x, y) => depth * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
	// Cliff's network, Pascanu et al.'s (2013): one sigmoid unit fed back to
	// itself, x ← wσ(x) + b, from x = 0.5 for 50 steps, fit so that σ(x) ends
	// at 0.7; where w is large enough for two attractors, a small change in b
	// moves x from one to the other, and the loss falls off a cliff
	const sigmoid = v => 1 / (1 + Math.exp(-v));
	const UNROLL = 50, X0 = 0.5, AIM = 0.7;
	function unroll(w, b) {
		const xs = [X0];
		for (let k = 1; k <= UNROLL; k++) xs.push(w * sigmoid(xs[k - 1]) + b);
		return xs;
	}
	// x at the last step alone, for the loss, which the ground asks all over
	function unrolled(w, b) {
		let x = X0;
		for (let k = 0; k < UNROLL; k++) x = w * sigmoid(x) + b;
		return x;
	}
	// the b, for a w, at which σ(x) ends at 0.7, on the lip above the cliff, by halving
	function lip(w) {
		let lo = -5, hi = 0;
		for (let k = 0; k < 60; k++) {
			const mid = (lo + hi) / 2;
			if (sigmoid(unrolled(w, mid)) > AIM) hi = mid;
			else lo = mid;
		}
		return hi;
	}
	const SURFACES = {
		ravine: {
			L: (x, y) => 0.5 * ((x - 3) ** 2 + 150 * y * y),
			grad: (x, y) => [x - 3, 150 * y],
			box: [-1, 4.2, -0.75, 0.75], min: [3, 0], start: [-0.6, 0.5], steps: 600,
			noise: 8, decades: 4, shape: SHAPES.diagonal,
		},
		dips: {
			L: (x, y) => 0.06 * (x * x + y * y) - well(SHARP, x, y) - well(WIDE, x, y),
			grad: (x, y) => {
				const p = well(SHARP, x, y) / SHARP[2] ** 2, q = well(WIDE, x, y) / WIDE[2] ** 2;
				return [0.12 * x + p * (x - SHARP[0]) + q * (x - WIDE[0]), 0.12 * y + p * (y - SHARP[1]) + q * (y - WIDE[1])];
			},
			box: [-2, 2, -1.5, 1.7], min: [SHARP[0], SHARP[1]], start: [-0.6, 0.75], steps: 1500,
			noise: 2, decades: 2, shape: SHAPES.row,
		},
		ab: {
			L: (a, b) => 0.5 * (a * b - 1) ** 2,
			grad: (a, b) => [(a * b - 1) * b, (a * b - 1) * a],
			box: [-2.5, 2.5, -2.5, 2.5], min: [1, 1], start: [0.012, 0.01], steps: 600,
			noise: 0.4, decades: 4, shape: SHAPES.layers,
			lows: u => [5 * u - 2.5, 1 / (5 * u - 2.5)],
			reading: ([a, b]) => 'a² − b² = ' + exeSigned(a * a - b * b),
		},
		// θ = (w, b), each a 1×1, and the gradient back through the 50 steps;
		// its lowest points are on the lip, so found by halving, as a step down
		// from one falls off
		cliff: {
			L: (w, b) => (sigmoid(unrolled(w, b)) - AIM) ** 2,
			grad: (w, b) => {
				const xs = unroll(w, b), s = sigmoid(xs[UNROLL]);
				let d = 2 * (s - AIM) * s * (1 - s), gw = 0, gb = 0;
				for (let t = UNROLL; t >= 1; t--) {
					const p = sigmoid(xs[t - 1]);
					gw += d * p;
					gb += d;
					d *= w * p * (1 - p);
				}
				return [gw, gb];
			},
			box: [3.4, 5.8, -3.2, -0.8], min: [5, lip(5)], exact: true, start: [4.7, -2.7], steps: 600,
			noise: 0.5, decades: 1, shape: SHAPES.layers, lows: u => [3.4 + 2.4 * u, lip(3.4 + 2.4 * u)], turned: true,
		},
	};
	Object.entries(SURFACES).forEach(([key, s]) => (s.key = key));
	// the lowest point, from small steps down from where it is said to be, unless it is there exactly
	function lowest(s) {
		if (s.exact) return s.min;
		let [x, y] = s.min;
		for (let k = 0; k < 2000; k++) {
			const [gx, gy] = s.grad(x, y);
			x -= 0.005 * gx;
			y -= 0.005 * gy;
		}
		return [x, y];
	}
	// the sharpness at a point, the Hessian's larger eigenvalue λ, from the
	// gradient's differences; past η = 2/λ plain SGD diverges there
	function sharpness(s, [x, y]) {
		const h = 1e-5, g = s.grad(x, y), gx = s.grad(x + h, y), gy = s.grad(x, y + h);
		const a = (gx[0] - g[0]) / h, b = (gx[1] - g[1] + gy[0] - g[0]) / (2 * h), d = (gy[1] - g[1]) / h;
		return (a + d) / 2 + Math.hypot((a - d) / 2, b);
	}

	// ---- the inits: θ about 0, each coordinate drawn alike ----
	// From the fan-in and fan-out of θ's shape: Xavier's (Glorot and Bengio),
	// N(0, 2/(fan-in + fan-out)), keeps a linear layer's output as spread as its
	// input; PyTorch's, nn.Linear's own, U(±1/√fan-in), kaiming_uniform_ with
	// a = √5. Each writes its law on a shape's fans and draws a coordinate from it
	const gaussian = sigma => ({
		law: fans => 'N(0, ' + +sigma(fans).toPrecision(2) + '²)',
		draw: (fans, random) => sigma(fans) * exeNormal(random),
	});
	const INITS = {
		zero: { name: '0', ...gaussian(() => 0) },
		small: { name: 'σ = 0.01', ...gaussian(() => 0.01) },
		xavier: { name: 'Xavier', ...gaussian(([i, o]) => Math.sqrt(2 / (i + o))) },
		torch: {
			name: 'PyTorch',
			law: ([i]) => 'U(±' + +(1 / Math.sqrt(i)).toPrecision(2) + ')',
			draw: ([i], random) => (2 * random() - 1) / Math.sqrt(i),
		},
	};
	const SEEDS = 16; // how many seeds of an init run at once
	const CLOUD = 64; // how many of its draws the whole surface shows, round the ones run
	// seed n's draw of an init on this surface
	function sample(key, n) {
		const random = exeRng(n), { draw } = INITS[key], fans = surf.shape.fans;
		return [draw(fans, random), draw(fans, random)];
	}

	// ---- the settings, as the controls set them ----
	// The surface, its lowest point, L* there and the η past which SGD diverges
	// there; where the runs start, a fixed θ₀, unless an init is picked and
	// draws the start, for one seed or SEEDS; the loss's scale, one of SCALES,
	// as summing it over a batch of that many instead of averaging would scale
	// it; the gradient noise σ; the schedule; whether gradients are clipped; and
	// AMP's precision, or fp32. A change to any of them starts everything over
	// (restart)
	const SCALES = [1, 10, 100, 1000];
	let surf, bottom, floor, brink, start, init = null, many = false, scale = 1, sigma = 0, schedule = 'constant', clip = false, amp = null;
	let starts; // where the runs start: the one start, or the init's draw for each seed
	// Each optimiser's: its η, an index into ETAS, at first PyTorch's lr; its
	// knobs, at first PyTorch's; whether it takes the sweep's best η; whether
	// its runs show; and the one chosen, whose steps are opened on the page
	const settings = OPTIMISERS.map(o => ({
		...torchOf(o),
		tuned: false,
		shown: true,
	}));
	let chosen = 0;
	const one = () => starts.length === 1;
	// whether optimiser i is as PyTorch makes it
	const asTorch = i => {
		const s = settings[i], d = torchOf(OPTIMISERS[i]);
		return !s.tuned && s.eta === d.eta && Object.keys(d.k).every(key => s.k[key] === d.k[key]);
	};
	// the η past which plain SGD diverges at the lowest point, 2/λ, λ its
	// sharpness, as scaled with the loss
	const brinkOf = () => 2 / sharpness(surf, bottom) / scale;

	// ---- the runs ----
	const FAR = 50; // a run this far out has diverged
	const TOL = 1e-3; // a run has arrived once L − L* is under this
	const gap = ([x, y]) => Math.max(0, surf.L(x, y) - floor);
	// L − L* where a run ends, a diverged run's beyond any
	const end = r => (r.out ? Infinity : gap(r.at));
	// the gradient as the optimiser gets it: L's, scaled as the loss is
	const seen = g => (scale === 1 ? g : g.map(gi => gi * scale));
	// a run from s0 meeting the nth seed's noise, in a precision, AMP's unless
	// given, with the optimiser's memory, the steps it has taken, and its
	// GradScaler's multiple and the steps that skipped, and the gradient it took
	// last, null if it skipped; keep: its path and L − L* step by step
	function fresh(s0, n, keep, precision = amp) {
		return { at: s0, p: precision && PRECISIONS[precision], mem: { m: [0, 0], v: [0, 0] }, taken: 0, g: null, scaler: { scale: SCALE, good: 0 }, skips: [], random: exeRng(1000 + n),
			path: keep ? [s0] : null, loss: keep ? [gap(s0)] : null, out: 0, arrive: gap(s0) < TOL ? 0 : -1 };
	}
	// a gradient cut to max_norm, if clipping is on
	function clipped(g) {
		if (!clip) return g;
		const cut = Math.min(1, CLIP / (Math.hypot(g[0], g[1]) + CLIP_EPS));
		return g.map(gi => gi * cut);
	}
	// the gradient run r takes at step t: its minibatch's, scaled as the loss
	// is, through autocast in its precision, then clipped; null if a GradScaler
	// skips the step
	function gradient(r, t) {
		const p = r.p;
		let g = surf.grad(...(p ? r.at.map(p.round) : r.at));
		if (sigma) g = g.map(gi => gi + sigma * exeNormal(r.random));
		g = seen(g);
		if (p && p.scaler) {
			const s = r.scaler, scaled = g.map(gi => p.round(gi * s.scale));
			if (!scaled.every(isFinite)) {
				s.scale /= 2;
				s.good = 0;
				r.skips.push(t);
				return null;
			}
			g = scaled.map(gi => gi / s.scale);
			if (++s.good === GROWTH) {
				s.scale *= 2;
				s.good = 0;
			}
		} else if (p) g = g.map(p.round);
		return clipped(g);
	}
	// optimiser i's run r takes step t at the rate, as the schedule scales it, with knobs k
	function step(r, i, rate, k, t) {
		if (r.out) return;
		const g = r.g = gradient(r, t);
		if (g) {
			const d = OPTIMISERS[i].step(g, r.mem, ++r.taken, k, surf.shape, r.at), lr = rate * SCHEDULES[schedule].at(t, surf.steps);
			r.at = [r.at[0] - lr * d[0], r.at[1] - lr * d[1]];
			if (Math.abs(r.at[0]) >= FAR || Math.abs(r.at[1]) >= FAR) {
				r.out = t;
				return;
			}
		}
		const v = gap(r.at);
		if (r.arrive < 0 && v < TOL) r.arrive = t;
		if (r.path) {
			r.path.push(r.at);
			r.loss.push(v);
		}
	}
	// optimiser i's run from the nth start, at the rate with knobs k, to the last step
	function runOut(i, rate, k, n, keep, precision) {
		const r = fresh(starts[n], n, keep, precision);
		for (let t = 1; t <= surf.steps; t++) step(r, i, rate, k, t);
		return r;
	}
	// its runs, one from each start
	const race = (i, rate, k, keep, precision) => starts.map((s0, n) => runOut(i, rate, k, n, keep, precision));

	// ---- the sweep's runs ----
	// Every optimiser raced to the end at every η, hundreds of runs, so they wait
	// as jobs, worked in the background for BUDGET ms a frame, to keep the sliders
	// live. What they give:
	// by optimiser and rate, the median L − L* at the end and arrival over the
	// starts, with the knobs as now set, from the ends and arrivals of the
	// runs so far; done, by optimiser, counts the rates run, in order; best,
	// each optimiser's rate once all are
	const BUDGET = 12;
	let sweep, jobs = [], booked = false; // booked: whether a frame's work is asked for
	function book() {
		if (booked) return;
		booked = true;
		requestAnimationFrame(sweepAFrame);
	}
	function sweepAFrame() {
		booked = false;
		if (!root.isConnected || !jobs.length) return;
		for (const t0 = performance.now(); jobs.length && performance.now() - t0 < BUDGET;) sweepRun(jobs.shift());
		if (!jobs.length) return settled();
		drawRates();
		book();
	}
	// the rest of it now, for a step that cannot wait
	function sweepOut() {
		while (jobs.length) sweepRun(jobs.shift());
		settled();
	}
	// every optimiser's sweep again, or only's, its knobs changed
	function resweep(only) {
		const which = only === undefined ? OPTIMISERS.map((o, i) => i) : [only];
		if (only === undefined) sweep = { gap: [], arrive: [], ends: [], arrivals: [], done: [] };
		which.forEach(i => {
			sweep.gap[i] = [];
			sweep.arrive[i] = [];
			sweep.ends[i] = ETAS.map(() => []);
			sweep.arrivals[i] = ETAS.map(() => []);
			sweep.done[i] = 0;
		});
		sweep.best = null;
		jobs = jobs.filter(([e, i]) => !which.includes(i)).concat(ETAS.flatMap((_, e) => which.flatMap(i => starts.map((s0, n) => [e, i, n]))));
		book();
	}
	// one of the sweep's runs; with its rate's last start in, the medians
	function sweepRun([e, i, n]) {
		const r = runOut(i, ETAS[e], settings[i].k, n), ends = sweep.ends[i][e], arrivals = sweep.arrivals[i][e];
		ends.push(end(r));
		arrivals.push(r.arrive < 0 ? Infinity : r.arrive);
		if (ends.length < starts.length) return;
		sweep.gap[i][e] = median(ends);
		sweep.arrive[i][e] = median(arrivals);
		sweep.done[i] = e + 1;
	}
	// the sweep done: each optimiser's best rate, the lowest L − L* at the end,
	// FLOOR and under alike, then the earliest arrival; the tuned take it
	function settled() {
		if (sweep.best) return;
		const score = (i, e) => [Math.max(sweep.gap[i][e], FLOOR), sweep.arrive[i][e]];
		const better = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
		sweep.best = OPTIMISERS.map((o, i) => ETAS.reduce((b, _, e) => (better(score(i, e), score(i, b)) ? e : b), 0));
		settings.forEach((s, i) => {
			if (s.tuned) s.eta = sweep.best[i];
		});
		draw();
	}

	// ---- the race on screen: each optimiser's runs a step at a time, at its own η ----
	// Run goes by the steps it opens: on to one, there to wait while it is read,
	// and on to the next, about STRIDE times as far along. clock is how far into
	// a step's time it is, from 0 to 1, and TELL that time at ×1, in seconds.
	// Paused, the clock stands where it is, and Run goes on from there.
	// The time goes in beats, as shares of it: the runs glide on while each ground
	// relaxes to what it is; the ground stretches to what its optimiser sees, and
	// the arrow grows; the balls jump, a turn after one another so that an eye can
	// follow, or longer where one is looked at by itself; and each lands
	const TELL = 8, STRIDE = 1.6;
	const BEAT = { glide: 0.27, fade: 0.08, relax: 0.15, stretch: 0.15, arrow: 0.09, jump: 0.5, turn: 0.06, short: 0.15, long: 0.24, land: 0.07 };
	const nextStop = n => {
		const to = n < 3 ? n + 1 : Math.ceil(n * STRIDE);
		return to * 1.25 > surf.steps ? surf.steps : to;
	};
	let runs, twins, t, playing = false, single = false, speed = 1; // single: one step is being told, and no more after it
	let states; // each optimiser's first run after 0, 1, 2 … steps: where it is, its memory, and the gradient it took to get there
	let clock = 1, left = 0, asked = 0, frameAt = 0; // into the telling, the step it came from, the frame asked for, and when the last was drawn
	const runBtn = $('[data-act="run"]'), atField = $('[data-out="at"]'), ends = exeEnds(root);
	// whether a step is being told
	const telling = () => playing || single;
	const keep = () => states.push(runs.map(([r]) => ({ at: r.at, mem: { ...r.mem }, taken: r.taken, g: r.g })));
	function reset() {
		runs = OPTIMISERS.map(() => starts.map((s0, n) => fresh(s0, n, true)));
		// under AMP, the same runs in fp32, to draw beside them
		twins = amp && OPTIMISERS.map(() => starts.map((s0, n) => fresh(s0, n, true, null)));
		t = 0;
		states = [];
		keep();
	}
	function advance() {
		t++;
		const each = set => set.forEach((its, i) => its.forEach(r => step(r, i, ETAS[settings[i].eta], settings[i].k, t)));
		each(runs);
		if (twins) each(twins);
		keep();
	}
	// how far into a beat of a length from a start the clock is; how far the runs have glided on from the step before, and
	// how much of the step's own move is made
	const beat = (start, long) => ease(share((clock - start) / long));
	const glided = () => beat(0, BEAT.glide);
	const made = () => beat(BEAT.jump, BEAT.long);
	// where the runs are: a step, and how far its move has come. Gliding on they pass the steps between, and at the one
	// opened they wait to make its move
	function tellAt() {
		const way = glided(), on = left + (t - 1 - left) * way;
		return way === 1 ? [t, made()] : [Math.min(t, Math.floor(on) + 1), on - Math.floor(on)];
	}
	// whether a tuned optimiser waits on the sweep for its η
	const tuning = () => !sweep.best && settings.some(s => s.tuned);
	function tick(now) {
		if (!telling() || !root.isConnected) return;
		// waiting while an η is found, and not running on after a hidden tab
		const dt = Math.min(0.05, Math.max(0, now - frameAt) / 1000);
		frameAt = now;
		if (!tuning()) clock += dt * speed / TELL;
		if (REDUCED && !tuning()) {
			while (playing && t < surf.steps) advance();
			clock = 1;
		}
		if (clock >= 1 && !tuning()) {
			if (single || t >= surf.steps) play(false);
			else tell(nextStop(t));
		}
		drawRace();
		if (telling()) asked = requestAnimationFrame(tick);
	}
	// step `to` taken, and its telling begun
	function tell(to) {
		left = t;
		while (t < to) advance();
		clock = 0;
	}
	function play(on) {
		playing = on;
		single = false;
		exeRunning(runBtn, on);
		if (!on) return;
		preview = null;
		animate();
	}
	function animate() {
		cancelAnimationFrame(asked); // one pressed again before the last is told
		scrub = null;
		frameAt = performance.now();
		asked = requestAnimationFrame(tick);
	}
	// one step on, told
	function tellOne() {
		goTo(t); // paused, and any tuned η found
		if (t >= surf.steps) return;
		tell(t + 1);
		single = true;
		animate();
	}
	// to a step, paused: on from here, or from step 0 again to go back. A step
	// cannot wait on the sweep, so a tuned η is found now
	function goTo(to) {
		to = Math.max(0, Math.min(surf.steps, to));
		if (tuning()) sweepOut();
		play(false);
		if (to < t) reset();
		while (t < to) advance();
		clock = 1;
		drawRace();
	}
	// back to step 0, to wait there for Run, with no other settings' runs on show
	function rewind() {
		play(false);
		reset();
		clock = 1;
		preview = null;
		scrub = null;
		draw();
	}
	// a change to where the runs start or how they step: sweep again, and wait at step 0
	function restart() {
		starts = !init ? [start] : Array.from({ length: many ? SEEDS : 1 }, (_, n) => sample(init, n + 1));
		resweep();
		rewind();
	}

	// ---- what shows ----
	let view = 'local', closer = false; // a lane each or the whole surface, and whether the one chosen is looked at by itself
	const alone = () => (closer ? chosen : null); // the one looked at by itself
	let preview = null; // every run at the rate the pointer is over on the sweep, run to the end, in place of runs
	let scrub = null; // the step the pointer is over on the loss
	let hover = null; // the row under the pointer, whose torch.optim call the status bar shows
	let tip = null; // what the status bar says of the point under the pointer on the whole surface
	// the step the surface and the loss show, and how far its move has come: at another η the run's end, the scrubbed one, or
	// where the telling is
	const shownAt = () => (preview ? [surf.steps, 1] : scrub !== null ? [scrub, 1] : tellAt());
	// the step the readings are of, which while the runs glide on is the one they are on their way to
	const readAt = () => (preview ? surf.steps : scrub ?? t);
	const onShow = () => (preview ? preview.runs : runs);
	const twinsOnShow = () => (preview ? preview.twins : twins);

	let level; // a loss from 0 at L* to 1 at the box's highest, on a log scale
	function shading() {
		const [x0, x1, y0, y1] = surf.box;
		let top = 0;
		for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60; j++) top = Math.max(top, surf.L(x0 + (x1 - x0) * i / 60, y0 + (y1 - y0) * j / 60) - floor);
		const delta = top * 10 ** -surf.decades, h0 = Math.log10(delta), h1 = Math.log10(top + delta);
		level = v => Math.min(1, (Math.log10(Math.max(0, v - floor) + delta) - h0) / (h1 - h0));
	}

	// a point a share of the way from one to another; a share eased in and out, and one held from 0 to 1
	const between = (p, q, f) => p.map((v, j) => v + (q[j] - v) * f);
	const ease = u => u * u * (3 - 2 * u), share = u => Math.min(1, Math.max(0, u));
	// whether a point of θ is in the box drawn
	const inBox = ([x, y]) => x >= surf.box[0] && x <= surf.box[1] && y >= surf.box[2] && y <= surf.box[3];

	// ---- the charts' pens ----
	const INK = { grid: 'rgba(60, 50, 70, 0.11)', text: '#57524b', schedule: '#aaa59c', casing: 'rgba(40, 36, 30, 0.5)', box: '#fbfafb' };
	const FONT = '11px ' + getComputedStyle(root).fontFamily, SMALL = '9px ' + getComputedStyle(root).fontFamily;
	// a path through points on a chart
	function line(cx, on) {
		cx.beginPath();
		on.forEach((q, k) => (k ? cx.lineTo(...q) : cx.moveTo(...q)));
	}
	function dot(cx, x, y, r, colour, filled, ring = INK.casing) {
		cx.fillStyle = filled ? colour : '#ffffff';
		cx.strokeStyle = filled ? ring : colour;
		cx.lineWidth = filled ? 1 : 1.5;
		cx.beginPath();
		cx.arc(x, y, r, 0, 2 * Math.PI);
		cx.fill();
		cx.stroke();
	}
	// an × with arms r long, in the ink set
	function cross(cx, x, y, r) {
		cx.beginPath();
		cx.moveTo(x - r, y - r);
		cx.lineTo(x + r, y + r);
		cx.moveTo(x + r, y - r);
		cx.lineTo(x - r, y + r);
		cx.stroke();
	}
	// ---- the lines' ink, as the charts share it ----
	// A line is drawn fainter the longer it runs on its chart, down to FAINT, so
	// a run that thrashes reads as a tint and leaves the others clear; the
	// busiest go underneath; and the optimiser chosen, or the one whose row is
	// under the pointer, comes forward, on top, and the others are dimmed to DIM
	const FAINT = 0.3, FRONT = 0.6, DIM = 0.15;
	const front = () => hover ?? chosen;
	// a line's length on its chart, through its points
	function inked(on) {
		return on.reduce((n, q, k) => n + (k ? Math.hypot(q[0] - on[k - 1][0], q[1] - on[k - 1][1]) : 0), 0);
	}
	// how much of optimiser i shows: all of the one in front, and DIM of another
	const presence = i => (front() === i ? 1 : DIM);
	// the share of its ink a line of optimiser i keeps, k being its chart's reach over its length
	const rationed = (i, k) => Math.min(1, Math.max(front() === i ? FRONT : FAINT, k));
	// the order to draw them in: the busiest first, underneath, and the one in front last
	const layered = list => list.slice().sort((a, b) => b.ink - a.ink).sort((a, b) => (a.i === front()) - (b.i === front()));

	// ---- the loss, and the sweep: L − L* up a log axis ----
	const EDGE = [40, 10, 18, 22]; // margins: left, right, top and bottom
	const LOSS_REACH = 1.5; // a loss line this many widths of its chart long keeps all its ink
	const SKIP = 5; // a skipped step's tick
	// whole decades up the chart round lo to hi, labelled every few, TOL's dashed;
	// returns the y of a gap, held to the chart, a diverged run's at the top
	function decades(cx, W, H, lo, hi) {
		const [L, R, T, B] = EDGE;
		if (!isFinite(lo)) lo = hi = 1;
		const d1 = Math.ceil(Math.log10(Math.max(hi, 10 * FLOOR))), d0 = Math.min(d1 - 2, Math.floor(Math.log10(Math.max(lo, FLOOR))));
		const Y = v => Math.min(H - B, Math.max(T, T + (d1 - Math.log10(Math.max(v, FLOOR))) / (d1 - d0) * (H - T - B)));
		cx.font = FONT;
		cx.lineWidth = 1;
		cx.fillStyle = INK.text;
		cx.textAlign = 'right';
		const every = Math.ceil((d1 - d0) / 6);
		for (let d = d1; d >= d0; d--) {
			const tol = d === Math.log10(TOL);
			cx.strokeStyle = tol ? INK.text : INK.grid;
			cx.setLineDash(tol ? [2, 3] : []);
			cx.beginPath();
			cx.moveTo(L, Y(10 ** d));
			cx.lineTo(W - R, Y(10 ** d));
			cx.stroke();
			if ((d1 - d) % every === 0) cx.fillText(exePower(d), L - 6, Y(10 ** d) + 4);
		}
		cx.setLineDash([]);
		return Y;
	}
	function title(cx, text) {
		cx.fillStyle = INK.text;
		cx.textAlign = 'left';
		cx.fillText(text, EDGE[0], 12);
	}
	// the lowest and highest finite values among the lists
	function bounds(lists) {
		let lo = Infinity, hi = 0;
		lists.forEach(vs => vs.forEach(v => {
			if (!isFinite(v)) return;
			lo = Math.min(lo, v);
			hi = Math.max(hi, v);
		}));
		return [lo, hi];
	}
	// a dashed upright at x, from y0 down to y1
	function dashed(cx, x, y0, y1, dash, colour = INK.text) {
		cx.strokeStyle = colour;
		cx.lineWidth = 1;
		cx.setLineDash(dash);
		cx.beginPath();
		cx.moveTo(x, y0);
		cx.lineTo(x, y1);
		cx.stroke();
		cx.setLineDash([]);
	}

	// the step under a point across the loss
	const stepAt = px => Math.min(t, Math.max(0, Math.round((px - EDGE[0]) / (plot.clientWidth - EDGE[0] - EDGE[1]) * surf.steps)));
	// step by step over a set of runs, to step upto: the lowest, the median and
	// the highest L − L*, a diverged run's beyond any
	function bandOf(its, upto) {
		const len = Math.min(upto + 1, Math.max(...its.map(r => r.loss.length))), lo = [], mid = [], hi = [];
		for (let n = 0; n < len; n++) {
			const vs = its.map(r => r.loss[n] ?? Infinity).sort((a, b) => a - b);
			lo.push(vs[0]);
			mid.push(vs[vs.length >> 1]);
			hi.push(vs[vs.length - 1]);
		}
		return { lo, mid, hi };
	}
	function drawLoss() {
		const { cx, W, H } = fitCanvas(plot), [L, R, T, B] = EDGE;
		const shown = (set, f) => set.map((its, i) => (settings[i].shown ? f(its) : null));
		// to the step shown, once its move is half made, or, scrubbed, as far as the race has come
		const [step, moved] = shownAt(), upto = scrub === null ? step - (moved < 0.5) : t;
		// each optimiser's spread, and under AMP its median in fp32
		const spreads = shown(onShow(), its => bandOf(its, upto)), pale = twinsOnShow() ? shown(twinsOnShow(), its => bandOf(its, upto).mid) : [];
		// the decades the medians span; a band beyond them is cut at the chart's edge
		const mids = [...spreads.filter(Boolean).map(s => s.mid), ...pale.filter(Boolean)];
		const X = n => L + n / surf.steps * (W - L - R), Y = decades(cx, W, H, ...bounds(mids));
		[0, 0.5, 1].forEach((k, i) => {
			cx.textAlign = ['left', 'center', 'right'][i];
			cx.fillText(exeFmt(k * surf.steps), X(k * surf.steps), H - 6);
		});
		// the schedule's share of η, from the chart's foot at 0 to its top at 1
		const scheduled = schedule !== 'constant';
		if (scheduled) {
			cx.strokeStyle = INK.schedule;
			cx.lineWidth = 1;
			cx.setLineDash([4, 3]);
			cx.beginPath();
			for (let n = 1; n <= surf.steps; n++) {
				const y = H - B - SCHEDULES[schedule].at(n, surf.steps) * (H - T - B);
				n > 1 ? cx.lineTo(X(n), y) : cx.moveTo(X(n), y);
			}
			cx.stroke();
			cx.setLineDash([]);
		}
		// the steps a GradScaler skipped, ticked up from the foot and named after the last, haloed
		const skipped = [...new Set(onShow().flatMap((its, i) => (settings[i].shown ? its.flatMap(r => r.skips) : [])))].filter(n => n <= upto);
		if (skipped.length) {
			cx.strokeStyle = INK.text;
			cx.beginPath();
			skipped.forEach(n => {
				cx.moveTo(X(n) + 0.5, H - B);
				cx.lineTo(X(n) + 0.5, H - B - SKIP);
			});
			cx.stroke();
			const x = X(Math.max(...skipped)) + 4, y = H - B - 1;
			cx.font = SMALL;
			cx.textAlign = 'left';
			cx.strokeStyle = INK.box;
			cx.lineWidth = 3;
			cx.strokeText('skipped', x, y);
			cx.fillStyle = INK.text;
			cx.fillText('skipped', x, y);
			cx.font = FONT;
		}
		// fp32's medians, pale and wide, beneath
		const point = ([n, v]) => [X(n), Y(v)];
		cx.lineWidth = 3;
		pale.forEach((mid, i) => {
			if (!mid) return;
			cx.globalAlpha = 0.3 * presence(i);
			cx.strokeStyle = OPTIMISERS[i].colour;
			line(cx, mid.map((v, n) => point([n, v])));
			cx.stroke();
		});
		cx.globalAlpha = 1;
		// the band from lowest to highest, then the median, or the one run's
		// line, its ink rationed against LOSS_REACH widths of the chart
		const reach = LOSS_REACH * (W - L - R);
		layered(spreads.flatMap((s, i) => (s ? [{ i, s, ink: inked(s.mid.map((v, n) => point([n, v]))) }] : []))).forEach(({ i, s, ink }) => {
			const colour = OPTIMISERS[i].colour, a = presence(i) * rationed(i, reach / ink);
			if (!one()) {
				cx.fillStyle = colour;
				cx.globalAlpha = 0.15 * a;
				cx.beginPath();
				s.lo.forEach((v, n) => (n ? cx.lineTo(X(n), Y(v)) : cx.moveTo(X(n), Y(v))));
				for (let n = s.hi.length - 1; n >= 0; n--) cx.lineTo(X(n), Y(s.hi[n]));
				cx.closePath();
				cx.fill();
			}
			cx.globalAlpha = a;
			cx.strokeStyle = colour;
			cx.lineWidth = 1.3;
			line(cx, s.mid.map((v, n) => point([n, v])));
			cx.stroke();
			// a diverged run an × at the top, at the step it went
			cx.globalAlpha = presence(i);
			onShow()[i].forEach(r => r.out && r.out <= upto && cross(cx, X(r.out), T, 3));
			// and a dot where the line has come to, small, while the run goes on
			const n = s.mid.length - 1, first = i === front();
			cx.globalAlpha = first ? 1 : 0.55;
			if (scrub === null && n === upto && isFinite(s.mid[n])) dot(cx, X(n), Y(s.mid[n]), first ? 3.5 : 2.5, colour, true, INK.box);
			cx.globalAlpha = 1;
		});
		if (scrub !== null) dashed(cx, X(scrub), T, H - B, [3, 2]);
		title(cx, 'L − L* by step' + (one() ? '' : ', the median and band of ' + SEEDS + ' seeds') + (pale.length ? ' · pale: fp32' : '')
			+ (scheduled ? ' · dashed: η’s share' : ''));
	}

	// ---- the step opened: what an optimiser made of its gradient ----
	// what it goes by, and what that is divided by, turned round to point downhill, and whether the scene draws that size as a box
	const TOLD = [
		{ by: '−g' },
		{ by: '−b' },
		{ by: '−g', over: '√v', box: true },
		{ by: '−m̂', over: '√v̂', box: true },
		{ by: '−n', over: 'n / orth(n)' },
	];
	// a number short enough for a table
	function brief(v) {
		const a = Math.abs(v), sign = v < 0 ? '−' : '';
		if (!a || !isFinite(a)) return a ? sign + '∞' : '0';
		if (a >= 0.001 && a < 1000) return sign + +a.toPrecision(3);
		const [m, e] = a.toExponential(1).split('e');
		return sign + +m + '×' + exePower(+e);
	}

	// Step n of optimiser i's first run, from where step n − 1 left it: the
	// gradient g, the parts it makes of it, and the move, with the weight decay's
	// share of it. A step not taken yet is taken without the noise. Kept with the
	// state it leaves once the step is taken
	function opened(i, n) {
		const was = states[n - 1][i], taken = states[n] && states[n][i];
		if (taken && taken.opened) return taken.opened;
		const o = OPTIMISERS[i], k = settings[i].k, mem = { ...was.mem }, skipped = !!taken && !taken.g;
		const g = (taken && taken.g) || clipped(seen(surf.grad(...was.at)));
		const lr = ETAS[settings[i].eta] * SCHEDULES[schedule].at(n, surf.steps), d = o.step(g, mem, was.taken + 1, k, surf.shape, was.at);
		const move = d.map(v => (skipped ? 0 : -lr * v)), decay = was.at.map(v => (skipped ? 0 : -lr * (k.weight_decay || 0) * v));
		const step = { n, g, lr, at: was.at, move, decay, skipped, ...o.parts(g, mem, was.taken + 1, k, surf.shape) };
		if (taken) taken.opened = step;
		return step;
	}
	// the step opened for optimiser i: the one read, or the first, none taken; a run that has diverged stays at its last
	const openedAt = i => Math.max(1, Math.min(scrub ?? t, runs[i][0].out || Infinity));
	// Its telling: that step, the one it comes from, and how far its beats have come: way, on from the one before; stretch,
	// the ground's; arrow, its growing; moved, the move; and land, the landing. A step not taken yet waits to be made
	const near = OPTIMISERS.map(() => 0); // how far each is on its way to being looked at by itself, which gives it longer
	function opening(i) {
		const n = openedAt(i), done = { n, from: n, way: 1, stretch: 1, arrow: 1, moved: +(n <= t), land: 1 };
		if (scrub !== null || n <= left || n > t) return done;
		const jump = BEAT.jump + (1 - near[i]) * i * BEAT.turn, long = lerp(BEAT.short, BEAT.long, near[i]), on = clock >= BEAT.glide;
		return { n, from: Math.max(1, left), way: glided(),
			stretch: on ? beat(BEAT.glide, BEAT.stretch) : 1 - beat(0, BEAT.relax),
			arrow: on ? beat(jump - BEAT.arrow, BEAT.arrow) : 1 - beat(0, BEAT.fade),
			moved: beat(jump, long), land: share((clock - jump - long) / BEAT.land) };
	}
	// what optimiser i goes by at a step n, between two steps where n is
	function memoryAt(i, n) {
		const lo = Math.max(1, Math.floor(n)), f = share(n - lo), a = opened(i, lo), b = f ? opened(i, lo + 1) : a;
		return { g: between(a.g, b.g, f), by: between(a.by, b.by, f), box: TOLD[i].box && between(a.over, b.over, f) };
	}
	// How a step's ground lies on a square two wide, θ at its middle: how far each
	// weight is pulled out, the root of what divides it, the two about 1, and how
	// much a unit of θ is as it is and stretched, so that the step and the lowest
	// point are in both
	function lieOf(i, n) {
		const { at, move, decay, over } = opened(i, n);
		const mean = over ? Math.sqrt(over[0] * over[1]) : 1;
		const pull = over ? over.map(v => Math.min(60, Math.max(1 / 60, Math.sqrt(v / mean)))) : [1, 1];
		const reach = at.map((v, j) => Math.max(1.15 * Math.abs(v - bottom[j]), 1.6 * Math.abs(move[j]), 1.6 * Math.abs(move[j] - decay[j])));
		const fit = by => 1 / Math.max(1e-9, ...reach.map((r, j) => r * by[j]));
		return { at, pull, flat: fit([1, 1]), bent: fit(pull) };
	}
	// the way a step goes from plain downhill, in words
	function offDownhill({ g, move, skipped }) {
		if (skipped) return 'skipped, g overflowed';
		const cos = -(move[0] * g[0] + move[1] * g[1]) / (Math.hypot(...move) * Math.hypot(...g) || 1);
		const off = Math.round(Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI);
		return off ? off + '° off downhill' : 'straight downhill';
	}

	// ---- the scene's words: its heading, what it asks for, and what its lines are ----
	// An optimiser's lines are in its colour, the size paler, and every gradient in one
	const DEEP = 34; // how many of the last steps a memory shows
	const AIR = getComputedStyle(root).getPropertyValue('--air').trim(), GRAD = '#262626'; // round the ground, and a gradient's
	const rgb = hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
	const PALE = OPTIMISERS.map(o => 'rgb(' + between(rgb(o.colour), rgb(AIR), 0.3).map(Math.round).join(', ') + ')');
	// written only where it changes, as this is asked every frame of a race
	const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
	const heading = $('.opt-head b'), aside = $('.opt-head span'), legend = $('.opt-key');
	legend.querySelector('i').style.background = GRAD;
	const LINES = {
		by: { all: '−b, −m̂, −n, its memory of g', of: ({ by }) => by !== '−g' && by + ', its memory of g', inks: OPTIMISERS.map(o => o.colour) },
		over: { all: '±√v, how large g has been', of: ({ over, box }) => box && '±' + over + ', how large g has been', inks: PALE },
	};
	const striped = inks => 'linear-gradient(90deg, ' + inks.map((ink, i) => ink + ' ' + i * 20 + '% ' + (i + 1) * 20 + '%').join(', ') + ')';
	function writeHeads() {
		const i = alone(), whole = view === 'global', n = openedAt(chosen), its = OPTIMISERS[chosen].name;
		setText(heading, whole ? 'Step ' + exeFmt(readAt()) + ', the whole surface' : 'Step ' + exeFmt(i === null ? Math.max(1, scrub ?? t) : n)
			+ (i === null ? ', the ground as each sees it' + (n > 1 ? ', its last ' + Math.min(DEEP, n) + ' steps behind' : '') : ' of ' + its));
		const path = onShow()[chosen][0].path, read = whole && surf.reading && one() && surf.reading(path[Math.min(readAt(), path.length - 1)]);
		setText(aside, whole ? (read ? read + ' for ' + its + ' · ' : '') + 'press the surface to start there'
			: i === null ? 'press one to look closer' : offDownhill(opened(i, n)));
		pane.dataset.wt = view;
		pane.classList.toggle('closer', i !== null);
		// the lines of the one looked at by itself are its own; of all five, a stripe of theirs
		legend.hidden = whole;
		Object.entries(LINES).forEach(([key, { all, of, inks }]) => {
			const row = legend.querySelector('[data-line="' + key + '"]'), says = i === null ? all : of(TOLD[i]);
			row.hidden = !says;
			setText(row.lastChild, says || '');
			row.firstChild.style.background = i === null ? striped(inks) : inks[i];
		});
	}
	let drawScene = () => {}; // the scene as things stand, once it has loaded

	// ---- the page of maths: its numbers are the step opened's ----
	const page = $('.opt-page'), folds = $$('.opt-page details');
	folds.forEach((fold, i) => { fold.querySelector('.exe-sw').style.background = OPTIMISERS[i].colour; });
	function writePage() {
		const n = openedAt(chosen), step = opened(chosen, n), k = settings[chosen].k;
		const kept = [k.momentum, k.alpha, k.beta1, k.beta2].filter(v => v !== undefined);
		const pair = v => '(' + v.map(brief).join(', ') + ')', numbers = {
			t: exeFmt(n), at: pair(step.at), g: pair(step.g), eta: String(+step.lr.toPrecision(3)),
			decay: String(k.weight_decay ?? '–'), kept: kept.join(', ') || '–',
		};
		page.querySelectorAll('[data-n]').forEach(el => setText(el, numbers[el.dataset.n]));
		page.querySelectorAll('[data-when]').forEach(el => { el.hidden = (el.dataset.when === 'row') !== (surf.shape === SHAPES.row); });
		folds.forEach((fold, i) => {
			if (!fold.open) return;
			const own = opened(i, openedAt(i));
			setText(fold.querySelector('.opt-eg'), 'Step ' + exeFmt(own.n) + ', η = ' + +own.lr.toPrecision(3) + '.');
			fold.querySelectorAll('[data-part]').forEach(row => own[row.dataset.part].forEach((v, j) => setText(row.cells[j + 1], brief(v))));
		});
	}
	// an optimiser picked: its steps are the ones opened on the page
	function choose(i) {
		if (i === chosen) return;
		chosen = i;
		draw();
	}
	// one looked at by itself in Local, or, null, all five again
	function look(i) {
		closer = i !== null && view === 'local';
		if (i !== null) chosen = i;
		draw();
	}

	// ---- the sweep, drawn ----
	// the rate under a point across the sweep
	const rateAt = px => Math.min(ETAS.length - 1, Math.max(0, Math.round((px - EDGE[0]) / (rates.clientWidth - EDGE[0] - EDGE[1]) * (ETAS.length - 1))));
	function drawRates() {
		const { cx, W, H } = fitCanvas(rates), [L, R, T, B] = EDGE;
		const lg = Math.log10, e0 = lg(ETAS[0]), e1 = lg(ETAS[ETAS.length - 1]);
		const X = rate => L + (lg(rate) - e0) / (e1 - e0) * (W - L - R);
		const Y = decades(cx, W, H, ...bounds(sweep.gap.filter((gs, i) => settings[i].shown)));
		for (let d = e0; d <= e1; d++) {
			cx.textAlign = d === e0 ? 'left' : d === e1 ? 'right' : 'center';
			cx.fillText(decade(10 ** d), X(10 ** d), H - 6);
		}
		// where SGD diverges at the lowest point, η = 2/λ, dashed in its colour,
		// named on its left at the chart's right edge
		if (brink >= ETAS[0] && brink <= ETAS[ETAS.length - 1]) {
			const x = X(brink), edge = x > W - R - 20;
			dashed(cx, x, T, H - B, [1, 2], OPTIMISERS[0].colour);
			cx.font = SMALL;
			cx.fillStyle = INK.text;
			cx.textAlign = edge ? 'right' : 'left';
			cx.fillText('2/λ', x + (edge ? -3 : 3), H - B - 3);
			cx.font = FONT;
		}
		// each optimiser's curve over the rates run so far, a diverged end an × at the top
		layered(sweep.gap.map((gs, i) => ({ i, gs, ink: 0 }))).forEach(({ i, gs }) => {
			if (!settings[i].shown) return;
			cx.globalAlpha = presence(i);
			cx.strokeStyle = OPTIMISERS[i].colour;
			cx.lineWidth = 1.3;
			line(cx, gs.map((v, e) => [X(ETAS[e]), Y(v)]));
			cx.stroke();
			gs.forEach((v, e) => isFinite(v) || cross(cx, X(ETAS[e]), T, 3));
			cx.globalAlpha = 1;
		});
		// a dot at each one's η, filled at its best, a tuned one's once it is known
		settings.forEach((s, i) => {
			if (s.shown && s.eta < sweep.done[i] && (!s.tuned || sweep.best)) {
				cx.globalAlpha = presence(i);
				dot(cx, X(ETAS[s.eta]), Y(sweep.gap[i][s.eta]), 3.5, OPTIMISERS[i].colour, !!sweep.best && sweep.best[i] === s.eta);
				cx.globalAlpha = 1;
			}
		});
		// dotted, the rate the pointer is over
		if (preview) dashed(cx, X(ETAS[preview.e]), T, H - B, [2, 3]);
		title(cx, 'L − L* at step ' + exeFmt(surf.steps) + ' by η · dot: its η, filled at best');
	}

	// ---- the table: a row an optimiser ----
	// Its name, which shows or hides its runs; its readings; and its η and knobs
	// on sliders, ticked at each value, PyTorch's default long
	const ticks = (n, torch) => Array.from({ length: n }, (_, k) => (k === torch ? '<i class="torch"></i>' : '<i></i>')).join('');
	const slider = (sym, data, n, torch) => '<dd class="opt-knob" ' + data + '>' + sym + '<span class="opt-track"><input type="range" min="0" max="' + (n - 1) + '">'
		+ '<span class="opt-ticks">' + ticks(n, torch) + '</span></span><output></output></dd>';
	const HEADS = '<div class="opt-cols"><span></span><span data-out="gap"></span><span data-out="when"></span><span><i>η</i></span></div>';
	const rowHtml = o => '<div class="opt-row"><dt><button type="button" class="opt-name">'
		+ '<i class="exe-sw" style="background:' + o.colour + '"></i>' + o.name + '</button></dt>'
		+ '<dd data-out="gap"></dd><dd data-out="when"></dd>'
		+ slider('', 'data-eta', ETAS.length, ETAS.indexOf(o.lr))
		+ o.knobs.map(n => slider('<span>' + n.sym + '</span>', 'data-knob="' + n.key + '"', n.values.length, n.values.indexOf(n.def))).join('') + '</div>';
	const table = $('.opt-table');
	table.innerHTML = HEADS + OPTIMISERS.map(rowHtml).join('');
	const sliderOf = row => ({ row, input: row.querySelector('input'), out: row.querySelector('output'), key: row.dataset.knob });
	const rows = $$('.opt-row').map(el => {
		const q = sel => el.querySelector(sel);
		return { el, name: q('.opt-name'), gap: q('[data-out="gap"]'), when: q('[data-out="when"]'),
			eta: sliderOf(q('[data-eta]')), knobs: [...el.querySelectorAll('[data-knob]')].map(sliderOf) };
	});

	// What each optimiser's runs read at the step shown: L − L*, the median's over
	// many seeds, ∞ once diverged; and how many are under TOL, and since when the first
	function results() {
		const n = readAt(), at = r => (r.out && n >= r.out ? Infinity : r.loss[Math.min(n, r.loss.length - 1)]);
		return onShow().map(its => ({ gap: median(its.map(at)), there: its.filter(r => r.arrive >= 0 && r.arrive <= n).length, since: its[0].arrive }));
	}
	const gapText = r => (isFinite(r.gap) ? sci(r.gap) : 'diverged');
	const whenText = r => (!one() ? r.there + ' of ' + SEEDS : r.there ? exeFmt(r.since) : '—');
	// an optimiser's η as shown, waiting while the sweep tunes it
	const etaText = i => (settings[i].tuned && !sweep.best ? '…' : String(ETAS[settings[i].eta]));
	// the arguments torch.optim takes, and the call that makes it, with the schedule, the clipping and AMP
	const args = i => OPTIMISERS[i].args.replace(/\{(\w+)\}/g, (_, key) => (key === 'lr' ? ETAS[settings[i].eta] : settings[i].k[key]));
	const torchCall = i => 'torch.optim.' + OPTIMISERS[i].cls + '(params, ' + args(i) + ')' + SCHEDULES[schedule].call(surf.steps)
		+ (scale > 1 ? ' · loss × ' + exeFmt(scale) : '')
		+ (clip ? ' · clip_grad_norm_(params, max_norm=' + CLIP.toFixed(1) + ')' : '')
		+ (amp ? ' · autocast("cuda", dtype=' + PRECISIONS[amp].dtype + ')' + (PRECISIONS[amp].scaler ? ' · GradScaler()' : '') : '');
	function writeTable() {
		const res = results();
		setText($('.opt-cols [data-out="gap"]'), one() ? 'L − L*' : 'median');
		setText($('.opt-cols [data-out="when"]'), one() ? '< 10⁻³ at' : '< 10⁻³');
		rows.forEach((row, i) => {
			const s = settings[i];
			row.el.classList.toggle('off', !s.shown);
			row.el.classList.toggle('chosen', i === chosen);
			setText(row.gap, gapText(res[i]));
			setText(row.when, whenText(res[i]));
			row.eta.input.value = s.eta;
			setText(row.eta.out, etaText(i));
			row.knobs.forEach(n => {
				n.input.value = knobOf(i, n.key).values.indexOf(s.k[n.key]);
				setText(n.out, String(s.k[n.key]));
			});
		});
	}

	// ---- the status bar, the readings and the buttons pressed, as things stand ----
	const rateIn = $('[data-in="rate"]'), noiseIn = $('[data-in="noise"]'), torchBtn = $('[data-act="torch"]'), tuneBtn = $('[data-act="tune"]');
	const seedsBtn = $('[data-act="seeds"]'), scaleIn = $('[data-in="scale"]'), clipBtn = $('[data-act="clip"]'), initIn = $('[data-in="init"]');
	const press = (group, key, value) => group.forEach(b => exePress(b, b.dataset[key] === value));
	const buttons = { surface: $$('[data-surface]'), view: $$('[data-view]'), amp: $$('[data-amp]'), schedule: $$('[data-schedule]') };
	function readout() {
		writeTable();
		press(buttons.surface, 'surface', surf.key);
		press(buttons.view, 'view', view);
		initIn.value = init ?? 'fixed';
		press(buttons.amp, 'amp', amp);
		press(buttons.schedule, 'schedule', schedule);
		exePress(seedsBtn, many && !!init);
		seedsBtn.disabled = !init;
		exePress(clipBtn, clip);
		exePress(torchBtn, OPTIMISERS.every((o, i) => asTorch(i)));
		exePress(tuneBtn, settings.every(s => s.tuned));
		// the slider for all at its rate, when all share one
		const same = settings.every(s => s.eta === settings[0].eta);
		if (same) rateIn.value = settings[0].eta;
		$('[data-out="rate"]').textContent = same ? ETAS[settings[0].eta] : '—';
		say(tip ?? (hover !== null ? torchCall(hover) : preview ? 'All at η = ' + ETAS[preview.e] + ', run to the end · click to keep it'
			: scrub !== null ? 'At step ' + exeFmt(scrub) : playing && tuning() ? 'Tuning η…'
			: exeState(playing, t >= surf.steps) + ' · step ' + exeFmt(t) + ' of ' + exeFmt(surf.steps)));
		ends(t <= 0, t >= surf.steps);
		// the step the race is at, and the field filled as far
		atField.textContent = 'step ' + exeFmt(t) + ' of ' + exeFmt(surf.steps);
		atField.style.setProperty('--at', Math.round(t / surf.steps * atField.clientWidth) + 'px');
	}
	function draw() {
		drawRace();
		drawRates();
	}
	// what a step of the race changes: all but the sweep
	function drawRace() {
		drawScene();
		writeHeads();
		drawLoss();
		writePage();
		readout();
	}

	// ---- the toolbar ----
	// a surface, at its own start or its init's seeds; the same surface again
	// goes back to its own start from one pressed on the whole surface
	function pick(key) {
		surf = SURFACES[key];
		bottom = lowest(surf);
		floor = surf.L(...bottom);
		brink = brinkOf();
		start = surf.start;
		shading();
		noise();
		// the whole surface's What's This? card tells of the one on show
		$$('[data-note][data-for]').forEach(p => { p.hidden = p.dataset.for !== key; });
		restart();
	}
	// What the transport and the keys do, as a player's: a button's data-act, a
	// key's name in KEYS; n, ten with Shift
	const ACTS = {
		run: () => {
			if (t >= surf.steps) rewind();
			play(!playing);
			if (!playing) drawRace(); // paused, the step it was on is told to its end
		},
		start: rewind,
		back: n => goTo(t - n),
		next: n => (n > 1 ? goTo(t + n) : tellOne()),
		end: () => goTo(surf.steps),
	};
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	for (const b of $$('.exe-run, .exe-buttons [data-act]')) b.addEventListener('click', () => ACTS[b.dataset.act](1));
	// the field a seek bar, as the players' are: pressed or dragged, the race goes
	// to the step under the pointer; and the speed it plays at
	exeSeekBar(atField, share => goTo(Math.round(share * surf.steps)));
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; });
	// the keys wherever the focus is in the window but on a control, whose
	// keys are its own; presses keep them with the window but for a slider's
	root.addEventListener('keydown', e => {
		if (e.key === 'Escape' && closer) look(null);
		if (e.target.closest('button, select, input') || !KEYS[e.key]) return;
		e.preventDefault();
		ACTS[KEYS[e.key]](e.shiftKey ? 10 : 1);
	});
	root.addEventListener('pointerdown', e => {
		if (!e.target.closest('input, select')) setTimeout(() => root.focus({ preventScroll: true }));
	});
	buttons.surface.forEach(b => b.addEventListener('click', () => pick(b.dataset.surface)));
	// Local again, from one looked at by itself, is all five
	buttons.view.forEach(b => b.addEventListener('click', () => {
		view = b.dataset.view;
		tip = null;
		look(null);
	}));
	// the way back goes as it is taken, so the keys go to the window
	$('.opt-back').addEventListener('click', () => {
		look(null);
		root.focus({ preventScroll: true });
	});
	// an init picked draws the start; fixed goes back to the surface's own
	initIn.addEventListener('change', () => {
		init = initIn.value === 'fixed' ? null : initIn.value;
		start = surf.start;
		restart();
	});
	seedsBtn.addEventListener('click', () => {
		many = !many;
		restart();
	});

	// ---- the toolbar's second row: all at one η, PyTorch's or tuned, the schedule, the noise, the loss's scale, clipping and AMP ----
	function allAt(e) {
		settings.forEach(s => {
			s.eta = e;
			s.tuned = false;
		});
		rewind();
	}
	rateIn.addEventListener('input', () => allAt(+rateIn.value));
	// every optimiser back as torch.optim makes it, its lr and knobs
	torchBtn.addEventListener('click', () => {
		settings.forEach((s, i) => Object.assign(s, torchOf(OPTIMISERS[i]), { tuned: false }));
		resweep();
		rewind();
	});
	// tuned: each at its best, now or once the sweep is done; let go, each back at PyTorch's lr
	tuneBtn.addEventListener('click', () => {
		const on = !settings.every(s => s.tuned);
		settings.forEach((s, i) => {
			s.tuned = on;
			s.eta = on && sweep.best ? sweep.best[i] : ETAS.indexOf(OPTIMISERS[i].lr);
		});
		rewind();
	});
	// cosine or warmup pressed; pressed again, back to a constant η
	buttons.schedule.forEach(b => b.addEventListener('click', () => {
		schedule = b.dataset.schedule === schedule ? 'constant' : b.dataset.schedule;
		restart();
	}));
	function noise() {
		sigma = noiseIn.value / noiseIn.max * surf.noise;
		$('[data-out="noise"]').textContent = +sigma.toPrecision(2);
	}
	noiseIn.addEventListener('input', () => {
		noise();
		restart();
	});
	// the loss scaled up: every gradient as much longer, and SGD's edge as much nearer
	scaleIn.addEventListener('input', () => {
		scale = SCALES[scaleIn.value];
		$('[data-out="scale"]').textContent = exeFmt(scale);
		brink = brinkOf();
		restart();
	});
	clipBtn.addEventListener('click', () => {
		clip = !clip;
		restart();
	});
	// bf16 or fp16 pressed; pressed again, back to fp32
	buttons.amp.forEach(b => b.addEventListener('click', () => {
		amp = b.dataset.amp === amp ? null : b.dataset.amp;
		restart();
	}));

	// ---- the table's controls ----
	rows.forEach((row, i) => {
		const s = settings[i];
		row.eta.input.addEventListener('input', () => {
			s.eta = +row.eta.input.value;
			s.tuned = false;
			rewind();
		});
		// a knob: its sweep runs again
		row.knobs.forEach(n => n.input.addEventListener('input', () => {
			s.k[n.key] = knobOf(i, n.key).values[n.input.value];
			resweep(i);
			rewind();
		}));
		row.name.addEventListener('click', () => {
			s.shown = !s.shown;
			draw();
		});
		// a press on a row looks at its lane by itself, and again goes back to all five; one on its name or a slider, or
		// a key in it, only chooses it; the pointer on it brings its runs forward and shows its torch.optim call
		['pointerdown', 'focusin'].forEach(type => row.el.addEventListener(type, e => e.target.closest('button, input') && choose(i)));
		row.el.addEventListener('click', e => e.target.closest('button, input') || look(alone() === i ? null : i));
		row.el.addEventListener('pointerenter', () => {
			hover = i;
			draw();
		});
		row.el.addEventListener('pointerleave', () => {
			hover = null;
			draw();
		});
	});

	// ---- the page's controls ----
	folds.forEach(fold => fold.addEventListener('toggle', writePage));
	// over the loss, the race as it was at that step
	plot.addEventListener('pointermove', e => {
		if (telling()) return;
		scrub = stepAt(e.offsetX);
		drawRace();
	});
	plot.addEventListener('pointerleave', () => {
		scrub = null;
		if (!telling()) drawRace();
	});
	// over the sweep, every run at that rate, run to the end; a click keeps the rate for all
	rates.addEventListener('pointermove', ev => {
		const e = rateAt(ev.offsetX);
		if (telling() || (preview && preview.e === e)) return;
		preview = { e, runs: OPTIMISERS.map((o, i) => race(i, ETAS[e], settings[i].k, true)),
			twins: amp && OPTIMISERS.map((o, i) => race(i, ETAS[e], settings[i].k, true, null)) };
		draw();
	});
	rates.addEventListener('pointerleave', () => {
		preview = null;
		if (!telling()) draw();
	});
	rates.addEventListener('click', e => {
		if (telling()) return;
		preview = null;
		allAt(rateAt(e.offsetX));
	});

	// the slider for all at one η steps through ETAS, at first at most optimisers' lr
	rateIn.max = ETAS.length - 1;
	rateIn.value = ETAS.indexOf(OPTIMISERS[0].lr);
	// and the loss's through SCALES
	scaleIn.max = SCALES.length - 1;
	exeResized(root, draw, $('.exe-body'));
	pick('ravine');
	// it opens part of the way, so that there is a step to read before Run
	goTo(24);

	// ---- the scene: three.js, its stage and its light ----
	// Without three.js or WebGL 2 the pane says so, and the rest of the window stands
	let THREE, RoomEnvironment, renderer;
	try {
		[THREE, { RoomEnvironment }] = await loading;
		if (!root.isConnected) return;
		renderer = new THREE.WebGLRenderer({ canvas: $('.opt-gl'), antialias: true, powerPreference: 'high-performance' });
	} catch (e) {
		$('.opt-none').hidden = false;
		return;
	}
	const V3 = (x, y, z) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0);
	// tea terraces: the ground from its lowest up, its steps' edges and its cut sides; the frames and pins in it
	const GROUND = { low: '#faf7e6', mid: '#ced6a2', high: '#879659', edge: '#5d6a3a', side: '#c2a27c' }, FRAME = '#8b8680', PIN = '#77716a';
	const air = new THREE.Color(AIR), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
	renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
	renderer.setClearColor(air);
	renderer.toneMapping = THREE.LinearToneMapping;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	const room = new THREE.PMREMGenerator(renderer);
	scene.environment = room.fromScene(new RoomEnvironment(renderer), 0.04).texture;
	room.dispose();
	scene.fog = new THREE.Fog(air, 7, 15);
	const sun = new THREE.DirectionalLight('#fffaf2', 1.3), rim = new THREE.DirectionalLight('#ffffff', 0.25);
	sun.castShadow = true;
	sun.shadow.mapSize.set(2048, 2048);
	sun.shadow.bias = -0.0006;
	sun.shadow.normalBias = 0.02;
	Object.assign(sun.shadow.camera, { left: -4.2, right: 4.2, top: 3.2, bottom: -3.2, near: 0.1, far: 14 });
	scene.add(sun, sun.target, rim, rim.target);
	// the floor is the air's colour, with only the shadows on it, and hides what waits under it
	const plane = new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2);
	const cover = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: air, toneMapped: false, fog: false }));
	const shade = new THREE.Mesh(plane, new THREE.ShadowMaterial({ color: '#2a2620', opacity: 0.2 }));
	cover.position.y = -0.17;
	shade.position.y = -0.168;
	shade.receiveShadow = true;
	scene.add(cover, shade);

	// ---- a slab of ground: its top a grid of heights, cut in terraces, and its sides ----
	// a height in steps, flat over most of each and up to the next in the rest
	const tread = v => Math.floor(v) + ease(share((v - Math.floor(v) - 0.62) / 0.38));
	// coloured by how high it is, with a line at each step's edge
	const topMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05, envMapIntensity: 0.5 });
	topMat.onBeforeCompile = shader => {
		['low', 'mid', 'high', 'edge'].forEach(key => { shader.uniforms[key] = { value: new THREE.Color(GROUND[key]) }; });
		shader.vertexShader = 'attribute vec2 rise; varying vec2 vRise;\n'
			+ shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRise = rise;');
		shader.fragmentShader = 'varying vec2 vRise; uniform vec3 low, mid, high, edge;\n'
			+ shader.fragmentShader.replace('#include <color_fragment>', `
				vec3 ground = mix(mix(low, mid, smoothstep(0.0, 0.4, vRise.y)), high, smoothstep(0.4, 1.0, vRise.y));
				float off = abs(fract(vRise.x - 0.5) - 0.5) / max(fwidth(vRise.x), 1e-5);
				diffuseColor.rgb = mix(ground, edge, 0.7 * (1.0 - smoothstep(0.2, 1.2, off)));`);
	};
	const sideMat = new THREE.MeshStandardMaterial({ color: GROUND.side, roughness: 0.9, envMapIntensity: 0.5, side: THREE.DoubleSide, flatShading: true });
	const FOOT = -0.14; // how far down the sides go
	function attribute(geometry, name, count, size) {
		const made = new THREE.BufferAttribute(new Float32Array(count * size), size);
		geometry.setAttribute(name, made);
		return made;
	}
	class Slab {
		constructor(n, w, d) {
			const m = n + 1, top = new THREE.BufferGeometry(), sides = new THREE.BufferGeometry(), quads = [], walls = [], each = [...Array(n).keys()];
			each.forEach(j => each.forEach(i => {
				const a = j * m + i;
				quads.push(a, a + m, a + 1, a + 1, a + m, a + m + 1);
			}));
			// the corners round the edge, once about
			this.edge = [...each, ...each.map(j => j * m + n), ...each.map(i => n * m + n - i), ...each.map(j => (n - j) * m)];
			this.edge.forEach((_, k, { length }) => {
				const q = (k + 1) % length;
				walls.push(2 * k, 2 * q, 2 * k + 1, 2 * k + 1, 2 * q, 2 * q + 1);
			});
			top.setIndex(quads);
			sides.setIndex(walls);
			Object.assign(this, { n, at: attribute(top, 'position', m * m, 3), normal: attribute(top, 'normal', m * m, 3), rise: attribute(top, 'rise', m * m, 2),
				sides: attribute(sides, 'position', this.edge.length * 2, 3), top: new THREE.Mesh(top, topMat), group: new THREE.Group() });
			for (let k = 0; k < m * m; k++) this.at.setXYZ(k, (k % m / n - 0.5) * w, 0, (Math.floor(k / m) / n - 0.5) * d);
			this.group.add(this.top, new THREE.Mesh(sides, sideMat));
			this.group.children.forEach(mesh => {
				mesh.castShadow = mesh.receiveShadow = true;
				mesh.frustumCulled = false; // its bounds are the first ground's
			});
		}
		// of(u, v, k), u across and v back from −1 to 1 at its corner k: how high it is, that in steps, and as a share of the highest
		fill(of) {
			const { n } = this, m = n + 1, P = this.at.array, N = this.normal.array, R = this.rise.array, W = this.sides.array;
			for (let j = 0, k = 0; j < m; j++) for (let i = 0; i < m; i++, k++) {
				[P[3 * k + 1], R[2 * k], R[2 * k + 1]] = of(2 * i / n - 1, 1 - 2 * j / n, k);
			}
			for (let j = 0, k = 0; j < m; j++) for (let i = 0; i < m; i++, k++) {
				const l = 3 * (i ? k - 1 : k), r = 3 * (i < n ? k + 1 : k), b = 3 * (j ? k - m : k), a = 3 * (j < n ? k + m : k);
				const dx = (P[r + 1] - P[l + 1]) / (P[r] - P[l]), dz = (P[a + 1] - P[b + 1]) / (P[a + 2] - P[b + 2]), long = Math.sqrt(dx * dx + dz * dz + 1);
				N[3 * k] = -dx / long;
				N[3 * k + 1] = 1 / long;
				N[3 * k + 2] = -dz / long;
			}
			this.edge.forEach((k, q) => {
				const [x, y, z] = P.subarray(3 * k, 3 * k + 3);
				W.set([x, y, z, x, FOOT, z], 6 * q);
			});
			[this.at, this.normal, this.rise, this.sides].forEach(a => { a.needsUpdate = true; });
		}
	}

	// ---- threads, arrows, balls and pins ----
	const rod = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), point = new THREE.ConeGeometry(1, 1, 18), globe = new THREE.SphereGeometry(1, 32, 20);
	const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = V3(1, 1, 1), C = new THREE.Color();
	const plain = more => new THREE.MeshBasicMaterial({ toneMapped: false, ...more });
	// a line of up to so many pieces, r thick, in a soft edge; light, from 0 to 1, how far each piece is out of the air
	class Thread {
		constructor(most, r, colour, soft = 3.4) {
			Object.assign(this, { most, r, soft, colour: new THREE.Color(colour), group: new THREE.Group() });
			this.core = new THREE.InstancedMesh(rod, plain({ transparent: true }), most);
			this.halo = new THREE.InstancedMesh(rod, plain({ transparent: true, opacity: 0.1, depthWrite: false }), most);
			this.core.setColorAt(0, C);
			this.halo.instanceColor = this.core.instanceColor;
			this.group.add(this.core, this.halo);
			this.group.children.forEach(mesh => { mesh.frustumCulled = false; });
			this.end(0);
		}
		// its kth piece, from a to b
		put(k, a, b, light = 1) {
			if (k >= this.most) return;
			const long = a.distanceTo(b), mid = a.clone().lerp(b, 0.5), wide = this.r * this.soft;
			Q.setFromUnitVectors(UP, b.clone().sub(a).divideScalar(long || 1));
			this.core.setMatrixAt(k, M.compose(mid, Q, S.set(this.r, long + this.r * 0.7, this.r)));
			this.halo.setMatrixAt(k, M.compose(mid, Q, S.set(wide, long, wide)));
			this.core.setColorAt(k, C.copy(this.colour).lerp(air, 0.62 * (1 - Math.min(1, light))));
		}
		// so many pieces, and no more
		end(n) {
			this.core.count = this.halo.count = Math.min(n, this.most);
			this.core.instanceMatrix.needsUpdate = this.halo.instanceMatrix.needsUpdate = this.core.instanceColor.needsUpdate = true;
		}
		// the whole of it through points, broken where one is null, lit by light(k) at the kth
		draw(points, light = () => 1, dashed = false) {
			let n = 0;
			for (let k = 1; k < points.length; k++) if (points[k - 1] && points[k] && !(dashed && k % 2 === 0)) this.put(n++, points[k - 1], points[k], light(k));
			this.end(n);
		}
	}
	// an arrow along points, gone when it is too short to see
	class Arrow {
		constructor(r, colour) {
			Object.assign(this, { r, line: new Thread(40, r, colour), head: new THREE.Mesh(point, plain()), group: new THREE.Group() });
			this.group.add(this.line.group, this.head);
		}
		draw(points, light = 1, dashed = false) {
			points = points.filter(Boolean);
			const long = points.reduce((sum, p, k) => sum + (k ? p.distanceTo(points[k - 1]) : 0), 0), head = Math.min(this.r * 9, long / 2);
			this.group.visible = long > this.r * 2 && light > 0.02;
			if (!this.group.visible) return;
			// the head over as many of the last points as it is long
			const tip = points[points.length - 1];
			let k = points.length - 1;
			while (k > 1 && points[k - 1].distanceTo(tip) < head) k--;
			const way = tip.clone().sub(points[k - 1]).normalize();
			this.line.draw([...points.slice(0, k), tip.clone().addScaledVector(way, -head)], () => light, dashed);
			this.head.position.copy(tip).addScaledVector(way, -head / 2);
			this.head.quaternion.setFromUnitVectors(UP, way);
			this.head.scale.set(this.r * 3.2, head, this.r * 3.2);
			this.head.material.color.copy(this.line.colour).lerp(air, 0.62 * (1 - light));
		}
	}
	// a glow, white at its middle and clear by its edge
	const glow = (() => {
		const cv = document.createElement('canvas'), cx = cv.getContext('2d'), fade = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
		cv.width = cv.height = 128;
		[[0, 0.9], [0.25, 0.35], [1, 0]].forEach(([at, a]) => fade.addColorStop(at, 'rgba(255, 255, 255, ' + a + ')'));
		cx.fillStyle = fade;
		cx.fillRect(0, 0, 128, 128);
		return new THREE.CanvasTexture(cv);
	})();
	const glossy = colour => new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.25, clearcoat: 1, envMapIntensity: 0.8 });
	class Ball {
		constructor(r, colour) {
			this.ball = new THREE.Mesh(globe, glossy(colour));
			this.ball.castShadow = true;
			this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: colour, depthWrite: false, toneMapped: false }));
			this.glow.scale.setScalar(6);
			this.group = new THREE.Group();
			this.group.scale.setScalar(r);
			this.group.add(this.ball, this.glow);
		}
		at(p, light = 1) {
			this.group.visible = !!p;
			if (!p) return;
			this.group.position.copy(p);
			this.ball.material.emissive.copy(this.ball.material.color).multiplyScalar(0.12 * light);
			this.glow.material.opacity = 0.16 * light;
		}
	}
	const pin = (r, h) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10).translate(0, h / 2, 0), plain({ color: PIN, transparent: true, opacity: 0.9 }));
	// small balls alike, at as many of the points as there are
	function strew(balls, r, points) {
		const there = points.filter(Boolean);
		there.forEach((p, k) => balls.setMatrixAt(k, M.compose(p, Q.identity(), S.setScalar(r))));
		balls.count = there.length;
		balls.instanceMatrix.needsUpdate = true;
	}
	const strewn = (most, material) => {
		const balls = new THREE.InstancedMesh(globe, material, most);
		balls.frustumCulled = false;
		return balls;
	};

	// ---- the whole surface: every run on it ----
	const ACROSS = 2.5, TALL = 0.62, TERRACES = 14;
	const whole = new THREE.Group(), low = pin(0.006, 0.34), valley = new Thread(200, 0.006, GRAD, 1);
	valley.core.material.depthTest = false; // it lies in a groove finer than the slab's grid
	const trails = OPTIMISERS.map(o => new Thread(9000, 0.0095, o.colour)), heads = OPTIMISERS.map(o => new Ball(0.034, o.colour));
	// the chosen one's next step, and plain downhill
	const nexts = OPTIMISERS.map(o => new Arrow(0.011, o.colour)), down = new Arrow(0.008, GRAD);
	const cloud = strewn(CLOUD, plain({ color: GRAD, transparent: true, opacity: 0.5 }));
	// each ball again, seen faintly through a ridge that stands before it
	const ghosts = heads.map(({ group, ball }) => {
		const ghost = new THREE.Mesh(globe, plain({ color: ball.material.color, transparent: true, depthTest: false, depthWrite: false }));
		group.add(ghost);
		return ghost;
	});
	whole.add(low, valley.group, cloud, down.group, ...[trails, heads, nexts].flat().map(part => part.group));
	let slab = null, plan = null; // its ground, and how θ lies on it: the middle, and how far a unit goes across and back
	const kept = []; // by optimiser, the runs its trail is of, and how many pieces it has after each step

	// a point of θ on the surface, or null off it
	function onSurface(p) {
		if (!inBox(p)) return null;
		const [x, z] = p.map((v, j) => (v - plan.mid[j]) * plan.per[j]);
		return V3(x, tread(level(surf.L(...p)) * TERRACES) / TERRACES * TALL + 0.014, -z);
	}
	const far = v => Math.hypot(...v.map((c, j) => c * plan.per[j])); // how long a move in θ is on it
	// from p to q along the ground
	function along(p, q, most = 22) {
		const n = Math.min(most, Math.max(1, Math.ceil(far(q.map((v, j) => v - p[j])) / 0.035)));
		return Array.from({ length: n + 1 }, (_, k) => onSurface(between(p, q, k / n)));
	}
	// the way v goes from p, l long on the ground
	const reach = (p, v, l) => along(p, p.map((c, j) => c + v[j] * l / (far(v) || 1)), 16);
	function lay() {
		const [x0, x1, y0, y1] = surf.box, w = x1 - x0, h = y1 - y0, deep = ACROSS * Math.min(0.86, Math.max(0.5, h / w));
		const way = surf.turned ? -1 : 1;
		plan = { surf, mid: [(x0 + x1) / 2, (y0 + y1) / 2], per: [way * (h / w > 0.86 ? deep * 1.06 : ACROSS) / w, way * deep / h] };
		if (slab) {
			whole.remove(slab.group);
			slab.group.children.forEach(mesh => mesh.geometry.dispose());
		}
		slab = new Slab(200, ...[w, h].map((size, j) => size * Math.abs(plan.per[j])));
		slab.fill((u, v) => {
			const l = level(surf.L(plan.mid[0] + way * u * w / 2, plan.mid[1] + way * v * h / 2));
			return [tread(l * TERRACES) / TERRACES * TALL, l * TERRACES, l];
		});
		whole.add(slab.group);
		const foot = onSurface(bottom);
		low.visible = !!foot;
		if (foot) low.position.copy(foot);
		// where the lowest points run, when they make a line, dashed
		valley.draw(surf.lows ? Array.from({ length: 160 }, (_, n) => onSurface(surf.lows(n / 159))) : [], () => 1, true);
	}
	// sixteen seeds are hairlines, and small balls, made the first time they are asked for
	class Hairs {
		constructor(most, colour) {
			this.most = most;
			const lines = new THREE.BufferGeometry();
			this.ends = attribute(lines, 'position', most * 2, 3);
			this.group = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: colour, transparent: true, toneMapped: false }));
			this.group.frustumCulled = false;
		}
		put(k, a, b) {
			if (k < this.most) this.ends.array.set([a.x, a.y, a.z, b.x, b.y, b.z], 6 * k);
		}
		end(n) {
			this.group.geometry.setDrawRange(0, 2 * Math.min(n, this.most));
			this.ends.needsUpdate = true;
		}
	}
	const crowds = [];
	function crowdOf(i) {
		if (!crowds[i]) {
			const { colour } = OPTIMISERS[i];
			crowds[i] = { hairs: new Hairs(40000, colour), balls: strewn(SEEDS, glossy(colour)) };
			whole.add(crowds[i].hairs.group, crowds[i].balls);
		}
		return crowds[i];
	}
	// optimiser i's runs drawn as far as a step, whose move has come so far. What is laid stays, so that a step on adds only its own
	function layTrail(i, line, step, moved) {
		const its = onShow()[i], most = one() ? 22 : 3;
		if (!kept[i] || kept[i].its !== its) kept[i] = { its, ends: [0] };
		const { ends } = kept[i], done = moved < 1 && step ? step - 1 : step;
		const stretch = (k, n, f = 1) => {
			its.forEach(({ path }) => {
				if (n >= path.length) return;
				along(path[n - 1], between(path[n - 1], path[n], f), most).forEach((q, j, on) => {
					if (j && q && on[j - 1]) line.put(k++, on[j - 1], q);
				});
			});
			return k;
		};
		while (ends.length <= done) ends.push(stretch(ends[ends.length - 1], ends.length));
		line.end(done < step ? stretch(ends[done], step, moved) : ends[done]);
	}
	function drawWhole() {
		if (!plan || plan.surf !== surf) lay();
		const [step, moved] = shownAt(), hopping = clock < 1 && clock >= BEAT.glide && scrub === null && !preview;
		const whereOf = ({ path, out }) => (out && step >= out ? null : between(path[Math.max(0, step - 1)], path[step], step ? moved : 1));
		onShow().forEach((its, i) => {
			const { shown } = settings[i], first = i === front(), single = one(), crowd = single ? crowds[i] : crowdOf(i);
			trails[i].group.visible = shown && single;
			heads[i].group.visible = false;
			if (crowd) crowd.hairs.group.visible = crowd.balls.visible = shown && !single;
			if (!shown) return;
			if (!single) {
				layTrail(i, crowd.hairs, step, moved);
				crowd.hairs.group.material.opacity = first ? 0.5 : DIM;
				strew(crowd.balls, 0.02, its.map(r => { const at = whereOf(r); return at && onSurface(at); }));
				return;
			}
			layTrail(i, trails[i], step, moved);
			trails[i].core.material.opacity = first ? 1 : DIM;
			trails[i].core.renderOrder = first ? 2 : 1;
			trails[i].halo.visible = first;
			// the ball, in the air while it jumps, as high as it goes far
			const { path } = its[0], at = whereOf(its[0]), p = at && onSurface(at);
			if (p && step && hopping) p.y += 0.22 * Math.sin(Math.PI * moved) * Math.min(1, 1.6 * far(path[step].map((v, j) => v - path[step - 1][j])));
			heads[i].at(p, first ? 1 : DIM);
			ghosts[i].material.opacity = first ? 0.6 : 0.4;
			ghosts[i].renderOrder = first ? 4 : 3;
		});
		strew(cloud, 0.007, init ? Array.from({ length: CLOUD }, (_, n) => onSurface(sample(init, n + 1))) : []);
		// Paused, the way of the chosen one's next step, and plain downhill. Told, downhill grows before the jump
		nexts.forEach(arrow => { arrow.group.visible = false; });
		down.group.visible = false;
		const [run] = onShow()[chosen];
		if (!one() || !settings[chosen].shown || preview || run.out || !t) return;
		if (!telling() && clock >= 1 && step < surf.steps) {
			const s = opened(chosen, step + 1);
			if (!inBox(s.at)) return;
			nexts[chosen].draw(reach(s.at, s.move, 0.34));
			down.draw(reach(s.at, s.g.map(v => -v), 0.34), 1, true);
		} else if (telling() && clock >= BEAT.glide && moved < 1) {
			const s = opened(chosen, t), grown = beat(BEAT.glide, 0.18);
			if (inBox(s.at)) down.draw(reach(s.at, s.g.map(v => -v), 0.34 * grown), 1 - ease(share(moved * 1.4)), true);
		}
	}

	// ---- the ground round θ, as it is or stretched, with the step on it ----
	const STEP = 0.3, SPREAD = 2.8, TRAIL = 10; // a terrace and the most shown of log(L − L*), and how many steps of the way there
	const lossAt = p => Math.log10(Math.max(FLOOR, gap(p)));
	class Patch {
		constructor(i, size, n, stretched) {
			const { colour } = OPTIMISERS[i], by = stretched && TOLD[i].by !== '−g';
			Object.assign(this, { i, size, stretched, slab: new Slab(n, size, size), low: pin(0.005 * size, 0.2 * size), group: new THREE.Group(),
				trail: new Thread(260, 0.008 * size, colour), arrow: new Arrow(0.0085 * size, by ? colour : GRAD),
				move: new Arrow(0.012 * size, colour), was: new Arrow(0.012 * size, colour),
				ball: new Ball(0.036 * size, colour), ring: new Thread(40, 0.0045 * size, colour) });
			this.group.add(this.low, ...['slab', 'trail', 'arrow', 'move', 'was', 'ball', 'ring'].map(part => this[part].group));
		}
		// The ground about a point of θ at the middle, k halves of the patch a unit. The loss is worked out at every other
		// corner, as Cliff's is fifty steps deep, and between them for the finer cut
		lay(at, k) {
			const { slab, size } = this, m = slab.n + 1, N = slab.n / 2, row = N + 1, z = new Float32Array(row * row);
			for (let b = 0, q = 0; b < row; b++) for (let a = 0; a < row; a++, q++) z[q] = lossAt([at[0] + (2 * a / N - 1) / k[0], at[1] + (1 - 2 * b / N) / k[1]]);
			const hi = z.reduce((a, b) => Math.max(a, b)), lo = Math.max(z.reduce((a, b) => Math.min(a, b)), hi - SPREAD);
			const rise = v => share((v - lo) / (hi - lo || 1));
			Object.assign(this, { at, k, heightOf: v => rise(tread(v / STEP) * STEP) * 0.34 * size });
			slab.fill((u, v, q) => {
				const a = (q % m) / 2, b = Math.floor(q / m) / 2, [a0, a1, b0, b1] = [Math.floor(a), Math.ceil(a), row * Math.floor(b), row * Math.ceil(b)];
				const loss = (z[b0 + a0] + z[b0 + a1] + z[b1 + a0] + z[b1 + a1]) / 4;
				return [this.heightOf(loss), loss / STEP, rise(loss)];
			});
		}
		// a point of θ on it, `up` patches over it, or null off it; and points from p to q along it
		on(p, up = 0.012) {
			const [u, v] = p.map((c, j) => (c - this.at[j]) * this.k[j]);
			return Math.abs(u) > 1 || Math.abs(v) > 1 ? null : V3(u * this.size / 2, this.heightOf(lossAt(p)) + up * this.size, -v * this.size / 2);
		}
		along(p, q, n = 16) {
			return Array.from({ length: n + 1 }, (_, a) => this.on(between(p, q, a / n)));
		}
		draw() {
			const { i, stretched } = this, { n, from, way, stretch, arrow, moved, land } = opening(i);
			const step = opened(i, n), before = opened(i, from), lie = lieOf(i, n), was = lieOf(i, from);
			// on from how the ground lay for the step before to how it lies for this one; θ on the way in the patch's terms, by
			// the lowest point, or a closer look would leave it behind
			const mixed = (a, b) => a * (b / a) ** way, pull = lie.pull.map((v, j) => mixed(was.pull[j], v));
			const flat = mixed(was.flat, lie.flat), bent = mixed(was.bent, lie.bent);
			const glide = (p, q) => p.map((v, j) => lerp(v * was.flat, q[j] * lie.flat, way) / flat), off = ({ at }) => at.map((v, j) => v - bottom[j]);
			const at = glide(off(was), off(lie)).map((v, j) => v + bottom[j]);
			const k = pull.map(v => (stretched ? flat ** (1 - stretch) * (bent * v) ** stretch : flat)), same = [surf.key, ...at, ...k].join();
			if (this.same !== same) this.lay(at, k);
			this.same = same;
			// the last steps' way there
			const path = [];
			for (let a = Math.max(0, n - TRAIL); a < n - 1; a++) path.push(...this.along(states[a][i].at, states[a + 1][i].at, 8), null);
			this.trail.draw(path, () => (from < n ? 0.1 + 0.32 * way : 0.32));
			// downhill, always as long, or, stretched, the way of what the step goes by: on ground pulled out by s a slope is
			// shorter by s along each weight
			const goes = (way < 1 ? before : step)[stretched ? 'by' : 'g'].map((c, j) => -c / (stretched ? pull[j] ** stretch : 1));
			const long = 0.62 * arrow / (Math.hypot(...goes) || 1);
			this.arrow.draw(this.along(at, at.map((v, j) => v + goes[j] * long / k[j]), 20), 1, !stretched);
			// the move as far as it is made, and the one before it fading
			const end = s => s.at.map((v, j) => v + s.move[j]);
			this.move.draw(this.along(step.at, between(step.at, end(step), moved)), way);
			this.was.group.visible = from < n;
			if (from < n) this.was.draw(this.along(before.at, end(before)), 1 - way);
			// the ball, from where the step before left it, in the air as high as it goes far, drawn out there and squashed as it lands
			const gone = from < n ? glide(before.move, [0, 0]) : [0, 0], head = at.map((v, j) => v + gone[j] + step.move[j] * moved);
			const far = Math.min(1, 1.6 * Math.hypot(...step.move.map((v, j) => v * k[j]))), hop = Math.sin(Math.PI * moved) * far;
			this.ball.at(this.on(head, 0.034 + 0.2 * hop));
			this.ball.ball.scale.set(1 - 0.08 * hop, 1 + 0.2 * hop - 0.3 * Math.sin(Math.PI * land) * far, 1 - 0.08 * hop);
			this.ring.group.visible = land > 0 && land < 1;
			if (this.ring.group.visible) {
				const wide = 0.05 + 0.15 * land, round = Array.from({ length: 37 }, (_, a) => [Math.cos, Math.sin].map(f => f(a / 18 * Math.PI) * wide));
				this.ring.draw(round.map(p => this.on(p.map((v, j) => head[j] + v / k[j]))), () => 1 - land);
			}
			const foot = this.on(bottom, 0);
			this.low.visible = !!foot;
			if (foot) this.low.position.copy(foot);
		}
		// its edge, as it lies on the whole surface
		print() {
			const [a, b] = this.k.map(v => 1 / v), corners = CORNERS.map(([u, v]) => [this.at[0] + u * a, this.at[1] + v * b]);
			return corners.flatMap((c, j) => Array.from({ length: 15 }, (_, q) => onSurface(between(c, corners[(j + 1) % 4], q / 14))));
		}
	}
	const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

	// ---- a memory: what the step goes by, its past going back behind it ----
	// x across, y up, and a step further back for each before it, DEEP of them;
	// every value turned round, so that an arrow points as on the ground,
	// downhill. The gradients are a thin thread beside the memory made of them, and
	// ±√v a box about the axis
	const HALF = 0.38, LONG = 1.7, FLOW = 8; // half its width, how long it is, and how many steps at most flow in at once
	const square = (a, b, z) => [...CORNERS, CORNERS[0]].map(([u, v]) => V3(u * a, v * b, z));
	class Memory {
		constructor(i) {
			const { colour } = OPTIMISERS[i], { by, box } = TOLD[i], ghost = by !== '−g', ink = ghost ? colour : GRAD;
			Object.assign(this, { i, ghost, by: new Thread(60, 0.0124, ink), arrow: new Arrow(0.0152, ink), group: new THREE.Group() });
			if (ghost) Object.assign(this, { g: new Thread(60, 0.0057, GRAD), down: new Arrow(0.0105, GRAD) });
			// the box's four edges back through the steps, and the whole of it every sixth
			if (box) Object.assign(this, { edges: CORNERS.map(() => new Thread(60, 0.0057, PALE[i])), hoops: new Thread(60, 0.0038, PALE[i]) });
			// a sheet from the axis to the memory
			const sheet = new THREE.BufferGeometry();
			this.sheet = { at: attribute(sheet, 'position', 6 * DEEP, 3), ink: attribute(sheet, 'color', 6 * DEEP, 3), colour: new THREE.Color(ink), shape: sheet };
			const film = new THREE.Mesh(sheet, plain({ transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, vertexColors: true }));
			film.frustumCulled = false;
			const deck = new THREE.Mesh(new THREE.BoxGeometry(2 * HALF, 0.05, LONG).translate(0, -HALF - 0.025, -LONG / 2),
				new THREE.MeshStandardMaterial({ color: air.clone().lerp(C.set(GROUND.side), 0.25), roughness: 0.95, envMapIntensity: 0.5 }));
			deck.receiveShadow = true;
			const frame = new Thread(20, 0.0033, FRAME, 1);
			frame.draw([...square(HALF, HALF, 0), null, ...square(HALF, HALF, -LONG), null, V3(0, 0, 0), V3(0, 0, -LONG), null,
				V3(-HALF, -HALF, 0), V3(-HALF, -HALF, -LONG), null, V3(HALF, -HALF, 0), V3(HALF, -HALF, -LONG)], () => 0.8);
			const parts = [this.by, this.arrow, this.g, this.down, ...(this.edges || []), this.hoops];
			this.group.add(film, deck, frame.group, ...parts.filter(Boolean).map(part => part.group));
		}
		draw() {
			const { i, ghost, sheet } = this, { n, from, way } = opening(i), now = n - Math.min(n - from, FLOW) * (1 - way);
			// the past from now back, and how large it has been, what is further back counting less, so that the scale glides
			const past = [{ old: 0, n: now, ...memoryAt(i, now) }];
			for (let k = Math.ceil(now) - 1; k >= 1 && now - k < DEEP; k--) past.push({ old: now - k, n: k, ...memoryAt(i, k) });
			const most = past.reduce((top, { old, by, box, g }) => {
				const weight = Math.min(1, (DEEP - old) / 8) / (1 + old / 14);
				return Math.max(top, ...[...by, ...(box || []), ...(ghost ? g : [])].map(v => Math.abs(v) * weight));
			}, 1e-300);
			const held = v => Math.min(HALF, Math.max(-HALF, v * HALF * 0.9 / most)), back = p => -p.old / DEEP * LONG;
			const on = (v, z) => V3(held(-v[0]), held(-v[1]), z), fade = k => Math.max(0.04, 1 - past[k].old / DEEP);
			this.by.draw(past.map(p => on(p.by, back(p))), fade);
			this.arrow.draw([V3(0, 0, 0.01), on(past[0].by, 0.01)]);
			if (ghost) {
				this.g.draw(past.map(p => on(p.g, back(p))), k => 0.5 * fade(k));
				this.down.draw(Array.from({ length: 12 }, (_, k) => on(past[0].g.map(c => c * k / 11), 0.02)), 1, true);
			}
			if (this.hoops) {
				this.edges.forEach((edge, q) => edge.draw(past.map(p => on(p.box.map((v, j) => v * CORNERS[q][j]), back(p))), k => 0.8 * fade(k)));
				const hoops = past.flatMap((p, k) => (k && p.n % 6 ? [] : [k]));
				this.hoops.draw(hoops.flatMap(k => [...square(...past[k].box.map(v => Math.max(0.006, held(v))), back(past[k])), null]), k => {
					const of = hoops[Math.floor(k / 6)];
					return of ? 0.6 * fade(of) : 1;
				});
			}
			let v = 0;
			for (let k = 1; k < past.length; k++) {
				const [a, b] = [k - 1, k].map(q => ({ z: back(past[q]), end: on(past[q].by, back(past[q])), ink: air.clone().lerp(sheet.colour, fade(q)) }));
				[[0, a], [1, a], [1, b], [0, a], [1, b], [0, b]].forEach(([out, side]) => {
					(out ? side.end : V3(0, 0, side.z)).toArray(sheet.at.array, v);
					side.ink.toArray(sheet.ink.array, v);
					v += 3;
				});
			}
			sheet.shape.setDrawRange(0, v / 3);
			sheet.at.needsUpdate = sheet.ink.needsUpdate = true;
		}
	}

	// ---- the lanes: each ball's own ground lifted off the surface, its memory behind ----
	// Where each has got to: off, from the surface at 0 to its lane at 1; near, from its lane to the middle, looked at by
	// itself; up, from under the floor to over it; and beside, the ground as it is, out of the floor beside it. high is the
	// surface's own, from under the floor to over it
	const BIG = 1.265, SUNK = 1.35, SIZE = 0.98;
	const lanes = OPTIMISERS.map((o, i) => {
		const two = !!TOLD[i].over, x = (i - 2) * 1.18;
		const lane = { i, two, off: 1, near: 0, up: 1, beside: 0,
			patch: new Patch(i, SIZE, 96, true), memory: new Memory(i), plain: two && new Patch(i, SIZE * BIG, 104, false),
			print: new Thread(70, 0.005, o.colour), beams: new Thread(4, 0.0026, o.colour),
			// where its ground and its memory stand in its lane, and by itself, and what a press on it may touch
			at: V3(x, 0, 0.55), behind: V3(x, 0.28, -0.1), middle: V3(two ? 0.05 : -0.85, 0, 0), side: V3(two ? 0.92 : 0.02, 0.26, 0), left: V3(-1.5, 0, 0),
			touch: new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.9, 2.9).translate(x, 0.2, -0.38), plain()) };
		lane.touch.visible = false;
		scene.add(lane.patch.group, lane.memory.group, lane.beams.group, lane.touch);
		if (two) scene.add(lane.plain.group);
		whole.add(lane.print.group);
		return lane;
	});
	scene.add(whole);
	let high = 0, tags = [];
	const shownLane = ({ i }) => settings[i].shown || alone() === i;
	// what is in a lane, where it is to be seen; all: on its way in too
	function fillLane(lane, all) {
		const { i, two, patch, plain, memory, print } = lane, on = shownLane(lane), first = on && i === front();
		if (on && (all || first || lane.off > 0)) patch.draw();
		if (on && (all || (lane.off > 0 && lane.up > 0))) memory.draw();
		if (two && (all || lane.beside > 0 || alone() === i)) plain.draw();
		// on the surface, the edge of the ground the one in front stands on
		print.group.visible = first && high > 0;
		if (print.group.visible) print.draw(patch.print());
	}
	// what each is on its way to, and in how many seconds: the ways wait for one another, so that nothing passes through anything
	function goals(lane) {
		const w = alone(), local = view === 'local', mine = lane.i === w;
		const others = Math.max(0, ...lanes.map(l => (w === null || l.i === w ? 0 : l.up))), away = Math.max(...lanes.map(l => (l.up > 0 ? l.near : 0)));
		// under the floor, it takes its place for what is next
		if (!lane.up && local) lane.near = +(w !== null);
		else if (!lane.up) Object.assign(lane, { off: 0, near: 0, up: 1 });
		const waits = mine && !lane.near && others >= 0.45, stays = !lane.up || (w !== null && lane.near === 1);
		return {
			off: [+local, 0.95],
			near: [mine ? (waits ? 0 : 1) : stays ? lane.near : 0, 0.85],
			up: [w === null ? (lane.near > 0 || away < 0.35 ? 1 : lane.up) : +(mine && (lane.up > 0 || others < 0.1)), 0.5],
			beside: [+(lane.two && mine && lane.near > 0.75 && lane.up > 0.9), 0.5],
		};
	}
	// a value on its way to a goal, there in so many seconds from end to end
	const toward = (v, goal, by) => (Math.abs(goal - v) <= by ? goal : v + Math.sign(goal - v) * by);
	// the lanes and the surface moved on by dt seconds; whether anything moved
	function moveOn(dt) {
		let moving = false;
		lanes.map(lane => [lane, goals(lane)]).forEach(([lane, to]) => Object.entries(to).forEach(([key, [goal, takes]]) => {
			if (lane[key] === goal) return;
			moving = true;
			lane[key] = toward(lane[key], goal, dt / takes);
		}));
		// the surface sinks once the lanes are off it
		const goal = view === 'global' ? 1 : lanes.every(l => l.off > 0.3) ? 0 : high;
		if (high !== goal) {
			moving = true;
			high = toward(high, goal, dt / 0.7);
		}
		return moving;
	}
	// a lane's labels, before all five or by itself
	const tinted = (colour, text) => '<span style="color: ' + colour + '">' + text + '</span>';
	function labels({ i, two, near: by, beside, patch, memory, plain }) {
		const { name, colour } = OPTIMISERS[i], { by: goes, over, box } = TOLD[i], its = tinted(colour, name);
		const lines = [tinted(GRAD, '−g'), goes !== '−g' && tinted(colour, goes), box && tinted(colour, '±' + over)].filter(Boolean).join('   ');
		const under = (html, z = 0.62) => ({ html, at: V3(0, -0.13, z), in: patch.group });
		if (by < 0.35) return [under(its + (two ? ' ÷ ' + over : ''), 0.66), { html: lines, at: V3(0, 0.5, -LONG), in: memory.group }];
		if (by < 0.8) return [];
		return [under(two ? 'stretched by the root of ' + over : 'round θ, nothing divides it'),
			{ html: i ? its + '’s memory' : 'the gradients before, none kept', at: V3(0.62, -0.38, -0.85), in: memory.group },
			{ html: lines, at: V3(-0.38, 0.56, -0.85), in: memory.group },
			...(beside > 0.9 ? [{ html: 'round θ, as it is', at: V3(0, -0.13, 0.78), in: plain.group }] : [])];
	}
	// everything set where it has got to, and the labels of what has arrived
	function place() {
		tags = high > 0.95 && low.visible ? [{ html: 'L*', at: V3(0, 0.36, 0), in: low }] : [];
		whole.visible = high > 0;
		whole.position.y = -1.3 * (1 - ease(high));
		lanes.forEach(lane => {
			const { i, two, patch, memory, plain, beams } = lane, off = ease(lane.off), by = near[i] = ease(lane.near), sunk = -SUNK * (1 - ease(lane.up));
			const on = shownLane(lane) && lane.off > 0 && lane.up > 0;
			patch.group.visible = memory.group.visible = on;
			beams.group.visible = two && lane.beside > 0.5;
			if (two) {
				plain.group.visible = lane.beside > 0;
				plain.group.position.copy(lane.left).setY(-SUNK * (1 - ease(lane.beside)));
			}
			if (!on) return;
			// its ground, over from its ball on the surface
			const { group } = heads[i], from = (group.visible ? group.position.clone() : V3(0, 0.2, 0)).add(whole.position);
			patch.group.position.copy(from.lerp(lane.at.clone().lerp(lane.middle, by), off)).add(V3(0, sunk + 0.8 * Math.sin(Math.PI * off), 0));
			patch.group.scale.setScalar(lerp(0.1, lerp(1, BIG, by), off));
			// its memory drawn out behind it once it is nearly there, and turned side on to be looked at by itself
			const out = share((off - 0.55) / 0.45);
			memory.group.visible = out > 0;
			memory.group.position.copy(lane.behind).lerp(lane.side, by).add(V3(0, sunk, 0));
			memory.group.rotation.y = -Math.PI / 2 * by;
			memory.group.scale.set(lerp(1, 0.92, by), lerp(1, 0.92, by), Math.max(0.01, out * lerp(1, 0.86, by)));
			if (off > 0.9 && lane.up > 0.9) tags.push(...labels(lane));
			// the ground as it is and the ground stretched, joined at their corners
			if (beams.group.visible) {
				const half = SIZE * BIG / 2, corner = ({ group: { position } }, [u, v]) => position.clone().add(V3(u * half, -0.13, -v * half));
				beams.draw(CORNERS.flatMap(c => [corner(plain, c), corner(patch, c), null]), () => lane.beside - 0.5);
			}
		});
	}

	// ---- the camera ----
	// A shot looks at a point, from yaw about the vertical and pitch over the ground, and fits so wide; tall, how much higher
	// it looks from in a taller pane. A drag turns it and a wheel draws it nearer, till the next shot
	const SHOTS = {
		global: { at: [0, 0.12, 0.06], yaw: -0.5, pitch: 0.68, wide: 2.3, tall: 0.1 },
		local: { at: [0, 0.2, -0.22], yaw: 0, pitch: 0.74, wide: 3.6, tall: 0.4 },
		two: { at: [0.1, 0.1, 0], yaw: 0, pitch: 0.86, wide: 2.7, tall: 0.25 },
		one: { at: [-0.05, 0.08, 0.02], yaw: 0, pitch: 0.86, wide: 2.3, tall: 0.25 },
	};
	const shotNow = () => (view === 'global' ? 'global' : alone() === null ? 'local' : TOLD[alone()].over ? 'two' : 'one');
	let shot = null, eye = null, turn = { yaw: 0, pitch: 0, near: 1 }; // the shot, where the camera is on its way there, and the hand's own turn of it
	const sway = { much: 0, at: 0 }; // its own, slow, while the race runs
	function goalOf() {
		const { at, yaw, pitch, wide, tall } = SHOTS[shot], seen = pane.clientWidth / pane.clientHeight;
		// the whole of a surface as deep as it is wide needs more room
		const room = wide * (shot === 'global' && surf.key !== 'ravine' ? 1.1 : 1);
		return [...at, yaw, pitch + Math.min(0.8, Math.max(0, 2.07 - seen)) * tall, Math.max(room / 2, room / seen)];
	}
	// the camera moved on by dt seconds; whether it moved
	function steer(dt) {
		const goal = goalOf(), by = REDUCED ? 1 : 1 - Math.exp(-dt * 4.2), was = eye || goal;
		eye = was.map((v, j) => (Math.abs(goal[j] - v) > 1e-4 ? lerp(v, goal[j], by) : goal[j]));
		sway.much += (+(telling() && !REDUCED) - sway.much) * (1 - Math.exp(-dt * 1.4));
		sway.at += dt * sway.much * 2 * Math.PI / 15;
		return sway.much > 0.004 || eye.some((v, j) => v !== was[j]);
	}
	const tilted = pitch => Math.min(1.54, Math.max(0.05, pitch)); // never under the ground, nor over the top
	function aim() {
		const [x, y, z, yaw, pitch, wide] = eye, d = wide * turn.near / Math.sin(camera.fov * Math.PI / 360);
		const a = yaw + turn.yaw + 0.05 * sway.much * Math.sin(sway.at), p = tilted(pitch + turn.pitch + 0.015 * sway.much * Math.sin(2 * sway.at));
		camera.position.set(x + d * Math.sin(a) * Math.cos(p), y + d * Math.sin(p), z + d * Math.cos(a) * Math.cos(p));
		camera.lookAt(x, y, z);
		camera.updateMatrixWorld();
		Object.assign(scene.fog, { near: d + 3, far: d + 11 });
		sun.target.position.set(x, 0, z);
		sun.position.set(x - 2.6, 5.2, z + 2.4);
		rim.target.position.set(x, 0, z);
		rim.position.set(x + 3, 2, z - 4);
	}

	// ---- the frame, drawn only when something in it changes ----
	const tagsEl = $('.opt-tags');
	function writeTags(W, H) {
		while (tagsEl.children.length < tags.length) tagsEl.append(document.createElement('span'));
		[...tagsEl.children].forEach((el, k) => {
			const tag = tags[k];
			el.hidden = !tag;
			if (!tag) return;
			if (el.tagged !== tag.html) el.innerHTML = el.tagged = tag.html;
			const p = tag.in.localToWorld(tag.at.clone()).project(camera);
			el.style.transform = 'translate(-50%, -50%) translate(' + (p.x + 1) / 2 * W + 'px, ' + (1 - p.y) / 2 * H + 'px)';
		});
	}
	let dirty = true, last = performance.now(), size = '';
	function frame(now) {
		// a closed window lets go of its GPU, of which a browser gives a page only a few contexts, and of every shape, as
		// three.js draws all glows on one its windows share, which would keep this one's render
		if (!root.isConnected) {
			scene.traverse(part => part.geometry?.dispose());
			renderer.dispose();
			renderer.forceContextLoss();
			return;
		}
		requestAnimationFrame(frame);
		const W = pane.clientWidth, H = pane.clientHeight, dt = Math.min(0.05, Math.max(0, now - last) / 1000);
		last = now;
		if (!W || !H) return;
		if (moveOn(REDUCED ? 1 : dt)) {
			place();
			dirty = true;
		}
		if (steer(dt)) dirty = true;
		if (size !== W + 'x' + H) {
			size = W + 'x' + H;
			renderer.setSize(W, H, false);
			camera.aspect = W / H;
			camera.updateProjectionMatrix();
			dirty = true;
		}
		if (!dirty) return;
		dirty = false;
		aim();
		renderer.render(scene, camera);
		writeTags(W, H);
	}
	// the hand's turn let go, to glide back from
	function straighten() {
		if (!eye) return;
		eye[3] += turn.yaw;
		eye[4] += turn.pitch;
		eye[5] *= turn.near;
		turn = { yaw: 0, pitch: 0, near: 1 };
		dirty = true;
	}
	drawScene = () => {
		// at another shot, everything on the way to it is drawn
		const to = shotNow(), anew = shot !== to || plan?.surf !== surf;
		if (shot !== to) straighten();
		shot = to;
		if (anew || high > 0 || view === 'global') drawWhole();
		lanes.forEach(lane => fillLane(lane, anew));
		place();
		dirty = true;
	};
	drawScene();
	requestAnimationFrame(frame);

	// ---- the scene's controls ----
	// its view pressed again straightens it
	buttons.view.forEach(b => b.addEventListener('click', straighten));
	// a drag turns it, and a press that does not move looks closer at a lane, or starts every run where it is on the surface
	const ray = new THREE.Raycaster(), CLICK = 4; // the pixels a press may move and be one
	const cast = (e, meshes) => {
		const box = pane.getBoundingClientRect();
		ray.setFromCamera(new THREE.Vector2((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2), camera);
		return ray.intersectObjects(meshes, false)[0];
	};
	// the point of θ under the pointer, or null off the surface
	function under(e) {
		const hit = view === 'global' && cast(e, [slab.top]);
		return hit ? [hit.point.x, -hit.point.z].map((v, j) => v / plan.per[j] + plan.mid[j]) : null;
	}
	const canvas = $('.opt-gl');
	canvas.addEventListener('pointerdown', e => {
		const x0 = e.clientX, y0 = e.clientY, was = { ...turn };
		let dragged = false;
		canvas.setPointerCapture(e.pointerId);
		const drag = m => {
			dragged ||= Math.hypot(m.clientX - x0, m.clientY - y0) > CLICK;
			if (!dragged) return;
			// no further up or down than the camera goes
			Object.assign(turn, { yaw: was.yaw - (m.clientX - x0) * 0.008, pitch: tilted(eye[4] + was.pitch + (m.clientY - y0) * 0.006) - eye[4] });
			dirty = true;
		};
		const up = () => {
			canvas.removeEventListener('pointermove', drag);
			canvas.removeEventListener('pointercancel', up);
			canvas.removeEventListener('pointerup', done);
		};
		const done = () => {
			up();
			if (!dragged) pressed(e);
		};
		canvas.addEventListener('pointermove', drag);
		canvas.addEventListener('pointercancel', up);
		canvas.addEventListener('pointerup', done);
	});
	function pressed(e) {
		if (shot === 'local') {
			const hit = cast(e, lanes.filter(shownLane).map(l => l.touch));
			if (hit) look(lanes.find(l => l.touch === hit.object).i);
			return;
		}
		const p = under(e);
		if (!p) return;
		start = p;
		init = null;
		restart();
	}
	canvas.addEventListener('wheel', e => {
		turn.near = Math.min(2.6, Math.max(0.35, turn.near * Math.exp(exeWheel(e) * 0.0012)));
		dirty = true;
	}, { passive: false });
	// on the whole surface the status bar reads the point under the pointer
	canvas.addEventListener('pointermove', e => {
		if (view !== 'global' || telling() || e.buttons) return;
		const p = under(e);
		tip = p && 'θ = (' + exeSigned(p[0]) + ', ' + exeSigned(p[1]) + ') · L − L* ' + sci(gap(p)) + ' · click to start there';
		readout();
	});
	canvas.addEventListener('pointerleave', () => {
		tip = null;
		readout();
	});
})();
