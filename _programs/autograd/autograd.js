// autograd.exe, for 306: one small network, x → Linear → φ → Linear → φ → Linear → J, over a batch of 64 in float64, as a
// script on the page at the right, in two views of the one scene. Build runs the script a line at a time, and within a
// line an operation at a time. Forward leaves a graph up the middle, a node an operation as torch.autograd records them,
// each tensor on the edge it goes along, blue while a node has it saved, with W and b at its right over the .grads they
// get. backward() runs the nodes from the top down, a gradient goes down each edge, what was saved is freed, and step()
// moves W and b. Train runs the loop, a step of the training at a time. Beside the graph, level with each a, is the floor
// that layer maps the batch to, a hidden one in three dimensions.
// In order: the look, the building, the network and its data, the cloth a layer folds, the training, the script and the
// graph, where everything stands, the scene, the wells and the floors, π, and last the page and the controls.
// The desktop runs a window's scripts each time it opens one, so this runs once per window and claims it with
// data-ready.
(function () {
	const root = document.querySelector('.grd:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const say = exeStatus(root);
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

	const WIDTHS = [2, 8, 8, 2];         // x's width, then each layer's
	const L = WIDTHS.length - 1;         // layers
	const layers = Array.from({ length: L }, (_, i) => i + 1);
	const BATCH = 64;                    // samples in the batch
	const SHOWN = 8;                     // the samples a tensor is drawn with, round the one followed
	const ENTRIES = BATCH * WIDTHS[L];   // the entries mse_loss takes the mean over
	const STEPS = 200, LR = 0.03;        // the training, by Adam
	const START = 1, DRAWN = 3;          // the seeds of the weights and of the samples
	const STOP_MS = 1350, MOVE_MS = 950; // Build's pace at ×1, a stop each, and how long of it is motion
	const STEP_MS = 40;                  // Train's, a step each

	// ---- the look: PyTorch's documentation, ink on its light grey, with its orange for every gradient and its blue for what
	// is saved. _autograd.scss gives the page the same ----
	const INK = {
		ink: '#222832', mute: '#6c6c6d', soft: '#9ca4af',           // words, W and b; what says less, x and y; arrows
		grad: '#de3412', saved: '#0078a1', move: '#000080',         // and what step() adds to W and b, navy as in the seek bar
		paper: ['#f3f4f5', '#eceef0'],                              // the ground, from the top down
		board: '#ffffff', rule: '#e1e4e8', cast: 'rgba(38, 50, 66, 0.2)', // the board behind the layers, and its shadow
		frame: '#e3e1e3', side: '#d3cfd3', shadow: 'rgba(50, 44, 50, 0.28)', under: '#efedef', // a floor, and what lies on it
		own: [250, 219, 209], other: [255, 255, 255],               // the two sides of the cloth, ●'s and ○'s
		thread: 'rgba(50, 60, 60, 0.17)', hem: 'rgba(44, 48, 48, 0.6)',
	};
	// what is gone from memory is faded, its outline or its words, and what is still to come dashed
	const GONE = { fill: 0.22, line: 0.35, text: 0.6 }, AHEAD = [3, 2.5];
	// the faces: words in the serif of the other programs' figures, the code's names in their mono, and maths in KaTeX's own,
	// as on the page, given by its size alone
	const SERIF = 'Georgia, "Times New Roman", serif', MONO = '"Lucida Console", Menlo, Monaco, monospace', MAIN = 'KaTeX_Main, "Times New Roman", serif';
	const FONT = '11px ' + SERIF, BOLD = 'bold 12px ' + SERIF, SMALL = 'italic 9.5px ' + SERIF;
	const CODE = '7.4px ' + MONO, COUNT = 'bold 8px ' + MAIN, LABEL = 10.5, NAME = 11;
	// KaTeX comes from cdnjs with the first maths, and a canvas cannot wait for a face, so the scene is drawn at once in the
	// fallbacks and again once these are in
	const FACES = ['14px KaTeX_Main', 'bold 14px KaTeX_Main', 'italic 14px KaTeX_Math', '14px KaTeX_AMS'];

	// ---- numbers ----
	const sub = n => String(n).replace(/\d/g, d => '₀₁₂₃₄₅₆₇₈₉'[d]);
	// to three figures, with a true minus
	function fmt(v) {
		if (v === 0 || !isFinite(v)) return String(v);
		const a = Math.abs(v), sign = v < 0 ? '−' : '';
		if (a >= 1e-3 && a < 1e5) return sign + String(+a.toPrecision(3));
		const e = Math.floor(Math.log10(a));
		return `${sign}${+(a / 10 ** e).toPrecision(2)}×${exePower(e)}`;
	}
	const rgba = (hex, a) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${a})`;
	const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
	const total = list => list.reduce((t, m) => t + m, 0);
	const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
	const most = M => M.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-12);

	// ---- the scene's furniture ----
	// the scene's ground. It is laid out WIDE, its rows as far apart as fills the pane, and drawn as large as there is room for,
	// in the middle; taken is by how much and how far in, for a click to undo
	let taken = [1, 0];
	function paper(cv) {
		const { cx, W, H } = fitCanvas(cv), g = cx.createLinearGradient(0, 0, 0, H);
		INK.paper.forEach((colour, k) => g.addColorStop(k, colour));
		cx.fillStyle = g;
		cx.fillRect(0, 0, W, H);
		spread(WIDE * H / W);
		const k = Math.min(W / WIDE, H / high()), left = (W - k * WIDE) / 2;
		taken = [k, left];
		cx.translate(left, 0);
		cx.scale(k, k);
		return cx;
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
	// a line with a head, of a length, at its end
	function arrow(cx, pts, colour, width = 1.2, head = 5.5) {
		line(cx, pts, colour, width);
		const [px, py] = pts[pts.length - 2], [x, y] = pts[pts.length - 1], a = Math.atan2(y - py, x - px);
		cx.fillStyle = colour;
		cx.beginPath();
		cx.moveTo(x, y);
		cx.lineTo(x - head * Math.cos(a - 0.42), y - head * Math.sin(a - 0.42));
		cx.lineTo(x - head * Math.cos(a + 0.42), y - head * Math.sin(a + 0.42));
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
	// a heading, from x: its title, and beside it a key a mark, a line, a fill or the batch's two dots, and what it is
	const KEYED = { line: 18, fill: 13, dots: 20 };       // how far past a key's mark its words start
	function heading(cx, x, title, keys) {
		let left = words(cx, [[title, INK.ink, BOLD]], x, 16) + 11;
		for (const [mark, colour, text] of keys) {
			cx.fillStyle = colour;
			if (mark === 'line') cx.fillRect(left, 11.5, 13, 1.8);
			else if (mark === 'fill') cx.fillRect(left, 8, 8, 8);
			else [INK.ink, INK.board].forEach((fill, k) => ball(cx, left + 3 + 9 * k, 12.5, 2.8, fill));
			left = words(cx, [[text, INK.mute, FONT]], left + KEYED[mark], 16) + 11;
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
	// the board behind the layers, facing the eye, ruled from one to the next at the heights between
	function backboard(cx, [x0, x1], heights) {
		const k = cx.getTransform().a, y0 = heights[0], y1 = heights.at(-1), sheet = () => box(cx, x0, y0, x1 - x0, y1 - y0);
		cx.save();
		Object.assign(cx, { shadowColor: INK.cast, shadowBlur: 14 * k, shadowOffsetY: 4 * k, fillStyle: INK.board });
		sheet();
		cx.fill();
		cx.restore();
		pen(cx, sheet, INK.rule, 0.8);
		for (const y of heights.slice(1, -1)) line(cx, [[x0, y], [x1, y]], INK.rule, 0.9);
	}

	// ---- the building: the floors stand over one spot and a drag turns them about its upright. A place is X across, Y back
	// and Z up, in pixels from the middle of the lowest ----
	const HOME = [0.32, 0.4];
	let [turn, tilt] = HOME;
	const eye = (mid, F) => {
		const c = Math.cos(turn), s = Math.sin(turn);
		return (X, Y, Z) => [mid + X * c - Y * s, F - Z - tilt * (X * s + Y * c)];
	};
	// how far away a place is, the farther the larger, for what is nearer to be drawn over it
	const away = (X, Y, Z = 0) => X * Math.sin(turn) + Y * Math.cos(turn) - tilt * Z;

	// ---- the network: x → Linear → φ → Linear → φ → Linear → z₃, under mse_loss ----
	// each activation: its φ and φ′, φ′ from what its node saved, and the node autograd records for it
	const ACTS = {
		tanh: { label: 'tanh', f: Math.tanh, d: a => 1 - a * a, node: 'TanhBackward0' },
		relu: { label: 'ReLU', f: z => Math.max(z, 0), d: a => (a > 0 ? 1 : 0), node: 'ReluBackward0' },
	};
	// what the batch is drawn from: two classes, c, each along a curve, u of the way from 0 to 1, and off it by a little
	const around = (a, r) => [r * Math.cos(a), r * Math.sin(a)];
	const DATA = {
		moons: {
			label: 'moons',
			at(c, u, off) {
				const [x, y] = around(Math.PI * u, c ? -1 : 1);
				return [x + (c ? 0.55 : -0.55) + off(), 0.95 * y + (c ? 0.23 : -0.35) + off()];
			},
		},
		circles: {
			label: 'circles',
			at(c, u, off) {
				const [x, y] = around(2 * Math.PI * u, c ? 1 : 0.36);
				return [1.35 * x + 0.8 * off(), 0.78 * y + 0.8 * off()];
			},
		},
		xor: {
			label: 'XOR',
			at(c, u, off) {
				const s = Math.floor(u * BATCH / 2) % 2 ? 1 : -1;
				return [0.8 * s + 2.6 * off(), 0.45 * (c ? -s : s) + 1.6 * off()];
			},
		},
		spirals: {
			label: 'spirals',
			at(c, u, off) {
				const [x, y] = around(Math.PI * (1.15 * u + c), 0.14 + 0.86 * u);
				return [1.45 * x + 0.25 * off(), 0.85 * y + 0.25 * off()];
			},
		},
	};
	// a sample of one class and then of the other, and a target for each
	const TARGETS = [[-0.7, 0.5], [0.7, -0.5]], ARC = Array.from({ length: BATCH }, (_, k) => k % 2);
	const X = new Float64Array(BATCH * 2), Y = Float64Array.from(ARC.flatMap(c => TARGETS[c]));
	function draw(name) {
		const r = exeRng(DRAWN), off = () => (r() + r() - 1) * 0.16;
		ARC.forEach((c, k) => X.set(DATA[name].at(c, ((k >> 1) + 0.5) / (BATCH / 2), off), 2 * k));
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
	// how high it may stand at the middle, and how much lower a step back, to be clear of the floor above
	const UNDER = 1.3, LEAN = HOME[1] / Math.cos(HOME[0]);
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
			return { ...cell, own, whole: own.length > 0 && !line.length, line: line.length === 2 ? [line] : [] };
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

	// ---- the training: the weights after each step of Adam, J with them, and for each wide layer one map for all the steps,
	// so that a floor holds still ----
	const runs = {};
	function history() {
		const run = `${S.act} ${S.data}`;
		if (runs[run]) return runs[run];
		const r = exeRng(START), nets = [], losses = [], seen = WIDTHS.map(() => []);
		let net = { W: [null], b: [null] };
		for (let l = 1; l <= L; l++) {
			const k = 1 / Math.sqrt(WIDTHS[l - 1]);
			net.W[l] = Float64Array.from({ length: WIDTHS[l] * WIDTHS[l - 1] }, () => exeNormal(r) * k);
			net.b[l] = new Float64Array(WIDTHS[l]);
		}
		const zeros = () => ({ W: net.W.map(p => p && p.map(() => 0)), b: net.b.map(p => p && p.map(() => 0)) }), m = zeros(), v = zeros();
		for (let t = 1; t <= STEPS + 1; t++) {
			const fw = forward(net), bw = backward(net, fw), grad = { W: bw.gW, b: bw.gb };
			nets.push(net);
			losses.push(lossOf(fw.a));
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
		// the largest each of W and b holds an entry of over the training, which its entries are drawn against at every step,
		// so that one grows darker only as it grows
		const tops = Object.fromEntries(['W', 'b'].flatMap(k => layers.map(l => [k + l, Math.max(...nets.map(n => most(n[k][l])))])));
		const maps = seen.map((rows, l) => (rows.length ? fitted(principal(rows), l, nets) : null));
		// the weights after one step more too, for the step() the last pass ends in
		return (runs[run] = { nets: [...nets, net], losses, tops, maps, scales: [] });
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
		return { v, mean, to: p => along(p).map((c, k) => scale * (c - from[k])) };
	}

	// ---- the script, in the steps the page tells it in, a list of lines each, the last the loop, which is Train's.
	// {op|text} is what one node of the graph comes from ----
	const SCRIPT = [
		[
			`x, y = batch(${BATCH})  # inputs, targets`,
			'W1 = randn(2, 8) / 2**0.5',
			'b1 = zeros(8)',
			'W2 = randn(8, 8) / 8**0.5',
			'b2 = zeros(8)',
			'W3 = randn(8, 2) / 8**0.5',
			'b3 = zeros(2)',
			'params = [W1, b1, W2, b2, W3, b3]',
			'for p in params: p.requires_grad_()',
		],
		[
			'def f(x):',
			'    a1 = {act1|ACT({add1|{mm1|x @ W1} + b1})}  # [B, 8]',
			'    a2 = {act2|ACT({add2|{mm2|a1 @ W2} + b2})}  # [B, 8]',
			'    return {add3|{mm3|a2 @ W3} + b3}  # [B, 2]',
		],
		[
			`opt = Adam(params, lr=${LR})`,
			'def train(x, y):',
			'    loss = {mse|mse_loss(f(x), y)}',
			'    loss.backward(RETAIN)',
			'    opt.step()',
			'    opt.zero_grad()',
		],
		[
			`for step in range(${STEPS}):`,
			'    train(x, y)',
		],
	];
	// the line each stop of a pass is at
	const LINE = {
		data: 1, W1: 2, b1: 3, W2: 4, b2: 5, W3: 6, b3: 7, grad: 9, f1: 11, f2: 12, f3: 13,
		opt: 14, back: 15, mse: 16, backward: 17, step: 18, zero: 19, loop: 20, call: 21,
	};

	// ---- the graph f leaves, a node an operation in the order they are made: a product, a sum and, but for the last
	// layer, the activation, then the loss. Each has the leaf it takes and what it saves ----
	const OPS = [
		...layers.flatMap(l => [
			{ id: 'mm' + l, l, sign: '×', leaf: 'W' + l, saves: () => [...(l > 1 || S.xGrad ? ['W' + l] : []), l > 1 ? 'act' + (l - 1) : 'x'] },
			{ id: 'add' + l, l, sign: '+', leaf: 'b' + l, saves: () => [] },
			...(l < L ? [{ id: 'act' + l, l, sign: 'φ', leaf: null, saves: () => ['act' + l] }] : []),
		]),
		{ id: 'mse', l: L, sign: 'J', leaf: null, saves: () => ['add' + L, 'y'] },
	];
	const IDS = OPS.map(o => o.id), MADE = l => (l < L ? 'act' : 'add') + l;    // and the one a layer ends in
	const PARAMS = layers.flatMap(l => ['W' + l, 'b' + l]), leaves = () => (S.xGrad ? ['x', ...PARAMS] : PARAMS);
	const takes = p => (p === 'x' ? 'mm1' : OPS.find(o => o.leaf === p).id);    // the node a leaf goes into
	const kind = id => id.replace(/\d$/, '');
	const nodeName = id => ({ mm: 'MmBackward0', add: 'AddBackward0', act: ACTS[S.act].node, mse: 'MseLossBackward0' })[kind(id)];
	// what a tensor is called, its rows and its columns, by its kind, at layer l
	const TENSORS = {
		x: () => ['x', BATCH, WIDTHS[0]], y: () => ['y', BATCH, WIDTHS[L]],
		W: l => ['W' + sub(l), WIDTHS[l - 1], WIDTHS[l]], b: l => ['b' + sub(l), 1, WIDTHS[l]],
		mm: l => [`${l > 1 ? 'a' + sub(l - 1) : 'x'}W${sub(l)}`, BATCH, WIDTHS[l]],
		add: l => ['z' + sub(l), BATCH, WIDTHS[l]], act: l => ['a' + sub(l), BATCH, WIDTHS[l]],
	};
	// and what the gradient at it is, δ at a sum and at the product in it, which have the same
	function about(id) {
		const l = +id.slice(-1), [name, rows, cols] = TENSORS[kind(id)](l);
		return { name, rows, cols, big: PARAMS.includes(id), given: id === 'x' || id === 'y', deriv: /^(mm|add)/.test(id) ? 'δ' + sub(l) : '∂J/∂' + name };
	}

	// ---- state: the toolbar's settings, the view, the stops of this pass behind it, the steps of the training behind that,
	// and the one sample that is followed ----
	const S = { act: 'tanh', data: 'moons', xGrad: false, retainGraph: false, view: 'build', step: 0, at: 0, one: 62 };
	const training = () => S.view === 'train';
	let net, fw, bw, plan, T, xBefore;   // the weights, the two passes, what is where, every tensor by name, and x.grad as it was
	let marks = [];                      // where the parts were drawn, for a click to find

	// every tensor of the pass by name, and under ∂ and its name the gradient of J at it. The network keeps W by rows of
	// outputs, and the script by rows of inputs
	function tensors() {
		const t = { x: X, y: Y, '∂x': bw.da[0] };
		for (const l of layers) {
			const no = WIDTHS[l], ni = WIDTHS[l - 1];
			t['W' + l] = transpose(net.W[l], no, ni);
			t['∂W' + l] = transpose(bw.gW[l], no, ni);
			t['b' + l] = net.b[l];
			t['∂b' + l] = bw.gb[l];
			t['mm' + l] = fw.z[l].map((v, i) => v - net.b[l][i % no]);
			t['add' + l] = fw.z[l];
			t['∂mm' + l] = t['∂add' + l] = bw.d[l];
			if (l < L) Object.assign(t, { ['act' + l]: fw.a[l], ['∂act' + l]: bw.da[l] });
		}
		return t;
	}
	// the weights step() leaves, and one of them by name, as the script has it
	const after = () => history().nets[S.at + 1];
	const moved = p => (p[0] === 'W' ? transpose(after().W[p[1]], WIDTHS[p[1]], WIDTHS[p[1] - 1]) : after().b[p[1]]);
	// the stops of a pass: a line, or within one a node. What comes before train() is run once, before the first pass.
	// AccumulateGrad runs as soon as it is ready, and of the others the one made last
	function build() {
		net = history().nets[S.at];
		fw = forward(net);
		bw = backward(net, fw);
		T = tensors();
		const stops = [], add = (phase, id, stage = 3, line = LINE[id]) => stops.push({ phase, id, stage, line });
		if (!S.at) {
			for (const id of [...PARAMS, 'grad']) add('set-up', id, 1);
			for (const l of layers) add('set-up', 'f' + l, 2);
			add('set-up', 'opt');
		}
		// the forward pass runs through the function, so it is read there
		for (const { id, l } of OPS) add('forward', id, 2, id === 'mse' ? LINE.mse : LINE['f' + l]);
		for (const { id, leaf } of [...OPS].reverse()) {
			add('backward', id, 3, LINE.backward);
			if (id === 'mm1' && S.xGrad) add('backward', 'acc-x', 3, LINE.backward);
			if (leaf) add('backward', 'acc-' + leaf, 3, LINE.backward);
		}
		for (const id of ['step', 'zero', 'back']) add('update', id);
		const when = (id, phase) => stops.findIndex(o => o.id === id && (!phase || o.phase === phase)) + 1;
		plan = { stops, when, end: when('back'), made: id => when(id, 'forward'), ran: id => when(id, 'backward') };
		plan.plates = plates();
		xBefore = S.xGrad && S.at && !training() ? inputGrad() : null;
	}
	// opt.zero_grad() empties its own parameters' .grads, and x is not one of them, so its .grad is the sum so far
	function inputGrad() {
		const sum = new Float64Array(X.length);
		for (const n of history().nets.slice(0, S.at)) backward(n, forward(n)).da[0].forEach((v, i) => { sum[i] += v; });
		return sum;
	}
	// every tensor there is a place for, with the stops it is held from and to, and the place it comes from and goes into:
	// yours, which the script has; out, an operation's result; way, a gradient on its way to a leaf; and grad, a .grad
	function plates() {
		const { when, made, ran, end } = plan, list = [];
		const add = (of, key, colour, home, from, to, more) => list.push({ key, of, M: T[key], ...about(of), colour, home, from, to, ...more });
		for (const d of ['x', 'y']) add(d, d, INK.mute, AT.value(d), 0, Infinity, { yours: true });
		for (const p of PARAMS) add(p, p, INK.ink, AT.value(p), when(p), Infinity, { yours: true });
		IDS.slice(0, -1).forEach((id, k) => {
			// a result is held while a node has it saved, and otherwise only until the next operation has read it
			const savers = OPS.filter(o => o.saves().includes(id)), until = savers.map(o => (S.retainGraph ? end : ran(o.id)));
			const to = until.length ? Math.max(...until) : made(IDS[k + 1]);
			add(id, id, until.length ? INK.saved : INK.mute, AT.out(k), made(id), to, { out: true, source: AT.node(k) });
			// and the gradient at it, on the edge from the node that hands it on to the node that takes it
			add(id, '∂' + id, INK.grad, AT.mid(k), ran(IDS[k + 1]), ran(id), { source: AT.node(k + 1), into: AT.node(k) });
		});
		for (const p of leaves()) {
			const acc = when('acc-' + p), op = takes(p);
			add(p, '∂' + p, INK.grad, AT.way(p), ran(op), acc, { way: true, big: false, source: AT.node(IDS.indexOf(op)) });
			add(p, '∂' + p, INK.grad, AT.grad(p), acc, p === 'x' ? Infinity : when('zero'), { grad: true, source: AT.way(p) });
		}
		return list;
	}

	// ---- where everything stands. The graph runs upwards, a node a row, each tensor between the node that makes it and the
	// next, and every a level with its own floor at the left. W and b are beside the nodes that take them, each with its
	// .grad ----
	const WIDE = 580, LAST = 83, APART = 9;                 // the scene's width, the last node's height, and more between layers
	const PITCH = [38, 46];                                 // from one node to the next, the least and the most
	const CLEAR = 20, UNDERFOOT = 47;                       // between the board and x, and it and y, and from x's middle to the scene's end
	const R = 6.3, RA = 4.8;                                // a node's radius and an AccumulateGrad's
	const COL = { label: 330, node: 356, acc: 404, name: 422, value: 454, grad: 504, board: [22, 558] };
	let pitch = PITCH[0];
	const rowOf = k => LAST + pitch * (IDS.length - 1 - k) + APART * (L - 1 - within(Math.floor(k / 3), 0, L - 1));
	const level = l => (l ? rowOf(IDS.indexOf(MADE(l)) + 0.5) : base());
	// a layer's part of the board ends just over the tensor it hands on
	const top = l => rowOf(IDS.indexOf(MADE(l))) - pitch / 2 - sizeOf(about(MADE(l)))[1] / 2 - 2;
	const foot = l => (l > 1 ? top(l - 1) : rowOf(0) + 16);
	const base = () => foot(1) + CLEAR + sizeOf(about('x'))[1] / 2, high = () => base() + UNDERFOOT;    // x's height, and the scene's
	// the rows as far apart as makes the scene so high, and what is laid out by them again
	function spread(to) {
		const was = pitch, [least, most] = PITCH.map(v => { pitch = v; return high(); });
		pitch = PITCH[0] + (PITCH[1] - PITCH[0]) * within((to - least) / (most - least), 0, 1);
		if (pitch !== was) plan.plates = plates();
	}
	const yOf = p => (p === 'x' ? base() : p === 'y' ? top(L) - CLEAR - sizeOf(about('y'))[1] / 2 : rowOf(IDS.indexOf(takes(p))));
	// how high a place h floors up is over the lowest
	function rise(h) {
		const l = Math.floor(h);
		return base() - (h > l ? level(l) + (level(l + 1) - level(l)) * (h - l) : level(l));
	}
	const AT = {
		node: k => [COL.node, rowOf(k)], out: k => [COL.node, rowOf(k + 0.5)],
		mid: k => [COL.node + 9, rowOf(k + 0.5) + 3],        // a gradient, a little off the result it is at
		value: p => [PARAMS.includes(p) ? COL.value : COL.node, yOf(p)], grad: p => [COL.grad, yOf(p)], acc: p => [COL.acc, yOf(p)],
		way: p => [(COL.node + COL.acc + R - RA) / 2, p === 'x' ? (rowOf(0) + base()) / 2 : yOf(p)],
	};
	// a tensor's cells, W's and b's and x's and y's larger, a narrow one's wider and a single row's taller, so that each can
	// be seen, and all the larger the farther apart the rows are
	function cellOf({ rows, cols, big, given }) {
		const cell = given ? [6.4, 3.2] : big ? [cols > 2 ? 4.2 : 6, rows > 2 ? 3.3 : 6.6] : [cols > 2 ? 3.4 : 4.7, rows > 2 ? 2.65 : 5.2];
		return cell.map(v => v * pitch / PITCH[0]);
	}
	const sizeOf = o => [o.cols * cellOf(o)[0], Math.min(o.rows, SHOWN) * cellOf(o)[1]];

	// ---- motion: the stop just taken, from 0 to 1, by when it began. What a node reads goes in over the first half and what
	// it makes comes out over the second ----
	let move = null, speed = 1;
	const progress = () => (move === null ? 1 : within((performance.now() - move) * speed / MOVE_MS, 0, 1));
	const ease = t => t * t * (3 - 2 * t), share = (t, a, b) => ease(within((t - a) / (b - a), 0, 1));
	// step() moves W and b by less than their shades can show, so at it their places have the move, and after it what they
	// have become: how much of the move is there
	const moving = (s, t) => (training() ? 0 : s === plan.when('step') ? share(t, 0.5, 1) : s === plan.when('zero') ? 1 - share(t, 0, 0.5) : 0);

	// ---- what draws: a tensor as its cells, a node as a circle, and the lines between ----
	// a tensor about a middle, each cell darker the larger, against the most of the training for W and b and its own for the
	// rest, with the one sample's row framed. A move is darker the further up, and paler the further down. What is gone is its
	// outline alone
	function cells(cx, [x, y], o, alpha = 1) {
		const [w, h] = cellOf(o), [W, H] = sizeOf(o), left = x - W / 2, up = y - H / 2, rim = () => box(cx, left, up, W, H);
		if (alpha <= GONE.fill + 0.01) {
			pen(cx, rim, o.colour, 0.8, GONE.line * alpha / GONE.fill);
			return;
		}
		const k = cx.getTransform().a, largest = (!o.move && history().tops[o.key]) || most(o.M);
		const dark = v => (o.move ? (1 + v / largest) / 2 : Math.abs(v) / largest);
		const batched = o.rows === BATCH, first = batched ? within(S.one - 3, 0, BATCH - SHOWN) : 0;
		cx.save();
		cx.globalAlpha = alpha;
		cx.save();
		Object.assign(cx, { shadowColor: INK.shadow, shadowBlur: 6 * k, shadowOffsetY: 2.5 * k, fillStyle: INK.board });
		cx.fillRect(left, up, W, H);
		cx.restore();
		for (let r = 0; r < Math.min(o.rows, SHOWN); r++) for (let c = 0; c < o.cols; c++) {
			cx.fillStyle = rgba(o.colour, 0.06 + 0.9 * dark(o.M[(first + r) * o.cols + c]));
			cx.fillRect(left + c * w + 0.25, up + r * h + 0.25, w - 0.5, h - 0.5);
		}
		cx.restore();
		pen(cx, rim, o.colour, 0.8, alpha);
		if (batched) pen(cx, () => box(cx, left - 2.5, up + (S.one - first) * h - 0.6, W + 5, h + 1.2), INK.ink, 1.3, alpha);
	}
	// where a tensor will be, or has been, dashed
	function empty(cx, [x, y], o, colour, alpha) {
		const [w, h] = sizeOf(o);
		cx.setLineDash(AHEAD);
		pen(cx, () => box(cx, x - w / 2, y - h / 2, w, h), colour, 0.9, alpha);
		cx.setLineDash([]);
	}
	// a node: filled while it runs, in on, paler once it has, and dashed while the function is only written
	const SIGNS = { '×': '9.6px ' + MAIN, '+': '9.6px ' + MAIN, 'φ': 'italic 8.6px KaTeX_Math, ' + MAIN, 'J': 'italic 8.6px KaTeX_Math, ' + MAIN, '+=': '5.8px ' + MAIN };
	function circle(cx, [x, y], r, sign, { on, done, planned, alpha = 1 }) {
		const k = cx.getTransform().a, quiet = done || planned, font = SIGNS[sign];
		cx.save();
		cx.globalAlpha = alpha;
		cx.save();
		if (!quiet) Object.assign(cx, { shadowColor: INK.shadow, shadowBlur: 6 * k, shadowOffsetY: 2 * k });
		disc(cx, x, y, r);
		cx.fillStyle = on || INK.board;
		cx.fill();
		cx.restore();
		cx.setLineDash(planned ? AHEAD : []);
		pen(cx, () => disc(cx, x, y, r), on || (quiet ? INK.soft : INK.mute), on ? 1.4 : 1, alpha);
		put(cx, [[sign, on ? INK.board : quiet ? INK.soft : INK.ink, font]], x, y + 0.32 * font.match(/[\d.]+/)[0], 'center');
		cx.restore();
	}
	// PyTorch's mark, whose graph this is, by its left, its top and its height, in its own orange
	const FLAME = new Path2D('M12.005 0L4.952 7.053a9.865 9.865 0 000 14.022 9.866 9.866 0 0014.022 0c3.984-3.9 3.986-10.205.085-14.023l-1.744 1.743c2.904 2.905 2.904 7.634 0 10.538s-7.634 2.904-10.538 0-2.904-7.634 0-10.538l4.647-4.646.582-.665zm3.568 3.899a1.327 1.327 0 00-1.327 1.327 1.327 1.327 0 001.327 1.328A1.327 1.327 0 0016.9 5.226 1.327 1.327 0 0015.573 3.9z');
	function flame(cx, x, y, high) {
		cx.save();
		cx.translate(x - 2 * high / 24, y);
		cx.scale(high / 24, high / 24);
		cx.fillStyle = INK.grad;
		cx.fill(FLAME);
		cx.restore();
	}
	// the share of a line of points from its start, and the line from one place to another clear of the circles at its ends
	function along(pts, t) {
		const long = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), out = [pts[0]];
		let left = Math.max(t, 0.001) * total(long);
		for (let i = 0; i < long.length && left > 0; i++) {
			out.push(mix(pts[i], pts[i + 1], Math.min(1, left / long[i])));
			left -= long[i];
		}
		return out;
	}
	function between(a, b, ra, rb) {
		const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
		return [mix(a, b, ra / d), mix(b, a, rb / d)];
	}
	// what fn draws, at an opacity
	function faded(cx, alpha, fn) {
		cx.save();
		cx.globalAlpha = alpha;
		fn();
		cx.restore();
	}

	// ---- the scene after s stops, t of the way into the last. In Train every part of it is there at once ----
	function drawScene(s, t) {
		const cx = paper(scene), { made, ran, when } = plan;
		// how far along a stop is, from 0 before it to 1 after it
		const past = k => (s > k || training() ? 1 : s === k ? t : 0);
		marks = [];
		heading(cx, COL.board[0], 'The network', [['dots', null, 'samples'], ['line', INK.ink, 'decision boundary']]);
		flame(cx, 303, 2.5, 18);
		heading(cx, 326, 'The graph', [['fill', INK.saved, 'saved'], ['fill', INK.grad, 'gradient']]);
		backboard(cx, COL.board, [top(L), ...[...layers].reverse().map(foot)]);
		// how many floors up the batch has come, a floor as its a is made
		const reach = total(layers.map(l => ease(past(made(MADE(l))))));
		for (let l = 0; l <= L; l++) veil(cx, l ? reach - l + 1 : 1, on => mapper(on, level(l), l));
		mapper(cx, yOf('y'), L);
		drawGraph(cx, s, t, past);

		// how much of a layer's .grad is over its W, and how far its arrows have grown, which go as step() takes them
		const come = l => (training() ? 0 : past(when('acc-W' + l)) * (1 - past(when('zero'))));
		const pushed = l => {
			const k = ran(l === L ? 'mse' : 'mm' + (l + 1));
			return training() ? 1 : s < k ? 0 : (s === k ? share(t, 0.4, 1) : 1) * (1 - past(when('step')));
		};
		// from step() on the floors are those of the weights it leaves, by way of every one between
		const stepped = training() || s < when('step') ? 0 : s === when('step') ? share(t, 0.3, 1) : 1, was = [net, fw];
		if (stepped) {
			const blend = key => net[key].map((w, l) => w && w.map((v, k) => v + (after()[key][l][k] - v) * stepped));
			net = { W: blend('W'), b: blend('b') };
			fw = forward(net);
		}
		drawFloors(cx, { reach, wired: l => past(when('f' + l)), lost: ease(past(made('mse'))), come, pushed });
		[net, fw] = was;
	}
	function drawGraph(cx, s, t, past) {
		const { stops, end, made, ran, when } = plan, now = (!training() && stops[s - 1]) || {};
		const forth = id => now.phase === 'forward' && now.id === id, back = id => now.phase === 'backward' && now.id === id;
		// how much of the graph there is, which goes as train() returns, and how much of what the node just made
		const whole = s === end ? 1 - share(t, 0.1, 0.9) : 1, fresh = id => (forth(id) ? share(t, 0.4, 1) : 1);
		// what the columns of leaves are, once, on top of the board
		const by = moving(s, t), columns = [
			[COL.value, 'W, b', INK.ink, NAME, past(when('W1')) * (1 - by)],
			[COL.value, 'ΔW, Δb', INK.move, NAME, by],
			[COL.grad, '.grad', INK.grad, 'bold 9px ' + MONO, past(when('grad'))],
		];
		for (const [x, text, colour, font, alpha] of columns) if (alpha) faded(cx, alpha, () => put(cx, [[text, colour, font]], x, top(L) - 6, 'center'));
		layers.forEach(planned);
		for (const o of OPS) if (s >= made(o.id)) wires(o);
		for (const o of OPS) for (const of of o.saves()) saved(o, of);
		leaves().forEach(slot);
		OPS.forEach(node);
		leaves().forEach(accumulator);
		for (const plate of plan.plates) tensor(cx, plate, s, t, whole);
		const J = [`= ${fmt(lossOf(fw.a))}`, INK.ink, LABEL];
		if (s >= made('mse')) faded(cx, whole * fresh('mse'), () => put(cx, [J], COL.node + R + 5, rowOf(IDS.length - 1) + 4));

		// a layer of f as its line is written, its operations dashed while the graph has none
		function planned(l) {
			const come = share(past(when('f' + l)), 0.3, 1);
			for (const { id, sign, leaf } of OPS.filter(o => o.l === l && o.id !== 'mse')) {
				const k = IDS.indexOf(id), y = rowOf(k), alpha = come * (s < made(id) ? 1 : s === made(id) ? 1 - share(t, 0, 0.5) : 1 - whole);
				if (alpha <= 0) continue;
				penLine(cx, k ? between(AT.node(k - 1), AT.node(k), R + 2, R + 2) : [[COL.node, base()], [COL.node, y + R + 2]], INK.soft, 1, alpha, AHEAD);
				if (leaf) penLine(cx, [[COL.node + R + 2, y], [COL.name - 9, y]], INK.soft, 1, alpha, AHEAD);
				circle(cx, AT.node(k), R, sign, { planned: true, alpha });
			}
		}
		// a node's edges, each to a node whose output it took, in grey, and orange once a gradient has gone down it, the
		// stronger until that node has run
		function wires({ id, leaf }) {
			const k = IDS.indexOf(id), passed = s >= ran(id) && !training();
			const edge = (to, r, until) => {
				const colour = passed ? rgba(INK.grad, s >= until ? 0.42 : 1) : INK.soft;
				faded(cx, whole, () => arrow(cx, along(between(to, AT.node(k), r + 3, R + 2), fresh(id)).reverse(), colour, passed ? 1.3 : 1));
			};
			const leafward = p => {
				edge(AT.acc(p), RA, when('acc-' + p));
				penLine(cx, [[COL.acc + RA + 1, yOf(p)], [COL.name - 9, yOf(p)]], INK.soft, 1, whole * fresh(id), [1.5, 2.5]);
			};
			if (k) edge(AT.node(k - 1), R, ran(IDS[k - 1]));
			else if (S.xGrad) leafward('x');
			if (leaf) leafward(leaf);
		}
		// what a node saved, tied to it in blue while it has it, and thicker as it reads it
		function saved({ id }, of) {
			const until = S.retainGraph ? end : ran(id), reading = back(id);
			if (s < made(id) || s > until) return;
			faded(cx, s < until ? 1 : s === end ? whole : 1 - share(t, 0.55, 1), () => {
				const pts = along(tie(id, of), fresh(id));
				cx.lineJoin = 'round';
				line(cx, pts, INK.saved, reading ? 2.1 : 1.1);
				disc(cx, ...pts[0], reading ? 2.4 : 1.9);
				cx.fillStyle = INK.saved;
				cx.fill();
			});
		}
		// a .grad's place: None, and dashed, until AccumulateGrad fills it. x's may hold what earlier passes left in it
		function slot(p) {
			const there = p === 'x' ? 1 : past(when('grad')), full = s >= when('acc-' + p) && (p === 'x' || s < when('zero'));
			if (training()) cells(cx, AT.grad(p), { ...about(p), colour: INK.grad, M: T['∂' + p] });
			else if (!full && p === 'x' && xBefore) cells(cx, AT.grad(p), { ...about(p), colour: INK.grad, M: xBefore });
			else if (!full && there) empty(cx, AT.grad(p), about(p), INK.grad, 0.5 * there);
			if (p === 'x') put(cx, [['x', INK.mute, NAME]], COL.name, yOf(p) + 4, 'center');
		}
		function node({ id, sign }, k) {
			if (s < made(id)) return;
			const [x, y] = AT.node(k), on = back(id) ? INK.grad : forth(id) && t < 1 && INK.ink, running = back(id) || forth(id);
			circle(cx, [x, y], R * (forth(id) ? 0.6 + 0.4 * share(t, 0, 0.35) : 1), sign, { on, done: !training() && s > ran(id), alpha: whole * (forth(id) ? share(t, 0, 0.2) : 1) });
			faded(cx, whole * fresh(id), () => put(cx, [[nodeName(id), running ? INK.ink : INK.mute, (running ? 'bold ' : '') + CODE]], COL.label, y + 3, 'right'));
			badge(id, [x, y], R, [x - R + 1, y - R * 0.66], 'right');
		}
		function accumulator(p) {
			const id = 'acc-' + p, [x, y] = AT.acc(p);
			if (s < made(takes(p))) return;
			circle(cx, [x, y], RA, '+=', { on: back(id) && INK.grad, done: !training() && s > ran(id), alpha: whole * fresh(takes(p)) });
			badge(id, [x, y], RA, [x, y + RA + 7.5], 'center');
		}
		// where a node is, for a click, and once it has run its number in the order they do
		function badge(id, [x, y], r, [left, base], align) {
			marks.push({ x0: x - r, x1: x + r, y0: y - r, y1: y + r, stop: ran(id) });
			if (s < ran(id) || training()) return;
			const n = ran(id) - ran('mse') + 1;
			faded(cx, whole, () => put(cx, [[String(n), INK.grad, COUNT]], left, base, align));
		}
	}
	// the path of a saved tensor, from where it lies to the node that saved it: W's over its AccumulateGrad, and a result's, or
	// x's or y's, straight to the operation that made it or to the one that took it
	function tie(id, of) {
		const [x, y] = AT.node(IDS.indexOf(id)), [w, h] = sizeOf(about(of));
		if (of[0] === 'W') {
			const over = y - 8.5, clear = R * 0.74 + 1, left = COL.value - w / 2;
			return [...(h > 19 ? [[left, over]] : [[left + 4, y - h / 2], [left + 4, over]]), [x + 13, over], [x + clear, y - clear]];
		}
		const at = IDS.includes(of) ? rowOf(IDS.indexOf(of) + 0.5) : yOf(of), way = at > y ? 1 : -1;
		return [[x, at - way * h / 2], [x, y + way * R]];
	}
	// one tensor: on its way out of the node that makes it, at its place, going into the one that takes it, or gone
	function tensor(cx, o, s, t, whole) {
		if (s < o.from) return;
		const gone = s >= o.to && !training(), leaving = s === o.to && !training();
		if (gone && o.out && o.colour === INK.saved) {
			freed(cx, o, leaving ? 1 - share(t, 0.35, 1) : 0, whole);
			return;
		}
		// a .grad that is emptied, and a gradient that has gone into its node, leave nothing
		if (gone && !o.out && (!leaving || o.way)) return;
		let at = o.home, alpha = 1, M = o.M;
		if (s && s === o.from && o.grad) at = mix(o.source, o.home, ease(t));
		else if (s && s === o.from) {
			if (o.source) at = mix(o.source, o.home, share(t, 0.4, 1));
			alpha = o.source ? Math.min(1, 1.6 * share(t, 0.4, 1)) : t;
		}
		// a result no node saved is its outline, until the graph has gone
		if (gone && o.out) alpha = leaving ? 1 - (1 - GONE.fill) * share(t, 0.55, 1) : GONE.fill;
		else if (gone && o.grad) alpha = 1 - t;
		else if (gone) {
			at = mix(o.home, o.into, share(t, 0, 0.5));
			alpha = 1 - share(t, 0, 0.5);
		}
		if (!o.yours && !o.grad) alpha *= whole;
		if (alpha <= 0.001) return;
		if (o.grad && o.of === 'x' && xBefore) M = M.map((v, i) => v + xBefore[i]);
		// step() reads a .grad and moves the W or b beside it
		const step = plan.when('step'), stepped = PARAMS.includes(o.key) && s >= step && !training();
		const to = stepped && moved(o.key), by = stepped ? moving(s, t) : 0;
		if (s > step && stepped) M = to;
		if (o.grad && o.of !== 'x' && s === step && t < 1) cells(cx, mix(o.home, AT.value(o.of), ease(t)), o, 0.75 * (1 - share(t, 0.6, 1)));
		if (by < 1) cells(cx, at, { ...o, M }, alpha);
		if (by) cells(cx, at, { ...o, M: to.map((v, i) => v - o.M[i]), colour: INK.move, move: true }, by);
		if (!o.grad) faded(cx, gone && o.out && !leaving ? whole * GONE.text : alpha, () => named(cx, o, at));
	}
	// a tensor's name: W's and b's between it and its node, a result's in the column at the left, and a gradient's beside it
	function named(cx, o, [x, y]) {
		const [w, h] = sizeOf(o);
		if (PARAMS.includes(o.key)) put(cx, [[o.name, INK.ink, NAME]], COL.name, y + 4, 'center');
		else if (o.out || o.yours) put(cx, [[o.name, o.colour, o.given ? 13 : LABEL]], COL.label, o.home[1] + 4, 'right');
		else if (o.way && o.of !== 'x') put(cx, [[o.deriv, o.colour, LABEL]], x + 5, y - h / 2 - 5, 'center', INK.board);
		else put(cx, [[o.deriv, o.colour, LABEL]], x + w / 2 + 5, y + 4, 'left', INK.board);
	}
	// a saved tensor once it is let go: what is left of it drains, and its place stays, dashed, until the graph has gone
	function freed(cx, o, left, whole) {
		const [w, h] = sizeOf(o), [x, y] = o.home;
		if (left) {
			cx.save();
			box(cx, x - w / 2 - 9, y + h / 2 - h * left, w + 18, h * left + 12);
			cx.clip();
			cells(cx, o.home, o, whole);
			cx.restore();
		}
		empty(cx, o.home, o, INK.saved, 0.55 * whole);
		const words = [[o.name, INK.saved, LABEL], ...(left < 0.5 ? [['  freed', INK.saved, SMALL]] : [])];
		faded(cx, whole, () => put(cx, words, COL.label, y + 4, 'right'));
	}

	// ---- the top floor as the loss has it: a place z stands ½‖z − y‖² high, one sample's part of J, so J is how high the
	// batch stands on average. Each target is the foot of a well, and the ridge where the two meet is as near to one as to
	// the other ----
	const WELL = { rim: 1.15, rings: 6, turns: 96 };
	// a well, a spoke an angle: from its foot at 0 to its rim, or to the ridge, at 1
	const wells = TARGETS.map(y => Array.from({ length: WELL.turns + 1 }, (_, k) => {
		const a = 2 * Math.PI * k / WELL.turns, way = [Math.cos(a), Math.sin(a)], toward = -dot(way, y);
		const far = Math.min(WELL.rim, toward > 0 ? dot(y, y) / toward : Infinity);
		return { far, to: t => [y[0] + t * far * way[0], y[1] + t * far * way[1], (t * far) ** 2 / 2] };
	}));
	// and its wall in pieces, by their corners
	const glass = wells.map(spokes => Array.from({ length: WELL.rings }, (_, j) => Array.from({ length: WELL.turns / 3 }, (_, k) => {
		const near = spokes[3 * k], next = spokes[3 * k + 3], [s, t] = [j / WELL.rings, (j + 1) / WELL.rings];
		return [near.to(t), next.to(t), next.to(s), near.to(s)];
	})).flat());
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
			const spokes = wells[c];
			for (const [, pts] of glass[c].map(pts => [far(pts), pts]).sort((p, q) => q[0] - p[0])) {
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

	// ---- the floors: a layer each, over one another in the height of the graph. A hidden layer's space is ℝ⁸, which cannot be
	// drawn, so its floor has the three directions π keeps. The cloth is a part of x's plane, which every layer folds, and
	// training folds it until each sample lies on its own target's side ----
	const HOUSE = { at: 110, size: 35, names: 82, rule: 86 };    // where they stand, how large, and how far left ℝ stands and right J's rule
	const lightened = (colour, light = 1) => `rgb(${colour.map(v => Math.round(v * light)).join()})`;
	const hidden = l => l > 0 && l < L;
	// a layer's units stand around the edge of its floor, clear of the cloth, the hidden ones four and four, and W is the edges
	// from each to each of the next layer's: ink, darker the larger, and then its .grad there in its place. The floor above
	// hides where they come up to it
	const standing = (l, i) => (WIDTHS[l] === 2 ? [i ? 0.94 : -0.94, 0] : [(i % 4 - 1.5) * 0.6, i < 4 ? 0.9 : -0.9]);
	function unitAt(l, i) {
		const [a, b] = standing(l, i);
		return eye(HOUSE.at, base())(a * FLOOR[0] * HOUSE.size, b * FLOOR[1] * HOUSE.size, rise(l));
	}
	function weights(cx, l, { come, there }) {
		const ni = WIDTHS[l - 1], G = bw.gW[l], tops = [history().tops['W' + l], most(G)];
		net.W[l].forEach((w, k) => {
			const ends = [unitAt(l - 1, k % ni), unitAt(l, Math.floor(k / ni))], v = Math.abs(w) / tops[0], g = Math.abs(G[k]) / tops[1];
			if (come < 1) line(cx, ends, rgba(INK.ink, there * (1 - come) * (0.03 + 0.6 * v)), 0.4 + 2.6 * v);
			if (come) line(cx, ends, rgba(INK.grad, come * (0.02 + 0.34 * g)), 0.5 + 1.1 * g);
		});
	}
	function units(cx, l) {
		for (let i = 0; i < WIDTHS[l]; i++) {
			const spot = unitAt(l, i);
			disc(cx, ...spot, 2);
			cx.fillStyle = INK.board;
			cx.fill();
			pen(cx, () => disc(cx, ...spot, 2), INK.mute, 0.9);
		}
	}
	// something on its way in: drawn apart, then laid down as faint as it still is
	const apart = document.createElement('canvas');
	function veil(cx, alpha, paint) {
		if (alpha <= 0) return;
		if (alpha >= 1) {
			paint(cx);
			return;
		}
		Object.assign(apart, { width: cx.canvas.width, height: cx.canvas.height });
		const over = apart.getContext('2d');
		over.setTransform(cx.getTransform());
		paint(over);
		cx.save();
		cx.resetTransform();
		cx.globalAlpha = alpha;
		cx.drawImage(apart, 0, 0);
		cx.restore();
	}
	// −∂J/∂a at each sample's place on floor l, which is the way its point would have to go for J to fall. One scale does for
	// every step of the training, the longest at its start most of a floor's depth, and one sample in five is drawn
	const gradAt = (b, l) => (l === L ? b.d[L] : b.da[l]);
	function shifted(l, a, g, k) {
		return rowsOf(a, WIDTHS[l]).map((p, i) => [p, p.map((v, j) => v - k * g[i * p.length + j])].map(q => land(l, q, ARC[i])));
	}
	function scaleOf(l) {
		const { nets, scales } = history();
		if (!scales[l]) {
			const f = forward(nets[0]), g = gradAt(backward(nets[0], f), l), k = 1e-3 / most(g);
			scales[l] = k * 0.85 / Math.max(...shifted(l, f.a[l], g, k).map(([p, q]) => Math.hypot(...q.map((v, j) => v - p[j]))));
		}
		return scales[l];
	}
	function pushes(cx, at, l, grown) {
		shifted(l, fw.a[l], gradAt(bw, l), scaleOf(l) * grown).forEach(([p, q], i) => {
			if (i % 5 && i !== S.one) return;
			const from = at(p, l), to = at(q, l), long = Math.hypot(to[0] - from[0], to[1] - from[1]);
			if (long < 1.5) return;
			line(cx, [from, to], INK.board, 3.4);
			arrow(cx, [from, to], INK.grad, 1.4, Math.min(5.5, long * 0.6));
		});
	}
	// the floors, with the batch reach of them up. A layer's floor, units and edges are there as far as its line of f is
	// wired, the axes as far as its a has come, and the wells, and so the two sides of the cloth, as far as the loss is
	// made; come is how much of a layer's .grad there is, and pushed how long its arrows have grown
	function drawFloors(cx, { reach, wired, lost, come, pushed }) {
		const { cells, at: place } = fold(), spot = eye(HOUSE.at, base());
		const stood = h => HOUSE.size * (1 - Math.max(0, h - L + 1) * (1 - lost));    // the wells' heights come with the loss
		const at = ([a, b, c = 0], h) => spot(a * HOUSE.size, b * HOUSE.size, rise(h) + c * stood(h));
		const corner = (a, b, h) => at([a * FLOOR[0], b * FLOOR[1]], h);
		const near = mix(INK.other, INK.own, lost), divide = rgba(INK.ink, lost), fixed = l => l === 0 || l === L;
		// a place on the cloth as floor h has it, where that is on the canvas and how far away, worked out once for all the
		// cells that meet there
		function laid(h) {
			const spots = new Map();
			return k => {
				if (!spots.has(k)) {
					const p = place(k, h);
					spots.set(k, { p, xy: at(p, h), deep: away(...p) });
				}
				return spots.get(k);
			};
		}
		const strokes = (kind, spotOf, colour, width) => pen(cx, () => {
			cx.beginPath();
			for (const cell of cells) for (const [p, q] of cell[kind]) {
				cx.moveTo(...spotOf(p).xy);
				cx.lineTo(...spotOf(q).xy);
			}
		}, colour, width);
		// pieces of the cloth in one colour, stroked in it too so that no seam shows. Each is brought round by a line, as in
		// Chrome a closePath takes longer the more the path has in it
		function facets(pieces, colour) {
			cx.beginPath();
			for (const piece of pieces) {
				if (!piece.length) continue;
				cx.moveTo(...piece.at(-1).xy);
				for (const { xy } of piece) cx.lineTo(...xy);
			}
			cx.fillStyle = cx.strokeStyle = colour;
			cx.lineWidth = 0.7;
			cx.fill();
			cx.stroke();
		}
		// the cloth lying flat, or on its way up between two floors, where only its threads are drawn
		function flat(h) {
			const spotOf = laid(h);
			if (Number.isInteger(h) && h < L) {
				facets(cells.map(cell => cell.ring.map(spotOf)), lightened(INK.other));
				facets(cells.map(cell => cell.own.map(spotOf)), lightened(near));
			}
			strokes('sides', spotOf, INK.thread, 0.8);
			strokes('rim', spotOf, INK.hem, 0.9);
			if (h < L) strokes('line', spotOf, divide, 1.7);
		}
		// the cloth in 3D, from the back: a cell at a time, lit from above, its underside darker, and ahead of the cells
		// beside it the threads that cross each and the batch. Its shadow is what is left of it without its height
		function relief(l) {
			const draw = [], spotOf = laid(l), here = batch(l);
			cx.beginPath();
			for (const { ring, own, whole, sides, rim, line: cut } of cells) {
				const corners = ring.map(spotOf), pts = corners.map(o => o.p), under = cross(...pts) < 0;
				// each cell turned the same way round, so that where the cloth is folded its shadow does not cancel
				(under ? [...corners].reverse() : corners).forEach(({ p, xy: [x, y] }, k) => {
					const down = y + p[2] * stood(l);
					if (k) cx.lineTo(x, down);
					else cx.moveTo(x, down);
				});
				const deep = corners.map(o => o.deep), far = total(deep) / deep.length, light = lit(pts);
				draw.push([far, () => {
					if (!whole) facets([corners], lightened(INK.other, light));
					if (own.length) facets([own.map(spotOf)], lightened(near, light));
				}]);
				if (sides.length || rim.length || cut.length) draw.push([far - 2.2 * (far - Math.min(...deep)) - 0.05, () => {
					for (const [list, colour, width] of [[sides, INK.thread, 0.8], [rim, INK.hem, 0.9], [cut, divide, 1.7]])
						for (const pair of list) line(cx, pair.map(k => spotOf(k).xy), colour, width);
				}]);
			}
			cx.fillStyle = INK.under;
			cx.fill();
			here.forEach((p, i) => draw.push([away(...p) - 0.12, () => bead(p, i, l)]));
			// the one sample's plumb line to its shadow
			const [a, b, c] = here[S.one];
			line(cx, [at([a, b, c], l), at([a, b], l)], INK.mute, 0.9);
			disc(cx, ...at([a, b], l), 1.6);
			cx.fillStyle = INK.mute;
			cx.fill();
			for (const [, paint] of draw.sort((p, q) => q[0] - p[0])) paint();
		}
		// the batch, h floors up; the one sample is the larger dot
		function batch(h) {
			const l = Math.min(L, Math.floor(h)), on = k => rowsOf(fw.a[k], WIDTHS[k]).map((p, i) => land(k, p, ARC[i]));
			const here = on(l);
			if (h === l) return here;
			const next = on(l + 1);
			return here.map((p, i) => mix(p, next[i], h - l));
		}
		function bead(p, i, h) {
			const [x, y] = at(p, h);
			ball(cx, x, y, i === S.one ? 2.9 : 1.9, ARC[i] ? INK.board : INK.ink, 0.9);
			if (Number.isInteger(h)) marks.unshift({ x0: x - 4, x1: x + 4, y0: y - 4, y1: y + 4, sample: i });
		}
		const thread = [];
		for (let l = 0; l <= L; l++) {
			const pts = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => corner(a, b, l));
			veil(cx, fixed(l) ? 1 : wired(l), on => board(on, pts));
			if (!l) {
				cx.save();
				path(cx, pts);
				cx.clip();
				flat(l);
				cx.restore();
			}
			if (l < L) weights(cx, l + 1, { come: come(l + 1), there: wired(l + 1) });
			veil(cx, wired(Math.max(1, l)), on => units(on, l));
			if (l === L) {
				veil(cx, lost, on => drawWells(on, p => at(p, l)));
				TARGETS.forEach((y, c) => {
					const [a, b] = at(y, L);
					for (const d of [1, -1]) line(cx, [[a - 6.5, b - 4.5 * d], [a + 6.5, b + 4.5 * d]], INK.mute, 1.5);
					put(cx, [[`y ${c ? '○' : '●'}`, INK.mute, LABEL]], a, b + 17, 'center', INK.board);
				});
			}
			if (reach >= l) {
				if (hidden(l)) relief(l);
				else batch(l).forEach((p, i) => bead(p, i, l));
				if (l && pushed(l)) pushes(cx, at, l, pushed(l));
			}
			if (hidden(l)) veil(cx, reach - l + 1, on => axes(on, corner, at([0, 0], l), l));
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
		// how high the batch stands on average, which is J, on a rule beside the top floor, clear of it at any turn
		const x = HOUSE.at + HOUSE.rule, y = level(L), tall = HOUSE.size * 1.2, J = lossOf(fw.a);
		veil(cx, lost, on => {
			arrow(on, [[x, y], [x, y - tall]], INK.soft, 1);
			line(on, [[x - 4, y - HOUSE.size * J * lost], [x + 4, y - HOUSE.size * J * lost]], INK.ink, 2);
			put(on, [['J', INK.ink, LABEL]], x, y - tall - 5, 'center');
		});
		// the space each board is in, before it at the left
		for (let l = 0; l <= L; l++) {
			const space = 'ℝ' + exeSup(Math.min(WIDTHS[l], KEPT));
			veil(cx, fixed(l) ? 1 : wired(l), on => put(on, [[space, INK.mute, LABEL]], HOUSE.at - HOUSE.names, level(l) + 33));
		}
	}
	// how much light a piece of the cloth takes, from above and to the left, and less if its underside shows
	function lit([p, q, r]) {
		const a = q.map((v, i) => v - p[i]), b = r.map((v, i) => v - p[i]);
		const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
		const face = n[2] * Math.cos(Math.atan(tilt)) - tilt * (n[0] * Math.sin(turn) + n[1] * Math.cos(turn)) > 0 ? 1 : 0.88;
		return face * (0.9 + 0.1 * Math.abs(-0.45 * n[0] - 0.35 * n[1] + 0.82 * n[2]) / (Math.hypot(...n) || 1));
	}

	// ---- π, on the way from a layer's tensor at the right to its floor at the left: a prism. How far the batch spreads comes
	// in as one beam and leaves the glass as the three directions kept, each as wide as its share, with what the floor has no
	// axis for below, faint. Where the space is ℝ² itself it goes straight through ----
	const PRISM = { from: 264, to: 212, x: 244, size: 13, shades: [0.72, 0.48, 0.3] };    // p₁'s the darkest
	function mapper(cx, y, l) {
		const { from, to, x, size, shades } = PRISM;
		if (!hidden(l)) {
			arrow(cx, [[from, y], [to + 4, y]], rgba(INK.ink, 0.75), 1.6);
			return;
		}
		const squares = spreads(l).map(v => v * v), shares = squares.map(v => v / total(squares)), kept = shares.slice(0, KEPT);
		const low = y + 0.78 * size, glass = () => path(cx, [[x, y - size], [x + 1.05 * size, low], [x - 1.05 * size, low]]), enter = [x + 6.5, y];
		line(cx, [[from, y], enter], rgba(INK.ink, 0.8), 3.6);
		shares.slice(KEPT).forEach((_, k) => line(cx, [[x - 3 + 2.2 * k, low], [x - 9 + 3.4 * k, low + 7]], INK.soft, 0.8, [2, 2]));
		kept.forEach((v, k) => {
			const wide = Math.max(0.9, 5 * v), leave = [x - 6 - 0.8 * k, y - 3 + 3.4 * k], out = [to + 14, y - 10 + 10 * k];
			path(cx, [[enter[0], y - 1.8], [enter[0], y + 1.8], [leave[0], leave[1] + wide / 2], [leave[0], leave[1] - wide / 2]]);
			cx.fillStyle = rgba(INK.ink, 0.12);
			cx.fill();
			line(cx, [leave, out], rgba(INK.ink, shades[k]), wide);
			put(cx, [['p' + sub(k + 1), INK.ink, 9]], out[0] - 3, out[1] + 3, 'right');
		});
		glass();
		cx.fillStyle = rgba(INK.ink, 0.05);
		cx.fill();
		cx.lineJoin = 'round';
		pen(cx, glass, INK.ink, 1);
		put(cx, [['π' + sub(l), INK.ink, 8.5]], x, low - 2.5, 'center');
		put(cx, [[`${Math.round(100 * total(kept))}%`, INK.ink, COUNT]], x + 8, y - 8);
	}
	// a hidden floor's axes, the directions π keeps, from the same corner of it at every turn: across, back and up, each
	// named past its tip
	function axes(cx, corner, middle, l) {
		const o = corner(-1, -1, l), tips = [corner(1, -1, l), corner(-1, 1, l), [o[0], o[1] - 0.8 * HOUSE.size]];
		tips.forEach((tip, k) => {
			arrow(cx, [o, tip], INK.soft, 1);
			const out = k === 2 ? [0, -1] : tip.map((v, i) => v - middle[i]), far = Math.hypot(...out);
			const [x, y] = tip.map((v, i) => v + 8 * out[i] / far);
			put(cx, [['p' + sub(k + 1), INK.ink, LABEL]], x, y + (k === 2 ? 4 : 3), 'center', INK.board);
		});
	}

	// ---- J at every step of the training, in the page, in ink as far as the step reached ----
	const chart = $('[data-pane="loss"]'), EDGE = { left: 26, right: 10, top: 8, low: 20 };
	function drawLoss() {
		const { cx, W, H } = fitCanvas(chart), { left, right, top, low } = EDGE, { losses } = history(), highest = Math.max(...losses);
		const at = (t, v) => [left + t / STEPS * (W - left - right), H - low - v / highest * (H - low - top)];
		for (let v = 0; v < highest; v += 0.2) {
			line(cx, [at(0, v), at(STEPS, v)], v ? INK.rule : INK.soft, 1);
			put(cx, [[v ? v.toFixed(1) : '0', INK.mute, FONT]], left - 6, at(0, v)[1] + 4, 'right');
		}
		for (const t of [0, STEPS / 2, STEPS]) put(cx, [[String(t), INK.mute, FONT]], at(t, 0)[0], H - 5, t < STEPS ? 'center' : 'right');
		const curve = losses.map((v, t) => at(t, v));
		line(cx, curve, INK.soft, 1);
		line(cx, curve.slice(0, S.at + 1), INK.ink, 1.8);
		ball(cx, ...curve[S.at], 3, INK.ink);
	}

	// ---- the script, in the page, a listing a step, its words and numbers coloured, and in it the line and the operation the
	// last stop was ----
	const page = $('.grd-page'), NUMBER = /(?<![\w.])\d[\d.]*/g, WORD = /\b(?:def|return|for|in|True)\b/g;
	function marked(text) {
		const [code, comment] = text.replaceAll('ACT', S.act).replace('RETAIN', S.retainGraph ? 'retain_graph=True' : '').split('  #');
		const coloured = code.replace(NUMBER, '<em>$&</em>').replace(WORD, '<b>$&</b>').replace(/\{(\w+)\|/g, '<i data-op="$1">').replace(/\}/g, '</i>');
		return coloured + (comment ? `<s>  #${comment}</s>` : '');
	}
	function write() {
		let n = 0;
		SCRIPT.forEach((lines, i) => {
			$(`[data-listing="${i + 1}"]`).innerHTML = lines.map(text => `<div data-line="${++n}"><span>${n}</span>${marked(text)}</div>`).join('');
		});
	}
	// the page is brought to a step as the script comes to it, and is otherwise the reader's
	let shown = 1;
	function turnTo(stage) {
		if (stage === shown) return;
		shown = stage;
		const down = page.querySelector(`[data-step="${stage}"]`).getBoundingClientRect().top - page.getBoundingClientRect().top - 6;
		page.scrollTo({ top: stage === 1 ? 0 : page.scrollTop + down, behavior: REDUCED ? 'auto' : 'smooth' });
	}
	function light() {
		const start = S.at ? { stage: 3 } : { stage: 1, line: LINE.data };
		const now = training() ? { stage: 4, line: running ? LINE.call : LINE.loop } : plan.stops[S.step - 1] || start;
		turnTo(now.stage);
		page.querySelectorAll('[data-line]').forEach(el => el.classList.toggle('on', +el.dataset.line === now.line));
		page.querySelectorAll('[data-op]').forEach(el => {
			el.classList.toggle('made', now.phase === 'forward' && el.dataset.op === now.id);
			el.classList.toggle('ran', now.phase === 'backward' && el.dataset.op === now.id);
		});
	}

	// ---- the transport, which runs the stops of one pass in Build, and in Train the steps of the training ----
	const scene = $('[data-pane="scene"]'), stepIn = $('[data-in="step"]'), oneIn = $('[data-in="one"]'), dataIn = $('[data-in="data"]');
	const atField = $('[data-out="at"]'), runBtn = $('[data-act="run"]'), ends = exeEnds(root);
	const last = () => (training() ? STEPS : plan.stops.length), reached = () => (training() ? S.at : S.step);
	let running = false, frame = 0, lastStop = 0, owed = 0;    // the last frame asked for, when the last stop was, and the part of a step a frame leaves over
	function render() {
		const n = last(), s = reached(), finished = S.at >= STEPS && s >= n;
		root.dataset.view = S.view;
		if (training()) drawScene(plan.made('mse'), 1);
		else drawScene(s, progress());
		drawLoss();
		light();
		$$('[data-act-f]').forEach(b => exePress(b, b.dataset.actF === S.act));
		$$('[data-opt]').forEach(b => exePress(b, S[b.dataset.opt]));
		$$('button[data-view]').forEach(b => exePress(b, b.dataset.view === S.view));
		stepIn.value = $('[data-out="step"]').textContent = S.at;
		oneIn.value = S.one + 1;
		$('[data-out="one"]').textContent = `${S.one + 1} of ${BATCH}`;
		atField.textContent = training() ? `step ${s} of ${n}` : whereabouts(s);
		atField.style.setProperty('--at', 100 * s / n + '%');
		ends(!s && !S.at, finished);
		exeRunning(runBtn, running);
		const J = training() || s >= plan.made('mse') ? ` · J = ${fmt(lossOf(fw.a))}` : '';
		say(`${exeState(running, finished)} · step ${S.at} of ${STEPS}${J} · holding ${(held() / 1024).toFixed(1)} KiB · batch ${BATCH}, ${ACTS[S.act].label}`);
	}
	// how far into its part the pass is: the set-up, forward, backward or the update
	function whereabouts(s) {
		const { stops } = plan, { phase } = stops[Math.max(0, s - 1)];
		return `${phase} ${s ? s - stops.findIndex(o => o.phase === phase) : 0} of ${stops.filter(o => o.phase === phase).length}`;
	}
	// the bytes in memory beside W and b, in the script's float32
	function held() {
		const there = o => (training() ? o.yours || (o.out && o.colour === INK.saved) : S.step >= o.from && S.step < o.to);
		return total(plan.plates.filter(o => there(o) && !PARAMS.includes(o.key)).map(o => 4 * o.rows * o.cols));
	}
	function play() {
		cancelAnimationFrame(frame);
		let then = performance.now(), drawn = '';
		const tick = now => {
			if (!root.isConnected) return;
			if (progress() >= 1) move = null;
			if (running && training()) {
				owed += (now - then) * speed / STEP_MS;
				to(S.at + Math.floor(owed));
				owed %= 1;
			} else if (running && !move && now - lastStop >= STOP_MS / speed) to(S.step + 1);
			if (running && !move && reached() >= last()) running = false;
			then = now;
			// a frame in which nothing has moved is not drawn again
			const state = [S.at, S.step, progress(), running].join();
			if (state !== drawn) render();
			drawn = state;
			frame = running || move ? requestAnimationFrame(tick) : 0;
		};
		frame = requestAnimationFrame(tick);
	}
	// to a stop, the next one played through, or to a step of the training
	function to(k) {
		const was = reached(), at = within(k, 0, last());
		if (training()) {
			if (at !== was) restart(at);
			return;
		}
		S.step = at;
		lastStop = performance.now();
		move = at === was + 1 && !REDUCED ? lastStop : null;
	}
	function show(k) {
		running = false;
		to(k);
		play();
	}
	// at another step of the training, its pass not begun
	function restart(at) {
		S.at = at;
		S.step = 0;
		move = null;
		build();
	}
	// from its end Run goes on: Train from the start, and Build to the next step's pass, with the W and b this one has left
	function run() {
		running = !running;
		if (running && reached() >= last()) restart(training() || S.at >= STEPS ? 0 : S.at + 1);
		if (running) lastStop = -Infinity;
		owed = 0;
		play();
	}
	// a pass leads back to the one before and on to the next step's, and the first back to the set-up
	function go(act, n) {
		if (!training()) {
			if (act === 'start') restart(0);
			if (act === 'back' && !S.step && S.at) {
				restart(S.at - 1);
				S.step = last() + 1;
			}
			if (act === 'next' && S.step >= last() && S.at < STEPS) restart(S.at + 1);
		}
		show({ start: 0, back: reached() - n, next: reached() + n, end: last() }[act]);
	}
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; }, [0.25, 0.5, 1, 2, 4]);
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

	// ---- the toolbar ----
	// a change keeps the pass at the stop it was at. x's AccumulateGrad goes with x.requires_grad, and its stop is then the
	// node's before it, and a step past the first has no set-up, and is then at its loss
	function keep(change, otherwise) {
		const now = plan.stops[S.step - 1];
		change();
		build();
		S.step = now ? plan.when(now.id, now.phase) || otherwise() : 0;
		move = null;
		render();
	}
	const set = change => keep(() => {
		change();
		write();
	}, () => plan.ran('mm1'));
	dataIn.append(...Object.entries(DATA).map(([name, { label }]) => new Option(label, name)));
	dataIn.addEventListener('change', () => set(() => {
		S.data = dataIn.value;
		draw(S.data);
	}));
	$$('[data-act-f]').forEach(b => b.addEventListener('click', () => set(() => { S.act = b.dataset.actF; })));
	$$('[data-opt]').forEach(b => b.addEventListener('click', () => set(() => { S[b.dataset.opt] = !S[b.dataset.opt]; })));
	stepIn.addEventListener('input', () => {
		running = false;
		keep(() => { S.at = +stepIn.value; }, () => plan.made('mse'));
	});
	oneIn.addEventListener('input', () => {
		S.one = oneIn.value - 1;
		render();
	});
	// another view keeps the step of the training, and the ? cards tell of it alone. The window's View menu lists the views
	// and presses these
	function enter(view) {
		running = false;
		S.view = view;
		restart(S.at);
		$$('[data-note][data-for]').forEach(p => { p.hidden = p.dataset.for !== view; });
		play();
	}
	$$('button[data-view]').forEach(b => b.addEventListener('click', () => {
		if (b.dataset.view !== S.view) enter(b.dataset.view);
	}));

	// ---- the pointer: a drag turns the floors, all the way round, and a double click turns them back. A click picks a sample,
	// or goes to the stop a node runs at, and in the script to a line, in the view that runs it ----
	function pointAt(e) {
		const { left, top } = scene.getBoundingClientRect(), [k, margin] = taken;
		return [(e.clientX - left - margin) / k, (e.clientY - top) / k];
	}
	function markAt(e) {
		const [x, y] = pointAt(e);
		return marks.find(m => x >= m.x0 && x <= m.x1 && y >= m.y0 && y <= m.y1);
	}
	let dragged = 0;                     // how far the last press was
	scene.addEventListener('pointerdown', e => {
		const from = pointAt(e), was = [turn, tilt];
		dragged = 0;
		scene.setPointerCapture(e.pointerId);
		function drag(m) {
			const [x, y] = pointAt(m);
			dragged = Math.max(dragged, Math.hypot(x - from[0], y - from[1]));
			if (dragged < 4) return;
			turn = was[0] + (x - from[0]) * 0.011;
			tilt = within(was[1] + (y - from[1]) * 0.004, 0.12, 0.7);
			render();
		}
		scene.addEventListener('pointermove', drag);
		for (const end of ['pointerup', 'pointercancel']) scene.addEventListener(end, () => scene.removeEventListener('pointermove', drag), { once: true });
	});
	scene.addEventListener('click', e => {
		const hit = dragged < 4 && markAt(e);
		if (!hit) return;
		if (hit.stop) {
			if (training()) enter('build');
			show(hit.stop);
		} else {
			S.one = hit.sample;
			render();
		}
	});
	scene.addEventListener('dblclick', e => {
		if (markAt(e)) return;
		[turn, tilt] = HOME;
		render();
	});
	page.addEventListener('click', e => {
		const row = e.target.closest('[data-line]'), at = row && +row.dataset.line;
		if (!row) return;
		const view = at >= LINE.loop ? 'train' : 'build';
		if (view !== S.view) enter(view);
		if (view === 'train') return;
		if (S.at && at <= LINE.opt) restart(0);
		const k = plan.stops.findIndex(o => o.line === at);
		if (k >= 0 || at === LINE.data) show(k + 1);
	});

	exeResized(root, render, $('.exe-body'));
	draw(S.data);
	write();
	enter(S.view);
	Promise.all(FACES.map(f => document.fonts.load(f))).then(render);
})();
