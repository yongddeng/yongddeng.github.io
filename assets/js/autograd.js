// autograd.exe, for 306: one small network, x → Linear → φ → Linear → φ → Linear, under nn.MSELoss over a batch of 64,
// in float64 and in two views that share a building, whose floors are the tensors x, a₁, a₂ and z₃. Pass is the
// backward pass, a node at a time: the graph autograd records, the tape its nodes read, in 3D with each tensor lying on
// its floor, and the .grads they fill, then the step() that reads those, and under them how much is held after each.
// Target is what the gradients are for: the network with one input's gradients, and the batch on every floor as 600 steps of Adam roll it down the
// loss to its targets, a hidden layer mapped to three dimensions. One maths page stands beside both, and has the chain
// rule a line at a time.
// Every partial derivative has one of three roles, and a colour a role: ∂J/∂W and ∂J/∂b update, kept in .grad;
// δ = ∂J/∂z and ∂J/∂a back-propagate, handed down one hop and dropped; a local derivative multiplies, from what the
// forward pass saved.
// In order: the look, the network, the building, the cloth a layer folds, the training, the graph and its state, the
// motion, then what draws Pass, the wells, Target and the foot, and last the controls.
// The desktop runs a window's scripts each time it opens one, so this runs once per window and claims it with
// data-ready.
(function () {
	const root = document.querySelector('.grd:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const say = exeStatus(root);

	const WIDTHS = [2, 8, 8, 2];         // x's width, then each layer's
	const L = WIDTHS.length - 1;         // layers
	const BATCH = 64;                    // inputs in the batch
	const SHOWN = 8;                     // the inputs a tensor is drawn with, the first
	const ENTRIES = BATCH * WIDTHS[L];   // the entries nn.MSELoss takes the mean over
	const STEPS = 600, LR = 0.01;        // the training, by Adam
	const START = 40, DRAWN = 3;         // the seeds of the weights and of the inputs
	const STEP_MS = 1300;                // Run's pace at ×1, a node a step, with time to read each

	// ---- the look: plaster models in a cabinet, white boards with a soft shadow under each on a near white, and colour for
	// the three roles alone, Windows' own teal, maroon and olive: weight is what updates, grad what back-propagates and act
	// what multiplies, a local derivative. _programs.scss gives the maths page the same three ----
	const INK = {
		ink: '#242424', mute: '#6a6a6a', soft: '#9b9b9b',           // words and what is drawn, what says less, and arrows
		weight: '#7d7100', grad: '#9a1f33', act: '#008484',
		data: '#606060', param: '#3a3a3a',                          // x and y, and W and b
		paper: ['#ffffff', '#f3f2f3'],                              // the ground, from the top down
		board: '#ffffff', frame: '#e3e1e3', side: '#d3cfd3',
		shadow: 'rgba(50, 44, 50, 0.28)', under: '#efedef',         // a board's on the ground, and what lies on a board's
		own: [214, 230, 227], other: [253, 252, 247],               // the two sides of the cloth, ●'s and ○'s
		thread: 'rgba(50, 60, 60, 0.17)', hem: 'rgba(44, 48, 48, 0.6)',
		band: 'rgba(38, 38, 38, 0.07)',                             // the step reached, along the foot
	};
	// one language for memory in every pane: what is held solid in its own colour; what is gone from memory, freed or
	// dropped, faded in its own colour, a fill, a line or words; what is still to come dashed
	const GONE = { fill: 0.22, line: 0.35, text: 0.6 }, AHEAD = [3, 2.5];
	// the faces: words and the code's names in IBM Plex, and maths in KaTeX's own, as on the page, given by its size alone
	const SANS = '"IBM Plex Sans", "Helvetica Neue", Arial, sans-serif', MAIN = 'KaTeX_Main, "Times New Roman", serif';
	const FONT = '10.5px ' + SANS, SMALL = '9.5px ' + SANS, CODE = '9px ' + SANS, BOLD = '600 12px ' + SANS;
	const NAME = 13, LABEL = 11;
	// IBM Plex comes from Google Fonts with the first window, as KaTeX comes from cdnjs with the first maths. A canvas
	// cannot wait for a face, so the panes are drawn at once in the fallbacks and again once they are in
	const PLEX = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&family=IBM+Plex+Sans:wght@400;600&display=swap';
	const FACES = [FONT, BOLD, '14px KaTeX_Main', 'italic 14px KaTeX_Math', '14px KaTeX_AMS'];
	function faces() {
		let link = document.querySelector(`link[href="${PLEX}"]`);
		if (!link) {
			link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: PLEX });
			document.head.appendChild(link);
		}
		const sheet = link.sheet ? Promise.resolve() : new Promise(done => link.addEventListener('load', done, { once: true }));
		return sheet.then(() => Promise.all(FACES.map(f => document.fonts.load(f))));
	}

	// ---- numbers ----
	const sub = n => String(n).replace(/\d/g, d => '₀₁₂₃₄₅₆₇₈₉'[d]);
	// to three figures, with a true minus
	function fmt(v, p = 3) {
		if (v === 0 || !isFinite(v)) return String(v);
		const a = Math.abs(v), sign = v < 0 ? '−' : '';
		if (a >= 1e-3 && a < 1e5) return sign + String(+a.toPrecision(p));
		const e = Math.floor(Math.log10(a));
		return `${sign}${+(a / 10 ** e).toPrecision(2)}×${exePower(e)}`;
	}
	const rgba = (hex, a) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${a})`;
	const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
	const total = list => list.reduce((t, m) => t + m, 0);
	const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
	const most = M => M.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-12);

	// ---- a pane's furniture ----
	// a pane on its ground. Each is laid out for WIDE by its own high and drawn as large as it has the room for, a view in
	// the middle and the chart along the foot from side to side; taken holds by how much and how far in, for a click to undo
	const WIDE = 480, taken = new Map();
	function paper(cv, high, middle = true) {
		const { cx, W, H } = fitCanvas(cv), g = cx.createLinearGradient(0, 0, 0, H);
		INK.paper.forEach((colour, k) => g.addColorStop(k, colour));
		cx.fillStyle = g;
		cx.fillRect(0, 0, W, H);
		const k = Math.max(1, Math.min(W / WIDE, H / high)), left = middle ? Math.max(0, (W - k * WIDE) / 2) : 0;
		taken.set(cv, [k, left]);
		cx.translate(left, 0);
		cx.scale(k, k);
		return { cx, W: W / k, H: H / k };
	}
	// words as the runs they are set in, [text, font, how far down]. A font is a font, or for maths a size: its letters
	// are italic, its subscripts and powers small, and its ℝ double-struck
	const SUBS = '₀₁₂₃₄₅₆₇₈₉', POWERS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
	function typeset(text, font) {
		if (typeof font === 'string') return [[text, font, 0]];
		const small = `${0.7 * font}px ${MAIN}`, digits = (run, from) => [...run].map(d => from.indexOf(d)).join('');
		return text.match(/[₀-₉]+|[⁰¹²³⁴-⁹]+|ℝ|[A-Za-zα-ω]+|[^₀-₉⁰¹²³⁴-⁹ℝA-Za-zα-ω]+/g).map(run => {
			if (SUBS.includes(run[0])) return [digits(run, SUBS), small, 0.18 * font];
			if (POWERS.includes(run[0])) return [digits(run, POWERS), small, -0.36 * font];
			if (run === 'ℝ') return ['R', `${font}px KaTeX_AMS, ${MAIN}`, 0];
			return [run, /[A-Za-zα-ω]/.test(run) ? `italic ${font}px KaTeX_Math, ${MAIN}` : `${font}px ${MAIN}`, 0];
		});
	}
	// a run of words along the baseline y from x, each [text, colour, font], on a halo if one is given; returns where it
	// ends
	function words(cx, parts, x, y, halo = null) {
		cx.textAlign = 'left';
		for (const [text, colour, font] of parts) for (const [run, face, down] of typeset(text, font)) {
			cx.font = face;
			if (halo) {
				cx.strokeStyle = halo;
				cx.lineWidth = 3;
				cx.lineJoin = 'round';
				cx.strokeText(run, x, y + down);
			}
			cx.fillStyle = colour;
			cx.fillText(run, x, y + down);
			x += cx.measureText(run).width;
		}
		return x;
	}
	// words set from x, or centred on it, or ending at it
	function put(cx, parts, x, y, align = 'left', halo = null) {
		let w = 0;
		for (const [text, , font] of parts) for (const [run, face] of typeset(text, font)) {
			cx.font = face;
			w += cx.measureText(run).width;
		}
		words(cx, parts, align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y, halo);
	}
	// maths over a drawing, on a halo of the board so that what passes behind it does not cross it
	const over = (cx, text, colour, x, y, align = 'center') => put(cx, [[text, colour, LABEL]], x, y, align, rgba(INK.board, 0.9));
	function path(cx, pts) {
		cx.beginPath();
		pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
		cx.closePath();
	}
	function line(cx, pts, colour, width = 1, dash = []) {
		cx.strokeStyle = colour;
		cx.lineWidth = width;
		cx.setLineDash(dash);
		cx.beginPath();
		pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
		cx.stroke();
		cx.setLineDash([]);
	}
	// a path, traced by draw, stroked in a colour at a width and an opacity
	function pen(cx, draw, colour, width = 1.2, alpha = 1) {
		cx.save();
		cx.strokeStyle = colour;
		cx.globalAlpha = alpha;
		cx.lineWidth = width;
		draw();
		cx.stroke();
		cx.restore();
	}
	function penLine(cx, pts, colour, width = 1.2, alpha = 1, dash = []) {
		pen(cx, () => {
			cx.setLineDash(dash);
			cx.beginPath();
			pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
		}, colour, width, alpha);
	}
	function arrow(cx, pts, colour, width = 1.2) {
		line(cx, pts, colour, width);
		const [px, py] = pts[pts.length - 2], [x, y] = pts[pts.length - 1], a = Math.atan2(y - py, x - px);
		cx.fillStyle = colour;
		cx.beginPath();
		cx.moveTo(x, y);
		cx.lineTo(x - 5.5 * Math.cos(a - 0.42), y - 5.5 * Math.sin(a - 0.42));
		cx.lineTo(x - 5.5 * Math.cos(a + 0.42), y - 5.5 * Math.sin(a + 0.42));
		cx.fill();
	}
	const box = (cx, x, y, w, h) => {
		cx.beginPath();
		cx.rect(x, y, w, h);
	};
	const disc = (cx, x, y, r) => {
		cx.beginPath();
		cx.arc(x, y, r, 0, 2 * Math.PI);
	};
	// a disc filled and ringed in ink
	function ball(cx, x, y, r, fill, ring = 1) {
		disc(cx, x, y, r);
		cx.fillStyle = fill;
		cx.fill();
		pen(cx, () => {}, INK.ink, ring);
	}
	// a drawing's heading, from x: its title, and beside it a key a series, its mark, a line, a fill or the batch's two
	// dots, in its colour, and what it is, in one font and, if there is more, on in the words'
	const KEYED = { line: 18, fill: 13, dots: 20 };       // how far past a key's mark its words start
	function heading(cx, x, title, keys = []) {
		let left = words(cx, [[title, INK.ink, BOLD]], x, 16) + 11;
		for (const [mark, colour, text, font = FONT, more = ''] of keys) {
			cx.fillStyle = colour;
			if (mark === 'line') cx.fillRect(left, 11.5, 13, 1.8);
			else if (mark === 'fill') cx.fillRect(left, 8, 8, 8);
			else [INK.ink, INK.board].forEach((fill, k) => ball(cx, left + 3 + 9 * k, 12.5, 2.8, fill));
			left = words(cx, [[text, INK.mute, font], [more, INK.mute, FONT]], left + KEYED[mark], 16) + 11;
		}
	}
	// a sheet's side, on the edges of it that face the eye
	function side(cx, pts, thick, colour) {
		const middle = total(pts.map(p => p[1])) / pts.length;
		pts.forEach((p, i) => {
			const q = pts[(i + 1) % pts.length];
			if ((p[1] + q[1]) / 2 <= middle) return;
			path(cx, [p, q, [q[0], q[1] + thick], [p[0], p[1] + thick]]);
			cx.fillStyle = colour;
			cx.fill();
		});
	}
	// a board, over its shadow, whose blur and drop the canvas takes in its own pixels, not in these
	function board(cx, pts) {
		const k = cx.getTransform().a;
		cx.save();
		Object.assign(cx, { shadowColor: INK.shadow, shadowBlur: 13 * k, shadowOffsetY: 6 * k });
		path(cx, pts);
		cx.fillStyle = INK.board;
		cx.fill();
		cx.restore();
		side(cx, pts, 3, INK.side);
		pen(cx, () => path(cx, pts), INK.frame, 0.9);
	}

	// ---- the building: every stack of boards stands on its own spot and turns about its own upright, all by the one drag,
	// so that none comes in front of another however far they are turned. A place on one is X across, Y back and Z up, in
	// pixels from the middle of its lowest board ----
	const HOME = [0.3, 0.4];
	let [turn, tilt] = HOME;
	const eye = (mid, F) => {
		const c = Math.cos(turn), s = Math.sin(turn);
		return (X, Y, Z) => [mid + X * c - Y * s, F - Z - tilt * (X * s + Y * c)];
	};
	// how far away a place is, the farther the larger, for what is nearer to be drawn over it
	const away = (X, Y, Z = 0) => X * Math.sin(turn) + Y * Math.cos(turn) - tilt * Z;
	// how far below its a the parts of a storey lie, in storeys: φ, z, the bias added, the product, and the last two's
	// middle; the last layer has no φ, so its two sit higher
	const DOWN = { phi: 0.2, z: 0.42, add: 0.62, mul: 0.8, layer: 0.71 }, LAST = { add: 0.4, mul: 0.58, layer: 0.49 }, LOSS = 27;
	const below = (part, l, G) => l * G - (l === L && part !== 'z' ? LAST : l === L ? { z: 0 } : DOWN)[part] * G;
	const CELL = 5.4, DEEP = 4, THICK = 1.8;
	const corners = (at, x0, x1, y0, y1, Z) => [at(x0, y1, Z), at(x1, y1, Z), at(x1, y0, Z), at(x0, y0, Z)];
	const slab = (cx, at, x0, x1, deep, Z) => board(cx, corners(at, x0, x1, -deep, deep, Z));
	// a matrix lying flat, from X across: a row a step nearer, a column a step right, a cell darker the larger. alpha is
	// how much of it is still held; one still to come is a dashed outline. Returns the edges the eye has at its front, its
	// back and its left, whichever they are at this turn, and its box for a click
	function plate(cx, at, { X, Z, M, rows, cols, colour, alpha = 1, wide = cols * CELL, ahead = false }) {
		const n = Math.min(rows, SHOWN), h = n * DEEP / 2, c = wide / cols, pts = corners(at, X, X + wide, -h, h, Z);
		if (ahead) penLine(cx, [...pts, pts[0]], colour, 0.9, 0.45, AHEAD);
		else {
			const top = most(M), held = alpha > GONE.fill;
			const rim = rgba(colour, held ? 0.55 : 0.25);
			if (held) side(cx, pts, THICK, rim);
			path(cx, pts);
			cx.fillStyle = INK.board;
			cx.fill();
			pen(cx, () => {}, rim, 0.8);
			for (let r = 0; r < n; r++) for (let k = 0; k < cols; k++) {
				path(cx, corners(at, X + k * c + 0.35, X + (k + 1) * c - 0.35, h - (r + 1) * DEEP + 0.35, h - r * DEEP - 0.35, Z));
				cx.fillStyle = rgba(colour, alpha * (0.06 + 0.94 * Math.abs(M[r * cols + k]) / top));
				cx.fill();
			}
		}
		const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
		const edges = pts.map((p, i) => [p, pts[(i + 1) % 4]].sort((a, b) => a[0] - b[0])), middle = ([a, b]) => mix(a, b, 0.5);
		const facing = (k, way) => edges.reduce((m, e) => (way * (middle(e)[k] - middle(m)[k]) > 0 ? e : m));
		return { pts, front: facing(1, 1), back: middle(facing(1, -1)), left: middle(facing(0, -1)),
			x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
	}
	// ---- the network: x → Linear → φ → Linear → φ → Linear → z₃, under
	// nn.MSELoss, in float64 ----
	// each activation: its φ and φ′, φ′ from what its node saved, and the node autograd records for it
	const ACTS = {
		tanh: { label: 'tanh', f: Math.tanh, d: a => 1 - a * a, node: 'TanhBackward0' },
		relu: { label: 'ReLU', f: z => Math.max(z, 0), d: a => (a > 0 ? 1 : 0), node: 'ReluBackward0' },
	};
	// two interlocking arcs, an input of one and then of the other, and a target for each
	const TARGETS = [[-0.7, 0.5], [0.7, -0.5]], ARC = Array.from({ length: BATCH }, (_, k) => k % 2);
	const X = new Float64Array(BATCH * 2), Y = Float64Array.from(ARC.flatMap(c => TARGETS[c]));
	{
		const r = exeRng(DRAWN), off = () => (r() + r() - 1) * 0.16;
		ARC.forEach((c, k) => {
			const t = Math.PI * ((k >> 1) + 0.5) / (BATCH / 2);
			X.set(c ? [0.55 - Math.cos(t) + off(), 0.23 - 0.95 * Math.sin(t) + off()] : [-0.55 + Math.cos(t) + off(), -0.35 + 0.95 * Math.sin(t) + off()], 2 * k);
		});
	}
	// layer l of net, over n rows of a
	function linear(net, l, a, n) {
		const no = WIDTHS[l], ni = WIDTHS[l - 1], W = net.W[l], b = net.b[l], z = new Float64Array(n * no);
		for (let r = 0; r < n; r++) for (let o = 0; o < no; o++) {
			let t = b[o];
			for (let i = 0; i < ni; i++) t += a[r * ni + i] * W[o * ni + i];
			z[r * no + o] = t;
		}
		return z;
	}
	function forward(net, x = X, n = BATCH) {
		const a = [x], z = [null];
		for (let l = 1; l <= L; l++) {
			z[l] = linear(net, l, a[l - 1], n);
			a[l] = l < L ? z[l].map(ACTS[S.act].f) : z[l];
		}
		return { a, z };
	}
	// J as nn.MSELoss() takes it: the mean over all the batch's entries
	const lossOf = a => a[L].reduce((t, v, k) => t + (v - Y[k]) ** 2, 0) / ENTRIES;
	function backward(net, { a }) {
		const d = [], da = [], gW = [], gb = [];
		d[L] = a[L].map((v, k) => 2 * (v - Y[k]) / ENTRIES);
		for (let l = L; l >= 1; l--) {
			const no = WIDTHS[l], ni = WIDTHS[l - 1], W = net.W[l];
			gW[l] = new Float64Array(no * ni);
			gb[l] = new Float64Array(no);
			da[l - 1] = new Float64Array(BATCH * ni);
			for (let r = 0; r < BATCH; r++) for (let o = 0; o < no; o++) {
				const g = d[l][r * no + o];
				gb[l][o] += g;
				for (let i = 0; i < ni; i++) {
					gW[l][o * ni + i] += g * a[l - 1][r * ni + i];
					da[l - 1][r * ni + i] += g * W[o * ni + i];
				}
			}
			if (l > 1) d[l - 1] = da[l - 1].map((v, k) => v * ACTS[S.act].d(a[l - 1][k]));
		}
		return { d, da, gW, gb };
	}
	function transpose(M, rows, cols) {
		const T = new Float64Array(rows * cols);
		for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) T[c * rows + r] = M[r * cols + c];
		return T;
	}
	// ---- the cloth: the part of x's plane the batch lies in, with its corners rounded, as a mesh every layer can fold.
	// Its cells are squares, cut where the rim crosses them; a drawn square is four cells wide ----
	const FLOOR = [1.9, 1.32], ROOM = [3.5, 2.3];    // half a floor, and how far across and back a cloth may reach on it
	const UNDER = 1.3, LEAN = HOME[1] / Math.cos(HOME[0]);    // how high it may stand at the middle, and how much lower a step back, to be clear of the floor above
	const KEPT = 3;                      // the directions of a hidden layer π keeps: across, back and up
	const cloth = (() => {
		const [I, J] = [40, 22], STEP = 0.089, SQUARE = 4, ROUND = 0.62, half = [I * STEP / 2, J * STEP / 2], xs = [], names = {}, cells = [];
		const spot = ([i, j]) => [i * STEP - half[0], j * STEP - half[1]];
		const over = p => {
			const [a, b] = spot(p).map((c, k) => Math.abs(c) - half[k] + ROUND);
			return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - ROUND;
		};
		const vertex = p => (names[p] ??= xs.push(...spot(p)) / 2 - 1);
		for (let j = 0; j < J; j++) for (let i = 0; i < I; i++) {
			const ring = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], rim = [], piece = ring.flatMap((p, k) => {
				const q = ring[(k + 1) % 4], a = over(p), b = over(q);
				if (a < 0 === b < 0) return a < 0 ? [p] : [];
				rim.push(mix(p, q, a / (a - b)));
				return a < 0 ? [p, rim.at(-1)] : [rim.at(-1)];
			});
			if (!piece.length) continue;
			const pairs = piece.map((p, k) => [p, piece[(k + 1) % piece.length]]), along = (k, at) => ([p, q]) => p[k] === at && q[k] === at;
			// the squares' sides that run along this cell's own two
			const sides = [...((i - I / 2) % SQUARE ? [] : pairs.filter(along(0, i))), ...((j - J / 2) % SQUARE ? [] : pairs.filter(along(1, j)))];
			// and the rim, where it cuts the cell or runs along the edge of the mesh
			const edge = [along(0, 0), along(0, I), along(1, 0), along(1, J)].flatMap(on => pairs.filter(on));
			if (rim.length === 2) edge.push(rim);
			const named = list => list.map(pair => pair.map(vertex));
			cells.push({ ring: piece.map(vertex), sides: named(sides), rim: named(edge) });
		}
		return { xs: Float64Array.from(xs), cells };
	})();
	// the cloth under this network: where each vertex lands on every floor, and in each cell the side nearer ●'s target
	// and the line as near to one as to the other. A place between two vertices is [one, other, how far]
	let folded = {};
	function fold() {
		if (folded.net === net) return folded;
		const on = forward(net, cloth.xs, cloth.xs.length / 2).a.map((a, l) => rowsOf(a, WIDTHS[l]).map(p => land(l, p))), side = on[L].map(p => far(p, 0) - far(p, 1));
		const cells = cloth.cells.map(cell => {
			const { ring } = cell, line = [], own = ring.flatMap((p, k) => {
				const q = ring[(k + 1) % ring.length], a = side[p], b = side[q];
				if (a < 0 === b < 0) return a < 0 ? [p] : [];
				line.push([p, q, a / (a - b)]);
				return a < 0 ? [p, line.at(-1)] : [line.at(-1)];
			});
			return { ...cell, own, line: line.length === 2 ? [line] : [] };
		});
		// a vertex or a place, h floors up
		const at = (k, h) => {
			if (Array.isArray(k)) return mix(at(k[0], h), at(k[1], h), k[2]);
			const l = Math.min(L, Math.floor(h));
			return h > l ? mix(on[l][k], on[l + 1][k], h - l) : on[l][k];
		};
		return (folded = { net, cells, at });
	}
	// twice the area of a corner of the cloth as its floor has it, and below 0 if it lies face down
	const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
	// where a value of layer l lands on its floor, and how high over it: as it is, and flat, where the layer is ℝ²
	// already, but for the wells at the top, where it stands as high as its loss for target c
	const land = (l, p, c = nearer(p)) => (history().maps[l] ? history().maps[l].to(p) : [...p, l === L ? far(p, c) ** 2 / 2 : 0]);
	// how far the batch spreads along each direction of layer l, at this step
	function spreads(l) {
		const rows = rowsOf(fw.a[l], WIDTHS[l]), mean = rows[0].map((_, j) => rows.reduce((t, r) => t + r[j], 0) / rows.length);
		return history().maps[l].v.map(e => Math.sqrt(rows.reduce((t, r) => t + e.reduce((s, c, j) => s + c * (r[j] - mean[j]), 0) ** 2, 0) / rows.length));
	}
	const rowsOf = (M, n) => Array.from({ length: M.length / n }, (_, r) => Array.from(M.subarray(r * n, (r + 1) * n)));

	// ---- the training: the weights after each step of Adam, how many inputs are nearer their own target there, and for
	// each wide layer one map for all the steps, so that a floor holds still ----
	const runs = {};
	function history() {
		if (runs[S.act]) return runs[S.act];
		const r = exeRng(START), nets = [], right = [], seen = WIDTHS.map(() => []);
		let net = { W: [null], b: [null] };
		for (let l = 1; l <= L; l++) {
			const k = 1 / Math.sqrt(WIDTHS[l - 1]);
			net.W[l] = Float64Array.from({ length: WIDTHS[l] * WIDTHS[l - 1] }, () => (2 * r() - 1) * k * 1.4);
			net.b[l] = Float64Array.from({ length: WIDTHS[l] }, () => (2 * r() - 1) * k);
		}
		const zeros = () => ({ W: net.W.map(p => p && p.map(() => 0)), b: net.b.map(p => p && p.map(() => 0)) }), m = zeros(), v = zeros();
		for (let t = 1; t <= STEPS + 1; t++) {
			const fw = forward(net), bw = backward(net, fw), grad = { W: bw.gW, b: bw.gb };
			nets.push(net);
			right.push(rowsOf(fw.a[L], 2).filter((p, k) => nearer(p) === ARC[k]).length);
			if (t % 20 === 1) for (let l = 1; l < L; l++) seen[l].push(...rowsOf(fw.a[l], WIDTHS[l]));
			const next = { W: [null], b: [null] };
			for (const k of ['W', 'b']) for (let l = 1; l <= L; l++) next[k][l] = net[k][l].map((p, i) => {
				const g = grad[k][l][i];
				m[k][l][i] = 0.9 * m[k][l][i] + 0.1 * g;
				v[k][l][i] = 0.999 * v[k][l][i] + 0.001 * g * g;
				return p - LR * (m[k][l][i] / (1 - 0.9 ** t)) / (Math.sqrt(v[k][l][i] / (1 - 0.999 ** t)) + 1e-8);
			});
			net = next;
		}
		// and the ones the last step's gradients would make, for the step() a pass ends in
		return (runs[S.act] = { nets: [...nets, net], right, maps: seen.map((rows, l) => (rows.length ? fitted(principal(rows), l, nets) : null)) });
	}
	const far = (p, c) => Math.hypot(p[0] - TARGETS[c][0], p[1] - TARGETS[c][1]), nearer = p => (far(p, 0) < far(p, 1) ? 0 : 1);
	// the principal directions of a layer's rows about their mean, all of them and the widest first, by orthogonal
	// iteration
	const dot = (p, q) => p.reduce((t, c, j) => t + c * q[j], 0);
	function principal(rows) {
		const mean = rows[0].map((_, j) => rows.reduce((t, r) => t + r[j], 0) / rows.length), off = rows.map(r => r.map((e, j) => e - mean[j]));
		const cov = mean.map((_, i) => mean.map((_, j) => off.reduce((t, r) => t + r[i] * r[j], 0)));
		let v = mean.map((_, k) => mean.map((_, j) => (j === k ? 1 : 0.1 * (j + 1))));
		for (let t = 0; t < 300; t++) {
			v = v.map(e => cov.map(row => dot(row, e)));
			for (let k = 0; k < v.length; k++) {
				for (const w of v.slice(0, k)) {
					const over = dot(v[k], w);
					v[k] = v[k].map((e, j) => e - over * w[j]);
				}
				const size = Math.hypot(...v[k]);
				v[k] = v[k].map(e => e / size);
			}
		}
		return { v, mean };
	}
	// π: a place of layer l along its first three directions, the third for its height, at one scale for all three and all
	// the training, by which the cloth never leaves its floor
	function fitted({ v, mean }, l, nets) {
		const along = p => v.slice(0, KEPT).map(e => e.reduce((t, c, j) => t + c * (p[j] - mean[j]), 0));
		const laid = net => rowsOf(forward(net, cloth.xs, cloth.xs.length / 2).a[l], WIDTHS[l]).map(along);
		// a direction is as good as its opposite, so the second is the one by which the trained cloth lies face up, and the
		// third the one by which it rises towards the back
		const end = laid(nets.at(-1)), face = total(cloth.cells.map(({ ring: [p, q, r] }) => cross(end[p], end[q], end[r])));
		if (face < 0) v[1] = v[1].map(c => -c);
		if (face * total(end.map(p => p[1] * p[2])) < 0) v[2] = v[2].map(c => -c);
		const seen = nets.filter((_, t) => t % 20 === 0).flatMap(laid);
		const highest = of => seen.reduce((m, p) => Math.max(m, of(p)), -Infinity);
		const least = [0, 1, 2].map(k => -highest(p => -p[k])), most = [0, 1].map(k => highest(p => p[k]));
		const from = [(least[0] + most[0]) / 2, (least[1] + most[1]) / 2, least[2]], tall = highest(p => p[2] - from[2] + LEAN * (p[1] - from[1]));
		const scale = Math.min(...ROOM.map((room, k) => room / (most[k] - least[k])), UNDER / tall);
		return { v, to: p => along(p).map((c, k) => scale * (c - from[k])) };
	}

	// ---- state: the toolbar's settings, the view, how many nodes the pass has run, and one more once step() has, how many
	// steps the training has had, and the input the network's units hold ----
	const S = { act: 'tanh', retainGrad: false, xGrad: false, retainGraph: false, view: 'pass', step: 0, at: 0, one: 62 };
	let net, fw, bw, plan;
	// where the parts were drawn, for a click to find: { x0, x1, y0, y1 } with a node or an input
	let marks = [], columnsAt = null;

	// ---- the graph model(x) leaves: a node per op that needs a gradient,
	// numbered in the order the forward pass made it (its sequence number), and
	// an AccumulateGrad for each leaf that requires grad, which runs as soon as it
	// is ready. Each node keeps what it saved; each edge, the partial derivative
	// it hands on, and the .grad retain_grad() keeps it in ----
	function build() {
		net = history().nets[S.at];
		fw = forward(net);
		bw = backward(net, fw);
		const nodes = {}, edges = [];
		let seq = 0;
		const node = (id, name, l, saved) => (nodes[id] = { id, name, l, seq: seq++, saved, kids: [] });
		const tensor = (name, rows, cols, data, role, bytes = rows * cols * 4) => ({ name, rows, cols, data, role, bytes });
		const A = WIDTHS.map((n, l) => tensor(l === 0 ? 'x' : `${l < L ? 'a' : 'z'}${sub(l)}`, BATCH, n, fw.a[l], l === 0 ? 'data' : 'loc'));
		const YS = tensor('y', BATCH, WIDTHS[L], Y, 'data');
		for (let l = 1; l <= L; l++) {
			node('T' + l, 'TBackward0', l, []);
			// Wᵀ, a view of W, is saved only if the layer's input needs a gradient: not at layer 1 unless x requires grad
			const Wt = tensor(`W${sub(l)}ᵀ`, WIDTHS[l - 1], WIDTHS[l], transpose(net.W[l], WIDTHS[l], WIDTHS[l - 1]), 'param', 0);
			node('M' + l, 'AddmmBackward0', l, l > 1 || S.xGrad ? [A[l - 1], Wt] : [A[l - 1]]);
			if (l < L) node('F' + l, ACTS[S.act].node, l, [A[l]]);
		}
		node('loss', 'MseLossBackward0', L, [A[L], YS]);
		const acc = (id, of, l) => (nodes[id] = { id, name: 'AccumulateGrad', of, l, seq: Infinity, saved: [], kids: [] });
		for (let l = 1; l <= L; l++) {
			acc('AW' + l, `W${sub(l)}`, l);
			acc('Ab' + l, `b${sub(l)}`, l);
		}
		if (S.xGrad) acc('Ax', 'x', 0);
		const edge = (from, to, t, kept = null) => {
			edges.push({ from, to, ...t, kept });
			nodes[from].kids.push(to);
		};
		const delta = l => tensor(`δ${sub(l)}`, BATCH, WIDTHS[l], bw.d[l], 'mid');
		edge('loss', 'M' + L, delta(L), `z${sub(L)}.grad`);
		for (let l = L; l >= 1; l--) {
			const no = WIDTHS[l], ni = WIDTHS[l - 1], k = l - 1;
			edge('M' + l, 'Ab' + l, tensor(`∂J/∂b${sub(l)}`, no, 1, bw.gb[l], 'mid'));
			edge('M' + l, 'T' + l, tensor(`∂J/∂W${sub(l)}ᵀ`, ni, no, transpose(bw.gW[l], no, ni), 'mid'));
			edge('T' + l, 'AW' + l, tensor(`∂J/∂W${sub(l)}`, no, ni, bw.gW[l], 'mid'));
			if (k) {
				edge('M' + l, 'F' + k, tensor(`∂J/∂a${sub(k)}`, BATCH, ni, bw.da[k], 'mid'), `a${sub(k)}.grad`);
				edge('F' + k, 'M' + k, delta(k), `z${sub(k)}.grad`);
			} else if (S.xGrad) edge('M1', 'Ax', tensor('∂J/∂x', BATCH, ni, bw.da[0], 'mid'));
		}
		// the engine's order: of the nodes ready, the one with the highest sequence number first
		const ready = [nodes.loss], order = [];
		while (ready.length) {
			ready.sort((p, q) => q.seq - p.seq);
			const n = ready.shift();
			order.push(n.id);
			n.ran = order.length;
			for (const k of n.kids) ready.push(nodes[k]);
		}
		plan = { nodes, edges, order, A, Y: YS };
	}
	// after s nodes have run: a gradient is made when its node runs and dropped once the next has run, unless
	// retain_grad() keeps it; AccumulateGrad keeps the tensor it is handed as .grad; what a node saved goes once
	// every node that saved it has run, unless retain_graph=True
	const ran = (id, s) => plan.nodes[id].ran <= s;
	const edgeOf = (from, to) => plan.edges.find(e => e.from === from && e.to === to);
	function edgeState(e, s) {
		if (!ran(e.from, s)) return 'ahead';
		const to = plan.nodes[e.to];
		if (!ran(e.to, s)) return plan.nodes[e.from].ran === s ? 'new' : 'live';
		if (to.name === 'AccumulateGrad') return 'grad';
		if (S.retainGrad && e.kept) return 'kept';
		return to.ran === s ? 'used' : 'gone';
	}
	const holders = t => Object.values(plan.nodes).filter(n => n.saved.includes(t));
	function savedState(t, s) {
		const by = holders(t), now = by.some(n => n.ran === s);
		if (S.retainGraph || by.some(n => !ran(n.id, s))) return now ? 'read' : 'live';
		return now ? 'freed' : 'gone';
	}
	// once every node has run, step() has too, and the parameters are the next step's
	const stepped = s => s > plan.order.length, after = () => history().nets[S.at + 1];
	const held = st => ['new', 'live', 'kept', 'grad'].includes(st), dropped = st => ['used', 'gone'].includes(st);
	// the node a node shares its place with: a layer's TBackward0 and AccumulateGrads, and x's, its AddmmBackward0's
	const ownerOf = id => (id === 'Ax' ? 'M1' : /^(T|AW|Ab)\d$/.test(id || '') ? 'M' + id.slice(-1) : id);
	// how much of a gradient is left to draw: all of it while it is held, fading as the node that reads it runs
	const remains = (st, q) => (held(st) ? 1 : st === 'used' ? 1 - (1 - GONE.fill) * q : GONE.fill);

	// ---- motion: the forward pass climbing the building, in Target the gradients falling back down it, and one node's
	// own step ----
	const MS = { climb: 2800, fall: 2100, node: 900 };
	let move = null;
	const u = kind => (move && move.kind === kind ? within((performance.now() - move.t0) * speed / MS[kind], 0, 1) : 1);
	const ease = t => t * t * (3 - 2 * t);

	// ---- Pass, in the order a node works in: the graph autograd recorded, a node level with the op it undoes; the tape in
	// 3D, with what the node reads; and W and b over their .grads, with what it writes. Up the tape runs the wire of the
	// forward pass, through a × and a + a layer, its φ and the loss. Left of it lies each tensor's value, tied in teal to
	// the node that saved it, and right of it falls ∂J/∂ of each ----
	const SPINE = 118, TAPE = 217, PARAMS = 382;         // where the three stand
	const RIGHT = 6, ASIDE = 60;         // how far from the wire a plate starts, and a name, clear of the boards at any turn
	const nameInk = (st, colour) => (st === 'ahead' ? rgba(INK.mute, 0.75) : dropped(st) ? rgba(colour, GONE.text) : colour);
	const gates = l => [['mul', '×', 'M' + l], ['add', '+', 'M' + l], ...(l < L ? [['phi', 'φ', 'F' + l]] : [])];
	// which gate of a layer the node running works: AddmmBackward0 both × and +, then the leaf it feeds
	const WORKS = { mul: /^(M|T|AW|Ax)/, add: /^(M|Ab)/, phi: /^F/, loss: /^loss/ };
	const gateOn = (type, id, run) => ownerOf(run) === id && WORKS[type].test(run);
	// how high a node stands, level with the op it undoes, and whether the forward pass has come as far as recording it
	const level = (id, G) => (id === 'loss' ? L * G + LOSS : below(id[0] === 'F' ? 'phi' : 'layer', +id[1], G));
	const recorded = (id, reach) => reach >= (id === 'loss' ? L + 0.5 : id === 'Ax' ? 0.5 : +id.slice(-1) - (id[0] === 'F' ? 0.25 : 0.5));
	function drawPass(cv, s) {
		const { cx, H } = paper(cv, 402), F = H - 50, G = (F - 88) / L, view = { F, G, at: eye(TAPE, F) }, reach = s ? L + 1 : (L + 1) * u('climb');
		heading(cx, 18, 'The graph', [['line', INK.act, 'saved']]);
		heading(cx, 166, 'The tape', [['fill', INK.act, 'value'], ['fill', INK.grad, 'gradient']]);
		heading(cx, 358, 'W, b', [['fill', INK.weight, '.grad']]);
		const { values, falls, signs } = tape(cx, view, s, reach);
		ties(cx, view, s, reach, values, falls);
		graph(cx, view, s, reach);
		// the gates over the ties that pass behind them
		for (const sign of signs) gate(cx, view.at, sign, plan.order[s - 1]);
		for (let l = 1; l <= L; l++) parameters(cx, view, l, s);
	}
	// the gradients handed down, δ₃ to ∂J/∂x, each with the edge that carries it and how high it lies
	const stem = G => Array.from({ length: L }, (_, i) => L - i).flatMap(l => [
		{ l, e: l === L ? edgeOf('loss', 'M' + l) : edgeOf('F' + l, 'M' + l), Z: below('z', l, G) },
		{ l: l - 1, e: l > 1 ? edgeOf('M' + l, 'F' + (l - 1)) : edgeOf('M1', 'Ax'), Z: (l - 1) * G },
	]).filter(g => g.e);
	// a name beside the tape, level with its plate, on the side the plate is at this turn: a gradient's is the wire's right
	// and a value's its left, until they are turned about
	function beside(cx, F, Z, text, colour, size, way) {
		const right = way * Math.cos(turn) >= 0;
		put(cx, [[text, colour, size]], TAPE + (right ? ASIDE : -ASIDE), F - Z + 4, right ? 'left' : 'right', rgba(INK.paper[1], 0.9));
	}
	function tape(cx, { F, G, at }, s, reach) {
		const values = [], falls = [], signs = [], parts = [], q = ease(u('node'));
		// what lies at a height, drawn from the lowest up, so that a floor covers what is under it
		const lay = (Z, draw) => parts.push([Z, draw]);
		// a value: solid while a node holds it, faded once none does; x and y are yours, and stay
		const value = ({ data: M, rows, cols, role }, Z, alpha) => plate(cx, at, { X: -RIGHT - cols * CELL, Z, M, rows, cols, colour: role === 'data' ? INK.data : INK.act, alpha });
		const alphaOf = t => (t.role === 'data' ? 1 : { freed: 1 - (1 - GONE.fill) * q, gone: GONE.fill }[savedState(t, s)] ?? 1);
		const wire = (from, to) => lay(from + 0.1, () => {
			const top = Math.min(to, reach * G);
			line(cx, [at(0, 0, from), at(0, 0, to)], rgba(INK.ink, 0.25), 1);
			if (top > from) line(cx, [at(0, 0, from), at(0, 0, top)], INK.ink, 1.1);
		});
		for (let l = 0; l <= L; l++) {
			lay(l * G, () => {
				slab(cx, at, -52, 52, 19, l * G);
				if (reach >= l) values[l] = value(plan.A[l], l * G, alphaOf(plan.A[l]));
			});
			if (l === L) break;
			wire(l * G, (l + 1) * G);
			for (const [type, text, id] of gates(l + 1)) {
				// z, between + and φ, is read by nothing after the forward pass, so nothing keeps it
				const Z = below('z', l + 1, G);
				if (type === 'phi' && reach >= l + 0.75) lay(Z, () => value({ ...plan.A[l + 1], data: fw.z[l + 1] }, Z, GONE.fill));
				signs.push({ type, text, id, Z: below(type, l + 1, G), lit: reach >= l + 0.5 });
			}
		}
		const top = L * G + LOSS, lit = reach >= L + 0.5;
		wire(L * G, top);
		lay(top, () => { values.y = value(plan.Y, top, 1); });
		signs.push({ type: 'loss', text: 'mse', id: 'loss', Z: top, lit });
		// each gradient as a plate right of the wire. As its node runs it falls from where the one before lay, the first from
		// the loss
		stem(G).forEach((g, i, all) => {
			const st = edgeState(g.e, s), { data: M, rows, cols } = g.e, before = i ? [all[i - 1].e.cols, all[i - 1].Z] : [WIDTHS[L], top];
			const [across, Z] = st === 'new' && q < 1 ? mix(before, [cols, g.Z], q) : [cols, g.Z];
			lay(Z + 0.2, () => {
				const p = plate(cx, at, { X: RIGHT, Z, M, rows, cols, wide: across * CELL, colour: INK.grad, alpha: remains(st, q), ahead: st === 'ahead' });
				marks.push({ ...p, node: g.e.from });
				falls[i] = { ...p, e: g.e };
			});
			beside(cx, F, g.Z, g.e.name, nameInk(st, INK.grad), LABEL, 1);
		});
		for (const [, draw] of parts.sort((a, b) => a[0] - b[0])) draw();
		plan.A.forEach((t, l) => beside(cx, F, l * G, t.name, INK.ink, NAME, -1));
		put(cx, [['y', INK.data, NAME]], values.y.back[0], values.y.y0 - 4, 'center');
		const [x, y] = at(0, 0, top);
		line(cx, [[(values.y.x0 + values.y.x1) / 2, y], [x, y]], INK.ink, 1);
		if (lit) put(cx, [['J ', INK.ink, NAME], [fmt(lossOf(fw.a)), INK.mute, SMALL]], Math.max(x + 13, values.y.x1 + 5), y + 1);
		return { values, falls, signs };
	}
	// a gate: a disc with its sign, ringed while its node is at work
	const SIGNS = { mul: '12px ' + MAIN, add: '12px ' + MAIN, phi: 'italic 11px KaTeX_Math, ' + MAIN, loss: '6.6px ' + SANS };
	function gate(cx, at, { type, text, id, Z, lit }, run) {
		const [x, y] = at(0, 0, Z), r = type === 'loss' ? 8.5 : 6.2;
		cx.globalAlpha = lit ? 1 : 0.35;
		ball(cx, x, y, r, INK.board, gateOn(type, id, run) ? 2 : 0.9);
		cx.font = SIGNS[type];
		cx.fillStyle = INK.ink;
		cx.textAlign = 'center';
		cx.fillText(text, x, y + (type === 'loss' ? 2 : 3.4));
		cx.globalAlpha = 1;
		marks.push({ x0: x - r, x1: x + r, y0: y - r, y1: y + r, node: id });
	}
	// a node's factors, tied to it at its own height: in teal what it saved, while it holds it, thicker as it is read,
	// and in maroon, as it runs, the gradient it is handed. What lies over a node comes in above what lies under it
	function ties(cx, { F, G }, s, reach, values, falls) {
		const tie = ([x, y], to, colour, width, alpha = 1) => {
			cx.globalAlpha = alpha;
			line(cx, [[SPINE, to], [x, to], [x, y]], colour, width);
			disc(cx, x, y, 1.9);
			cx.fillStyle = colour;
			cx.fill();
			cx.globalAlpha = 1;
		};
		for (const { id, saved, ran: when } of Object.values(plan.nodes)) {
			const y = F - level(ownerOf(id), G), p = values[plan.A.indexOf(saved[0])];
			if (!p || !recorded(id, reach) || (!S.retainGraph && when < s)) continue;
			const width = when === s ? 1.9 : 1, alpha = when === s && !S.retainGraph ? 1 - ease(u('node')) : 1;
			if (id === 'loss') tie(values.y.left, y - 1, INK.act, width, alpha);
			if (id[0] === 'F') tie(mix(...p.front, 0.5), y - 2.5, INK.act, width, alpha);
			else tie(p.back, y + 2.5, INK.act, width, alpha);
		}
		const fall = falls.find(({ e }) => plan.nodes[e.to].ran === s && e.to !== 'Ax');
		if (!fall) return;
		const up = fall.e.to[0] === 'F' ? 2.5 : -2.5;
		tie(mix(...fall.front, 0.15), F - level(fall.e.to, G) + up, INK.grad, 1.9);
	}
	// the graph: a node a circle, numbered as the engine runs it and filled in while it does, down the spine, and left of
	// a layer's AddmmBackward0 its TBackward0 and the AccumulateGrads of its W and b. A layer's name is that of the one
	// that is running
	const NODE = 6.5, LEAF = 22;
	function stand(id, { F, G }) {
		if (id === 'Ax') return [SPINE, F + 20];
		const y = F - level(ownerOf(id), G), [dx, dy] = { T: [1, 0], AW: [2, 0], Ab: [1, 15] }[id.slice(0, -1)] || [0, 0];
		return [SPINE - dx * LEAF, y + dy];
	}
	function graph(cx, view, s, reach) {
		const { nodes, edges, order } = plan, run = order[s - 1];
		for (const e of edges) {
			const pts = [stand(e.from, view), stand(e.to, view)], st = edgeState(e, s);
			if (!recorded(e.from, reach)) continue;
			if (st === 'ahead') penLine(cx, pts, INK.grad, 1, 0.6, AHEAD);
			else penLine(cx, pts, INK.grad, 1.3, held(st) ? 1 : GONE.line);
		}
		for (const id of order) {
			if (!recorded(id, reach)) continue;
			const [x, y] = stand(id, view), { ran: k, name, of } = nodes[id], now = id === run, ink = k < s ? INK.mute : INK.ink;
			disc(cx, x, y, NODE);
			cx.fillStyle = now ? INK.ink : INK.board;
			cx.fill();
			pen(cx, () => {}, k < s ? INK.soft : INK.ink, 0.9);
			put(cx, [[String(k), now ? '#ffffff' : ink, '7.4px ' + SANS]], x, y + 2.7, 'center');
			marks.push({ x0: x - NODE, x1: x + NODE, y0: y - NODE, y1: y + NODE, node: id });
			if (of) put(cx, [[of, ink, LABEL]], x - NODE - 3, y + 3.5, 'right');
			else if (id[0] === 'M') put(cx, [[ownerOf(run) === id ? nodes[run].name : name, ownerOf(run) === id ? INK.ink : ink, CODE]], x - NODE - 3, y - 9, 'right');
			else if (id[0] !== 'T') put(cx, [[name, ink, CODE]], x - NODE - 3, y + 3, 'right');
		}
	}
	// a layer's W and b, yours throughout, and under them their .grads, empty until AccumulateGrad stores them. step() reads
	// each .grad and moves what stands over it, by a change that goes up in olive while the .grad stays. Their names are W's
	// at the left and b's at the right, clear of the boards at any turn
	const SHELF = { half: 31, deep: 18, aside: 36 };
	function parameters(cx, { F, G }, l, s) {
		const at = eye(PARAMS, F), no = WIDTHS[l], ni = WIDTHS[l - 1], top = l * G - 0.27 * G, under = l * G - 0.76 * G, W = 17 - ni * CELL, b = 22.5, q = ease(u('node'));
		slab(cx, at, -SHELF.half, SHELF.half, SHELF.deep, under);
		for (const [id, X, M, cols] of [['AW' + l, W, bw.gW[l], ni], ['Ab' + l, b, bw.gb[l], 1]]) {
			const p = plate(cx, at, { X, Z: under, M, rows: no, cols, colour: INK.weight, alpha: plan.nodes[id].ran === s ? q : 1, ahead: !ran(id, s) });
			marks.push({ ...p, node: id });
		}
		const now = { W: net.W[l], b: net.b[l] };
		if (stepped(s)) for (const [of, X, cols] of [['W', W, ni], ['b', b, 1]]) {
			const from = now[of], to = after()[of][l], [x, foot] = at(X + cols * CELL / 2, 0, under), tip = at(X + cols * CELL / 2, -SHELF.deep, top)[1] + 6;
			if (q < 1) plate(cx, at, { X, Z: under + (top - under) * q, M: to.map((v, i) => v - from[i]), rows: no, cols, colour: INK.weight });
			else arrow(cx, [[x, foot - no * DEEP * tilt / 2 - 3], [x, tip]], INK.weight, 1.6);
			now[of] = mix(from, to, q);
		}
		slab(cx, at, -SHELF.half, SHELF.half, SHELF.deep, top);
		const { pts } = plate(cx, at, { X: W, Z: top, M: now.W, rows: no, cols: ni, colour: INK.param });
		plate(cx, at, { X: b, Z: top, M: now.b, rows: no, cols: 1, colour: INK.param });
		// × saves Wᵀ, a view of W, when its input needs a gradient: a line in teal under the side of W nearer the eye
		const saved = plan.nodes['M' + l].saved[1];
		if (saved && ['live', 'read'].includes(savedState(saved, s))) line(cx, (Math.cos(turn) > 0 ? pts.slice(2) : pts.slice(0, 2)).map(([x, y]) => [x, y + THICK + 1.2]), INK.act, 1.6);
		const name = (text, colour, Z, way) => put(cx, [[text + sub(l), colour, LABEL]], PARAMS + way * SHELF.aside, F - Z + 4, way < 0 ? 'right' : 'left');
		const grad = id => nameInk(ran(id + l, s) ? 'live' : 'ahead', INK.weight);
		name('W', INK.param, top, -1);
		name('b', INK.param, top, 1);
		name('∂J/∂W', grad('AW'), under, -1);
		name('∂J/∂b', grad('Ab'), under, 1);
	}
	// ---- the top floor as the loss has it: a place z stands ½‖z − y‖² high, one input's part of J, so J is how high the
	// batch stands on average. Each target is the foot of a well, and the ridge where the two meet is as near to one as to
	// the other ----
	const WELL = { rim: 1.15, rings: 6, turns: 96 };
	// a well, a spoke an angle: from its foot at 0 to its rim, or to the ridge, at 1
	const wells = TARGETS.map(y => Array.from({ length: WELL.turns + 1 }, (_, k) => {
		const a = 2 * Math.PI * k / WELL.turns, way = [Math.cos(a), Math.sin(a)], toward = -dot(way, y);
		const far = Math.min(WELL.rim, toward > 0 ? dot(y, y) / toward : Infinity);
		return { far, to: t => [y[0] + t * far * way[0], y[1] + t * far * way[1], (t * far) ** 2 / 2] };
	}));
	// both, as glass: the inside of a wall that faces the eye, and fainter the outside of one that does not. The rings are
	// a step of J apart
	function drawWells(cx, at) {
		// what little light they keep from the board
		for (const y of TARGETS) {
			path(cx, Array.from({ length: 48 }, (_, k) => at([y[0] + 0.8 * Math.cos(k * Math.PI / 24), y[1] + 0.8 * Math.sin(k * Math.PI / 24), 0])));
			cx.fillStyle = INK.under;
			cx.fill();
		}
		const far = pts => total(pts.map(p => away(...p))) / pts.length;
		for (const c of [0, 1].sort((a, b) => away(...TARGETS[b]) - away(...TARGETS[a]))) {
			const spokes = wells[c], glass = [];
			for (let j = 0; j < WELL.rings; j++) for (let k = 0; k < WELL.turns; k += 3) {
				const [s, t] = [j, j + 1].map(v => v / WELL.rings);
				glass.push([spokes[k].to(t), spokes[k + 3].to(t), spokes[k + 3].to(s), spokes[k].to(s)]);
			}
			for (const pts of glass.sort((a, b) => far(b) - far(a))) {
				const seen = pts.map(at);
				cx.globalAlpha = cross(...seen) < 0 ? 0.85 : 0.3;
				path(cx, seen);
				cx.fillStyle = lightened(c ? INK.other : INK.own, lit(pts));
				cx.fill();
			}
			cx.globalAlpha = 1;
			for (let j = 1; j <= WELL.rings; j++) {
				const r = WELL.rim * Math.sqrt(j / WELL.rings), arcs = [[]];
				for (const spoke of spokes) {
					if (spoke.far >= r) arcs.at(-1).push(at(spoke.to(r / spoke.far)));
					else if (arcs.at(-1).length) arcs.push([]);
				}
				for (const arc of arcs) line(cx, arc, j < WELL.rings ? INK.thread : INK.hem, j < WELL.rings ? 0.8 : 0.9);
			}
			for (let k = 0; k < WELL.turns; k += 8) line(cx, Array.from({ length: 9 }, (_, i) => at(spokes[k].to(i / 8))), INK.thread, 0.8);
		}
		const [a, b] = TARGETS[1], half = Math.hypot(a, b), end = Math.sqrt(WELL.rim ** 2 - half ** 2);
		line(cx, Array.from({ length: 21 }, (_, i) => {
			const s = end * (i / 10 - 1);
			return at([-s * b / half, s * a / half, (half ** 2 + s ** 2) / 2]);
		}), INK.ink, 1.7);
	}

	// ---- Target: what the gradients are for. Every storey is one layer: at the left its units, with the weights rising
	// to the next, and at the right the space they span. A hidden layer's is ℝ⁸, which cannot be drawn, so π stands
	// between them and keeps the three directions the batch spreads along most. The cloth is a part of x's plane, which
	// every layer folds, and training folds it until each input lies on its own target's side ----
	const UNITS = { at: 118, w: 38, deep: 15, pitch: 19.5, row: 15.5, r: 4.3 };    // where the network stands, a layer's own floor, and how its units stand on it
	const HOUSE = { at: 345, size: 32, names: 84, rule: 86 };    // where the floors stand, how large, and how far left ℝ stands and right J's rule
	const MAPS = { from: 180, to: 224 };               // and π between the two
	const lightened = (colour, light = 1) => `rgb(${colour.map(v => Math.round(v * light)).join()})`;
	const hidden = l => l > 0 && l < L;
	function drawTarget(cv) {
		// the wells stand on the top floor, so the stacks are a little below the middle
		const { cx, H } = paper(cv, 468), F = H - 62, G = (H - 178) / L, reach = L * u('climb'), { cells, at: place } = fold();
		const spot = eye(HOUSE.at, F), at = ([a, b, c = 0], h) => spot(a * HOUSE.size, b * HOUSE.size, h * G + c * HOUSE.size), corner = (a, b, h) => at([a * FLOOR[0], b * FLOOR[1]], h);
		// how much of layer l's gradient has come: the backward pass starts at the top once the forward one is there, and
		// stops at layer 1, x needing none
		const come = l => (reach < L || !l ? 0 : within(L * u('fall') - (L - l), 0, 1));
		heading(cx, 18, 'The network', [come(L) ? ['line', INK.weight, '∂J/∂W', LABEL, ` of input ${S.one + 1}`] : ['line', INK.ink, 'weight']]);
		heading(cx, 240, 'The floors', [['dots', null, 'inputs'], ['line', INK.ink, 'equidistant']]);
		gutter(cx, { F, G }, reach, come);
		const strokes = (kind, h, colour, width) => pen(cx, () => {
			cx.beginPath();
			for (const cell of cells) for (const [p, q] of cell[kind]) {
				cx.moveTo(...at(place(p, h), h));
				cx.lineTo(...at(place(q, h), h));
			}
		}, colour, width);
		// a piece of the cloth, stroked in its own colour too so that no seam shows
		const facet = (pts, l, colour) => {
			path(cx, pts.map(p => at(p, l)));
			cx.fillStyle = cx.strokeStyle = colour;
			cx.lineWidth = 0.7;
			cx.fill();
			cx.stroke();
		};
		// the cloth lying flat, or on its way up between two floors, where only its threads are drawn
		function flat(h) {
			if (Number.isInteger(h) && h < L) for (const { ring, own } of cells) {
				facet(ring.map(k => place(k, h)), h, lightened(INK.other));
				if (own.length) facet(own.map(k => place(k, h)), h, lightened(INK.own));
			}
			strokes('sides', h, INK.thread, 0.8);
			strokes('rim', h, INK.hem, 0.9);
			if (h < L) strokes('line', h, INK.ink, 1.7);
		}
		// the cloth in 3D, from the back: a cell at a time, lit from above, its underside darker, and ahead of the cells
		// beside it the threads that cross each and the batch. Its shadow is what is left of it without its height
		function relief(l) {
			const draw = [];
			cx.beginPath();
			for (const { ring, own, sides, rim, line: cut } of cells) {
				const pts = ring.map(k => place(k, l)), under = cross(...pts) < 0;
				// each cell turned the same way round, so that where the cloth is folded its shadow does not cancel
				(under ? [...pts].reverse() : pts).forEach(([a, b], k) => (k ? cx.lineTo(...at([a, b], l)) : cx.moveTo(...at([a, b], l))));
				const deep = pts.map(p => away(...p)), far = total(deep) / deep.length, light = lit(pts);
				draw.push([far, () => {
					facet(pts, l, lightened(INK.other, light));
					if (own.length) facet(own.map(k => place(k, l)), l, lightened(INK.own, light));
				}]);
				if (sides.length || rim.length || cut.length) draw.push([far - 2.2 * (far - Math.min(...deep)) - 0.05, () => {
					for (const [list, colour, width] of [[sides, INK.thread, 0.8], [rim, INK.hem, 0.9], [cut, INK.ink, 1.7]]) for (const pair of list) line(cx, pair.map(k => at(place(k, l), l)), colour, width);
				}]);
			}
			cx.fillStyle = INK.under;
			cx.fill();
			batch(l).forEach((p, i) => draw.push([away(...p) - 0.12, () => bead(p, i, l)]));
			// the one input's plumb line to its shadow
			const [a, b, c] = batch(l)[S.one];
			line(cx, [at([a, b, c], l), at([a, b], l)], INK.mute, 0.9);
			disc(cx, ...at([a, b], l), 1.6);
			cx.fillStyle = INK.mute;
			cx.fill();
			for (const [, paint] of draw.sort((p, q) => q[0] - p[0])) paint();
		}
		// the batch, h floors up; the input the network's nodes hold is the larger dot
		function batch(h) {
			const l = Math.min(L, Math.floor(h)), on = k => rowsOf(fw.a[k], WIDTHS[k]).map((p, i) => land(k, p, ARC[i])), here = on(l);
			if (h === l) return here;
			const next = on(l + 1);
			return here.map((p, i) => mix(p, next[i], h - l));
		}
		function bead(p, i, h) {
			const [x, y] = at(p, h);
			ball(cx, x, y, i === S.one ? 2.9 : 1.9, ARC[i] ? INK.board : INK.ink, 0.9);
			if (Number.isInteger(h)) marks.unshift({ x0: x - 4, x1: x + 4, y0: y - 4, y1: y + 4, input: i });
		}
		const thread = [];
		for (let l = 0; l <= L; l++) {
			const pts = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => corner(a, b, l));
			board(cx, pts);
			if (!l) {
				cx.save();
				path(cx, pts);
				cx.clip();
				flat(l);
				cx.restore();
			}
			if (l === L) drawWells(cx, p => at(p, l));
			if (reach >= l) {
				if (hidden(l)) relief(l);
				else batch(l).forEach((p, i) => bead(p, i, l));
			}
			if (hidden(l)) axes(cx, corner, at([0, 0], l), l, reach >= l);
			if (reach < l) continue;
			thread.push(at(batch(l)[S.one], l));
		}
		if (reach < L) {
			flat(reach);
			batch(reach).forEach((p, i) => bead(p, i, reach));
			thread.push(at(batch(reach)[S.one], reach));
		}
		cx.lineCap = 'round';
		line(cx, thread, INK.ink, 1.5, [0, 4]);
		cx.lineCap = 'butt';
		TARGETS.forEach((y, c) => {
			const [a, b] = at(y, L);
			for (const d of [1, -1]) line(cx, [[a - 4, b - 3 * d], [a + 4, b + 3 * d]], INK.data, 2);
			put(cx, [[`y ${c ? '○' : '●'}`, INK.data, LABEL]], a - 4, b - 9);
		});
		network(cx, { F, G }, reach, come);
		for (let l = 0; l <= L; l++) mapper(cx, F - l * G, l, reach >= l);
		// how high the batch stands on average, which is J, on a rule beside the top floor, clear of it at any turn
		const x = HOUSE.at + HOUSE.rule, y = F - L * G, tall = HOUSE.size * 1.2, J = lossOf(fw.a);
		arrow(cx, [[x, y], [x, y - tall]], INK.soft, 1);
		if (reach >= L) line(cx, [[x - 4, y - HOUSE.size * J], [x + 4, y - HOUSE.size * J]], INK.ink, 2);
		put(cx, [['J', INK.ink, LABEL], [reach >= L ? ' ' + fmt(J, 2) : '', INK.mute, SMALL]], x, y - tall - 5, 'center');
		// the space each board is in, before it at the left
		for (let l = 0; l <= L; l++) for (const [X, d] of [[UNITS.at - UNITS.w - 12, WIDTHS[l]], [HOUSE.at - HOUSE.names, Math.min(WIDTHS[l], KEPT)]]) {
			put(cx, [['ℝ' + exeSup(d), INK.mute, LABEL]], X, F - l * G + 25);
		}
	}
	// down the left, each layer's name with its δ, once the backward pass has come to it, and f up to the next
	function gutter(cx, { F, G }, reach, come) {
		for (let l = 0; l <= L; l++) {
			const y = F - l * G;
			put(cx, [[plan.A[l].name, INK.ink, NAME]], 24, y + 4);
			cx.globalAlpha = come(l);
			put(cx, [[`δ${sub(l)}`, INK.grad, NAME]], 41, y + 4);
			cx.globalAlpha = 1;
			if (l === L) return;
			cx.globalAlpha = reach > l ? 1 : 0.3;
			arrow(cx, [[28, y - 12], [28, y - G + 14]], INK.soft, 1);
			put(cx, [[`f${sub(l + 1)}`, INK.mute, LABEL]], 35, y - G / 2 + 4);
			cx.globalAlpha = 1;
		}
	}
	// how much light a piece of the cloth takes, from above and to the left, and less if its underside shows
	function lit([p, q, r]) {
		const a = q.map((v, i) => v - p[i]), b = r.map((v, i) => v - p[i]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
		const face = n[2] * Math.cos(Math.atan(tilt)) - tilt * (n[0] * Math.sin(turn) + n[1] * Math.cos(turn)) > 0 ? 1 : 0.88;
		return face * (0.9 + 0.1 * Math.abs(-0.45 * n[0] - 0.35 * n[1] + 0.82 * n[2]) / (Math.hypot(...n) || 1));
	}
	// the network in the same house: a layer's units stand on its floor, the hidden ones four and four, and a weight is an
	// edge from a unit up to one of the next layer's, stronger the larger
	const stands = (l, i) => (WIDTHS[l] === 2 ? [(i - 0.5) * 2 * UNITS.pitch, 0] : [(i % 4 - 1.5) * UNITS.pitch, (i < 4 ? 0.5 : -0.5) * UNITS.row]);
	const deltas = l => bw.d[l].subarray(S.one * WIDTHS[l], (S.one + 1) * WIDTHS[l]);    // the one input's δ at layer l
	function network(cx, { F, G }, reach, come) {
		const spot = eye(UNITS.at, F), on = (l, i, X = 0, Y = 0, Z = 0) => spot(stands(l, i)[0] + X, stands(l, i)[1] + Y, l * G + Z), centre = (l, i) => on(l, i, 0, 0, UNITS.r);
		for (let l = 0; l <= L; l++) slab(cx, spot, -UNITS.w, UNITS.w, UNITS.deep, l * G);
		for (let l = 0; l <= L; l++) {
			const n = WIDTHS[l], next = net.W[l + 1], top = next && most(next), values = fw.a[l].subarray(S.one * n, (S.one + 1) * n);
			if (next) next.forEach((w, k) => {
				const v = Math.abs(w) / top, ends = [centre(l, k % n), centre(l + 1, Math.floor(k / n))], back = come(l + 1);
				line(cx, ends, rgba(INK.ink, reach > l ? 0.05 + 0.63 * v * v * (1 - back) : 0.06), 0.5 + 0.9 * v);
				// and once the backward pass has come, its gradient from the one input in its place: the δ of the unit above times
				// the value of the unit below, darker the larger
				if (!back) return;
				const over = deltas(l + 1), g = Math.abs(over[Math.floor(k / n)] * values[k % n]) / most(over) / most(values);
				line(cx, ends, rgba(INK.weight, back * 0.85 * g), 0.5 + 1.3 * g);
			});
			// a unit: a circle over its shadow, the farther first
			for (const i of [...values.keys()].sort((a, b) => centre(l, a)[1] - centre(l, b)[1])) {
				path(cx, Array.from({ length: 24 }, (_, k) => on(l, i, UNITS.r * Math.cos(k * Math.PI / 12), UNITS.r * Math.sin(k * Math.PI / 12))));
				cx.fillStyle = INK.under;
				cx.fill();
				ball(cx, ...centre(l, i), UNITS.r, INK.board, 1);
			}
		}
	}
	// π, on the way from a layer's units to its floor: every direction of ℝ⁸ is a column, as tall as the batch spreads
	// along it. Those it keeps are filled, and are the floor's axes; the rest are dropped. Where the space is ℝ² itself,
	// an =
	function mapper(cx, y, l, lit) {
		const { from, to } = MAPS;
		cx.globalAlpha = lit ? 1 : 0.3;
		if (hidden(l)) {
			const each = spreads(l), pitch = (to - from - 8) / each.length, high = 24 / Math.max(...each), squares = each.map(v => v * v);
			arrow(cx, [[from, y], [to, y]], INK.soft, 1);
			each.forEach((v, k) => {
				const tall = Math.max(0.8, v * high);
				box(cx, from + 1 + k * pitch, y - 2 - tall, pitch - 1.4, tall);
				cx.fillStyle = k < KEPT ? INK.ink : INK.board;
				cx.fill();
				pen(cx, () => {}, INK.ink, 0.7);
			});
			put(cx, [[`π${sub(l)} `, INK.ink, LABEL], [`${Math.round(100 * total(squares.slice(0, KEPT)) / total(squares))}%`, INK.mute, SMALL]], (from + to) / 2, y + 14, 'center');
		} else for (const d of [-1.5, 1.5]) line(cx, [[from + 8, y + d], [to - 8, y + d]], INK.soft, 1);
		cx.globalAlpha = 1;
	}
	// a hidden floor's axes, the directions π keeps, from the same corner of it at every turn: across, back and up, each
	// named past its tip
	function axes(cx, corner, middle, l, lit) {
		const o = corner(-1, -1, l), tips = [corner(1, -1, l), corner(-1, 1, l), [o[0], o[1] - 0.8 * HOUSE.size]];
		cx.globalAlpha = lit ? 1 : 0.3;
		tips.forEach((tip, k) => {
			arrow(cx, [o, tip], INK.soft, 1);
			const out = k === 2 ? [0, -1] : tip.map((v, i) => v - middle[i]), far = Math.hypot(...out);
			over(cx, `p${sub(k + 1)}`, INK.ink, tip[0] + 9 * out[0] / far, tip[1] + 9 * out[1] / far + (k === 2 ? 4 : 3));
		});
		cx.globalAlpha = 1;
	}
	// ---- the foot of Pass: what is held after each step, as a hill, a column a step and a layer a tensor, as thick as its
	// bytes in float32. The forward pass climbs it, and the backward pass comes down it: what a node saved goes once the
	// last node to read it has run, unless retain_graph=True, and a gradient in flight, δ or ∂J/∂a, once the node that
	// takes it has, unless retain_grad() keeps it. A .grad stays, for step() and past it, until zero_grad() ----
	const KIB = 1024, HILL = 92;         // where the hill starts, past what is said of it
	// the tensors from the foot of the hill up, each held from one column to before another: the forward pass has the first
	// L + 1, x and y and then a tensor a layer, node k the one k after them, and step() the last
	function lives() {
		const { nodes, edges, A, Y: target } = plan, column = id => L + nodes[id].ran;
		const life = (t, colour, from, to = Infinity) => ({ name: t.name, bytes: t.bytes, colour, from, to });
		return [
			...edges.filter(e => nodes[e.to].name === 'AccumulateGrad').map(e => life(e, INK.weight, column(e.to))),
			life(target, INK.data, 0),
			life(A[0], INK.data, 0),
			...A.slice(1).map((t, i) => life(t, INK.act, i + 1, S.retainGraph ? Infinity : Math.max(...holders(t).map(n => column(n.id))))),
			...edges.filter(e => e.kept).map(e => life(e, INK.grad, column(e.from), S.retainGrad ? Infinity : column(e.to))),
		];
	}
	function drawHeld(cv, s) {
		const { cx, W, H } = paper(cv, 56, false), list = lives(), now = s ? L + s : within(Math.floor((L + 1) * u('climb')), 0, L);
		const columns = Array.from({ length: L + 1 + last() }, (_, c) => c), held = c => total(list.filter(t => t.from <= c && c < t.to).map(t => t.bytes));
		const heights = columns.map(held), end = W - 18, cw = (end - HILL) / columns.length, X = c => HILL + c * cw, foot = H - 15, px = (foot - 6) / Math.max(...heights);
		columnsAt = { x0: X(L), cw };
		put(cx, [['Held', INK.ink, BOLD]], 18, 20);
		put(cx, [[`${(heights[now] / KIB).toFixed(1)} KiB`, INK.ink, FONT]], 18, 35);
		put(cx, [[`of ${(Math.max(...heights) / KIB).toFixed(1)} at most`, INK.mute, SMALL]], 18, 48);
		box(cx, X(now), 0, cw, H);
		cx.fillStyle = INK.band;
		cx.fill();
		// each tensor a run of columns on whatever lies under it there, solid as far as the pass has come and faint past it
		const under = columns.map(() => 0);
		for (const { name, bytes, colour, from, to } of list) {
			const h = bytes * px, last = Math.min(to, columns.length), gap = h > 3 ? 0.7 : 0, start = foot - under[from];
			for (let c = from; c < last; c++) {
				const y = foot - under[c], left = c === from ? gap : 0;
				under[c] += h;
				cx.fillStyle = rgba(colour, c <= now ? 0.88 : 0.14);
				cx.fillRect(X(c) + left, y - h, cw - left + (c < last - 1 ? 0.3 : 0), h - gap);
			}
			// its name on it, where there is the room, white once the pass is there
			const many = Math.min(last - from, 5), middle = from + many / 2;
			if (h > 8 && many * cw > (name.length > 3 ? 34 : 13)) put(cx, [[name, middle <= now + 0.5 ? '#ffffff' : colour, LABEL - 1.5]], X(middle), start - h / 2 + 2.5, 'center');
		}
		const sky = columns.flatMap(c => [[X(c), foot - under[c]], [X(c + 1), foot - under[c]]]);
		penLine(cx, sky.slice(0, 2 * now + 2), INK.ink, 0.9, 0.75);
		penLine(cx, sky.slice(2 * now + 1), INK.ink, 0.8, 0.4, AHEAD);
		for (const c of columns) {
			const on = c === now, name = stepped(c - L) ? 'step' : c > L ? String(c - L) : c ? plan.A[c].name : 'x, y';
			put(cx, [[name, on ? INK.ink : INK.mute, c <= L ? LABEL - 1.5 : on ? '600 9.5px ' + SANS : SMALL]], X(c + 0.5), H - 4, 'center');
		}
	}
	// ---- the views: a building, the hill along Pass's foot, and the part of the maths page that is theirs ----
	const scene = $('[data-pane="scene"]'), foot = $('[data-pane="foot"]'), page = $('.grd-page');
	// what the transport runs: the nodes of the pass and then step(), or in Target the steps of the training
	const training = () => S.view === 'target', last = () => (training() ? STEPS : plan.order.length + 1), reached = () => (training() ? S.at : S.step);
	const atField = $('[data-out="at"]'), runBtn = $('[data-act="run"]'), ends = exeEnds(root);
	let running = false, frame = 0, lastStep = 0, speed = 1;
	function render() {
		const T = last(), s = reached();
		root.dataset.view = S.view;
		marks = [];
		if (training()) drawTarget(scene);
		else {
			drawPass(scene, S.step);
			drawHeld(foot, S.step);
		}
		$$('[data-act-f]').forEach(b => exePress(b, b.dataset.actF === S.act));
		$$('[data-opt]').forEach(b => exePress(b, S[b.dataset.opt]));
		$$('[data-view]').forEach(b => exePress(b, b.dataset.view === S.view));
		// the call that is running, and in Pass at which step of the training
		$('[data-out="call"]').textContent = training() ? 'optimizer.step()' : `${stepped(s) ? 'optimizer.step()' : 'loss.backward()'}  # step ${S.at}`;
		$('[data-in="one"]').value = S.one + 1;
		$('[data-out="one"]').textContent = S.one + 1;
		// how far it has run, and the field filled as far
		atField.textContent = training() ? `step ${s} of ${T}` : stepped(s) ? 'step()' : s ? `node ${s} of ${T - 1}` : 'graph built';
		atField.style.setProperty('--at', Math.round(s / T * atField.clientWidth) + 'px');
		ends(s <= 0, s >= T);
		exeRunning(runBtn, running);
		const done = !training() && stepped(s), node = plan.nodes[plan.order[s - 1]];
		const at = training() ? `step ${s} of ${T}, Adam` : done ? 'step() has moved W and b, by Adam' : s ? `node ${s} of ${T - 1}, ${node.name}` : 'the forward pass has built the graph';
		const own = training() ? ` · ${history().right[S.at]} of ${BATCH} on their own side` : '';
		say(`${exeState(running, s >= T)} · ${at} · J = ${fmt(lossOf(fw.a))}${done ? `, now ${fmt(lossOf(forward(after()).a))}` : ''}${own} · batch ${BATCH}, ${ACTS[S.act].label}`);
	}

	// ---- the transport and the frames: a run and a move both redraw until they are done ----
	function play() {
		cancelAnimationFrame(frame);
		let then = performance.now();
		const tick = now => {
			if (!root.isConnected) return;
			// in Target the gradients come down once the batch is up
			if (move && u(move.kind) >= 1) move = training() && move.kind === 'climb' ? { kind: 'fall', t0: now } : null;
			if (running && !move) {
				if (training()) to(S.at + (now - then) * speed / 16);
				else if (now - lastStep >= STEP_MS / speed) to(S.step + 1);
				if (reached() >= last()) running = false;
			}
			then = now;
			render();
			frame = running || move ? requestAnimationFrame(tick) : 0;
		};
		frame = requestAnimationFrame(tick);
	}
	// on to step k of the pass or of the training; a node run after the one before it is seen to run
	let part = 0;                        // the fraction of a training step a frame leaves over
	function to(k) {
		const from = S.step;
		if (training()) {
			part = running ? k : Math.round(k);
			const at = within(Math.floor(part), 0, STEPS);
			part -= at;
			if (at !== S.at) {
				S.at = at;
				build();
			}
			return;
		}
		S.step = within(k, 0, last());
		lastStep = performance.now();
		if (S.step === from + 1) move = { kind: 'node', t0: performance.now() };
		else move = null;
	}
	const climb = () => { move = { kind: 'climb', t0: performance.now() }; };
	function show(k) {
		running = false;
		to(k);
		play();
	}
	// from its end Run goes again: Target from the start, and Pass on, with the parameters its step() has left
	function run() {
		running = !running;
		if (running && reached() >= last()) {
			if (!training() && S.at < STEPS) {
				S.at++;
				build();
			}
			to(0);
		}
		if (running && !training() && !S.step) {
			climb();
			lastStep = -Infinity;
		}
		play();
	}
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; });
	const STEP = { start: () => 0, back: (s, n) => s - n, next: (s, n) => s + n, end: () => last() };
	const go = (act, n) => {
		show(STEP[act](reached(), n));
		if (act === 'start' && !training()) climb();
	};
	$$('.exe-buttons [data-act]').forEach(b => b.addEventListener('click', () => go(b.dataset.act, 1)));
	runBtn.addEventListener('click', run);
	exeSeekBar(atField, share => show(Math.round(share * last())));
	// the keys wherever the focus is in the window but on a control, whose keys are its own: Space runs, the arrows step,
	// Shift ten, Home and End go to the ends; presses keep them with the window
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	root.addEventListener('keydown', e => {
		if (e.target.closest('button, select, input') || !KEYS[e.key]) return;
		e.preventDefault();
		if (KEYS[e.key] === 'run') run();
		else go(KEYS[e.key], e.shiftKey ? 10 : 1);
	});
	root.addEventListener('pointerdown', e => {
		if (!e.target.closest('input, select')) setTimeout(() => root.focus({ preventScroll: true }));
	});

	// ---- the toolbar: another activation is another training and another graph, but its nodes run in the same order, so
	// the pass stays at its node, as it does when a torch option is pressed ----
	const set = change => {
		const done = stepped(S.step);
		change();
		build();
		S.step = done ? plan.order.length + 1 : Math.min(S.step, plan.order.length);    // without ∂J/∂x there is a node fewer
		render();
	};
	$$('[data-act-f]').forEach(b => b.addEventListener('click', () => set(() => { S.act = b.dataset.actF; })));
	$$('[data-opt]').forEach(b => b.addEventListener('click', () => set(() => { S[b.dataset.opt] = !S[b.dataset.opt]; })));
	$('[data-in="one"]').addEventListener('input', e => {
		S.one = e.target.value - 1;
		render();
	});
	// another view keeps the node and the step reached and stands at the same turn, the ? cards tell of it alone, and
	// the page opens at the part that is its own. The window's View menu lists the views and presses these
	function enter(view) {
		running = false;
		S.view = view;
		move = null;
		if (training() || !S.step) climb();
		$$('.exe-notes [data-of]').forEach(note => { note.hidden = note.dataset.of !== view; });
		page.scrollTop = page.querySelector(`[data-for="${view}"]`).offsetTop - page.offsetTop - 6;
		play();
	}
	$$('.exe-views [data-view]').forEach(b => b.addEventListener('click', () => enter(b.dataset.view)));

	// ---- the pointer: a drag turns the building, a double click turns it back, and a click runs the pass to the node a
	// part belongs to or picks the input a point is ----
	const pointAt = (cv, e) => {
		const r = cv.getBoundingClientRect(), [k, left] = taken.get(cv);
		return [(e.clientX - r.left - left) / k, (e.clientY - r.top) / k];
	};
	let moved = 0, before = null;        // how far the last press was dragged, and the node and input its click left
	scene.addEventListener('pointerdown', e => {
		const from = pointAt(scene, e), was = [turn, tilt];
		moved = 0;
		scene.setPointerCapture(e.pointerId);
		function drag(m) {
			const [x, y] = pointAt(scene, m);
			moved = Math.max(moved, Math.hypot(x - from[0], y - from[1]));
			if (moved < 4) return;
			// all the way round, and from nearly level to looking down on it
			turn = was[0] + (x - from[0]) * 0.011;
			tilt = within(was[1] + (y - from[1]) * 0.004, 0.12, 0.7);
			render();
		}
		scene.addEventListener('pointermove', drag);
		scene.addEventListener('pointerup', () => scene.removeEventListener('pointermove', drag), { once: true });
	});
	scene.addEventListener('click', e => {
		if (moved >= 4 || e.detail > 1) return;
		const [x, y] = pointAt(scene, e), hit = marks.find(m => x >= m.x0 && x <= m.x1 && y >= m.y0 && y <= m.y1);
		before = [S.step, S.one];
		if (!hit) return;
		if (hit.input === undefined) show(plan.nodes[hit.node].ran);
		else {
			S.one = hit.input;
			render();
		}
	});
	// a double click only turns it back, so what its first click did is put back too
	scene.addEventListener('dblclick', () => {
		[turn, tilt] = HOME;
		[S.step, S.one] = before;
		move = null;
		render();
	});
	foot.addEventListener('click', e => {
		const k = Math.floor((pointAt(foot, e)[0] - columnsAt.x0) / columnsAt.cw);
		if (k >= -L && k <= last()) show(Math.max(0, k));
	});

	exeResized(root, render, $('.exe-body'));
	build();
	enter(S.view);
	faces().then(render);
})();
