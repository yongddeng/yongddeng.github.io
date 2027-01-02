// initialiser.exe, for 306: a plain stack at initialisation, z = W a + b and a = φ(z)
// from the input x up, in two views of the one stack. Units is the network unit
// by unit: three of its layers laid on a ground that turns, each unit a dot at
// its value on its layer's line, the ground coloured by how densely the values
// of many inputs lie, the terms of one unit's sum and each layer's weights as a
// sheet; every layer's values, and its gradient's in the backward pass, against
// mean field's; and how the bold layer comes by its own, its 64 sums a term at a
// time with their variance, and then the activation. Run makes the stack a layer
// at a time, each sum a term at a time, and past the last layer brings the
// gradient back down the same ground. Shape is what the second moment leaves
// out: a ring of inputs, each layer's ring on its own top two principal
// components and laid along the depth as a tube (Poole et al. 2016); the ring's
// length by layer against √χ a layer; and the input-output Jacobian's singular
// values, whose mean σ² mean field fixes and whose spread it does not
// (Pennington, Schoenholz and Ganguli 2017).
// The two charts share their column with a page of the maths, written in the
// program's HTML, with its numbers as they are.
// A norm, LayerNorm or RMSNorm, can stand between a layer's sums and its
// activation, a = φ(ẑ) with ẑ the sums normalised over the layer's units, as
// Ba, Kiros and Hinton (2016) place it. In the code a layer's sums are h, as
// mean field writes them. The desktop runs a window's scripts each time it
// opens one, so this runs once per window and claims it with data-ready.
(function () {
	const root = document.querySelector('.ini:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const say = exeStatus(root);

	const N = 64;                    // units a layer
	const K = 96;                    // inputs round the ring
	const ROWS = 256;                // inputs for the river and the charts
	const DRAG_ROWS = 64;            // the first of them, all it takes while a slider is held, to keep up with it
	const WIDE = 0.95;               // the share of a line's values its dashed span holds
	const QN = 400;                  // the quantiles a line's values are kept as, for the river
	const ARCS = 12;                 // the ring drawn in arcs of one hue each
	const LMAX = 64;                 // the layers drawn, more than are shown: the seeds below were picked with this many
	const STEP_MS = { up: 2500, back: 3900, shape: 620 }; // Run's pace at ×1, a layer a step, with time to see each
	const GLIDE_MS = 360;            // the ground eases from one setting to the next
	const SPLIT_MS = 700;            // and a norm's line leaves the sums' it comes from, or goes back
	const PART = 8;                  // the river's spread is taken every so many terms of a sum, and eased between
	const FLIGHT = 5;                // how many terms are on their way to a sum at once
	const PICK_PX = 14;              // how near a dot the pointer picks its unit
	const SLIP_PX = 4;               // how far a press may slip before it turns the view
	const B_LO = 1e-4, B_HI = 0.5;   // σb²'s slider past 0, on a log scale
	const SV_LO = -8, SV_HI = 1, SV_BIN = 0.25; // the histogram's log₁₀ σ
	const INK = {
		ink: '#1d3c8f', tail: '#b8780f', text: '#4d4852', grid: '#ebe8e2', frame: '#808080', bad: '#a40000',
		act: '#1f7a55', weight: '#9b3f8f', input: '#5b5560', paper: '#fdfcf8', sign: '#2b2730', norm: '#4d79c7', line: '#bdb6c0', soft: '#6b6570',
		grad: '#a8322d', gate: '#c77a2c',
	};
	// a line's colour by what it holds: the input, a layer's sums, the sums normalised, or what the activation makes of
	// them; and on the way back the gradient at a, past the gate φ′, and past the norm too
	const KIND = { input: INK.input, sum: INK.ink, norm: INK.norm, out: INK.act, back: INK.grad, slope: INK.gate, gated: INK.gate };
	// the panes set as a printed page is: a serif, and each line's name in italic, as maths
	const SERIF = 'Georgia, "Times New Roman", serif', FONT = '11px ' + SERIF, BOLD = 'bold 12px ' + SERIF, EMPH = 'bold 11px ' + SERIF, NAME = 'italic 14px ' + SERIF;

	// ---- the scales, each the weights' variance it sets, with no bias, and what
	// to look at where its button is down, by view and activation ----
	const METHODS = { zero: { w: 0, b: 0 }, xavier: { w: 1, b: 0 }, he: { w: 2, b: 0 } };
	const SAID = {
		units: {
			linear: {
				xavier: 'A linear unit hands on exactly what it summed, so each a line repeats the z line under it and nothing is bounded. Xavier’s σw² = 1 keeps the spread the same from layer to layer in the mean, and that alone holds it.',
				he: 'A linear unit hands on exactly what it summed, and He’s σw² = 2 doubles the second moment at every layer. By layer 6 most dots have run off the axis and wait hollow at its ends.',
			},
			sigmoid: {
				xavier: 'Sigmoid takes every sum into (0, 1), and one near 0 to about ½. So a layer hands on much the same however narrow its sums, and going up the spread settles within a few layers. Coming back it does not. The slope is at most ¼, so at Xavier’s σw² = 1 the gradient’s second moment falls to about 0.056 of itself at every layer.',
				he: 'Sigmoid takes every sum into (0, 1), and one near 0 to about ½, so going up the spread settles within a few layers. Coming back the slope is at most ¼, and He’s σw² = 2 still leaves the gradient’s second moment only about a tenth of itself at every layer.',
			},
			tanh: {
				xavier: 'tanh takes every sum into (−1, 1), so that band is all the next layer reads from. With σw² = 1 and no bias the weights give back less than tanh takes off, so the sums narrow with depth towards 0, where tanh is nearly the identity. Step on through the layers and the links straighten.',
				he: 'tanh takes every sum into (−1, 1), so however far He’s σw² = 2 spreads the sums, the next layer reads from that band alone. The two settle within about ten layers, at sums a little narrower than the band.',
			},
			relu: {
				xavier: 'ReLU sends every negative sum to 0 and hands on the rest unchanged, so about half the units hand on nothing and the second moment halves. Xavier’s σw² = 1 does not make that up, and the dots close in on 0 layer by layer.',
				he: 'ReLU sends every negative sum to 0 and hands on the rest unchanged, so its range is the half line from 0 and about half the units hand on nothing. That halves the second moment, and He’s σw² = 2 doubles it back in the mean.',
			},
		},
		shape: {
			tanh: {
				xavier: 'With no bias tanh’s edge of chaos is σw² = 1, where q* = 0 and χ₁ = 1. The signal only nears q*, so each layer’s own χ stays under 1 and nearby inputs draw together a little. The ring keeps its shape and its length falls by a power of the depth, not at a rate. At q* itself mean field puts the Jacobian’s mean σ² at 1. Gaussian weights spread its singular values over decades, and orthogonal ones hold them near 1.',
			},
			relu: {
				he: 'ReLU’s χ is σw² / 2 at any q, so He’s σw² = 2 sets it to 1 and the ring’s length holds in the mean. Its correlation map still draws every pair of inputs together, slowly, so the ring narrows against its size. Half or more of the Jacobian’s singular values are 0, since a unit that is off passes nothing back.',
			},
		},
	};
	// with every weight 0 the activation has nothing to act on, so each view says one thing for all of them
	const ZERO = {
		units: 'With every weight 0 each sum is 0 whatever x holds, so all 64 units of a layer sit on one dot and nothing of the input climbs past W¹. Units that start alike also get the same gradient, so training could never tell them apart. A random draw is there to break that symmetry.',
		shape: 'With every weight 0 every input lands on the same point, so the ring is a point from the first layer on. The Jacobian is all zeros, so nothing passes back either.',
	};
	// a convolution's, in Units: what its sheet and its links show
	const DELTA = 'Drawn orthogonal, a convolution is delta-orthogonal (Xiao et al. 2018): only its centre tap is drawn, a random rotation of the 4 channels the same at every position, and its other taps are 0. Each unit reads 4 units, and the layer as a whole is a rotation, so it keeps the spread as an orthogonal dense layer does.';
	const SLID = 'A convolution gives each unit 12 of the 64 units before it, the 3 nearest positions in each of 4 channels, and a channel’s units all read theirs through the same 12 weights. As a 64 × 64 matrix that is 48 numbers along 16 diagonal bands and 0 elsewhere, as the sheet shows. The fan-in is 12, so Xavier’s Var W is 1 / 12, and with so few inputs to a sum E z² strays further from mean field’s.';
	// elsewhere. Units: each activation by its range, which is all the next layer reads from
	const HANDS = {
		linear: 'A linear unit hands on exactly what it summed. Its range is the whole line, so nothing bounds what the next layer is given, and the stack is one linear map of the input plus a bias.',
		sigmoid: 'Sigmoid takes every sum into (0, 1), and one near 0 to about ½, so the signal settles at any σw². The slope is at most ¼, so χ is at most σw² / 16. With no bias the gradient is kept only at σw² ≈ 103, far past the slider’s end.',
		tanh: 'tanh takes every sum into (−1, 1). However wide a layer’s sums, the next layer reads from that band alone, so mean field’s q can never pass σw² + σb². A wide sum is cut back hard and a narrow one hardly at all.',
		relu: 'ReLU sends every negative sum to 0 and hands on the rest unchanged. Its range is the half line from 0, with no upper end, so it halves the second moment and bounds nothing. Only the weights hold the scale.',
	};
	// Shape: sigmoid and tanh by the slope χ₁ at q*, the others by their own law
	const PHASES = [
		{ below: 0.98, text: 'χ₁ is below 1 at q*, the ordered phase. Nearby inputs draw together and the ring shrinks towards a point.' },
		{ below: 1.02, text: 'χ₁ is close to 1 at q*, near the edge of chaos. Nearby inputs keep their distance, so the length holds nearly level, while the ring’s span narrows slowly.' },
		{ below: Infinity, text: 'χ₁ is above 1 at q*, chaos. Nearby inputs fly apart and the ring crumples.' },
	];
	const OWN = {
		linear: 'A linear stack multiplies distances by about σw a layer, so the ring only changes scale and keeps its shape up to the random weights’ stretch, which orthogonal weights do not have.',
		relu: 'ReLU has no chaotic phase. Its correlation map draws every pair of inputs together at any σw², so the ring shrinks towards a point against its size, fast below He’s σw² = 2 if a bias holds q* above 0, and slowly otherwise.',
	};
	// under a norm: in Units what it does to the scale, by norm; in Shape what it leaves of the phase, by activation
	const NORMED = {
		units: {
			layer: 'LayerNorm takes each input’s 64 sums to mean 0 and variance 1 before the activation, so the blue ẑ lines hold E ẑ² = 1 at every layer, whatever σw² and the depth. E z² stops compounding and sits level from layer 2 at σw² E φ(ẑ)² + σb². Only σb² / σw² reaches ẑ, so Xavier and He build the same stack. The sums already have a mean near 0 across the units, so the centring changes little.',
			rms: 'RMSNorm divides each input’s 64 sums by their root mean square before the activation, so the blue ẑ lines hold E ẑ² = 1 at every layer, whatever σw² and the depth. E z² stops compounding and sits level from layer 2 at σw² E φ(ẑ)² + σb². Only σb² / σw² reaches ẑ, so Xavier and He build the same stack. It is LayerNorm without the centring, which sums of zero-mean weights hardly need (Zhang and Sennrich 2019).',
		},
		shape: {
			sigmoid: 'A norm holds ẑ at variance 1, but it cannot make sigmoid any steeper. With no bias χ₁ is about 0.15 at any σw², and a bias lowers it further. So nearby inputs still draw together and the gradient still vanishes. The norm fixes the scale, not the slope.',
			tanh: 'A norm holds ẑ at variance 1, where tanh still bends: χ₁ = σw² E φ′(ẑ)² / (σw² E φ(ẑ)² + σb²), 1.18 with no bias at any σw². So nearby inputs fly apart and the Jacobian’s σ² grows by about 1.18 a layer. The norm fixes the scale, not the phase. A bias of σb² = 0.07 σw² brings χ₁ to 1.',
			relu: 'Under a norm ReLU’s χ₁ is (σw² / 2) / (σw² / 2 + σb²), so with no bias it is exactly 1 at any σw², the edge however the weights are scaled. A bias puts the stack in order.',
			linear: 'Under a norm a linear stack’s χ₁ is σw² / (σw² + σb²), 1 with no bias and under 1 with one. With no bias each layer’s ring lies in a plane through 0, and the norm puts every input at the same distance from 0, so ẑ’s ring is a circle at every layer and the sums’ ring an ellipse, a circle only under orthogonal weights.',
		},
	};
	// the scale whose button is down: the one that sets the weights and the bias as they stand
	const method = () => Object.keys(METHODS).find(m => METHODS[m].w === S.w && METHODS[m].b === S.b) || null;

	// ---- numbers ----
	const MINUS = '−';
	const decade = e => (e === 0 ? '1' : e === 1 ? '10' : exePower(e));
	const tickText = v => String(v).replace('-', MINUS);
	// so many figures, or a mantissa and a power of ten past them
	function fmt(x, figures = 3) {
		if (Number.isNaN(x)) return '–';
		if (!isFinite(x)) return (x > 0 ? '' : MINUS) + '∞';
		if (x === 0) return '0';
		const a = Math.abs(x);
		if (a >= 1e-3 && a < 1e5) return String(+x.toPrecision(figures)).replace('-', MINUS);
		let e = Math.floor(Math.log10(a)), m = (a / 10 ** e).toFixed(figures - 1);
		if (+m === 10) { m = (1).toFixed(figures - 1); e += 1; }
		return (x < 0 ? MINUS : '') + m + '×' + exePower(e);
	}
	// σb² from its slider's 0 to 100: 0, then B_LO to B_HI evenly in log, and back
	const bOf = v => (v <= 0 ? 0 : B_LO * (B_HI / B_LO) ** ((v - 1) / 99));
	const vOf = b => (b <= 0 ? 0 : Math.round(1 + 99 * Math.log(b / B_LO) / Math.log(B_HI / B_LO)));
	const meanSq = x => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return s / x.length; };
	const ease = x => x * x * (3 - 2 * x);
	const within = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
	const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

	// ---- mean field ----
	// each activation as code writes a = φ(z), with its derivative and its range's ends
	const logistic = x => 1 / (1 + Math.exp(-x));
	const ACTS = {
		linear: { code: 'z', f: x => x, d: () => 1, lo: -Infinity, hi: Infinity },
		sigmoid: { code: 'sigmoid(z)', f: logistic, d: x => logistic(x) * (1 - logistic(x)), lo: 0, hi: 1 },
		tanh: { code: 'tanh(z)', f: Math.tanh, d: x => 1 - Math.tanh(x) ** 2, lo: -1, hi: 1 },
		relu: { code: 'relu(z)', f: x => (x > 0 ? x : 0), d: x => (x > 0 ? 1 : 0), lo: 0, hi: Infinity },
	};
	// Gaussian expectations on a midpoint grid, an even count so that no node
	// sits on ReLU's kink
	function nodes(k, span) {
		const z = new Float64Array(k), w = new Float64Array(k), dz = 2 * span / k;
		let s = 0;
		for (let i = 0; i < k; i++) { z[i] = -span + (i + 0.5) * dz; w[i] = Math.exp(-z[i] * z[i] / 2); s += w[i]; }
		for (let i = 0; i < k; i++) w[i] /= s;
		return { z, w };
	}
	// fine for one variable, and a square grid for two
	const Q = nodes(120, 8), Q2 = nodes(40, 6);
	// [E φ(√q z)², E φ′(√q z)²]
	function moments(act, q) {
		const s = Math.sqrt(q);
		let ef = 0, ed = 0;
		for (let i = 0; i < Q.z.length; i++) {
			const x = s * Q.z[i], f = act.f(x), d = act.d(x);
			ef += Q.w[i] * f * f;
			ed += Q.w[i] * d * d;
		}
		return [ef, ed];
	}
	// E φ(u)φ(v) for (u, v) ~ N(0, q [[1, c], [c, 1]])
	function cross(act, q, c) {
		c = within(c, [-1, 1]);
		const s = Math.sqrt(q), r = Math.sqrt(1 - c * c), { z, w } = Q2;
		let e = 0;
		for (let i = 0; i < z.length; i++) {
			let inner = 0;
			for (let j = 0; j < z.length; j++) inner += w[j] * act.f(s * (c * z[i] + r * z[j]));
			e += w[i] * act.f(s * z[i]) * inner;
		}
		return e;
	}
	// the length map q ↦ σw² E φ(√q z)² + σb²'s fixed point from q = 1, Infinity
	// where the length grows without end, as it does more slowly than any test
	// on its size can catch at linear's σw² = 1 or ReLU's σw² = 2 with a bias,
	// and 0 where with no bias it falls to 0 as slowly, as tanh's does at σw² = 1
	function qStar(act, w, b) {
		let q = 1;
		for (let k = 0; k < 4000; k++) {
			const next = w * moments(act, q)[0] + b;
			if (!(next < 1e8)) return Infinity;
			if (Math.abs(next - q) < 1e-13 * Math.max(1, q)) return next;
			q = next;
		}
		return w * moments(act, q)[0] + b > q ? Infinity : b ? q : 0;
	}
	// the correlation map c ↦ (σw² E φ(u)φ(v) + σb²)/q's stable fixed point at
	// length q, from c = 0.5, with u and v of the variance the activation reads
	function cStar(act, w, b, q, reads = q) {
		let c = 0.5;
		for (let k = 0; k < 2000; k++) {
			const next = (w * cross(act, reads, c) + b) / q;
			if (Math.abs(next - c) < 1e-12) return next;
			c = next;
		}
		return c;
	}
	// q* and χ₁ = σw² E φ′(√q z)² at q*: the slope of the correlation map at
	// c = 1, and the factor a nearby pair's squared distance gains a layer. A
	// length that runs off is a linear or ReLU stack's, whose χ does not depend on q.
	// Under a norm the activation reads ẑ of variance 1 whatever q, so q* is the length
	// map's one step from 1, and χ₁ is over q*, as the norm divides by √q
	function fixedPoints(act, w, b, normed) {
		if (normed) {
			const [ef, ed] = moments(act, 1), q = w * ef + b, chi = q > 0 ? w * ed / q : 0;
			return { q, chi };
		}
		const q = qStar(act, w, b), chi = w * moments(act, isFinite(q) ? q : 1)[1];
		return { q, chi };
	}

	// ---- the network ----
	const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
	// a direction scaled to squared length N, so of unit variance a unit
	const toN = x => { const s = Math.sqrt(N / dot(x, x)); return x.map(y => s * y); };
	// normals from a seeded uniform, so the weights are the same every time, by
	// Box-Muller, both of each pair
	function normals(u) {
		let spare = null;
		return () => {
			if (spare !== null) { const s = spare; spare = null; return s; }
			const r = Math.sqrt(-2 * Math.log(1 - u())), t = 2 * Math.PI * u();
			spare = r * Math.sin(t);
			return r * Math.cos(t);
		};
	}
	// an n × n matrix with orthonormal rows: Gram-Schmidt on Gaussian rows, which
	// is Haar's measure
	function orthogonal(n, gauss) {
		const m = Float64Array.from({ length: n * n }, gauss);
		for (let i = 0; i < n; i++) {
			for (let k = 0; k < i; k++) {
				let d = 0;
				for (let j = 0; j < n; j++) d += m[i * n + j] * m[k * n + j];
				for (let j = 0; j < n; j++) m[i * n + j] -= d * m[k * n + j];
			}
			let s = 0;
			for (let j = 0; j < n; j++) s += m[i * n + j] ** 2;
			for (let j = 0; j < n; j++) m[i * n + j] /= Math.sqrt(s);
		}
		return m;
	}
	// a convolution's weights as the N × N matrix they make: CONV.channels
	// channels of N / CONV.channels positions, a kernel of CONV.size drawn entry by
	// entry between each pair of channels slid round the positions, so that a unit
	// reads CONV.channels × CONV.size of the N and every other entry is 0. What
	// is not 0 has variance N over that fan-in, which affine's σw/√N makes σw² over it
	const CONV = { channels: 4, size: 3 };
	function convolution(entry) {
		const { channels, size } = CONV, places = N / channels, reach = (size - 1) / 2, gain = Math.sqrt(N / (channels * size)), m = new Float32Array(N * N);
		for (let out = 0; out < channels; out++) for (let inp = 0; inp < channels; inp++) for (let k = 0; k < size; k++) {
			const w = gain * entry();
			for (let place = 0; place < places; place++) m[(out * places + place) * N + inp * places + (place + k - reach + places) % places] = w;
		}
		return m;
	}
	// a convolution drawn delta-orthogonal (Xiao et al. 2018): its centre tap a random rotation of the
	// channels, the same at every position, and every other tap 0, so that the layer is a rotation too
	function delta(gauss) {
		const { channels } = CONV, places = N / channels, q = orthogonal(channels, gauss), m = new Float32Array(N * N);
		for (let out = 0; out < channels; out++) for (let inp = 0; inp < channels; inp++) for (let place = 0; place < places; place++)
			m[(out * places + place) * N + inp * places + place] = Math.sqrt(N) * q[out * channels + inp];
		return m;
	}
	// the draws, each an entry of unit variance, and what the status bar calls them; orthogonal draws the
	// matrix at once, times √N so that its entries have unit variance as the others' do
	const DRAWN = {
		gauss: { label: 'Gaussian', entry: gauss => gauss },
		uniform: { label: 'uniform', entry: (gauss, u) => () => Math.sqrt(3) * (2 * u() - 1) },
		orth: { label: 'orthogonal' },
	};
	// the layers, a layer's N × N matrix from a draw
	const WIRINGS = {
		dense: (draw, entry, gauss) => (draw === 'orth' ? Float32Array.from(orthogonal(N, gauss), x => x * Math.sqrt(N)) : Float32Array.from({ length: N * N }, entry)),
		conv: (draw, entry, gauss) => (draw === 'orth' ? delta(gauss) : convolution(entry)),
	};
	// each pair's seed, initialiser.exe's first for Gaussian and orthogonal dense layers
	const SEEDS = { 'gauss dense': 1064, 'orth dense': 1071, 'uniform dense': 1069, 'gauss conv': 1077, 'uniform conv': 1083, 'orth conv': 1089 };
	const weightsLabel = () => (S.wiring === 'conv' ? `${S.draw === 'orth' ? 'delta-orthogonal' : DRAWN[S.draw].label} conv weights, ${CONV.channels} channels, kernel ${CONV.size}` : `${DRAWN[S.draw].label} dense weights`);
	// every layer's weights and biases, the ring's two orthogonal directions, the
	// Jacobian's input, and the river's inputs with a row of signs each, drawn
	// once a draw and a layer; σw and σb only scale them. A layer's fan-in is how
	// many of a row's entries are not 0
	function build(draw, wiring) {
		const key = `${draw} ${wiring}`, seed = SEEDS[key], gauss = normals(exeRng(seed)), entry = DRAWN[draw].entry ? DRAWN[draw].entry(gauss, exeRng(seed + 1)) : null;
		const pick = () => Float64Array.from({ length: N }, gauss), Z = [], zb = [];
		for (let l = 0; l < LMAX; l++) {
			Z.push(WIRINGS[wiring](draw, entry, gauss));
			zb.push(Float32Array.from({ length: N }, gauss));
		}
		const u = toN(pick()), v = pick(), along = dot(u, v) / N, x = typical(Z[0], [toN(pick()), ...others(seed)]);
		const rows = Float64Array.from({ length: ROWS * N }, gauss), signs = Float64Array.from({ length: ROWS * N }, () => (gauss() < 0 ? -1 : 1));
		const fanIn = Z[0].slice(0, N).filter(z => z).length;
		// the loss's gradient at the last layer's a for the river's inputs, drawn after the rest so that it leaves them as they were
		const top = Float64Array.from({ length: ROWS * N }, gauss);
		return { key, fanIn, Z, zb, u, v: toN(v.map((y, j) => y - along * u[j])), x, rows, signs, top };
	}
	// the one input: of a few draws, the one whose first sums have the mean square nearest their variance, so that the
	// sums a term at a time are a fair picture of it. The rest come from normals of their own and leave every other draw as it was
	const DRAWS = 24;
	function others(seed) {
		const gauss = normals(exeRng(seed + 2));
		return Array.from({ length: DRAWS - 1 }, () => toN(Float64Array.from({ length: N }, gauss)));
	}
	function typical(Z, draws) {
		const off = x => Math.abs(meanSq(Array.from({ length: N }, (_, i) => dot(x, Z.subarray(i * N, (i + 1) * N)))) / N - 1);
		return draws.reduce((best, x) => (off(x) < off(best) ? x : best));
	}
	// the norms, each over a row's N sums, as PyTorch's start: γ = 1 and β = 0, and
	// their eps, nn.RMSNorm's float32's own. LayerNorm takes the mean off, then
	// both divide by the root mean square of what is left
	const NORMS = {
		layer: { label: 'LayerNorm', centres: true, eps: 1e-5 },
		rms: { label: 'RMSNorm', centres: false, eps: 2 ** -23 },
	};
	// a row's centre and the scale the norm divides by
	function measure(h, o, norm) {
		let mean = 0, sq = 0;
		if (norm.centres) for (let j = 0; j < N; j++) mean += h[o + j] / N;
		for (let j = 0; j < N; j++) sq += (h[o + j] - mean) ** 2 / N;
		return [mean, Math.sqrt(sq + norm.eps)];
	}
	// m rows of N sums normalised, ẑ, or the sums as they are with no norm
	function normalise(h) {
		const norm = NORMS[S.norm];
		if (!norm) return h;
		const out = new Float64Array(h.length);
		for (let o = 0; o < h.length; o += N) {
			const [mean, s] = measure(h, o, norm);
			for (let j = 0; j < N; j++) out[o + j] = (h[o + j] - mean) / s;
		}
		return out;
	}
	// layer l's affine map on m rows of N: a Zₗ x + bs zbₗ, a = σw/√N
	function affine(l, inp, m) {
		const a = Math.sqrt(S.w / N), bs = Math.sqrt(S.b), Z = net.Z[l], zb = net.zb[l], out = new Float64Array(m * N);
		for (let b = 0; b < m; b++) {
			const o = b * N;
			for (let i = 0; i < N; i++) {
				const zi = i * N;
				let acc = 0;
				for (let j = 0; j < N; j++) acc += Z[zi + j] * inp[o + j];
				out[o + i] = a * acc + bs * zb[i];
			}
		}
		return out;
	}
	// K inputs u cos θ + v sin θ round a great circle of unit variance a unit,
	// each layer's K rows of N
	function ring() {
		const act = ACTS[S.act], x = new Float64Array(K * N), H = new Array(S.L + 1);
		for (let k = 0; k < K; k++) {
			const th = 2 * Math.PI * k / K, c = Math.cos(th), s = Math.sin(th);
			for (let j = 0; j < N; j++) x[k * N + j] = c * net.u[j] + s * net.v[j];
		}
		H[1] = affine(0, x, K);
		for (let l = 2; l <= S.L; l++) H[l] = affine(l - 1, normalise(H[l - 1]).map(act.f), K);
		return H;
	}
	// the river's first m inputs, standard normals, each layer's m rows of N. A
	// stack of 64 units strays far from the mean that mean field speaks of,
	// ReLU's most, and many inputs through it stray together. So each input
	// meets every layer under signs of its own on what the layer takes in, which
	// flips the signs of the weights' columns: a draw as likely as the one made,
	// and the rows pool nearly as if each had a stack of its own
	const signed = (a, f) => a.map((x, i) => f(x) * net.signs[i]);
	function pass(m) {
		const act = ACTS[S.act], H = new Array(S.L + 1);
		H[1] = affine(0, signed(net.rows.subarray(0, m * N), ACTS.linear.f), m);
		for (let l = 2; l <= S.L; l++) H[l] = affine(l - 1, signed(normalise(H[l - 1]), act.f), m);
		return H;
	}
	// one input through the stack as it is, with no signs: each layer's N sums
	function single() {
		const act = ACTS[S.act], H = new Array(S.L + 1);
		H[1] = affine(0, net.x, 1);
		for (let l = 2; l <= S.L; l++) H[l] = affine(l - 1, normalise(H[l - 1]).map(act.f), 1);
		return H;
	}
	// the backward pass over the river's inputs, whose sums are H: a loss's gradient arrives at the last
	// layer's a, drawn standard normal input by input and unit by unit, as mean field takes it, apart from
	// the forward pass (Schoenholz et al. 2017). Each layer passes it back through the gate, φ′(ẑ) ∂ℓ/∂a,
	// then the norm's own Jacobian, which is symmetric, to δ = ∂ℓ/∂z, then down W's columns, under the
	// input's signs, to the layer below's ∂ℓ/∂a. Kept by layer are the gradients at a, past the gate (n)
	// and at z. The one input has the same with no signs
	function backward(H, top, signs) {
		const act = ACTS[S.act], G = { a: [], n: [], z: [] };
		let ga = top;
		for (let l = S.L; l >= 1; l--) {
			const n = normalise(H[l]);
			G.a[l] = ga;
			G.n[l] = ga.map((x, i) => act.d(n[i]) * x);
			G.z[l] = NORMS[S.norm] ? normBack(H[l], n, G.n[l]) : G.n[l];
			ga = affineT(l - 1, G.z[l], ga.length / N);
			if (signs) for (let i = 0; i < ga.length; i++) ga[i] *= signs[i];
		}
		G.a[0] = ga;
		return G;
	}
	// layer l's map back on m rows of N: a Zₗᵀ δ, a = σw/√N
	function affineT(l, d, m) {
		const a = Math.sqrt(S.w / N), Z = net.Z[l], out = new Float64Array(m * N);
		for (let b = 0; b < m; b++) {
			const o = b * N;
			for (let i = 0; i < N; i++) {
				const di = a * d[o + i], zi = i * N;
				if (di) for (let j = 0; j < N; j++) out[o + j] += Z[zi + j] * di;
			}
		}
		return out;
	}
	// the norm's Jacobian at rows of sums h, n their normalised values, on g row by row:
	// (g − n (n · g) / N) / s for RMSNorm, and for LayerNorm with g's mean taken off g first
	function normBack(h, n, g) {
		const norm = NORMS[S.norm], out = new Float64Array(g.length);
		for (let o = 0; o < g.length; o += N) {
			const s = measure(h, o, norm)[1];
			let mean = 0, along = 0;
			for (let j = 0; j < N; j++) { mean += g[o + j] / N; along += n[o + j] * g[o + j] / N; }
			for (let j = 0; j < N; j++) out[o + j] = (g[o + j] - (norm.centres ? mean : 0) - n[o + j] * along) / s;
		}
		return out;
	}
	// the ring's length, Σ |h(θₖ₊₁) − h(θₖ)|, in units of √N
	function ringLength(h) {
		let s = 0;
		for (let k = 0; k < K; k++) {
			const p = k * N, q = ((k + 1) % K) * N;
			let d = 0;
			for (let j = 0; j < N; j++) d += (h[p + j] - h[q + j]) ** 2;
			s += Math.sqrt(d / N);
		}
		return s;
	}
	// the singular values of ∂hᴸ/∂h¹ at one input. J = Wᴸ Dᴸ⁻¹ ⋯ W² D¹ with
	// Dˡ = diag φ′(hˡ), built a layer at a time, then one-sided Jacobi (Hestenes);
	// rounding in J leaves any σ under about 10⁻¹² of the largest as noise. As
	// Pennington et al. (2017) take it, the input is scaled so that the signal
	// starts at its fixed point q*, where every layer passes back the same χ₁; at
	// q* = 0 that is the input's limit at 0, where every φ′ is φ′(0). A
	// norm adds its own Jacobian before each D: (I − 11ᵀ/N − ẑẑᵀ/N) / s for
	// LayerNorm and (I − ẑẑᵀ/N) / s for RMSNorm, s the scale it divides by
	function jacobian(qs) {
		const act = ACTS[S.act], a = Math.sqrt(S.w / N), norm = NORMS[S.norm];
		const scale = isFinite(qs) && qs > S.b ? Math.sqrt((qs - S.b) / S.w) : qs === 0 ? 0 : 1;
		let h = affine(0, net.x.map(x => scale * x), 1), J = new Float64Array(N * N);
		for (let i = 0; i < N; i++) J[i * N + i] = 1;
		for (let l = 2; l <= S.L; l++) {
			const Z = net.Z[l - 1], dJ = new Float64Array(N * N), next = new Float64Array(N * N), n = normalise(h);
			if (norm) {
				const s = measure(h, 0, norm)[1], mean = new Float64Array(N), along = new Float64Array(N);
				for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { mean[j] += J[i * N + j] / N; along[j] += n[i] * J[i * N + j] / N; }
				for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
					J[i * N + j] = (J[i * N + j] - (norm.centres ? mean[j] : 0) - n[i] * along[j]) / s;
				}
			}
			for (let i = 0; i < N; i++) { const d = act.d(n[i]); for (let j = 0; j < N; j++) dJ[i * N + j] = d * J[i * N + j]; }
			for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
				const z = a * Z[i * N + k];
				for (let j = 0; j < N; j++) next[i * N + j] += z * dJ[k * N + j];
			}
			J = next;
			h = affine(l - 1, n.map(act.f), 1);
		}
		// columns of J as rows of its transpose, orthogonalised pairwise
		const A = new Float64Array(N * N);
		for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) A[j * N + i] = J[i * N + j];
		for (let sweep = 0; sweep < 40; sweep++) {
			let rotated = false;
			for (let p = 0; p < N - 1; p++) for (let q = p + 1; q < N; q++) {
				let al = 0, be = 0, ga = 0;
				for (let i = 0; i < N; i++) { const x = A[p * N + i], y = A[q * N + i]; al += x * x; be += y * y; ga += x * y; }
				if (Math.abs(ga) <= 1e-15 * Math.sqrt(al * be)) continue;
				rotated = true;
				const zeta = (be - al) / (2 * ga), t = Math.sign(zeta || 1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
				const c = 1 / Math.sqrt(1 + t * t), s = c * t;
				for (let i = 0; i < N; i++) {
					const x = A[p * N + i], y = A[q * N + i];
					A[p * N + i] = c * x - s * y;
					A[q * N + i] = s * x + c * y;
				}
			}
			if (!rotated) break;
		}
		const sv = new Float64Array(N);
		for (let p = 0; p < N; p++) { let s = 0; for (let i = 0; i < N; i++) s += A[p * N + i] ** 2; sv[p] = Math.sqrt(s); }
		return sv;
	}

	// ---- a ring's plane: its top two principal components ----
	// the K rows of N centred, on the top two eigenvectors of their N × N
	// covariance by subspace iteration and a 2 × 2 Rayleigh-Ritz step, in units
	// a unit as ringLength's. Two vectors at once converge however close the
	// top two are, as on a circle, so the test is on the variance their span
	// holds, not on either vector
	function plane2(h) {
		const mean = new Float64Array(N);
		for (let k = 0; k < K; k++) for (let j = 0; j < N; j++) mean[j] += h[k * N + j] / K;
		const X = Float64Array.from(h, (v, i) => v - mean[i % N]), C = new Float64Array(N * N);
		for (let k = 0; k < K; k++) {
			const o = k * N;
			for (let i = 0; i < N; i++) for (let j = i; j < N; j++) C[i * N + j] += X[o + i] * X[o + j];
		}
		let trace = 0;
		for (let i = 0; i < N; i++) {
			trace += C[i * N + i];
			for (let j = 0; j < i; j++) C[i * N + j] = C[j * N + i];
		}
		// a ring that is a point has no plane: its spread is then rounding alone,
		// some 10⁻³² of its size, as when every weight is 0 and a bias is not
		const xy = new Float64Array(2 * K), size = dot(h, h);
		if (!(trace > 1e-24 * size)) return xy;
		const times = v => {
			const out = new Float64Array(N);
			for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < N; j++) s += C[i * N + j] * v[j]; out[i] = s; }
			return out;
		};
		let u = Float64Array.from({ length: N }, (_, j) => Math.sin(1.3 * j + 0.1));
		let v = Float64Array.from({ length: N }, (_, j) => Math.cos(0.7 * j + 0.3));
		let last = 0;
		for (let it = 0; it < 200; it++) {
			const cu = times(u), cv = times(v), held = dot(u, cu) + dot(v, cv);
			// Gram-Schmidt, u first
			const nu = Math.sqrt(dot(cu, cu));
			u = cu.map(x => x / nu);
			const p = dot(u, cv);
			v = cv.map((x, i) => x - p * u[i]);
			const nv = Math.sqrt(dot(v, v));
			v = v.map(x => x / nv);
			if (Math.abs(held - last) < 1e-12 * held) break;
			last = held;
		}
		// the 2 × 2 problem in span(u, v), its eigenvectors the two components
		const cu = times(u), cv = times(v), a = dot(u, cu), b = dot(u, cv), d = dot(v, cv);
		const t = 0.5 * Math.atan2(2 * b, a - d), e1 = u.map((x, i) => Math.cos(t) * x + Math.sin(t) * v[i]), e2 = u.map((x, i) => -Math.sin(t) * x + Math.cos(t) * v[i]);
		for (let k = 0; k < K; k++) {
			let s1 = 0, s2 = 0;
			for (let j = 0; j < N; j++) { s1 += X[k * N + j] * e1[j]; s2 += X[k * N + j] * e2[j]; }
			xy[2 * k] = s1 / Math.sqrt(N);
			xy[2 * k + 1] = s2 / Math.sqrt(N);
		}
		return xy;
	}
	// turn, and mirror if that fits better, a layer's ring onto the layer
	// before's: the orthogonal 2 × 2 R that brings X R closest to P (Procrustes)
	// maximises tr(RᵀM), M = XᵀP, in closed form; a sign flip alone would let
	// two components that are nearly tied spin from layer to layer
	function align(xy, prev) {
		let a = 0, b = 0, c = 0, d = 0;
		for (let k = 0; k < K; k++) {
			const x = xy[2 * k], y = xy[2 * k + 1], px = prev[2 * k], py = prev[2 * k + 1];
			a += x * px; b += x * py; c += y * px; d += y * py;
		}
		const mirror = Math.hypot(a - d, b + c) > Math.hypot(a + d, c - b);
		const t = mirror ? Math.atan2(b + c, a - d) : Math.atan2(c - b, a + d), co = Math.cos(t), si = Math.sin(t);
		for (let k = 0; k < K; k++) {
			const x = xy[2 * k], y = xy[2 * k + 1];
			xy[2 * k] = x * co + y * si;
			xy[2 * k + 1] = mirror ? x * si - y * co : -x * si + y * co;
		}
	}

	// ---- W's ridge: its entries as heights along an axis ----
	// the axes: their values from −range to range in an odd count of bins, so
	// that 0 sits mid-bin, and for W's ridge the height a unit of density stands,
	// as a share of its room: the peak of Xavier's weights 0.6 of it
	const SIGNAL = { range: 4, bins: 121 };                  // z and a
	const WEIGHT = { range: 0.75, bins: 81, scale: 0.19 };   // W
	const TICKS = [-4, -2, 0, 2, 4]; // the values marked along SIGNAL's axis
	const EASE_FROM = 0.7;           // heights ease off from here towards 1, all the room
	const BANDWIDTH = 1.5;           // a kernel's width over spread × count^(−1/5), and its ends in bins
	const KERNEL_MIN = 0.3, KERNEL_MAX = 4;
	const PILE = 8;                  // a bin this many times a typical one's count is a pile
	// a histogram over the axis, each bin's count then spread over its neighbours
	// by a normal kernel. Its width starts from the bins' own spread and their
	// number, as a kernel density's does, and then follows the counts (Abramson
	// 1982): wider where they are thin, narrower where they pile up. A bin that
	// holds many times a typical bin's count is a pile and keeps to itself, and a
	// kernel folds back from a pile or an empty bin as from a wall. So a bell
	// comes out smooth, a point mass stays a needle with the bell beside it whole,
	// and nothing leaks past an edge such as ReLU's 0, sigmoid's 0 and 1 or tanh's ±1
	function ridgeOf(axis, values) {
		const { range, bins, scale } = axis, bw = 2 * range / bins, counts = new Float64Array(bins), spread = new Float64Array(bins);
		let inside = 0;
		for (let i = 0; i < values.length; i++) {
			const k = Math.floor((values[i] + range) / bw);
			if (k >= 0 && k < bins) { counts[k]++; inside++; }
		}
		// the quartiles the spread is taken from
		let run = 0, q1 = -1, q3 = -1;
		counts.forEach((c, k) => {
			run += c;
			if (q1 < 0 && run >= inside / 4) q1 = k;
			if (q3 < 0 && run >= 3 * inside / 4) q3 = k;
		});
		// a typical entry's bin: three entries in ten sit in a bin that holds fewer
		let typical = 0;
		run = 0;
		for (const k of [...counts.keys()].sort((p, q) => counts[p] - counts[q])) {
			run += counts[k];
			if (run >= 0.3 * inside) { typical = counts[k]; break; }
		}
		const open = k => counts[k] > 0 && counts[k] <= PILE * typical;
		const base = BANDWIDTH * (q3 - q1) / 1.349 * inside ** -0.2;
		for (let k = 0; k < bins; k++) {
			if (!open(k)) { spread[k] += counts[k]; continue; }
			// the count about the bin sets its kernel's width; the first wall either side bounds it
			const near = ((open(k - 1) ? counts[k - 1] : counts[k]) + 2 * counts[k] + (open(k + 1) ? counts[k + 1] : counts[k])) / 4;
			const width = within(base * typical / near, [KERNEL_MIN, KERNEL_MAX]), reach = Math.ceil(3 * width), share = [];
			let left = 1, right = 1, total = 0;
			while (left <= reach && open(k - left)) left++;
			while (right <= reach && open(k + right)) right++;
			for (let j = -reach; j <= reach; j++) {
				const to = j <= -left ? k - 2 * left + 1 - j : j >= right ? k + 2 * right - 1 - j : k + j;
				if (to <= k - left || to >= k + right) continue;
				const weight = Math.exp(-j * j / (2 * width * width));
				share.push([to, weight]);
				total += weight;
			}
			for (const [to, weight] of share) spread[to] += counts[k] * weight / total;
		}
		const unit = scale / (values.length * bw), h = new Float32Array(bins);
		for (let k = 0; k < bins; k++) {
			const d = unit * spread[k];
			h[k] = d <= EASE_FROM ? d : EASE_FROM + (1 - EASE_FROM) * (1 - Math.exp(-(d - EASE_FROM) / (1 - EASE_FROM)));
		}
		return h;
	}

	// ---- state, and what it computes; `at` is the step Run is at, up the layers and in Units back down them ----
	const S = { act: 'sigmoid', norm: 'none', w: 1, b: 0, draw: 'gauss', wiring: 'dense', L: 16, layer: 1, at: 1, view: 'units', beside: 'charts' };
	const last = () => (S.view === 'units' ? 2 * S.L : S.L), layerAt = step => (step <= S.L ? step : 2 * S.L + 1 - step);
	const blend = (x, y, u) => x.map((v, j) => v + (y[j] - v) * u);
	// the clock: step n is under way while tau goes from n − 1 to n, and at rest tau is S.at. A step's beats, as
	// shares of it: up, the ground rolls on, the terms arrive, then the norm and the activation; down, the gate and
	// the terms; and what is left holds the layer, done
	let tau = S.at, move = null, speed = 1;
	const BEAT = { roll: [0, 0.12], sum: [0.1, 0.58], norm: [0.6, 0.68], act: [0.68, 0.8] };
	const BACK = { gate: [0.1, 0.28], sum: [0.33, 0.85] };
	const beat = (u, [a, b]) => ease(within((u - a) / (b - a), [0, 1]));
	const made = l => within(tau - (l - 1), [0, 1]), undone = l => within(tau - (2 * S.L - l), [0, 1]); // how far layer l is, up and down
	function clock(now) {
		if (!move) return;
		const u = within((now - move.t0) / move.ms, [0, 1]);
		tau = move.to - 1 + u;
		if (u >= 1) move = null;
	}
	let net = null, data = null, held = false; // held while the pointer has a slider
	// Units: every layer's sums for the river's inputs and their gradients, each with its second moment, and
	// the one input's of both. What a layer hands on, its sums' spread, its weights' ridge and picture are
	// made when first asked for
	function pooled() {
		const m = held ? DRAG_ROWS : ROWS, H = pass(m), m2 = [];
		for (let l = 1; l <= S.L; l++) m2[l] = meanSq(H[l]);
		const G = backward(H, net.top.slice(0, m * N), net.signs), one = single();
		return {
			H, m2, G, m2b: G.z.map(meanSq), one, oneG: backward(one, net.top.slice(0, N)), rough: held,
			handed: [], summed: [], levelled: [], sent: {}, partial: [], fallen: [], steps: [], entries: [], tiles: [],
		};
	}
	// a line's values over the river's inputs, sorted: the span that holds WIDE
	// of them, the rest left out evenly at its two ends, and QN quantiles
	function spread(values) {
		const sorted = Float64Array.from(values).sort(), n = sorted.length, cut = Math.floor(n * (1 - WIDE) / 2);
		return {
			wide: [sorted[cut], sorted[n - 1 - cut]],
			quant: Float64Array.from({ length: QN }, (_, i) => sorted[Math.floor((i + 0.5) / QN * n)]),
		};
	}
	// a line's values over the river's inputs as the panes draw them: their second moment and their spread,
	// kept without the values themselves
	const outline = values => ({ moment: meanSq(values), ...spread(values) });
	// layer l's sums, the same normalised, ẑˡ, and what it hands on, aˡ = φ(ẑˡ), the input x for layer 0
	const summed = l => (data.summed[l] ||= outline(data.H[l]));
	const levelled = l => (data.levelled[l] ||= outline(normalise(data.H[l])));
	const handed = l => (data.handed[l] ||= outline(l ? normalise(data.H[l]).map(ACTS[S.act].f) : net.rows));
	// and the gradient there on the way back, at a, past the gate or at z
	const sent = (at, l) => (data.sent[at + l] ||= outline(data.G[at][l]));
	// layer l's sums over rows of inputs, a term added at a time and kept every so many
	function accumulate(l, inp, every, keep) {
		const a = Math.sqrt(S.w / N), bs = Math.sqrt(S.b), Z = net.Z[l - 1], sums = inp.map((_, i) => bs * net.zb[l - 1][i % N]), kept = [keep(sums)];
		for (let j = 0; j < N; j++) {
			for (let o = 0; o < inp.length; o += N) for (let i = 0; i < N; i++) sums[o + i] += a * Z[i * N + j] * inp[o + j];
			if ((j + 1) % every === 0) kept.push(keep(sums));
		}
		return kept;
	}
	// what layer l reads of the one input
	const reads = l => (l > 1 ? normalise(data.one[l - 1]).map(ACTS[S.act].f) : net.x);
	// layer l's sums as their terms come in: the one input's after every term, and the river's spread after every PART
	const partial = l => (data.partial[l] ||= {
		one: accumulate(l, reads(l), 1, sums => sums.slice()),
		river: accumulate(l, l > 1 ? signed(normalise(data.H[l - 1]), ACTS[S.act].f) : signed(net.rows.subarray(0, data.H[1].length), ACTS.linear.f), PART, outline),
	});
	// and with `count` of them in
	function adding(l, count) {
		const { one, river } = partial(l);
		const n = Math.floor(count), p = Math.floor(count / PART), u = count / PART - p, [from, to] = [river[p], river[p + 1]];
		return [blend(one[n], one[n + 1], count - n), {
			moment: from.moment + (to.moment - from.moment) * u, wide: blend(from.wide, to.wide, u), quant: blend(from.quant, to.quant, u),
		}];
	}
	// the one input's gradient at the a under layer l as its terms come in, down W's columns, after every term
	const fallen = l => (data.fallen[l] ||= data.oneG.z[l].reduce((kept, dz, i) => {
		const sums = kept[kept.length - 1], row = net.Z[l - 1].subarray(i * N, (i + 1) * N);
		kept.push(sums.map((v, j) => v + Math.sqrt(S.w / N) * row[j] * dz));
		return kept;
	}, [new Float64Array(N)]));
	// and with `count` of them in; the river's spread is taken to grow as the root of how many there are
	function falling(l, count) {
		const all = data.oneG.a[l - 1], { moment, wide, quant } = sent('a', l - 1);
		if (count >= N) return [all, { moment, wide, quant }];
		const share = count / N, scale = x => x * Math.sqrt(share), kept = fallen(l), n = Math.floor(count);
		return [blend(kept[n], kept[n + 1], count - n), { moment: moment * share, wide: wide.map(scale), quant: quant.map(scale) }];
	}
	// the ridge of layer l's weights as its sums use them, σw/√N times each entry that is not 0
	const entries = l => (data.entries[l] ||= ridgeOf(WEIGHT, Float32Array.from(net.Z[l - 1].filter(z => z), z => Math.sqrt(S.w / N) * z)));
	// Shape: each layer's ring on its plane, its length against √χ a layer, and
	// the Jacobian's singular values
	function shape(chi, fp) {
		const H = ring(), rings = [], len = [], guide = [];
		for (let l = 1; l <= S.L; l++) {
			rings[l] = plane2(H[l]);
			if (l > 1) align(rings[l], rings[l - 1]);
			len[l] = ringLength(H[l]);
		}
		// √χ a layer, χ at each layer's own q, from layer 1's length
		guide[1] = len[1];
		for (let l = 2; l <= S.L; l++) guide[l] = guide[l - 1] * Math.sqrt(chi[l - 1]);
		// in chaos, the most K points can span: each step √(2q*(1 − c*)) a unit
		// c = 1 is stable up to χ₁ = 1, which rounding can put a hair above 1
		const c = isFinite(fp.q) && fp.chi > 1 + 1e-9 ? cStar(ACTS[S.act], S.w, S.b, fp.q, NORMS[S.norm] ? 1 : fp.q) : 1;
		const ceiling = c < 0.99 ? K * Math.sqrt(2 * fp.q * (1 - c)) : NaN;
		let reach = 0;
		for (const xy of rings.slice(1)) for (let k = 0; k < K; k++) reach = Math.max(reach, Math.hypot(xy[2 * k], xy[2 * k + 1]));
		return { rings, len, guide, ceiling, reach, sv: jacobian(fp.q) };
	}
	// mean field's q by layer from unit inputs, χ at each layer's q, the fixed points, and the view's own.
	// Under a norm the activation reads ẑ of variance 1 at every layer, and χ is over the q the norm divides by.
	// Back from the top, E δ² is the last layer's gate, E φ′², and then gains χ a layer going down (qb)
	function compute() {
		if (!net || net.key !== `${S.draw} ${S.wiring}`) net = build(S.draw, S.wiring);
		const act = ACTS[S.act], norm = NORMS[S.norm], q = [], chi = [], gate = [], qb = [];
		q[1] = S.w + S.b;
		for (let l = 1; l <= S.L; l++) {
			const [ef, ed] = moments(act, norm ? 1 : q[l]);
			gate[l] = !norm ? ed : q[l] > 0 ? ed / q[l] : 0;
			chi[l] = S.w * gate[l];
			q[l + 1] = S.w * ef + S.b;
		}
		qb[S.L] = gate[S.L];
		for (let l = S.L - 1; l >= 1; l--) qb[l] = chi[l] * qb[l + 1];
		const fp = fixedPoints(act, S.w, S.b, norm);
		data = { view: S.view, q, qb, fp, ...(S.view === 'units' ? pooled() : shape(chi, fp)) };
	}

	// ---- a pane's furniture ----
	function path(cx, points) {
		cx.beginPath();
		points.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
	}
	// words along the baseline y from x, each in its colour and perhaps a face of its own
	function keyed(cx, keys, x, y, gap = 10) {
		cx.textAlign = 'left';
		for (const [colour, text, font = FONT] of keys) {
			cx.font = font;
			cx.fillStyle = colour;
			cx.fillText(text, x, y);
			x += cx.measureText(text).width + gap;
		}
	}
	// how wide such a row is
	const span = (cx, keys, gap) => keys.reduce((wide, [, text, font = FONT]) => { cx.font = font; return wide + cx.measureText(text).width + gap; }, -gap);
	// its heading: the title in bold, and what goes beside it
	const heading = (cx, title, ...beside) => keyed(cx, [['#000000', title, BOLD], ...beside], 10, 17);
	// a chart's frame, and the numbers under it with its axis's letter at the end
	function boxed(cx, x, y, wide, tall) {
		cx.strokeStyle = INK.line;
		cx.lineWidth = 1;
		cx.strokeRect(x - 0.5, y - 0.5, wide + 1, tall + 1);
	}
	function axis(cx, marks, y, name, end, align = 'right') {
		cx.font = FONT;
		for (const [text, x] of marks) label(cx, text, x, y, 'center', INK.soft);
		if (!name) return;
		cx.font = 'italic ' + FONT;
		label(cx, name, end, y, align, INK.sign);
		cx.font = FONT;
	}

	// ---- Units: three layers on a ground that turns ----
	// value across (u), the layers away from the input (v). A line
	// is a layer's z or a, a dot a unit of the one input, the input nearest.
	// The ground between two lines takes on their two colours as it goes, as
	// deep as the river's values lie densely there. Between a layer's z and a
	// each unit slides along its own path, so the river there is what the
	// activation does, exactly; between an a line and the next z the weights mix
	// the units rather than move them, so there the one fades into the other.
	// Over it: the ringed unit's terms and its path through every line. Under it,
	// and on to the pane's right edge, a stripe an operation, in its colour, and
	// on the stripes the operations on a rail, each a circle that fills as it
	// happens, × with the layer's W lying next to it
	// it opens square on and from straight above
	const ground = { yaw: 0, pitch: Math.PI / 2 };
	// layers, half the value axis, the a to z gap, the z to a, whose middle a norm's ẑ takes, and how far past the
	// near end a line is still drawn as the ground rolls
	const FLOOR = { shown: 3, half: 2.3, gap: 1.25, rise: 0.9, edge: 0.65 };
	const GROUND_PAD = { l: 92, r: 30, t: 84, b: 30 };   // l for the lines' names and mean squares, t clear of the keys
	// how far out from a line's end those are, and how far over the far line's their heading is
	const MARGIN = { name: 8, value: 34, head: 24 };
	// the ground's white: how far past the lines it goes, and how much of the stripes it hides
	const SLAB = { side: 0.14, near: 0.14, far: 0.3, white: 0.78 };
	// W's: its side, out from the lines' ends, its ridge's height, the entry drawn darkest
	const SHEET = { side: 0.85, aside: 0.72, tall: 0.2, full: 0.4 };
	// the circles': out from the lines' ends, their size, and the most it is of the way to the next
	const RAIL = { aside: 0.32, r: 8.5, apart: 0.46, line: '#a7a1ab' };
	// how far a stripe goes, past the pane's edge however the ground is turned, and how strong it is
	const STRIPE = { far: 14, tint: 0.11 };
	// the river: strips a gap; a cell as deep as 1 − e^(−density / scale) of most of the way from the paper to its
	// colour; the counts lightly smoothed across the bins; and the shares of that a gap the weights mix keeps, and one
	// the gradient has yet to reach
	const RIVER = { steps: 8, scale: 0.22, most: 0.42, smooth: [1, 2, 3, 2, 1], mixed: 0.8, ghost: 0.4 };
	const TENTHS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
	const LETTER = { input: 'x', sum: 'z', norm: 'ẑ', out: 'a', back: 'δa', slope: 'δẑ', gated: 'δz' };
	// what the activation reads, the sums or the sums normalised, and its code written so
	const reading = () => (NORMS[S.norm] ? 'ẑ' : 'z');
	const coded = act => act.code.replace('z', reading());
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
	// the ringed unit, and each dot drawn with its unit, for the pointer to pick
	let picked = 0, spots = [];
	// what was last drawn, a line a slot, the ease from it if one is under way, and whether the next frame is to start one
	let laid = null, glide = null, eased = false;
	// an orthographic view of a floor, value across (u) and depth (v): turned by
	// yaw about the upright and tilted by pitch, then scaled and placed so that
	// the given points fit the pane inside its padding
	function sight(cam, points, pad, W, H) {
		const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), sp = Math.sin(cam.pitch);
		const flat = (u, v) => [u * cy - v * sy, (v * cy + u * sy) * sp];
		const at = points.map(point => flat(...point)), xs = at.map(c => c[0]), ys = at.map(c => c[1]);
		const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
		const w = W - pad.l - pad.r, h = H - pad.t - pad.b, s = Math.min(w / (x1 - x0), h / (y1 - y0));
		const ox = pad.l + (w - s * (x1 - x0)) / 2 - s * x0, oy = pad.t + (h - s * (y1 - y0)) / 2 + s * y1;
		return (u, v) => { const [x, y] = flat(u, v); return [ox + s * x, oy - s * y]; };
	}
	// layer l as far as the clock has made it: its sums with the terms that are in, then the norm and the activation each
	// sliding the units on to the next line
	function rise(l, v, reads, line) {
		const u = made(l), count = N * beat(u, BEAT.sum), norm = NORMS[S.norm], levels = norm ? beat(u, BEAT.norm) : 0, acts = beat(u, BEAT.act);
		const z = data.one[l], hat = normalise(z), pair = FLOOR.rise / (norm ? 2 : 1);
		return {
			l, reads, count,
			sums: line('sum', l, v, ...(count < N ? adding(l, count) : [z, summed(l)]), u > 0),
			level: norm ? line('norm', l, v + pair, blend(z, hat, levels), levelled(l), levels > 0, v + pair * levels) : null,
			out: line('out', l, v + (norm ? 2 : 1) * pair, blend(hat, hat.map(ACTS[S.act].f), acts), handed(l), acts > 0, v + (norm ? 1 : 0) * pair + pair * acts),
		};
	}
	// the gradient on its way back over the same lines, each a ghost of the signal until it is reached: at a, then slid
	// through the gate, and the norm, on to z's line, and from there summed a term at a time into the a below
	function descend(lines, rows) {
		const { a, n, z } = data.oneG;
		const turn = (q, kind, values, { moment, wide, quant }, from = q, u = 1) =>
			Object.assign(q, { kind, values, moment, wide, quant, ghost: false, v: from.home + (q.home - from.home) * u });
		for (const q of lines) q.ghost = true;
		for (const row of rows) {
			const { l, reads, sums, level, out } = row, u = undone(l), gate = beat(u, BACK.gate);
			row.gate = gate;
			row.count = N * beat(u, BACK.sum);
			if (l === S.L || undone(l + 1) >= 1) turn(out, 'back', a[l], sent('a', l));
			if (gate && level) {
				const first = Math.min(1, 2 * gate), second = 2 * gate - 1;
				turn(level, 'slope', blend(a[l], n[l], first), sent('n', l), out, first);
				if (second > 0) turn(sums, 'gated', blend(n[l], z[l], second), sent('z', l), level, second);
			} else if (gate) turn(sums, 'gated', blend(a[l], z[l], gate), sent('z', l), out, gate);
			if (row.count) turn(reads, 'back', ...falling(l, row.count));
		}
	}
	// this frame's scene: the view, fitted to the ground and the sheets beside it, and the lines and layers in it.
	// A line has what it holds, its values for the one input, how far from the input it lies and will rest (v,
	// home), its second moment and its spread over the river's inputs, whether it is made yet (there), whether its
	// layer is the bold one, and how much of it shows (seen). A layer has its two lines, z and a, with ẑ between
	// them under a norm, the line it reads, and how many of its terms are in
	function scene(cv) {
		const { cx, W, H } = fitCanvas(cv), act = ACTS[S.act], R = SIGNAL.range, { shown, half, gap, rise: high } = FLOOR, out = half + SHEET.aside + SHEET.side;
		const pitch = gap + high, deep = shown * pitch, down = tau > S.L;
		const project = sight(ground, [[-half, 0], [out, 0], [-half, deep], [out, deep]], GROUND_PAD, W, H);
		const across = value => within(value, [-R, R]) / R * half;
		// the ground rolls as a step begins, so that the layer being made is the last of those shown, or coming down the first
		const step = Math.max(1, Math.ceil(tau)), bold = layerAt(step);
		const rolled = n => within(n <= S.L ? n - shown : layerAt(n) - 1, [0, S.L - shown]);
		const back = rolled(step - 1) + (rolled(step) - rolled(step - 1)) * beat(tau - step + 1, BEAT.roll), near = Math.floor(back);
		const place = l => (l - 1 - back) * pitch;
		const line = (kind, l, home, values, { moment, wide, quant }, there = true, v = home) =>
			({ kind, l, home, v, values, moment, wide, quant, there, ghost: false, mixes: kind === 'sum', bold: l === bold, seen: 1 });
		const given = near > 0
			? line('out', near, place(near + 1), normalise(data.one[near]).map(act.f), handed(near))
			: line('input', 0, place(1), net.x, handed(0));
		const rows = [];
		for (let l = near + 1; l <= S.L && place(l) + pitch < deep + 0.02; l++) rows.push(rise(l, place(l) + gap, rows.length ? rows[rows.length - 1].out : given, line));
		const stacked = () => [given, ...rows.flatMap(r => [r.sums, ...(r.level ? [r.level] : []), r.out])];
		if (down) descend(stacked(), rows);
		// a button's change eases each line in from what its slot last drew. A norm's line comes out of the sums' it is
		// made from, and once the norm is off goes back into them
		const places = () => ['given', ...rows.flatMap((r, i) => ['z', ...(r.level ? ['ẑ'] : []), 'a'].map(k => k + i))];
		const held = from => from && places().every(k => from[k] || from[k.replace('ẑ', 'z')]);
		if (eased) {
			const from = laid, known = held(from) && !reduced.matches;
			const leaves = known && !NORMS[S.norm] && from.ẑ0, comes = known && NORMS[S.norm] && !from.ẑ0;
			glide = known ? { from, leaves, t0: performance.now(), ms: leaves || comes ? SPLIT_MS : GLIDE_MS } : null;
		}
		eased = false;
		// stepped on while it eases, to lines it has not drawn, it is there at once
		if (glide && !held(glide.from)) glide = null;
		const e = glide ? ease(Math.min(1, (performance.now() - glide.t0) / glide.ms)) : 1;
		if (glide && glide.leaves) for (const r of rows) r.level = { ...r.sums, kind: r.sums.kind === 'gated' ? 'slope' : 'norm', mixes: false, seen: 0 };
		const lines = stacked(), KEYS = ['values', 'wide', 'quant'], HELD = ['v', 'home', 'seen'];
		places().forEach((name, i) => {
			const k = lines[i];
			if (glide) {
				const was = glide.from[name] || { ...glide.from[name.replace('ẑ', 'z')], seen: 0 };
				for (const key of KEYS) k[key] = blend(was[key], k[key], e);
				for (const key of HELD) k[key] = was[key] + (k[key] - was[key]) * e;
			}
			k.at = Array.from(k.values, value => project(across(value), k.v));
		});
		laid = {};
		places().forEach((name, i) => { if (lines[i].seen) laid[name] = Object.fromEntries([...KEYS, ...HELD].map(key => [key, lines[i][key]])); });
		if (e >= 1) glide = null;
		cx.font = FONT;
		cx.lineJoin = 'round';
		return { cx, W, act, R, half, deep, project, across, down, rows, lines, live: lines.filter(k => k.there && !k.ghost) };
	}
	// how densely QN quantiles lie in each of SIGNAL's bins, lightly smoothed, as a share of the deepest the colour goes
	function density(q) {
		const { range, bins } = SIGNAL, bw = 2 * range / bins, counts = new Float64Array(bins), out = new Float64Array(bins);
		const k = RIVER.smooth, r = (k.length - 1) / 2, sum = k.reduce((a, b) => a + b, 0);
		for (const value of q) {
			const b = Math.floor((value + range) / bw);
			if (b >= 0 && b < bins) counts[b]++;
		}
		for (let b = 0; b < bins; b++) {
			let acc = 0;
			for (let j = -r; j <= r; j++) acc += (counts[b + j] || 0) * k[j + r];
			out[b] = 1 - Math.exp(-acc / sum / (QN * bw) / RIVER.scale);
		}
		return out;
	}
	// the river, a strip at a time from the input up: exact where the norm or the activation moves each
	// unit, its quantiles carried across; faded from one line to the next where the weights mix them
	function river({ cx, project, half, lines }) {
		const { bins } = SIGNAL, bw = 2 * half / bins, own = lines.map(k => density(k.quant));
		for (let i = 0; i + 1 < lines.length; i++) {
			const a = lines[i], b = lines[i + 1], moved = !b.mixes, from = rgb(KIND[a.kind]), to = rgb(KIND[b.kind]);
			// none between a line and one not made yet, one rolled past the near end, or one the gradient has reached and one it has not
			if (!a.there || !b.there || a.v < -FLOOR.edge || a.ghost !== b.ghost) continue;
			const most = RIVER.most * (a.ghost ? RIVER.ghost : 1);
			for (let t = 0; t < RIVER.steps; t++) {
				const f = (t + 0.5) / RIVER.steps, colour = from.map((c, j) => Math.round(c + (to[j] - c) * f));
				const d = moved ? density(a.quant.map((x, j) => x + (b.quant[j] - x) * f)) : own[i].map((x, j) => RIVER.mixed * (x + (own[i + 1][j] - x) * f));
				const v0 = a.v + (b.v - a.v) * t / RIVER.steps, v1 = a.v + (b.v - a.v) * (t + 1) / RIVER.steps;
				for (let k = 0; k < bins; k++) {
					if (d[k] < 0.02) continue;
					const u0 = -half + k * bw, u1 = u0 + bw;
					cx.fillStyle = `rgba(${colour.join(', ')}, ${(most * d[k]).toFixed(3)})`;
					path(cx, [project(u0, v0), project(u1, v0), project(u1, v1), project(u0, v1)]);
					cx.fill();
				}
			}
		}
	}
	// the river's flow lines: each tenth of the values from the input up, rank to rank, straight where the
	// norm or the activation moves the units and dotted where the weights mix them and a rank is all that carries over
	function flow({ cx, project, across, live }) {
		cx.strokeStyle = 'rgba(60, 50, 40, 0.3)';
		cx.lineWidth = 0.7;
		for (const share of TENTHS) {
			const at = live.map(k => project(across(k.quant[Math.floor(share * QN)]), k.v));
			for (let i = 0; i + 1 < live.length; i++) {
				cx.setLineDash(live[i + 1].mixes ? [1, 2.5] : []);
				path(cx, [at[i], at[i + 1]]);
				cx.stroke();
			}
		}
		cx.setLineDash([]);
	}
	// the values marked under the first line, and 0 from the first line to the last
	function ticks({ cx, project, across, deep }) {
		cx.lineWidth = 1;
		cx.strokeStyle = INK.grid;
		path(cx, [project(0, 0), project(0, deep)]);
		cx.stroke();
		cx.strokeStyle = INK.frame;
		cx.fillStyle = INK.text;
		cx.textAlign = 'center';
		for (const value of TICKS) {
			const [x, y] = project(across(value), 0);
			path(cx, [[x, y], [x, y + 3]]);
			cx.stroke();
			cx.fillText(tickText(value), x, y + 21);
		}
	}
	// a layer's weights as a picture, a pixel an entry, as strong as the entry
	// is large against SHEET.full; made when first drawn
	function tile(l) {
		if (data.tiles[l]) return data.tiles[l];
		const cv = document.createElement('canvas'), Z = net.Z[l - 1], a = Math.sqrt(S.w / N), colour = rgb(INK.weight);
		cv.width = cv.height = N;
		const cx = cv.getContext('2d'), image = cx.createImageData(N, N);
		for (let i = 0; i < N * N; i++) {
			image.data.set(colour, 4 * i);
			image.data[4 * i + 3] = 255 * Math.min(1, Math.abs(a * Z[i]) / SHEET.full);
		}
		cx.putImageData(image, 0, 0);
		return (data.tiles[l] = cv);
	}
	// text laid along the ground from a point, in the direction of the lines
	function along({ cx, project }, text, u, v, dx, dy, colour) {
		const [x, y] = project(u, v), [x1, y1] = project(u + 1, v);
		cx.save();
		cx.translate(x, y);
		cx.rotate(Math.atan2(y1 - y, x1 - x));
		cx.textAlign = 'left';
		cx.fillStyle = colour;
		cx.fillText(text, dx, dy);
		cx.restore();
	}
	// a layer's W lying on the ground, its picture laid on the square the view makes of it, the ridge of its
	// entries behind it and its name before it; on it the ringed unit's row as far as its terms are in, with the
	// column the next comes from, or on the way back its column as far as they are, from the top
	function lie(sc, l, u, v, count) {
		const { cx, project, down } = sc, side = SHEET.side;
		const near = project(u, v), right = project(u + side, v), far = project(u, v + side);
		cx.save();
		cx.transform((right[0] - near[0]) / N, (right[1] - near[1]) / N, (far[0] - near[0]) / N, (far[1] - near[1]) / N, near[0], near[1]);
		cx.imageSmoothingEnabled = false;
		cx.fillStyle = INK.paper;
		cx.fillRect(0, 0, N, N);
		cx.drawImage(tile(l), 0, 0);
		cx.restore();
		cx.strokeStyle = INK.frame;
		cx.lineWidth = 1;
		path(cx, [near, right, project(u + side, v + side), far, near]);
		cx.stroke();
		const own = side * (picked + 0.5) / N, far1 = side * count / N, adds = count > 0 && count < N;
		const mark = (colour, width, from, to) => {
			cx.strokeStyle = colour;
			cx.lineWidth = width;
			path(cx, [project(...from), project(...to)]);
			cx.stroke();
		};
		if (down) mark(INK.grad, 1.6, [u + own, v], [u + own, v + far1]);
		else mark('#000000', 1.6, [u, v + own], [u + far1, v + own]);
		if (adds && !down) mark(INK.weight, 1.2, [u + far1, v], [u + far1, v + side]);
		ridge(cx, entries(l), (share, h) => project(u + side * share, v + side + SHEET.tall * h), INK.weight);
		// its name beside it, level with its ×
		along(sc, `W${exeSup(l)}`, u + side, v + side / 2, 5, 4, INK.weight);
	}
	// what a sum of the ringed unit's is made of, a link a term from where it starts to the sum, as thick and as strong as
	// the term is large against the largest, solid where it adds and dashed where it takes away; one still on its way
	// ends in a dot
	function links(cx, from, [x1, y1], term, count) {
		const most = Math.max(...term.map(Math.abs)) || 1, sent = count * (N + FLIGHT) / N;
		cx.strokeStyle = cx.fillStyle = INK.weight;
		term.forEach((v, j) => {
			const flown = within((sent - j) / FLIGHT, [0, 1]), share = Math.abs(v) / most;
			if (!v || !flown) return;
			const [x0, y0] = from[j], tip = [x0 + (x1 - x0) * flown, y0 + (y1 - y0) * flown];
			cx.globalAlpha = 0.12 + 0.88 * share;
			cx.lineWidth = 0.4 + 1.6 * share;
			cx.setLineDash(v > 0 ? [] : [2, 2]);
			path(cx, [from[j], tip]);
			cx.stroke();
			if (flown === 1) return;
			cx.globalAlpha = 1;
			cx.beginPath(); cx.arc(...tip, 1.6 + 3 * share, 0, 2 * Math.PI); cx.fill();
		});
		cx.setLineDash([]);
		cx.globalAlpha = 1;
	}
	// the ringed unit's terms at each layer, W a up its row or on the way back W δz down its column, then its own way
	// through the norm and the activation, or back through them
	function terms({ cx, rows, down }) {
		const way = (colour, ...lines) => {
			cx.lineWidth = 1.8;
			cx.strokeStyle = colour;
			path(cx, lines.filter(k => k && k.there && !k.ghost).map(k => k.at[picked]));
			cx.stroke();
		};
		for (const { l, count, gate, reads, sums, level, out } of rows) {
			const Z = net.Z[l - 1];
			if (down) {
				if (gate) way(INK.gate, out, level, sums);
				links(cx, sums.at, reads.at[picked], Array.from(data.oneG.z[l], (v, j) => Z[j * N + picked] * v), count);
			} else {
				links(cx, reads.at, sums.at[picked], Array.from(reads.values, (v, j) => Z[picked * N + j] * v), count);
				if (level) way(INK.norm, sums, level);
				if (out.there) way(INK.act, level || sums, out);
			}
		}
	}
	// the dots on each line, the nearest last, each on a white rim, one past the axis hollow, the ringed unit's larger; a
	// line the gradient has yet to reach is faint
	const DOT = { r: 2, rim: 0.9, ring: 4 };
	function beads({ cx, R, lines }) {
		const dot = ([x, y], r = DOT.r) => { cx.beginPath(); cx.arc(x, y, r, 0, 2 * Math.PI); };
		for (const k of lines.slice().reverse()) {
			if (!k.there) continue;
			cx.fillStyle = KIND[k.kind];
			if (k.ghost) {
				cx.globalAlpha = 0.16 * k.seen;
				for (const at of k.at) { dot(at); cx.fill(); }
				cx.globalAlpha = 1;
				continue;
			}
			cx.globalAlpha = 0.9 * k.seen;
			cx.strokeStyle = '#ffffff';
			cx.lineWidth = 2 * DOT.rim;
			for (const at of k.at) { dot(at); cx.stroke(); }
			cx.strokeStyle = KIND[k.kind];
			cx.lineWidth = 1;
			k.at.forEach((at, i) => {
				dot(at);
				Math.abs(k.values[i]) > R ? cx.stroke() : cx.fill();
				spots.push([...at, i]);
			});
			cx.globalAlpha = k.seen;
			dot(k.at[picked], DOT.ring);
			cx.fill();
			cx.strokeStyle = '#000000';
			cx.lineWidth = 1.4;
			cx.stroke();
			cx.globalAlpha = 1;
		}
	}
	// the operations of the layers shown, each from a line to the next: its kind, whether it has happened, how much
	// of it shows, and its colour, its own going up and the gradient's coming back
	function operations({ rows, down }) {
		const colour = kind => !down ? INK[kind] : kind === 'weight' ? INK.grad : INK.gate;
		const op = (kind, from, to, done, seen = 1) => ({ kind, from: from.home, to: to.home, done, seen, colour: colour(kind) });
		return rows.flatMap(({ reads, sums, level, out, count, gate }) => [
			op('weight', reads, sums, down ? count > 0 : sums.there),
			...(level ? [op('norm', sums, level, down ? !sums.ghost : level.there, level.seen)] : []),
			op('act', level || sums, out, down ? gate > 0 : out.there),
		]).filter(o => o.from > -FLOOR.edge);
	}
	// a stripe an operation, from the ground's left edge to the pane's right, rubbed out under the title, and the
	// ground's white over them
	function stripes({ cx, W, project, half, deep }, ops) {
		const quad = (u0, u1, v0, v1, colour, alpha) => {
			cx.globalAlpha = alpha;
			cx.fillStyle = colour;
			path(cx, [project(u0, v0), project(u1, v0), project(u1, v1), project(u0, v1)]);
			cx.fill();
			cx.globalAlpha = 1;
		};
		for (const { from, to, seen, colour } of ops) quad(-half - SLAB.side, STRIPE.far, from, to, colour, STRIPE.tint * seen);
		const top = GROUND_PAD.t, fade = cx.createLinearGradient(0, top / 2, 0, 1.3 * top);
		fade.addColorStop(0, '#000000');
		fade.addColorStop(1, '#00000000');
		cx.globalCompositeOperation = 'destination-out';
		cx.fillStyle = fade;
		cx.fillRect(0, 0, W, 1.3 * top);
		cx.globalCompositeOperation = 'source-over';
		quad(-half - SLAB.side, half + SLAB.side, -SLAB.near, deep + SLAB.far, '#ffffff', SLAB.white);
	}
	// the operations on their rail, each W led to its ×. The circles are as large as they can be and stay apart,
	// however the ground is turned
	function rail({ cx, project, half, down }, ops) {
		const at = v => project(half + RAIL.aside, v), says = { weight: '×', norm: '÷', act: down ? 'φ′' : 'φ' };
		const [x0, y0] = at(0), [x1, y1] = at(FLOOR.rise / (NORMS[S.norm] ? 2 : 1)), r = Math.min(RAIL.r, RAIL.apart * Math.hypot(x1 - x0, y1 - y0));
		stroke(cx, [at(ops[0].from), at(ops.at(-1).to)], RAIL.line, 1.1);
		for (const { kind, from, to, done, seen, colour } of ops) {
			const v = (from + to) / 2, [x, y] = at(v);
			cx.globalAlpha = seen;
			if (kind === 'weight') stroke(cx, [[x, y], project(half + SHEET.aside, v)], RAIL.line, 1.1);
			cx.fillStyle = done ? colour : '#ffffff';
			disc(cx, [x, y], r);
			cx.strokeStyle = done ? colour : RAIL.line;
			cx.lineWidth = 1.1;
			cx.stroke();
			cx.font = `${kind === 'act' ? 'italic ' : ''}${1.5 * r}px ${SERIF}`;
			label(cx, says[kind], x, y + r / 2, 'center', done ? '#ffffff' : INK.text);
		}
		cx.globalAlpha = 1;
		cx.font = FONT;
	}
	// each line named at its left end, the bold layer's in black, and out from that its mean square once it is there
	function names({ cx, project, half, lines }) {
		for (const { kind, l, home, moment, bold, there, ghost, seen } of lines) {
			cx.globalAlpha = seen;
			const [x, y] = project(-half, home), ink = bold ? '#000000' : INK.text;
			cx.font = NAME;
			label(cx, l ? LETTER[kind] + exeSup(l) : kind === 'input' ? 'x' : 'δx', x - MARGIN.name, y + 4, 'right', ink);
			cx.font = FONT;
			if (there && !ghost) label(cx, fmt(moment, 2), x - MARGIN.value, y + 4, 'right', ink);
		}
		cx.globalAlpha = 1;
		const [x, y] = project(-half, lines.at(-1).home);
		label(cx, 'mean square', x - MARGIN.name, y - MARGIN.head, 'right', INK.soft);
	}
	// the pane's title, and its keys on two lines under it, the dots' and then the strokes' and the sheets'
	function titled({ cx, act, rows, down }) {
		const norm = NORMS[S.norm], from = rows[0].l, to = rows[rows.length - 1].l;
		const strokes = [[INK.weight, '— adds'], [INK.weight, '╌ takes away'], ...(down ? [] : [[INK.text, `┄ ${100 * WIDE}%`]]),
			[INK.weight, `■ Var W ${fmt(S.w / net.fanIn, 2)}`]];
		heading(cx, down ? `Layers ${to} to ${from}, the gradient coming back` : `Layers ${from} to ${to}, unit by unit`);
		keyed(cx, down
			? [[INK.grad, '● δa = Wᵀδz'], ...(norm ? [[INK.gate, '● δẑ = φ′(ẑ) δa, δz back through the norm']] : [[INK.gate, '● δz = φ′(z) δa']])]
			: [...(from > 1 ? [] : [[INK.input, '● x']]), [INK.ink, '● z = Wa + b'], ...(norm ? [[INK.norm, `● ẑ = ${norm.label}(z)`]] : []),
				[INK.act, `● a = ${coded(act)}`]], 10, 32);
		keyed(cx, strokes, 10, 46);
	}
	function drawGround(cv) {
		const sc = scene(cv), { cx, project, across, half, deep, rows, lines, live } = sc, ops = operations(sc);
		spots = [];
		stripes(sc, ops);
		// a hairline at each tick, under the river; ticks draws 0's again over it
		cx.lineWidth = 1;
		cx.strokeStyle = INK.grid;
		for (const value of TICKS) { path(cx, [project(across(value), 0), project(across(value), deep)]); cx.stroke(); }
		river(sc);
		ticks(sc);
		flow(sc);
		// the lines over it, one not made yet in grey
		cx.lineWidth = 1.2;
		for (const { home, there, seen } of lines) {
			cx.globalAlpha = seen;
			cx.strokeStyle = there ? '#ffffff' : INK.grid;
			path(cx, [project(-half, home), project(half, home)]);
			cx.stroke();
		}
		cx.globalAlpha = 1;
		// the span that holds WIDE of each line's values, dashed, from the input up
		cx.setLineDash([1.5, 2.5]);
		cx.strokeStyle = INK.frame;
		cx.lineWidth = 1;
		for (const end of [0, 1]) { path(cx, live.map(k => project(across(k.wide[end]), k.v))); cx.stroke(); }
		cx.setLineDash([]);
		// each W beside the gap it acts in
		const u = half + SHEET.aside;
		for (const { l, reads, count } of rows) if (reads.home > -FLOOR.edge) lie(sc, l, u, reads.home + (FLOOR.gap - SHEET.side) / 2, count);
		// the ringed unit's terms, its path through every line, and the dots
		terms(sc);
		cx.strokeStyle = '#000000';
		cx.lineWidth = 1;
		path(cx, live.map(k => k.at[picked]));
		cx.stroke();
		beads(sc);
		rail(sc, ops);
		names(sc);
		// the ringed unit numbered over its dot on the farthest line
		const [x, y] = live[live.length - 1].at[picked];
		cx.textAlign = 'center';
		cx.fillStyle = '#000000';
		cx.fillText(`unit ${picked + 1}`, x, y - 9);
		titled(sc);
	}
	// a line through points, and a word at one, each in its colour
	function stroke(cx, points, colour, width = 1, dash = []) {
		cx.strokeStyle = colour;
		cx.lineWidth = width;
		cx.setLineDash(dash);
		path(cx, points);
		cx.stroke();
		cx.setLineDash([]);
	}
	function label(cx, text, x, y, align = 'center', colour = INK.text) {
		cx.textAlign = align;
		cx.fillStyle = colour;
		cx.fillText(text, x, y);
	}
	const disc = (cx, [x, y], r) => { cx.beginPath(); cx.arc(x, y, r, 0, 2 * Math.PI); cx.fill(); };

	// ---- Units' first chart: every layer's values a column, as deep as they lie densely, the signal's over the
	// gradient's, each against mean field's ±2 standard deviations; pressed, it goes to a layer ----
	const STRIP = { l: 40, r: 14, t: 46, b: 22, gap: 28, bins: 56, scale: 0.3, most: 0.9, dash: [4, 2.5] };
	// each layer's values as shares of the deepest the colour goes, `unit` of them to one of SIGNAL's
	const columns = (layers, unit) => layers.map(values => {
		const { bins, scale } = STRIP, { range } = SIGNAL, bw = 2 * range / bins, counts = new Float64Array(bins);
		for (const v of values) {
			const b = Math.floor((v / unit + range) / bw);
			if (b >= 0 && b < bins) counts[b]++;
		}
		return counts.map(c => 1 - Math.exp(-c / (values.length * bw) / scale));
	});
	function drawValues(cv) {
		const { cx, W, H } = fitCanvas(cv), L = S.L, { l: x0, t, b, gap, bins, most, dash } = STRIP, R = SIGNAL.range, x1 = W - STRIP.r;
		const wide = (x1 - x0) / L, tall = (H - t - gap - b) / 2, paper = rgb(INK.paper), top = Math.sqrt(data.m2b[L]) || 1;
		const { up, back } = data.columns ||= { up: columns(data.H, 1), back: columns(data.G.z, top) };
		const charts = [
			{ name: 'z', says: 'going up', cols: up, ink: INK.ink, mean: data.q, unit: 1, y: t },
			{ name: 'δz', says: `coming back, over layer ${L}’s σ`, cols: back, ink: INK.grad, mean: data.qb, unit: top, y: t + tall + gap },
		];
		for (const { name, says, cols, ink, mean, unit, y } of charts) {
			const Y = v => y + (1 - v / R) * tall / 2, to = rgb(ink);
			keyed(cx, [[ink, name, EMPH], [INK.soft, says]], x0, y - 7, 5);
			for (let l = 1; l <= L; l++) cols[l].forEach((d, k) => {
				if (d < 0.02) return;
				cx.fillStyle = `rgb(${paper.map((p, j) => Math.round(p + (to[j] - p) * most * d)).join(', ')})`;
				// a cell a hair taller than its bin, so that no seam shows between two
				cx.fillRect(x0 + (l - 1) * wide + 0.4, y + tall * (1 - (k + 1) / bins), wide - 0.8, tall / bins + 0.4);
			});
			for (const side of [-2, 2]) stroke(cx, Array.from({ length: L }, (_, i) => [x0 + (i + 0.5) * wide, Y(within(side * Math.sqrt(mean[i + 1]) / unit, [-R, R]))]), INK.tail, 1.3, dash);
			for (const [v, dy] of [[R, 8], [0, 3], [-R, 0]]) label(cx, tickText(v), x0 - 6, Y(v) + dy, 'right', INK.soft);
			boxed(cx, x0, y, x1 - x0, tall);
			// the bold layer
			cx.strokeStyle = '#000000';
			cx.lineWidth = 1.5;
			cx.strokeRect(x0 + (S.layer - 1) * wide, y - 0.5, wide, tall + 1);
		}
		axis(cx, [1, L / 2].map(l => [String(l), x0 + (l - 0.5) * wide]), H - 7, 'l', x1);
		heading(cx, 'Every layer’s values', [INK.tail, '╌ ±2σ']);
	}

	// ---- Units' second chart: how the bold layer comes by its values. Up it, the one input's 64 sums as their terms
	// come in, and then the activation; back down it, the gate φ′ and then the sums of the gradient at the a below,
	// from right to left ----
	// Four boxes in two columns: the sums over their mean square, and the activation, `wide` across, over the spread of
	// what it makes, the lower two `low` tall, with a band over the mean square for its number
	const LAYER = { l: 40, r: 14, t: 46, b: 22, wide: 104, gap: 24, low: 46, band: 14, room: 10, ridge: 34, steps: 160 };
	const AXES = [1, 1.5, 2, 3, 4, 5, 7.5, 10], REACH = 2.9; // an axis ends at one of these times a power of ten, past so many σ
	function axisFor(...sets) {
		const most = REACH * Math.sqrt(Math.max(...sets.map(meanSq)));
		if (!(most > 0)) return 1;
		const unit = 10 ** Math.floor(Math.log10(most));
		return unit * AXES.find(a => a * unit >= 0.999 * most);
	}
	// what the chart draws: every sum after each count of its terms (walks), their variance by then, which is σw² over the
	// fan-in times what is read squared, added up (so), and the axes of the sums (R) and of what the curve reads (Rz), one
	// axis going up. How far it has come is the clock's; while the ground rolls to a layer, the last one stays, finished
	function layerStep() {
		const back = S.at > S.L, rolling = S.at > 1 && tau - (S.at - 1) < (back ? BACK.gate : BEAT.sum)[0];
		// Run starts from step 0, with the first layer still to make
		const step = Math.max(1, rolling ? S.at - 1 : S.at), l = layerAt(step), down = step > S.L, u = rolling ? 1 : down ? undone(l) : made(l);
		const kept = data.steps[step] ||= (() => {
			const z = data.one[l], read = normalise(z), walks = down ? fallen(l) : partial(l).one, given = down ? data.oneG.z[l] : reads(l), so = [down ? 0 : S.b];
			for (const x of given) so.push(so[so.length - 1] + S.w / N * x * x);
			return { z, read, walks, so, squares: walks.map(meanSq), R: down ? axisFor(walks[N]) : axisFor(z, read), Rz: down ? axisFor(read) : axisFor(z, read) };
		})();
		return {
			...kept, l, down, count: N * beat(u, (down ? BACK : BEAT).sum), levels: down ? 1 : beat(u, BEAT.norm), done: beat(u, down ? BACK.gate : BEAT.act),
			ink: down ? INK.grad : INK.ink, name: !down ? 'z' : l > 1 ? 'δa' : 'δx',
		};
	}
	// a spread of values over ±R, smoothed evenly, as shares of how far its ridge may stand
	function bell(values, R, bins = 90) {
		const rms = Math.sqrt(meanSq(values)), width = Math.max(R / 70, 0.24 * rms), bw = 2 * R / bins, out = new Float64Array(bins);
		for (const v of values) {
			const at = (v + R) / bw - 0.5, reach = 3 * width / bw;
			for (let b = Math.max(0, Math.ceil(at - reach)); b <= Math.min(bins - 1, at + reach); b++) out[b] += Math.exp(-(((b - at) * bw / width) ** 2) / 2);
		}
		return out.map(d => 1 - Math.exp(-2.4 * d * Math.max(rms, width) / (values.length * width * Math.sqrt(2 * Math.PI))));
	}
	// its ridge, `at` laying a share along the axis and a height on the pane
	function ridge(cx, heights, at, colour, alpha = 1) {
		const points = [at(0, 0), ...Array.from(heights, (h, k) => at((k + 0.5) / heights.length, h)), at(1, 0)];
		cx.globalAlpha = 0.16 * alpha;
		cx.fillStyle = colour;
		path(cx, points);
		cx.fill();
		cx.globalAlpha = alpha;
		stroke(cx, points, colour, 1.3);
		cx.globalAlpha = 1;
	}
	// a line mean field or the variance foretells, faint ahead of the terms that are in
	function foretold(cx, points, count) {
		cx.globalAlpha = 0.3;
		stroke(cx, points, INK.tail, 1.4, [5, 3]);
		cx.globalAlpha = 1;
		if (count >= 1) stroke(cx, points.slice(0, Math.floor(count) + 1), INK.tail, 1.5, [5, 3]);
	}
	function drawLayer(cv) {
		const { cx, W, H } = fitCanvas(cv), step = layerStep(), { l, down, count, ink, name, R, walks } = step, dense = S.wiring === 'dense';
		const x0 = LAYER.l, x3 = W - LAYER.r, x2 = x3 - LAYER.wide, x1 = x2 - LAYER.gap, foot = H - LAYER.b, low = foot - LAYER.low, y1 = LAYER.t, y0 = low - LAYER.room;
		const X = n => (down ? x1 - n / N * (x1 - x0) : x0 + n / N * (x1 - x0)), Y = v => (y0 + y1) / 2 - within(v / R, [-1, 1]) * (y0 - y1) / 2;
		const whole = Math.floor(count), walk = i => {
			const points = Array.from({ length: whole + 1 }, (_, n) => [X(n), Y(walks[n][i])]);
			if (count > whole) points.push([X(count), Y(walks[whole][i] + (walks[whole + 1][i] - walks[whole][i]) * (count - whole))]);
			return points;
		};
		cx.font = FONT;
		cx.lineJoin = 'round';
		// the sums a term at a time, the ringed unit's in black, in the ±2σ their variance foretells. A convolution's
		// units read different terms, so no one line is all of theirs
		stroke(cx, [[x0, Y(0)], [x1, Y(0)]], INK.grid);
		cx.globalAlpha = 0.3;
		for (let i = 0; i < N; i++) stroke(cx, walk(i), ink, 0.7);
		cx.globalAlpha = 1;
		if (dense) for (const side of [-2, 2]) foretold(cx, step.so.map((v, n) => [X(n), Y(side * Math.sqrt(v))]), count);
		stroke(cx, walk(picked), '#000000', 1.6);
		// a gradient that has all but vanished has its power of ten taken out, and named inside the box
		const power = v => (v > 0 && v < 1e-3 ? Math.floor(Math.log10(v)) : 0), e = power(R);
		for (const [v, dy] of [[R, 8], [0, 3], [-R, 0]]) label(cx, fmt(+(v / 10 ** e).toPrecision(3)), x0 - 6, Y(v) + dy, 'right', INK.soft);
		if (e) label(cx, `× ${exePower(e)}`, x0 + 5, y1 + 12, 'left', INK.soft);
		boxed(cx, x0, y1, x1 - x0, y0 - y1);
		// under them their mean square by then, against that variance
		const most = 1.05 * Math.max(step.so[N], ...step.squares) || 1, V = v => foot - v / most * (LAYER.low - LAYER.band), square = step.squares.slice(0, whole + 1).map((v, n) => [X(n), V(v)]);
		cx.globalAlpha = 0.14;
		cx.fillStyle = ink;
		path(cx, [[X(0), foot], ...square, [X(whole), foot]]);
		cx.fill();
		cx.globalAlpha = 1;
		stroke(cx, square, ink, 1.5);
		if (dense) foretold(cx, step.so.map((v, n) => [X(n), V(v)]), count);
		boxed(cx, x0, low, x1 - x0, LAYER.low);
		const e2 = power(step.so[N]), brief = v => fmt(+(v / 10 ** e2).toPrecision(2));
		const says = [[ink, `mean square ${brief(step.squares[whole])}`], ...(dense ? [[INK.tail, `σ² ${brief(step.so[whole])}`]] : []), ...(e2 ? [[INK.soft, `× ${exePower(e2)}`]] : [])];
		keyed(cx, says, down ? x1 - 5 - span(cx, says, 6) : x0 + 5, low + 11, 6);
		// along the foot, how many terms are in; a convolution's units each read but a few of the 64
		axis(cx, [['1', X(1)]], H - 7);
		label(cx, dense ? `${N} terms added` : `${N} units ${down ? 'above' : 'below'}`, down ? x0 : x1, H - 7, down ? 'left' : 'right', INK.soft);
		if (count >= N) drawEnds(cx, step, x1, Y);
		drawCurve(cx, step, { x1, x2, x3, y1, y0, low, foot });
		keyed(cx, [[ink, `${N} ${name}`, EMPH], [INK.soft, 'as their terms add up']], x0, y1 - 7, 5);
		heading(cx, down ? `Layer ${l}, from δa${exeSup(l)} back to ${name}${l > 1 ? exeSup(l - 1) : ''}` : `Layer ${l}, from its terms to a${exeSup(l)}`,
			['#000000', `— unit ${picked + 1}`], ...(dense ? [[INK.tail, '╌ ±2σ']] : []));
	}
	// where the sums end: under a norm each led to where it leaves it, and coming back a dot a unit, as on the ground
	function drawEnds(cx, { z, read, walks, levels, down, R }, x1, Y) {
		if (down) {
			cx.fillStyle = INK.grad;
			cx.globalAlpha = 0.8;
			for (const v of walks[N]) if (Math.abs(v) <= R) disc(cx, [LAYER.l, Y(v)], 1.8);
			cx.globalAlpha = 1;
			disc(cx, [LAYER.l, Y(walks[N][picked])], 3.5);
			cx.strokeStyle = '#000000';
			cx.lineWidth = 1.3;
			cx.stroke();
		} else if (NORMS[S.norm]) {
			const from = x1 + 3, to = from + (LAYER.gap - 6) * levels;
			cx.globalAlpha = 0.45;
			z.forEach((v, i) => stroke(cx, [[from, Y(v)], [to, Y(v + (read[i] - v) * levels)]], INK.norm, 0.7));
			cx.globalAlpha = 1;
		}
	}
	// the activation with what it reads up and what it makes of it across, on the sums' own axis, the layer's units on it
	// and the ringed one's way through, over the spread of a. Coming back, its slope φ′ in its place, each unit sliding
	// from × 1 to what its gradient is multiplied by
	function drawCurve(cx, { down, done, read, Rz }, { x1, x2, x3, y1, y0, low, foot }) {
		const act = ACTS[S.act], lo = down ? 0 : Math.max(act.lo, -Rz), hi = down ? 1 : Math.min(act.hi, Rz), pad = 0.1 * (hi - lo), v0 = lo - pad, v1 = hi + pad;
		const f = down ? act.d : act.f, at = z => (down ? 1 + (f(z) - 1) * done : f(z)), ink = down ? INK.gate : INK.act, z = read[picked];
		const A = v => x2 + (within(v, [v0, v1]) - v0) / (v1 - v0) * (x3 - x2), Y = z => (y0 + y1) / 2 - within(z / Rz, [-1, 1]) * (y0 - y1) / 2;
		stroke(cx, [[x2, Y(0)], [x3, Y(0)]], INK.grid);
		for (const [top, end] of [[y1, y0], [low, foot]]) stroke(cx, [[A(0), top], [A(0), end]], INK.grid);
		const curve = (of, colour, width) => stroke(cx, Array.from({ length: LAYER.steps + 1 }, (_, i) => { const z = Rz * (2 * i / LAYER.steps - 1); return [A(of(z)), Y(z)]; }), colour, width);
		// going up, its slope too, thinner: what the gradient is multiplied by on its way back
		if (!down) curve(act.d, INK.gate, 1.2);
		curve(f, ink, 1.9);
		if (done) {
			const seen = down ? Math.min(1, 4 * done) : done, [px, py] = [A(at(z)), Y(z)], reach = Math.max(-v0, v1);
			ridge(cx, bell(read.map(at), reach), (share, h) => [A(reach * (2 * share - 1)), foot - LAYER.ridge * h], ink, seen);
			cx.fillStyle = '#000000';
			cx.globalAlpha = 0.5 * seen;
			for (const v of read) if (Math.abs(v) <= Rz) disc(cx, [A(at(v)), Y(v)], 1.8);
			cx.globalAlpha = seen;
			stroke(cx, [[down || NORMS[S.norm] ? x2 : x1, py], [px, py], [px, foot]], INK.frame, 1, [3, 3]);
			cx.fillStyle = '#000000';
			disc(cx, [px, py], 3.5);
			if (!down) {
				cx.fillStyle = INK.gate;
				disc(cx, [A(act.d(z)), py], 3);
			}
			cx.globalAlpha = 1;
		}
		boxed(cx, x2, y1, x3 - x2, y0 - y1);
		boxed(cx, x2, low, x3 - x2, foot - low);
		axis(cx, [...new Set([lo, 0, hi])].map(v => [fmt(v).replace('-', MINUS), A(v)]), foot + 15);
		// coming back, what the ringed unit's is multiplied by too
		keyed(cx, down ? [[ink, `× φ′(${reading()})`, EMPH], ...(done ? [[ink, `= ${fmt(+at(z).toPrecision(2))}`]] : [])] : [[ink, `a = ${coded(act)}`, EMPH], [INK.gate, 'φ′', EMPH]], x2, y1 - 7, down ? 4 : 8);
	}

	// ---- Shape: the ring as a tube, turned by a drag ----
	// the depth across (x), the two components in the ring's plane (y, z); the
	// view turns by yaw about z, then tilts by pitch towards the viewer, and a
	// point projects orthographically to [x, y, depth], depth larger nearer
	const view = { yaw: -0.35, pitch: 0.24 };
	const DEPTH = 1.7, RADIUS = 0.8;
	const LABEL_GAP = 8;             // the least room between two of its layer labels
	const LABEL_UP = 32;             // their baseline over the pane's foot, clear of the views' buttons in its corner
	function project(p, W, H, scale) {
		const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
		const x1 = cy * p[0] - sy * p[1], y1 = sy * p[0] + cy * p[1];
		return [W / 2 + scale * x1, H / 2 + 8 - scale * (p[2] * cp + y1 * sp), -y1 * cp + p[2] * sp];
	}
	const fade = depth => 0.25 + 0.75 * within((depth + 1.8) / 3.6, [0, 1]);
	// a hue round the ring, dark enough to read on white
	const hue = k => `hsl(${Math.round(360 * k / K)}, 55%, 38%)`;
	function drawRing(cv) {
		const { cx, W, H } = fitCanvas(cv), L = S.L, s = data.reach ? RADIUS / data.reach : 0;
		const scale = Math.min(W / 4.2, H / 2.6), along = l => ((l - 1) / (L - 1) * 2 - 1) * DEPTH;
		const at = (l, k) => project([along(l), s * data.rings[l][2 * k], s * data.rings[l][2 * k + 1]], W, H, scale);
		// the axis down the middle, and the layers along the pane's foot under it
		cx.font = FONT;
		const a0 = project([-DEPTH, 0, 0], W, H, scale), a1 = project([DEPTH, 0, 0], W, H, scale);
		cx.strokeStyle = INK.frame;
		cx.lineWidth = 1;
		cx.beginPath(); cx.moveTo(a0[0], a0[1]); cx.lineTo(a1[0], a1[1]); cx.stroke();
		cx.fillStyle = INK.text;
		cx.textAlign = 'center';
		// the nearest first, and one that would print over another left out, as when the tube is end on
		const marks = [1, L / 2, L].map(l => ({ text: `l = ${l}`, at: project([along(l), 0, 0], W, H, scale) })).sort((p, q) => q.at[2] - p.at[2]), placed = [];
		for (const { text, at: [x] } of marks) {
			const half = (cx.measureText(text).width + LABEL_GAP) / 2;
			if (placed.some(p => Math.abs(p.x - x) < p.half + half)) continue;
			cx.fillText(text, x, H - LABEL_UP);
			placed.push({ x, half });
		}
		// a spine for every arc's first input, through the layers
		for (let i = 0; i < ARCS; i++) {
			const k = i * K / ARCS;
			cx.strokeStyle = hue(k);
			cx.lineWidth = 0.7;
			for (let l = 2; l <= L; l++) {
				const p = at(l - 1, k), q = at(l, k);
				cx.globalAlpha = 0.5 * fade(q[2]);
				cx.beginPath(); cx.moveTo(p[0], p[1]); cx.lineTo(q[0], q[1]); cx.stroke();
			}
		}
		// each layer's ring in arcs, the bold one last
		const drawn = (l, width, alpha) => {
			for (let i = 0; i < ARCS; i++) {
				const k0 = i * K / ARCS, pts = [];
				for (let k = k0; k <= k0 + K / ARCS; k++) pts.push(at(l, k % K));
				cx.strokeStyle = hue(k0 + K / ARCS / 2);
				cx.lineWidth = width;
				cx.globalAlpha = alpha === undefined ? fade(pts[K / ARCS / 2][2]) : alpha;
				cx.beginPath();
				pts.forEach(([x, y], j) => (j ? cx.lineTo(x, y) : cx.moveTo(x, y)));
				cx.stroke();
			}
		};
		for (let l = 1; l <= L; l++) if (l !== S.layer) drawn(l, 0.9);
		drawn(S.layer, 2.4, 1);
		cx.globalAlpha = 1;
		heading(cx, `A ring of ${K} inputs, layer by layer`);
		keyed(cx, [[INK.soft, 'each layer on its own top two principal components']], 10, 32);
		drawInset(cx, W);
	}
	// the bold layer's ring alone in the corner, scaled to fit, so its shape
	// shows however small it has grown
	function drawInset(cx, W) {
		const SIZE = 94, x0 = W - SIZE - 8, y0 = 8, xy = data.rings[S.layer];
		let r = 0;
		for (let k = 0; k < K; k++) r = Math.max(r, Math.abs(xy[2 * k]), Math.abs(xy[2 * k + 1]));
		cx.fillStyle = '#ffffff';
		cx.fillRect(x0, y0, SIZE, SIZE);
		cx.strokeStyle = INK.frame;
		cx.lineWidth = 1;
		cx.strokeRect(x0 - 0.5, y0 - 0.5, SIZE + 1, SIZE + 1);
		const m = (SIZE / 2 - 6) / (r || 1), X = k => x0 + SIZE / 2 + m * xy[2 * (k % K)], Y = k => y0 + SIZE / 2 - m * xy[2 * (k % K) + 1];
		cx.lineWidth = 1.4;
		for (let i = 0; i < ARCS; i++) {
			const k0 = i * K / ARCS;
			cx.strokeStyle = hue(k0 + K / ARCS / 2);
			cx.beginPath();
			for (let k = k0; k <= k0 + K / ARCS; k++) k === k0 ? cx.moveTo(X(k), Y(k)) : cx.lineTo(X(k), Y(k));
			cx.stroke();
		}
		cx.fillStyle = INK.text;
		cx.textAlign = 'center';
		cx.fillText(`layer ${S.layer}, scaled to fit`, x0 + SIZE / 2, y0 + SIZE + 12);
	}
	// the ring's length by layer on a log axis, two decades of it at least: its dots as measured, the bold layer's larger,
	// mean field's line beside them, and dashed across the most its points can span
	const PLOT = { l: 40, r: 14, t: 30, b: 22 };
	function drawLength(cv) {
		const { cx, W, H } = fitCanvas(cv), L = S.L, x0 = PLOT.l, x1 = W - PLOT.r, y0 = H - PLOT.b, y1 = PLOT.t, { len, guide, ceiling } = data;
		const seen = v => v > 0 && isFinite(v), X = l => x0 + (l - 0.5) / L * (x1 - x0), layers = Array.from({ length: L }, (_, i) => i + 1);
		heading(cx, 'The ring’s length', [INK.ink, '● measured'], [INK.tail, '╌ √χ a layer']);
		boxed(cx, x0, y1, x1 - x0, y0 - y1);
		axis(cx, [1, L / 2].map(l => [String(l), X(l)]), H - 7, 'l', x1);
		const logs = [...layers.flatMap(l => [len[l], guide[l]]), ceiling].filter(seen).map(Math.log10);
		// nothing above 0, as when every weight is 0: a log axis has no place for it
		if (!logs.length) return label(cx, '0 at every layer, below any log axis', (x0 + x1) / 2, (y0 + y1) / 2, 'center', INK.soft);
		const lo = Math.floor(Math.min(...logs) - 0.05), hi = Math.max(lo + 2, Math.ceil(Math.max(...logs) + 0.05)), Y = v => y0 - (Math.log10(v) - lo) / (hi - lo) * (y0 - y1);
		for (let e = lo; e <= hi; e += Math.max(1, Math.ceil((hi - lo) / 4))) {
			const y = Y(10 ** e);
			if (e > lo && e < hi) stroke(cx, [[x0, y], [x1, y]], INK.grid);
			label(cx, decade(e), x0 - 6, y + (e === lo ? 0 : e === hi ? 8 : 3), 'right', INK.soft);
		}
		if (seen(ceiling)) stroke(cx, [[x0, Y(ceiling)], [x1, Y(ceiling)]], INK.frame, 1, [4, 3]);
		stroke(cx, layers.filter(l => seen(guide[l])).map(l => [X(l), Y(guide[l])]), INK.tail, 1.3, [5, 3]);
		cx.fillStyle = INK.ink;
		for (const l of layers) if (seen(len[l])) disc(cx, [X(l), Y(len[l])], l === S.layer ? 3.6 : 2.2);
	}
	// the Jacobian's singular values, a histogram of log₁₀ σ
	function drawJacobian(cv) {
		const { cx, W, H } = fitCanvas(cv), x0 = PLOT.l, x1 = W - PLOT.r, y0 = H - PLOT.b, y1 = PLOT.t;
		const bins = Math.round((SV_HI - SV_LO) / SV_BIN), counts = new Float64Array(bins);
		let below = 0, above = 0;
		for (const sv of data.sv) {
			const e = Math.log10(sv);
			if (!(e >= SV_LO)) below++;
			else if (e >= SV_HI) above++;
			else counts[Math.floor((e - SV_LO) / SV_BIN)]++;
		}
		// an end bin either side for σ past the axis, one bar's width from the bins, and room over the bars for σ = 1
		const bw = (x1 - x0) / (bins + 4), X = e => x0 + 2 * bw + (e - SV_LO) / (SV_HI - SV_LO) * bins * bw;
		const max = Math.max(1, below, above, ...counts), tall = v => v / max * (y0 - y1 - 22);
		cx.fillStyle = INK.bad;
		cx.fillRect(x0, y0 - tall(below), bw - 1, tall(below));
		cx.fillRect(x1 - bw, y0 - tall(above), bw - 1, tall(above));
		cx.fillStyle = INK.ink;
		counts.forEach((v, i) => cx.fillRect(X(SV_LO + i * SV_BIN), y0 - tall(v), Math.max(1, bw - 1), tall(v)));
		// σ = 1
		stroke(cx, [[X(0), y1 + 16], [X(0), y0]], INK.tail, 1.5);
		boxed(cx, x0, y1, x1 - x0, y0 - y1);
		axis(cx, [['< 10⁻⁸', x0 + 6], ...[-6, -4, -2, 0].map(e => [decade(e), X(e)]), ['> 10', x1 - 6]], H - 7);
		label(cx, 'σ = 1', X(0), y1 + 12, 'center', INK.tail);
		heading(cx, 'Singular values of ∂zᴸ/∂z¹', [INK.soft, 'from one input at q*']);
	}

	// ---- the views: what each pane draws and says it is ----
	const VIEWS = {
		units: {
			main: [drawGround, 'Three layers of the stack on a ground that turns: each unit a dot at its value on its layer’s line, the ground coloured by how densely the values lie, the terms of one unit’s sum, a stripe for each operation and a circle that fills as it happens, and each layer’s weights as a sheet with the ridge of its entries; point at a unit to follow it, drag to turn'],
			top: [drawValues, 'Every layer’s values as a column, darker where they lie densely, and its gradient’s under them, each against mean field’s ±2 standard deviations; press a column to go to its layer'],
			foot: [drawLayer, 'The bold layer’s 64 sums a term at a time inside ±2 standard deviations, their mean square under them against the variance, and the activation the sums go through; on the way back its slope, and the sums of the gradient below'],
		},
		shape: {
			main: [drawRing, 'A ring of inputs layer by layer, each on its own top two principal components, laid along the depth as a tube; drag to turn'],
			top: [drawLength, 'The ring’s length by layer, measured as dots, against √χ a layer'],
			foot: [drawJacobian, 'Histogram of the input-output Jacobian’s singular values on a log scale'],
		},
	};
	const panes = $$('[data-pane]');
	// what to look at, in the main pane's card: a norm's where one is on, a scale's own words where its button
	// is down, else the activation's, a convolution's in Units, or Shape's phase
	function caption() {
		const down = method();
		if (down === 'zero') return ZERO[S.view];
		if (NORMS[S.norm]) return S.view === 'units' ? NORMED.units[S.norm] : NORMED.shape[S.act];
		if (S.wiring === 'conv' && S.view === 'units') return S.draw === 'orth' ? DELTA : SLID;
		const said = SAID[S.view][S.act]?.[down];
		if (said) return said;
		if (S.view === 'units') return HANDS[S.act];
		return OWN[S.act] || PHASES.find(p => data.fp.chi < p.below).text;
	}
	function readout() {
		$('[data-out="caption"]').textContent = caption();
		if (S.beside === 'page') writePage();
	}
	function draw() {
		for (const cv of panes) if (cv.offsetWidth) VIEWS[S.view][cv.dataset.pane][0](cv);
	}

	// ---- the page of maths, in the charts' place: what goes for the view, the activation and the norm, its numbers, and
	// the same draw at three scales, each worked out once for the rest of the settings, and again once a held slider is let go ----
	const page = $('.ini-page'), scalesBody = $('.ini-scales tbody');
	const SCALES = [[0, 'Zero', '0'], [1, 'Xavier', '1/<i>n</i>'], [2, 'He', '2/<i>n</i>']];
	// which side of 1 χ₁ is, or 0 at it, as PHASES has it
	const phase = chi => (chi < PHASES[0].below ? -1 : chi < PHASES[1].below ? 0 : 1);
	const limit = q => fmt(q < 1e-9 ? 0 : q);
	let compared = {};
	function atScale(w) {
		const { m2, m2b, fp } = w === S.w ? data : (() => {
			const kept = [S.w, data];
			S.w = w;
			compute();
			const there = data;
			[S.w, data] = kept;
			return there;
		})();
		// distinct units, a signal that settles or drifts, a gradient at the edge
		const edge = phase(fp.chi) === 0;
		return { m2, m2b, has: [w > 0, edge || (isFinite(fp.q) && fp.q > 1e-9), edge] };
	}
	function compare() {
		const key = [S.act, S.norm, S.b, S.draw, S.wiring, S.L, data.rough].join(), l = S.layer;
		if (compared.key !== key) compared = { key };
		// a scale set by hand has a row to itself
		const scales = SCALES.some(([w]) => w === S.w) ? SCALES : [...SCALES, [S.w, 'by hand', fmt(S.w / net.fanIn, 2)]];
		scalesBody.innerHTML = scales.map(([w, name, variance]) => {
			const { m2, m2b, has } = w === S.w ? atScale(w) : compared[w] ||= atScale(w);
			return `<tr${w === S.w ? ' class="on"' : ''}><td>${name}</td><td>${variance}</td>${has.map(yes => `<td>${yes ? '✓' : '<span class="ini-no">×</span>'}</td>`).join('')}${[m2[l], m2b[l]].map(v => `<td>${fmt(+v.toPrecision(3))}</td>`).join('')}</tr>`;
		}).join('');
	}
	function writePage() {
		// homogeneous, a φ that scales with its sum, as linear and ReLU do, or bounded; and kept, one that some scale here
		// keeps the gradient of, as none does sigmoid's
		const now = [S.view, S.act, NORMS[S.norm] ? 'norm' : 'plain', isFinite(ACTS[S.act].hi) ? 'bounded' : 'homogeneous', S.act === 'sigmoid' ? '' : 'kept'], kept = S.act === 'relu' ? 2 : 1;
		const numbers = {
			layer: `${S.layer} of ${S.L}`, l: S.layer, L: S.L, fan: net.fanIn, w: fmt(+S.w.toPrecision(3)), b: fmt(S.b), norm: NORMS[S.norm]?.label, kept, held: fmt(+(kept / net.fanIn).toPrecision(3)),
			chi: fmt(data.fp.chi), q: limit(data.fp.q), mean: fmt(data.fp.chi ** (S.L - 1)),
			level: fmt(fixedPoints(ACTS[S.act], 1, 0, true).chi),
		};
		page.querySelectorAll('[data-when]').forEach(el => { el.hidden = !el.dataset.when.split(' ').every(k => now.includes(k)); });
		page.querySelectorAll('[data-n]').forEach(el => { el.textContent = numbers[el.dataset.n]; });
		page.querySelectorAll('[data-phase]').forEach(row => row.classList.toggle('on', +row.dataset.phase === phase(data.fp.chi)));
		if (S.view === 'units') compare();
	}

	// ---- one update a frame: a change recomputes, a drag or the layer only redraws ----
	let pending = null;
	function update(recompute) {
		if (pending) { pending.recompute ||= recompute; return; }
		pending = { recompute };
		requestAnimationFrame(() => {
			const { recompute } = pending;
			pending = null;
			if (!root.isConnected) return;
			clock(performance.now());
			if (recompute || data.view !== S.view) compute();
			draw();
			readout();
			sync();
			say(`${exeState(running, S.at >= last())} · layer ${S.layer} of ${S.L} · ${[weightsLabel(), NORMS[S.norm]?.label].filter(Boolean).join(', ')} · χ₁ = ${fmt(data.fp.chi)} at q* = ${limit(data.fp.q)}`);
			// the ground drawn again next frame while it eases
			if (glide || move) update(false);
		});
	}

	// ---- the toolbar ----
	const wIn = $('[data-in="w"]'), bIn = $('[data-in="b"]'), atField = $('[data-out="at"]'), ends = exeEnds(root);
	const press = (sel, key, value) => $$(sel).forEach(b => exePress(b, b.dataset[key] === value));
	// the controls as the state is
	function sync() {
		wIn.value = Math.round(S.w * 100);
		bIn.value = vOf(S.b);
		$('[data-out="w"]').textContent = String(+S.w.toPrecision(4));
		$('[data-out="b"]').textContent = fmt(S.b);
		// the layer it is at, in Units by the pass it is on, and the field filled as far as Run has come
		atField.textContent = `${S.view === 'shape' ? 'layer' : S.at > S.L ? 'backward' : 'forward'} ${S.layer} of ${S.L}`;
		atField.style.setProperty('--at', 100 * Math.max(0, S.at - 1) / (last() - 1) + '%');
		press('[data-act-f]', 'actF', S.act);
		press('[data-norm]', 'norm', S.norm);
		press('[data-draw]', 'draw', S.draw);
		press('[data-wiring]', 'wiring', S.wiring);
		press('[data-method]', 'method', method() || '');
		root.dataset.view = S.view;
		press('[data-view]', 'view', S.view);
		press('[data-beside]', 'beside', S.beside);
		ends(S.at <= 1, S.at >= last());
		// each pane named for what its view draws, and its card the view's notes
		for (const cv of panes) cv.setAttribute('aria-label', VIEWS[S.view][cv.dataset.pane][1]);
		$$('[data-note][data-for]').forEach(p => { p.hidden = p.dataset.for !== S.view; });
	}
	// a button's change eases the ground in from what it last drew; a slider's is smooth already
	const set = (change, glides) => {
		Object.assign(S, change);
		if (glides) eased = true;
		update(true);
	};
	$$('[data-act-f]').forEach(b => b.addEventListener('click', () => set({ act: b.dataset.actF }, true)));
	// a norm's button again takes it off, as optimiser.exe's AMP does
	$$('[data-norm]').forEach(b => b.addEventListener('click', () => set({ norm: S.norm === b.dataset.norm ? 'none' : b.dataset.norm }, true)));
	$$('[data-draw]').forEach(b => b.addEventListener('click', () => set({ draw: b.dataset.draw }, true)));
	$$('[data-wiring]').forEach(b => b.addEventListener('click', () => set({ wiring: b.dataset.wiring }, true)));
	// a scale sets the weights' variance and no bias, whatever the activation, the draw and the layer
	$$('[data-method]').forEach(b => b.addEventListener('click', () => set(METHODS[b.dataset.method], true)));
	// the clock put at a step, at rest
	function rest(step) {
		S.at = tau = step;
		S.layer = layerAt(step);
		move = null;
	}
	// another view leaves any ease of the ground behind, and the way back, which is Units' alone
	$$('button[data-view]').forEach(b => b.addEventListener('click', () => {
		S.view = b.dataset.view;
		rest(S.layer);
		glide = null;
		update(false);
	}));
	$$('button[data-beside]').forEach(b => b.addEventListener('click', () => {
		S.beside = root.dataset.beside = b.dataset.beside;
		update(false);
	}));
	wIn.addEventListener('input', () => set({ w: wIn.value / 100 }));
	bIn.addEventListener('input', () => set({ b: bOf(+bIn.value) }));
	// a held slider's values come from fewer inputs, and all of them once it is let go, wherever that is
	const letGo = () => {
		held = false;
		if (data.rough) update(true);
	};
	for (const slider of [wIn, bIn]) slider.addEventListener('pointerdown', () => {
		held = true;
		for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, letGo, { once: true });
	});
	$('[data-in="L"]').addEventListener('change', e => {
		S.L = +e.target.value;
		rest(Math.min(S.layer, S.L));
		update(true);
	});
	// to another step: the next in Units is played through, any other the ground eases to
	const stepMs = () => STEP_MS[S.view === 'shape' ? 'shape' : S.at > S.L ? 'back' : 'up'] / speed;
	function go(to) {
		const step = within(to, [1, last()]), next = step === S.at + 1;
		rest(step);
		if (next && S.view === 'units' && !reduced.matches) {
			tau = step - 1;
			move = { to: step, t0: performance.now(), ms: stepMs() };
		} else eased = true;
		update(false);
	}
	// a layer's column in the first chart goes to it, on the way back if that is where it is
	$('[data-pane="top"]').addEventListener('pointerdown', e => {
		if (!e.isPrimary || S.view !== 'units') return;
		const { left, width } = e.currentTarget.getBoundingClientRect(), l = within(Math.ceil((e.clientX - left - STRIP.l) / (width - STRIP.l - STRIP.r) * S.L), [1, S.L]);
		if (l !== S.layer) go(S.at > S.L ? 2 * S.L + 1 - l : l);
	});
	exeSeekBar(atField, share => go(1 + Math.round(share * (last() - 1))));

	// ---- the transport: to the first step, back n, on n or to the last, greyed
	// at the two ends; and Run, from the first to the last, a layer a step at the
	// speed chosen ----
	const STEP = { start: () => 1, back: (at, n) => at - n, next: (at, n) => at + n, end: last };
	$$('.exe-buttons [data-act]').forEach(b => b.addEventListener('click', () => go(STEP[b.dataset.act](S.at, 1))));
	const runBtn = $('[data-act="run"]');
	let running = 0, due = 0;
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; }, [0.25, 0.5, 1, 2, 4]);
	function stop() {
		cancelAnimationFrame(running);
		running = 0;
		exeRunning(runBtn, false);
		update(false);
	}
	function tick(now) {
		if (!running || !root.isConnected) return;
		if (!move && now >= due) {
			if (S.at >= last()) { stop(); return; }
			go(S.at + 1);
			due = now + stepMs();
		}
		running = requestAnimationFrame(tick);
	}
	function run() {
		if (running) {
			stop();
			return;
		}
		// from an end, the first layer is made too
		if (S.at <= 1 || S.at >= last()) S.at = tau = 0;
		exeRunning(runBtn, true);
		due = 0;
		running = requestAnimationFrame(tick);
	}
	runBtn.addEventListener('click', run);
	// the keys wherever the focus is in the window but on a control, whose keys
	// are its own, as optimiser.exe's: Space runs, the arrows step, Shift ten,
	// Home and End go to the ends; presses keep them with the window but for a
	// slider's
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	root.addEventListener('keydown', e => {
		if (e.target.closest('button, select, input') || !KEYS[e.key]) return;
		e.preventDefault();
		if (KEYS[e.key] === 'run') run();
		else go(STEP[KEYS[e.key]](S.at, e.shiftKey ? 10 : 1));
	});
	root.addEventListener('pointerdown', e => {
		if (!e.target.closest('input, select')) setTimeout(() => root.focus({ preventScroll: true }));
	});

	// ---- the main pane turns under one pointer's drag, each view its own way
	// and within its own bounds; in Units the pointer also rings the unit whose
	// dot it is on ----
	const main = $('.ini-main');
	// what turns in each view, how far, and how near to square on it is taken as square on
	const TURNS = {
		units: { cam: ground, yaw: [-1.1, 1.1], pitch: [0.15, Math.PI / 2], square: 0.06 },
		shape: { cam: view, yaw: [-Infinity, Infinity], pitch: [-0.2, 1.45], square: 0 },
	};
	function pick(e) {
		const box = main.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
		let reach = PICK_PX ** 2, unit = picked;
		for (const [sx, sy, i] of spots) {
			const d = (sx - x) ** 2 + (sy - y) ** 2;
			if (d < reach) { reach = d; unit = i; }
		}
		if (unit === picked) return;
		picked = unit;
		update(false);
	}
	// where the press was and how the view stood then, and whether it has gone far enough to turn it
	let from = null;
	main.addEventListener('pointerdown', e => {
		if (!e.isPrimary) return;
		if (S.view === 'units') pick(e);
		const { cam } = TURNS[S.view];
		from = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch, turns: false };
		main.setPointerCapture(e.pointerId);
	});
	main.addEventListener('lostpointercapture', () => { from = null; });
	main.addEventListener('pointermove', e => {
		if (!e.isPrimary) return;
		if (!from) {
			if (S.view === 'units') pick(e);
			return;
		}
		const { cam, yaw, pitch, square } = TURNS[S.view], dx = e.clientX - from.x, dy = e.clientY - from.y;
		from.turns ||= Math.hypot(dx, dy) > SLIP_PX;
		if (!from.turns) return;
		cam.yaw = within(from.yaw + dx * 0.01, yaw);
		if (Math.abs(cam.yaw) < square) cam.yaw = 0;
		cam.pitch = within(from.pitch + dy * 0.01, pitch);
		update(false);
	});

	exeResized(root, () => { if (data && data.view === S.view) draw(); }, $('.exe-body'));
	update(true);
})();
