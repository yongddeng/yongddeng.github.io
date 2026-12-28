// positional.exe, for 307: how a Transformer is told where a word stands. Two
// words, x at place m and y at place n = m + Δ, eight entries each, taken in
// pairs, a pair a frequency; the score is x·y, each word its own query and key.
// Family has seven methods, a card each with that score at every m and n, which
// sort by kind, by year or by what they do with a longer text, and open, large.
// Goal moves both words along the text, Δ held, and asks for the same score. PE
// alone, Sinusoidal and RoPE show one pair of each word in 3D: its two arms and
// the axis make a triangle, and the triangle pushed along the places is a bar,
// which keeps its shape only if the score keeps its value. Down the right, a
// page of the maths, written in the program's HTML, with its numbers as they are.
//
// From the top: the encodings, the settings, the frames, the pen and the solid
// view, then what each view draws, the page, and the controls. The desktop runs
// a window's scripts each time it opens one, so this runs once per window and
// claims it with data-ready.
(function () {
	const root = document.querySelector('.pos:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const say = exeStatus(root);
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

	// ---- numbers ----
	const TAU = 2 * Math.PI;
	const within = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, u) => a + (b - a) * u;
	const same = (a, b) => Math.abs(a - b) < 1e-9;
	// to n places with a true minus sign, and none on a zero
	const signed = (v, n = 2) => { const s = Math.abs(v).toFixed(n); return (v < 0 && +s ? '−' : '') + s; };
	const degrees = t => `${signed(t * 180 / Math.PI, 0)}°`;
	const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

	// ---- the encodings, and two words in made-up numbers ----
	const PAIRS = 4, LAST = 64; // the last place Run goes to
	const X = [1.1, 0.6, -0.9, 1.1, 0.7, 1.1, -0.9, 0.3], Y = [0.3, 0.6, 1.1, 0.7, -0.4, 0.7, 0.5, 0.9];
	const pairOf = (v, i) => [v[2 * i], v[2 * i + 1]];
	const speeds = base => range(PAIRS, i => base ** (-i / PAIRS)); // ω_i = base^(−2i/d), d = 2 × PAIRS
	const sinusoid = (p, w) => w.flatMap(o => [Math.sin(o * p), Math.cos(o * p)]);
	const turn = ([a, b], t) => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
	const rotary = (v, p, w) => w.flatMap((o, i) => turn(pairOf(v, i), o * p));
	const add = (a, b) => a.map((v, j) => v + b[j]);
	const dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0);
	const length = v => Math.hypot(...v), heading = v => Math.atan2(v[1], v[0]);
	// the angle between two arms, whichever comes first
	const between = ([a, b]) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)));

	const INK = {
		added: '#b8780f', turned: '#1d3c8f', score: '#2f6f6a', none: '#4d4852', x: '#1f7a55', y: '#9b3f8f',
		text: '#4d4852', grey: '#6d6771', line: '#8d8791', axis: '#d8d2c8', bad: '#a40000',
	};
	// the three ways a pair's arm can stand at place p, its pair turning at o
	const WAYS = {
		pe: {
			name: 'PE alone', sum: 'PE(m),  PE(n)', say: 'the triangle is kept', ink: '#000000',
			at: (v, p, o) => [Math.sin(o * p), Math.cos(o * p)],
		},
		added: {
			name: 'Sinusoidal', sum: 'x + PE(m),  y + PE(n)', say: 'added to the words, the triangle changes', ink: INK.added,
			at: (v, p, o) => [v[0] + Math.sin(o * p), v[1] + Math.cos(o * p)],
		},
		turned: {
			name: 'RoPE', sum: 'R_m x,  R_n y', say: 'the words turned, the triangle is kept', ink: INK.turned,
			at: (v, p, o) => turn(v, o * p),
		},
	};
	// pair i of x at m and of y at n, and what it adds to the score
	const armsAt = (way, i, m, n) => [way.at(pairOf(X, i), m, w[i]), way.at(pairOf(Y, i), n, w[i])];
	const partAt = (way, i, m, n) => dot(...armsAt(way, i, m, n));
	const sumAt = (way, m, n) => w.reduce((s, _, i) => s + partAt(way, i, m, n), 0);

	// ---- what the controls set ----
	const S = {
		view: 'family', at: 44, gap: 5, base: 10000, pair: 1,
		yaw: 0.6, pitch: 0.36, held: false,
		still: 0, // how far the picture has gone, 0 to 1, to turning with x
		blend: { pe: 1, added: 0, turned: 0 }, // how much of each way the bar has, on its way from one to another
	};
	let w = speeds(S.base); // the pairs' frequencies
	const place = () => Math.round(S.at);

	// ---- frames, which run only while something moves ----
	const movers = {}; // by name, so that a new one takes over from the last
	let frame = 0;
	function wake() {
		frame ||= requestAnimationFrame(now => {
			frame = 0;
			if (!root.isConnected) return;
			for (const name in movers) if (!movers[name](now)) delete movers[name];
			draw();
			if (Object.keys(movers).length) wake();
		});
	}
	// `set` told how far along it is, 0 to 1, over ms
	function ease(name, ms, set) {
		const t0 = performance.now();
		movers[name] = now => {
			const u = REDUCED ? 1 : within((now - t0) / ms, 0, 1);
			set(u * u * (3 - 2 * u));
			return u < 1;
		};
		wake();
	}

	// ---- the pen ----
	const SERIF = 'Georgia, "Times New Roman", serif';
	const FONT = '11px ' + SERIF, BOLD = 'bold 12px ' + SERIF, NAME = 'italic 13px ' + SERIF;
	function words(cx, text, x, y, ink = INK.text, font = FONT, align = 'left') {
		cx.textAlign = align;
		cx.fillStyle = ink;
		cx.font = font;
		cx.fillText(text, x, y);
		return cx.measureText(text).width;
	}
	// in italics, a letter after _ small and low
	function maths(cx, text, x, y, px = 13) {
		let at = x;
		text.split(/_(.)/).forEach((part, n) => {
			at += words(cx, part, at, y + (n % 2 ? 3 : 0), '#000000', `italic ${n % 2 ? px - 4 : px}px ${SERIF}`);
		});
		return at - x;
	}
	function trace(cx, pts) {
		cx.beginPath();
		pts.forEach(([x, y], j) => (j ? cx.lineTo(x, y) : cx.moveTo(x, y)));
	}
	function stroke(cx, pts, ink, width = 1, dash = []) {
		cx.strokeStyle = ink;
		cx.lineWidth = width;
		cx.setLineDash(dash);
		trace(cx, pts);
		cx.stroke();
		cx.setLineDash([]);
	}
	function area(cx, pts, fill, edge, width = 1) {
		trace(cx, pts);
		cx.closePath();
		if (fill) { cx.fillStyle = fill; cx.fill(); }
		if (edge) { cx.strokeStyle = edge; cx.lineWidth = width; cx.stroke(); }
	}
	function disc(cx, [x, y], r, fill, edge) {
		cx.beginPath();
		cx.arc(x, y, r, 0, TAU);
		cx.fillStyle = fill;
		cx.fill();
		if (edge) { cx.strokeStyle = edge; cx.lineWidth = 1; cx.stroke(); }
	}
	// the angle from one arm to another, the short way round
	function wedge(cx, [x, y], r, a, b) {
		const from = heading(a), by = Math.atan2(Math.sin(heading(b) - from), Math.cos(heading(b) - from));
		cx.beginPath();
		cx.moveTo(x, y);
		cx.arc(x, y, r, -from, -(from + by), by > 0);
		cx.closePath();
		cx.fillStyle = 'rgba(109, 103, 113, 0.13)';
		cx.fill();
		cx.strokeStyle = INK.grey;
		cx.lineWidth = 1;
		cx.stroke();
	}
	const rgb = hex => [1, 3, 5].map(n => parseInt(hex.slice(n, n + 2), 16));
	const mix = (a, b, u) => `rgb(${a.map((v, j) => Math.round(lerp(v, b[j], u))).join()})`;
	const WHITE = [255, 255, 255], FLOOR = [244, 241, 234], PAPER = [251, 250, 251];
	const pale = (hex, u, to = WHITE) => mix(rgb(hex), to, u);

	// ---- a solid view: from a place and a pair's two entries to a point of the screen and how near it is ----
	function camera({ mx, my, unit, long, last }) {
		const c = Math.cos(S.yaw), s = Math.sin(S.yaw), cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
		return (p, a, b) => {
			const t = (p / last - 0.5) * long, u = a * unit, v = b * unit, z = u * c - t * s;
			return [mx + t * c + u * s, my - v * cp + z * sp, z * cp + v * sp];
		};
	}
	// what is to be drawn, farthest first
	function pile() {
		const all = [];
		return {
			put: (depth, paint) => all.push([depth, paint]),
			draw: () => all.sort((a, b) => a[0] - b[0]).forEach(([, paint]) => paint()),
		};
	}
	// a line through the view, fainter as it goes back; faint, the way still to go
	function thread(cx, order, pts, ink, width, reach, faint = 0) {
		for (let n = 1; n < pts.length; n++) {
			const depth = (pts[n - 1][2] + pts[n][2]) / 2, back = within(0.5 - depth / (2 * reach), 0, 1);
			order.put(depth, () => stroke(cx, [pts[n - 1], pts[n]], pale(ink, faint || 0.55 * back, PAPER), width * (1 - 0.25 * back)));
		}
	}
	// a face of the bar, lit from over the left shoulder
	const SUN = [-0.35, 0.62, 0.7];
	function face(cx, order, pts, ink) {
		const [e, f] = [pts[1], pts[3]].map(q => q.map((v, n) => v - pts[0][n]));
		const nx = e[1] * f[2] - e[2] * f[1], ny = e[0] * f[2] - e[2] * f[0], nz = e[0] * f[1] - e[1] * f[0];
		const size = (Math.hypot(nx, ny, nz) || 1) * (nz < 0 ? -1 : 1);
		const fill = pale(ink, 0.5 + 0.38 * within(dot([nx, ny, nz], SUN) / size, 0, 1));
		order.put(pts.reduce((s, q) => s + q[2], 0) / 4, () => area(cx, pts, fill, fill, 0.7));
	}

	// ==== PE alone, Sinusoidal and RoPE: the bar in its room ====
	const main = $('.pos-main');
	const FAR = LAST + 9, WALL = 2.15; // the end wall's place, and how far the walls are from the axis
	const TWO = [[X, 0, INK.x], [Y, 1, INK.y]]; // the two words, which arm each is, and its ink
	// the pair's arms with x at p, in the blend of ways now
	const armsNow = (i, p) => Object.keys(WAYS).filter(key => S.blend[key]).reduce((sum, key) =>
		armsAt(WAYS[key], i, p, p + S.gap).map((arm, k) => arm.map((e, c) => sum[k][c] + S.blend[key] * e)), [[0, 0], [0, 0]]);

	// the bar's cuts from 0 to the end, one of them at S.at, its index `head`; with x held still, each is
	// turned back by as much as x has turned since 0
	function cuts() {
		const fine = Math.max(2, Math.ceil(w[S.pair] * 5)), done = S.at * fine, at = range(LAST * fine + 1, n => n / fine);
		if (done % 1) at.splice(Math.ceil(done), 0, S.at);
		let first, angle;
		const all = at.map(p => {
			const [a, b] = armsNow(S.pair, p), t = heading(a);
			first ??= angle = t;
			angle += Math.atan2(Math.sin(t - angle), Math.cos(t - angle));
			const back = -S.still * (angle - first);
			return { p, back, arms: [turn(a, back), turn(b, back)] };
		});
		return { all, head: Math.ceil(done) };
	}
	// the view that fits the whole room in the pane
	function frameRoom(W, H) {
		const first = { mx: 0, my: 0, unit: 44, long: 470, last: FAR }, trial = camera(first), L = WALL;
		const corners = [0, FAR].flatMap(p => [-L, L].flatMap(a => [-L, L].map(b => trial(p, a, b))));
		const [xs, ys] = [0, 1].map(n => corners.map(q => q[n]));
		const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
		const fit = Math.min((W - 36) / (x1 - x0), (H - 50) / (y1 - y0), 1.15);
		return {
			unit: first.unit * fit,
			on: camera({
				...first, unit: first.unit * fit, long: first.long * fit,
				mx: W / 2 - (x0 + x1) / 2 * fit, my: 18 + (H - 50) / 2 - (y0 + y1) / 2 * fit,
			}),
		};
	}
	function drawRoom() {
		const { cx, W, H } = fitCanvas(main), { on, unit } = frameRoom(W, H), L = WALL;
		const flat = (...pts) => pts.map(p => on(...p));
		// the floor, the wall behind and the end wall, a line every 16 places
		area(cx, flat([0, -L, -L], [FAR, -L, -L], [FAR, L, -L], [0, L, -L]), '#f4f1ea', INK.axis);
		area(cx, flat([0, -L, -L], [FAR, -L, -L], [FAR, -L, L], [0, -L, L]), '#f8f6f1', INK.axis);
		area(cx, flat([FAR, -L, -L], [FAR, L, -L], [FAR, L, L], [FAR, -L, L]), '#f1ede5', INK.axis);
		for (let p = 0; p <= LAST; p += 16) {
			stroke(cx, flat([p, L, -L], [p, -L, -L], [p, -L, L]), '#e4dfd5');
			const [x, y] = on(p, L, -L);
			words(cx, p, x - 2, y + 14, INK.text, FONT, 'center');
		}
		const middles = [[[0, 0, -L], [FAR, 0, -L]], [[0, -L, 0], [FAR, -L, 0]], [[FAR, 0, -L], [FAR, 0, L]], [[FAR, -L, 0], [FAR, L, 0]]];
		middles.forEach(ends => stroke(cx, flat(...ends), INK.axis));

		const { all, head } = cuts(), made = all.slice(0, head + 1), rest = all.slice(head), end = made[made.length - 1];
		// the bar's shadow on the floor and on the wall, x's and y's lines in it
		[(p, e) => on(p, e, -L), (p, e) => on(p, -L, e)].forEach((drop, c) => {
			const side = most => made.map(({ p, arms: [a, b] }) => drop(p, most(0, a[c], b[c])));
			area(cx, [...side(Math.min), ...side(Math.max).reverse()], 'rgba(90, 80, 60, 0.10)');
			TWO.forEach(([, k, ink]) => {
				stroke(cx, rest.map(q => drop(q.p, q.arms[k][c])), pale(ink, 0.82, FLOOR));
				stroke(cx, made.map(q => drop(q.p, q.arms[k][c])), pale(ink, 0.45, FLOOR), 1.4);
			});
		});
		// every fourth cut on the end wall, and the one now
		const gather = ([a, b]) => flat([FAR, 0, 0], [FAR, ...a], [FAR, ...b]);
		made.forEach(q => { if (q.p % 4 === 0) area(cx, gather(q.arms), null, 'rgba(120, 112, 126, 0.38)'); });
		area(cx, gather(end.arms), 'rgba(255, 255, 255, 0.6)', INK.grey);
		TWO.forEach(([, k, ink]) => {
			const tip = on(FAR, ...end.arms[k]);
			stroke(cx, [on(FAR, 0, 0), tip], ink, 1.8);
			disc(cx, tip, 3, ink, '#ffffff');
		});

		// the bar as far as S.at, its three faces and x's and y's edges, and the way still to go
		const order = pile(), corner = [() => [0, 0], q => q.arms[0], q => q.arms[1]];
		const FACES = [[INK.x, 0, 1], [INK.y, 2, 0], ['#8a8f9c', 1, 2]];
		for (let n = 1; n < made.length; n++) for (const [ink, from, to] of FACES) {
			const u = made[n - 1], v = made[n];
			face(cx, order, flat([u.p, ...corner[from](u)], [v.p, ...corner[from](v)], [v.p, ...corner[to](v)], [u.p, ...corner[to](u)]), ink);
		}
		for (const [, k, ink] of TWO) {
			// an edge a little nearer than the faces it joins
			const edge = made.map(q => { const [x, y, z] = on(q.p, ...q.arms[k]); return [x, y, z + 1.5]; });
			thread(cx, order, edge, ink, 1.7, unit * 3);
			thread(cx, order, rest.map(q => on(q.p, ...q.arms[k])), ink, 1, unit * 3, 0.65);
		}
		thread(cx, order, flat([0, 0, 0], [FAR, 0, 0]), INK.line, 1, unit * 3, 0.35);
		order.draw();

		// its near end: a word in its own colour, and the sinusoid's part of an arm in gold
		const O = on(end.p, 0, 0), tips = end.arms.map(a => on(end.p, ...a));
		area(cx, [O, ...tips], 'rgba(255, 255, 255, 0.82)', '#000000', 1.2);
		TWO.forEach(([v, k, ink]) => {
			const stem = on(end.p, ...turn(pairOf(v, S.pair).map(e => e * S.blend.added), end.back)), tip = tips[k];
			const out = Math.hypot(tip[0] - O[0], tip[1] - O[1]) || 1, letter = S.blend.pe > 0.5 ? 'mn'[k] : 'xy'[k];
			stroke(cx, [O, stem], ink, 2.6);
			stroke(cx, [stem, tip], S.blend.turned > 0.5 ? ink : INK.added, 2.6);
			disc(cx, tip, 4.2, ink, '#ffffff');
			words(cx, letter, tip[0] + (tip[0] - O[0]) / out * 13, tip[1] + (tip[1] - O[1]) / out * 13 + 4, ink, 'italic bold 14px ' + SERIF, 'center');
		});

		// what it is, its part of the score, and what is on each wall
		const way = WAYS[S.view], [a, b] = end.arms;
		maths(cx, way.sum, 18 + words(cx, way.name, 10, 18, way.ink, BOLD), 18);
		words(cx, S.held ? `${way.say}, ${S.view === 'pe' ? 'm' : 'x'} held still` : way.say, 10, 33);
		const wide = words(cx, `${signed(length(a))} × ${signed(length(b))} × cos ${degrees(between([a, b]))}`, 10, 48);
		words(cx, `= ${signed(dot(a, b))}`, 14 + wide, 48, way.ink, BOLD);
		const along = (from, to, text, dy, share) => {
			const [u, v] = flat(from, to);
			cx.save();
			cx.translate(u[0], u[1]);
			cx.rotate(Math.atan2(v[1] - u[1], v[0] - u[0]));
			words(cx, text, Math.hypot(v[0] - u[0], v[1] - u[1]) * share, dy, INK.text, 'italic 11.5px ' + SERIF, 'center');
			cx.restore();
		};
		along([0, L, -L], [FAR, L, -L], S.held ? 'its shadow on the floor' : `entry ${2 * S.pair}, on the floor`, 28, 0.5);
		along([0, -L, L], [FAR, -L, L], S.held ? 'its shadow on the wall' : `entry ${2 * S.pair + 1}, on the wall`, -5, 0.62);
		if (S.yaw > 0.25) along([FAR, -L, L], [FAR, L, L], 'the cuts, end on', -5, 0.5);
	}

	// each pair's part of the score at every place, against what it was at 0, the other two ways thin
	const graphs = $$('[data-pair] canvas');
	function drawPairs() {
		const way = WAYS[S.view];
		graphs.forEach((cv, i) => {
			const { cx, W, H } = fitCanvas(cv), x1 = W - 8, fine = Math.max(1, Math.ceil(w[i] * 3));
			const px = p => lerp(8, x1, p / LAST), py = v => lerp(H - 17, 24, (v + 1.5) / 6.5);
			const part = p => dot(...armsNow(i, p)), start = py(part(0)), at = [px(S.at), py(part(S.at))];
			const curve = f => range(LAST * fine + 1, n => [px(n / fine), py(f(n / fine))]);
			words(cx, `pair ${i}`, 8, 14, '#000000', i === S.pair ? BOLD : FONT);
			words(cx, signed(part(S.at)), x1, 14, way.ink, BOLD, 'right');
			stroke(cx, [[8, py(0)], [x1, py(0)]], INK.axis);
			for (const other of Object.values(WAYS)) {
				if (other !== way) stroke(cx, curve(p => partAt(other, i, p, p + S.gap)), pale(other.ink, 0.45));
			}
			const line = curve(part);
			stroke(cx, line, pale(way.ink, 0.7), 1.2);
			stroke(cx, [...line.slice(0, Math.floor(S.at * fine) + 1), at], way.ink, 1.8);
			stroke(cx, [[8, start], [x1, start]], INK.grey, 1, [2, 3]);
			disc(cx, at, 3.2, way.ink, '#ffffff');
			['left', 'center', 'right'].forEach((align, n) => words(cx, n * LAST / 2, px(n * LAST / 2), H - 4, INK.text, FONT, align));
		});
	}

	// ==== Goal: the same two words, the same Δ, and the score at every m, under adding and under turning ====
	const SIDES = [
		{
			way: WAYS.added, say: 'a hand is added, lengths and angle change',
			parts: [
				['x · y', () => dot(X, Y)],
				['x · PE(n)', (m, n) => dot(X, sinusoid(n, w))],
				['PE(m) · y', (m, n) => dot(sinusoid(m, w), Y)],
				['PE · PE', (m, n) => dot(sinusoid(m, w), sinusoid(n, w))],
			],
		},
		{
			way: WAYS.turned, say: 'both arms turn alike, lengths and angle stay',
			parts: range(PAIRS, i => [`pair ${i}`, (m, n) => partAt(WAYS.turned, i, m, n)]),
		},
	];
	// each side's four parts at every place and their sum, made once for a base and a Δ
	let goal = {};
	function goalCurves() {
		const key = [S.base, S.gap].join();
		if (goal.key === key) return goal;
		const at = range(LAST * 4 + 1, n => n / 4);
		const parts = SIDES.map(side => side.parts.map(([, part]) => at.map(m => part(m, m + S.gap))));
		const sums = parts.map(four => at.map((_, n) => four.reduce((s, part) => s + part[n], 0)));
		const all = [...parts.flat(2), ...sums.flat()];
		return goal = { key, at, parts, sums, lo: Math.min(...all), hi: Math.max(...all) };
	}
	// heights for labels in their order, at least a line apart and none under the foot
	function apart(ys, line, foot) {
		const order = ys.map((y, n) => ({ y, n })).sort((a, b) => a.y - b.y), last = order.length - 1;
		for (let k = 1; k <= last; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + line);
		order[last].y = Math.min(order[last].y, foot);
		for (let k = last - 1; k >= 0; k--) order[k].y = Math.min(order[k].y, order[k + 1].y - line);
		return order.sort((a, b) => a.n - b.n).map(o => o.y);
	}
	function drawGoal() {
		const { cx, W, H } = fitCanvas(main), m = S.at, n = m + S.gap, curves = goalCurves();
		// what is asked, and the two words on a text's places, pale where they were at 0
		const at = 20 + words(cx, 'The goal', 10, 20, '#000000', 'bold 14px ' + SERIF);
		words(cx, 'the same words, the same distance apart, the same score', at + 14 + maths(cx, 'score = f(x, y, n − m)', at, 20, 15), 20);
		const END = LAST + Math.max(16, S.gap), px = p => lerp(24, W - 24, p / END), y0 = 56;
		stroke(cx, [[px(0), y0], [px(END), y0]], '#aaa3ad');
		for (let p = 0; p <= END; p += 8) {
			stroke(cx, [[px(p), y0 - 3], [px(p), y0 + 3]], '#aaa3ad');
			words(cx, p, px(p), y0 + 15, INK.text, FONT, 'center');
		}
		[[0, 0.25], [m, 1]].forEach(([p, ink]) => {
			const a = px(p), b = px(p + S.gap);
			cx.globalAlpha = ink;
			stroke(cx, [[a, y0 - 9], [a, y0 - 15], [b, y0 - 15], [b, y0 - 9]], '#000000', 1.2);
			disc(cx, [a, y0], 5, INK.x, '#ffffff');
			disc(cx, [b, y0], 5, INK.y, '#ffffff');
		});
		words(cx, `Δ = ${S.gap}`, px(n) + 7, y0 - 10, '#000000', BOLD);
		stroke(cx, [[W / 2, 84], [W / 2, H - 6]], '#ddd8d0');
		SIDES.forEach((side, s) => {
			const left = s * W / 2 + 10, right = (s + 1) * W / 2 - 10;
			maths(cx, side.way.sum, left + 8 + words(cx, side.way.name, left, 96, side.way.ink, 'bold 13px ' + SERIF), 96);
			words(cx, side.say, left, 111);
			const foot = goalDials(cx, side, left, right, m, n);
			goalScore(cx, side, curves, s, left, right, foot + 32, H, m, n);
		});
	}
	// a side's pairs as dials, over their lengths, angle and part, red where they have changed since 0
	function goalDials(cx, side, left, right, m, n) {
		const LABEL = 72, cell = (right - left - LABEL) / PAIRS, r = Math.min(cell / 2 - 1, 30), unit = r / 2.35, yd = 122 + r, row = 14.5;
		const tops = yd + r + 17, rows = [
			['length of x', arms => signed(length(arms[0]))],
			['length of y', arms => signed(length(arms[1]))],
			['angle between', arms => degrees(between(arms))],
			['adds', arms => signed(dot(...arms))],
		];
		rows.forEach(([name], k) => words(cx, name, left, tops + row * k));
		for (let i = 0; i < PAIRS; i++) {
			const mx = left + LABEL + (i + 0.5) * cell, put = v => [mx + v[0] * unit, yd - v[1] * unit];
			const was = armsAt(side.way, i, 0, S.gap), now = armsAt(side.way, i, m, n);
			disc(cx, [mx, yd], r, '#ffffff', '#ddd8d0');
			was.forEach((v, k) => stroke(cx, [[mx, yd], put(v)], pale(TWO[k][2], 0.72), 1.6));
			wedge(cx, [mx, yd], r * 0.36, ...now);
			now.forEach((v, k) => {
				stroke(cx, [[mx, yd], put(v)], TWO[k][2], 2.3);
				disc(cx, put(v), 2.6, TWO[k][2], '#ffffff');
			});
			rows.forEach(([, tell], k) => {
				words(cx, tell(now), mx, tops + row * k, tell(now) === tell(was) ? '#000000' : INK.bad, k === 3 ? BOLD : FONT, 'center');
			});
		}
		return tops + row * 3;
	}
	// a side's score at every m over the four parts it is a sum of, and how far it goes from where it began
	function goalScore(cx, side, { at, parts, sums, lo, hi }, s, left, right, top, H, m, n) {
		const x1 = right - 56, foot = H - 20, px = p => lerp(left, x1, p / LAST), py = v => lerp(foot, top, (v - lo) / (hi - lo));
		const sum = sums[s], start = py(sum[0]), score = side.parts.reduce((a, [, part]) => a + part(m, n), 0);
		const flat = part => part.every(v => same(v, part[0])), keeps = flat(sum), curve = part => at.map((p, k) => [px(p), py(part[k])]);
		words(cx, keeps ? `score ${signed(score)}, the same at every m` : `score ${signed(score)}, at m = 0 it was ${signed(sum[0])}`,
			left, top - 13, keeps ? '#000000' : INK.bad, BOLD);
		stroke(cx, [[left, py(0)], [x1, py(0)]], INK.axis);
		if (!keeps) area(cx, [[left, start], ...curve(sum), [x1, start]], 'rgba(164, 0, 0, 0.10)');
		parts[s].forEach(part => stroke(cx, curve(part), flat(part) ? '#8a8490' : INK.added, 1.1));
		stroke(cx, [[left, start], [x1, start]], '#000000', 1, [3, 3]);
		stroke(cx, curve(sum), side.way.ink, 2);
		stroke(cx, [[px(m), top - 4], [px(m), foot]], INK.line, 1, [2, 3]);
		disc(cx, [px(m), py(score)], 3.8, side.way.ink, '#ffffff');
		// a name at each line's end
		const last = at.length - 1, names = parts[s].map((part, k) => [side.parts[k][0], part[last], flat(part) ? INK.grey : INK.added, FONT]);
		names.push(['score', sum[last], side.way.ink, BOLD]);
		const ys = apart(names.map(([, v]) => py(v)), 12, foot - 2);
		names.forEach(([name, , ink, font], k) => words(cx, name, x1 + 5, ys[k] + 4, ink, font));
		['left', 'center', 'right'].forEach((align, k) => words(cx, k ? k * LAST / 2 : 'm = 0', px(k * LAST / 2), H - 5, INK.text, FONT, align));
	}

	// ==== Family: every method's score at every m and n ====
	const N = 80, LONG = 256; // the places trained on, and a longer text's
	// what training would find is made up here: a table's rows, T5's bias a bucket and learnt RoPE's speeds
	const random = exeRng(5);
	const TABLE = range(N, () => range(2 * PAIRS, () => 0.75 * exeNormal(random)));
	const BIAS = range(32, b => 0.9 - 0.16 * (b % 16) + 0.35 * exeNormal(random));
	const LEARNT = [0.71, 0.23, 0.052, 0.011], SLOPE = 1 / 8;
	// T5's bucket for an offset, 16 a side: its own up to 7, then ever wider ones up to 128
	function bucket(by) {
		const a = Math.abs(by);
		return (by > 0 ? 16 : 0) + (a < 8 ? a : Math.min(15, 8 + Math.floor(Math.log(a / 8) / Math.log(16) * 8)));
	}
	// A method is a score of m and n, or the two vectors it is the product of, null where a place has none;
	// `base` if its speeds are the base's, `room` the view that shows it in 3D
	const adds = row => [X, Y].map(v => p => row(p) && add(v, row(p)));
	const turns = of => [X, Y].map(v => p => rotary(v, p, of()));
	const RULES = {
		sin: { ends: adds(p => sinusoid(p, w)), base: true, room: 'added' },
		alibi: { at: (m, n) => dot(X, Y) - SLOPE * Math.abs(m - n) },
		rope: { ends: turns(() => w), base: true, room: 'turned' },
		table: { ends: adds(p => TABLE[p]) },
		t5: { at: (m, n) => dot(X, Y) + BIAS[bucket(n - m)] },
		mixed: { ends: turns(() => LEARNT) },
		none: { at: () => dot(X, Y) },
	};
	const product = (a, b) => (a && b ? dot(a, b) : null);
	const cards = $$('.pos-card').map(el => {
		const id = el.dataset.card, rule = RULES[id];
		return {
			id, el, canvas: el.querySelector('canvas'), name: el.querySelector('b').textContent, ink: INK[el.dataset.ink],
			at: (m, n) => product(rule.ends[0](m), rule.ends[1](n)), ...rule, map: {},
		};
	});
	const told = v => (v === null ? 'none' : signed(v));
	// where each card goes, its column and row, in the three ways to sort them
	const SORTS = {
		kind: { sin: [0, 0], alibi: [1, 0], rope: [2, 0], table: [0, 1], t5: [1, 1], mixed: [2, 1], none: [0, 2] },
		year: { table: [0, 0], sin: [1, 0], t5: [2, 0], rope: [0, 1], alibi: [1, 1], none: [2, 1], mixed: [0, 2] },
		long: { table: [0, 0], sin: [1, 0], rope: [1, 1], mixed: [1, 2], alibi: [2, 0], t5: [2, 1], none: [2, 2] },
	};
	// how the cards are sorted, how many places their maps have, and the one opened
	const family = { sort: 'kind', span: N, near: null };

	// a card's map, a pixel a pair of places, made once for a base; blue and orange are set by the places trained on
	function mapOf(card) {
		const key = card.base ? S.base : 'one';
		if (card.map.key === key) return card.map;
		const [as, bs] = card.ends ? card.ends.map(end => range(LONG, end)) : [];
		const at = card.ends ? (m, n) => product(as[m], bs[n]) : card.at;
		let lo = Infinity, hi = -Infinity;
		for (let m = 0; m < N; m++) for (let n = 0; n < N; n++) {
			const v = at(m, n);
			lo = Math.min(lo, v);
			hi = Math.max(hi, v);
		}
		const mid = (lo + hi) / 2, most = Math.max(1e-6, (hi - lo) / 2);
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = LONG;
		const cx = canvas.getContext('2d'), img = cx.createImageData(LONG, LONG);
		for (let m = 0, i = 0; m < LONG; m++) for (let n = 0; n < LONG; n++, i += 4) {
			const v = at(m, n), u = v === null ? 0 : within((v - mid) / most, -1, 1), ink = u < 0 ? [213, 94, 0] : [0, 96, 178];
			// hatched where there is no score
			const none = (m + n) % 12 < 3 ? 214 : 240;
			for (let e = 0; e < 3; e++) img.data[i + e] = v === null ? none : lerp(255, ink[e], 0.8 * Math.abs(u));
			img.data[i + 3] = 255;
		}
		cx.putImageData(img, 0, 0);
		return card.map = { key, canvas, lo, hi };
	}
	// the map in a square of a canvas, with the stripe Δ apart and a ring on the words
	const inMap = (v, size) => (v + 0.5) / family.span * size;
	function drawMap(cx, card, x, y, size) {
		const to = v => inMap(v, size), box = N / family.span * size, last = family.span - 1;
		cx.imageSmoothingEnabled = family.span > 1.5 * N;
		cx.drawImage(mapOf(card).canvas, 0, 0, family.span, family.span, x, y, size, size);
		stroke(cx, [[x + to(S.gap), y + to(0)], [x + to(last), y + to(last - S.gap)]], 'rgba(0, 0, 0, 0.45)', 1, [2, 3]);
		if (family.span > N) stroke(cx, [[x + box, y], [x + box, y + box], [x, y + box]], '#000000', 1.2, [4, 3]);
		if (S.at + S.gap < family.span) disc(cx, [x + to(S.at + S.gap), y + to(S.at)], 4, '#ffffff', '#000000');
	}

	// one opened: its map, the score down the stripe beside it, and across at x's place under it, place for place
	const near = $('.pos-near'), large = near.querySelector('canvas'), EDGE = 40;
	const largeSize = (W, H) => Math.min(W - 262, H - 158);
	// a line broken where there is no score
	function brokenLine(cx, pts, ink, width) {
		let run = [];
		for (const q of [...pts, null]) {
			if (q) { run.push(q); continue; }
			if (run.length > 1) stroke(cx, run, ink, width);
			run = [];
		}
	}
	function drawNear() {
		const { cx, W, H } = fitCanvas(large), card = family.near, size = largeSize(W, H), { lo, hi } = mapOf(card), m = place(), n = m + S.gap;
		const to = v => EDGE + inMap(v, size), end = EDGE + size, places = range(Math.floor(family.span), p => p), seen = n < family.span;
		const now = card.at(m, n), was = card.at(0, S.gap), pad = Math.max(0.3, (hi - lo) * 0.08);
		const share = v => within((v - lo + pad) / (hi - lo + 2 * pad), 0, 1);
		drawMap(cx, card, EDGE, EDGE, size);
		cx.strokeStyle = '#808080';
		cx.lineWidth = 1;
		cx.strokeRect(EDGE - 0.5, EDGE - 0.5, size + 1, size + 1);
		for (let p = 0; p < family.span; p += family.span > 1.5 * N ? 64 : 16) {
			words(cx, p, to(p), EDGE - 6, INK.text, FONT, 'center');
			words(cx, p, EDGE - 6, to(p) + 4, INK.text, FONT, 'right');
		}
		words(cx, 'y at n', EDGE + size / 2, 14, INK.y, NAME, 'center');
		cx.save();
		cx.translate(12, EDGE + size / 2);
		cx.rotate(-Math.PI / 2);
		words(cx, 'x at m', 0, 0, INK.x, NAME, 'center');
		cx.restore();
		// down the stripe, by m: a straight line if only the distance counts
		const left = end + 22, right = W - 14, px = v => lerp(left, right, share(v));
		const stripe = places.map(p => (p + S.gap < family.span ? card.at(p, p + S.gap) : null)), scored = stripe.filter(v => v !== null);
		words(cx, `Along the stripe, Δ = ${S.gap}`, left, 14, '#000000', BOLD);
		words(cx, scored.every(v => same(v, scored[0])) ? 'the same at every m' : 'it changes with m', left, 29);
		stroke(cx, [[left, EDGE], [left, end], [right, end]], INK.axis);
		if (was !== null) stroke(cx, [[px(was), EDGE], [px(was), end]], INK.grey, 1, [2, 3]);
		brokenLine(cx, stripe.map((v, p) => (v === null ? null : [px(v), to(p)])), card.ink, 1.7);
		stroke(cx, [[to(Math.min(family.span - 1, n)), to(S.at)], [right, to(S.at)]], INK.line, 1, [2, 3]);
		if (now !== null) disc(cx, [px(now), to(S.at)], 3.8, card.ink, '#ffffff');
		// across, by n
		const top = end + 28, foot = H - 12, py = v => lerp(foot, top, share(v));
		words(cx, `Across, x at ${m}`, EDGE, top - 8, '#000000', BOLD);
		stroke(cx, [[EDGE, top], [EDGE, foot], [end, foot]], INK.axis);
		brokenLine(cx, places.map(p => { const v = card.at(m, p); return v === null ? null : [to(p), py(v)]; }), card.ink, 1.7);
		if (seen) stroke(cx, [[to(S.at + S.gap), to(S.at)], [to(S.at + S.gap), foot]], INK.line, 1, [2, 3]);
		if (seen && now !== null) disc(cx, [to(n), py(now)], 3.8, card.ink, '#ffffff');
		words(cx, `at m = 0, ${told(was)}`, left + 10 + words(cx, `score ${told(now)}`, left, top - 8, card.ink, BOLD), top - 8);
	}

	// every method's score at each m, Δ held, a mark a place and a ring now, on the family's page
	const spreadOf = $('.pos-scores');
	let marks = {};
	function drawScores() {
		const key = [S.gap, S.base].join(), m = place();
		if (marks.key !== key) {
			const at = cards.map(card => range(LAST + 1, p => card.at(p, p + S.gap))), all = at.flat().filter(v => v !== null);
			marks = { key, at, lo: Math.min(-3, ...all) - 0.5, hi: Math.max(12, ...all) + 0.5 };
		}
		const { lo, hi } = marks, { cx, W } = fitCanvas(spreadOf), px = v => lerp(86, W - 84, (v - lo) / (hi - lo));
		const ROW = 17, foot = 22 + ROW * cards.length;
		words(cx, `score, Δ = ${S.gap}`, 86, 11, '#000000', BOLD);
		words(cx, 'now', W - 42, 11, '#000000', BOLD, 'right');
		words(cx, 'at 0', W - 2, 11, '#000000', BOLD, 'right');
		for (let v = Math.ceil(lo / 5) * 5; v <= hi; v += 5) {
			stroke(cx, [[px(v), 18], [px(v), foot]], v ? '#ebe7ee' : '#c4bec8');
			words(cx, signed(v, 0), px(v), foot + 12, INK.text, FONT, 'center');
		}
		cards.forEach((card, k) => {
			const y = 22 + ROW * (k + 0.5), at = marks.at[k], now = told(at[m]), was = told(at[0]);
			words(cx, card.name, 0, y + 4, card.ink, BOLD);
			cx.globalAlpha = 0.45;
			at.forEach(v => { if (v !== null) stroke(cx, [[px(v), y - 5], [px(v), y + 5]], card.ink, 1.2); });
			cx.globalAlpha = 1;
			if (at[m] !== null) disc(cx, [px(at[m]), y], 3.4, '#ffffff', '#000000');
			words(cx, now, W - 42, y + 4, now === was ? '#000000' : INK.bad, BOLD, 'right');
			words(cx, was, W - 2, y + 4, INK.text, FONT, 'right');
		});
	}

	// ==== the page of maths ====
	// one pair of a few words: a place turns the whole map, or slides it by one hand
	const WORDS = [['cat', [0.5, 1]], ['dog', [1.02, 0.36]], ['king', [-0.55, 0.92]], ['queen', [-1, 0.28]], ['mat', [0.42, -0.78]]];
	const wordMaps = $$('.pos-map'), FAINT = '#c4bec8';
	function drawWords(cv) {
		const { cx, H } = fitCanvas(cv), way = WAYS[cv.dataset.map], turns = way === WAYS.turned, o = w[S.pair];
		const unit = (H / 2 - 13) / (turns ? 1.22 : 2.12), O = [H / 2 + 10, H / 2], put = v => [O[0] + v[0] * unit, O[1] - v[1] * unit];
		const was = WORDS.map(([, v]) => v), now = was.map(v => way.at(v, S.at, o));
		// round from an arm by an angle
		const arc = (v, by) => range(73, n => put(turn(v, by * n / 72)));
		stroke(cx, [[-1.15, 0], [1.15, 0]].map(put), '#e3dee5');
		stroke(cx, [[0, -1.15], [0, 1.15]].map(put), '#e3dee5');
		// where the cat's arm may end and still be as long
		stroke(cx, arc(was[0], TAU), FAINT, 1, [2, 3]);
		was.forEach((v, n) => {
			stroke(cx, [O, put(v)], FAINT, 1, [2, 2]);
			disc(cx, put(v), 2.4, FAINT);
			if (!turns) stroke(cx, [put(v), put(now[n])], n ? '#e6cf9f' : INK.added, n ? 1 : 2.2);
		});
		// the way the cat has come, once round at most
		if (turns) stroke(cx, arc(was[0], Math.min(o * S.at, TAU)), INK.added, 2.2);
		wedge(cx, O, unit * (turns ? 0.3 : 0.45), now[0], now[1]);
		now.forEach((v, n) => {
			const p = put(v), ink = n ? INK.grey : way.ink, font = n ? FONT : BOLD, out = Math.hypot(p[0] - O[0], p[1] - O[1]) || 1;
			const by = [p[0] + (p[0] - O[0]) / out * 15, p[1] + (p[1] - O[1]) / out * 11 + 4];
			stroke(cx, [O, p], ink, n ? 1.1 : 2.4);
			disc(cx, p, n ? 3 : 4.4, ink, '#ffffff');
			cx.font = font;
			cx.textAlign = 'center';
			cx.lineWidth = 3;
			cx.strokeStyle = '#fbfafb';
			cx.strokeText(WORDS[n][0], ...by);
			words(cx, WORDS[n][0], ...by, ink, font, 'center');
		});
		// beside it, what is kept and what is not
		const x = H + 30, y = O[1] - 50;
		words(cx, `at place ${place()}`, x, y, '#000000', BOLD);
		words(cx, turns ? `turned by ${exeFmt(Math.round(o * S.at * 180 / Math.PI))}°` : 'slid by one hand', x, y + 15, INK.added);
		[['length of cat', at => signed(length(at[0]))], ['cat to dog', at => degrees(between(at))]].forEach(([name, tell], k) => {
			const v = tell(now), old = tell(was), top = y + 42 + 36 * k;
			words(cx, name, x, top);
			const wide = words(cx, v, x, top + 15, v === old ? '#000000' : INK.bad, 'bold 13px ' + SERIF);
			words(cx, v === old ? 'as it was' : `was ${old}`, x + 8 + wide, top + 15);
		});
	}
	// the numbers in its text and in the readings, written when a place, Δ or the base changes
	let written = '';
	function writeNumbers() {
		const m = place(), n = m + S.gap, key = [m, S.gap, S.base].join();
		if (key === written) return;
		written = key;
		const leak = p => signed(dot(X, sinusoid(p + S.gap, w)) + dot(sinusoid(p, w), Y));
		const score = (way, p) => signed(sumAt(way, p, p + S.gap));
		const slow = S.base ** -0.5; // ω_1 with d = 4
		const texts = {
			where: `m = ${m}, n = ${n}`, gap: S.gap, self: score(WAYS.pe, m), leak: leak(m), leakWas: leak(0),
			turned: score(WAYS.turned, m), turnedWas: score(WAYS.turned, 0), slow: +slow.toPrecision(3),
			apart: signed(length(sinusoid(44, w).map((v, i) => v - sinusoid(0, w)[i]))),
		};
		$$('[data-n]').forEach(el => { el.textContent = texts[el.dataset.n]; });
		$$('[data-token]').forEach(row => {
			const encoded = sinusoid(+row.dataset.token, [1, slow]);
			[...row.children].slice(2).forEach((td, c) => { td.textContent = signed(encoded[c], 3); });
		});
		$$('[data-sum]').forEach(dd => {
			const way = WAYS[dd.dataset.sum];
			dd.innerHTML = `${score(way, m)} <span>was ${score(way, 0)} at m = 0</span>`;
		});
	}
	// opens a section of a page, folds the rest and scrolls no more than shows it; none goes to the top
	function openSection(page, id) {
		const pane = $(`[data-page="${page}"]`);
		pane.querySelectorAll('details').forEach(sec => { sec.open = sec.dataset.sec === id; });
		const sec = pane.querySelector('details[open]');
		if (!sec) {
			pane.scrollTop = 0;
			return;
		}
		const box = pane.getBoundingClientRect(), at = sec.getBoundingClientRect();
		pane.scrollTop += Math.min(at.top - box.top - 6, Math.max(0, at.bottom - box.bottom + 6));
	}
	$$('details').forEach(sec => sec.addEventListener('toggle', () => {
		const row = $(`[data-row="${sec.dataset.sec}"]`);
		if (row) row.classList.toggle('on', sec.open);
		wake();
	}));

	// ==== everything on screen ====
	const runBtn = $('.exe-run'), atField = $('.exe-at'), ends = exeEnds(root);
	function draw() {
		if (S.view === 'goal') drawGoal();
		else if (S.view !== 'family') {
			drawRoom();
			drawPairs();
		} else {
			drawScores();
			if (family.near) drawNear();
			else cards.forEach(card => {
				const { cx, W } = fitCanvas(card.canvas);
				drawMap(cx, card, 0, 0, W);
			});
		}
		wordMaps.forEach(cv => { if (cv.offsetWidth) drawWords(cv); });
		writeNumbers();
		const playing = !!movers.run, at = `place ${place()} of ${LAST}`;
		atField.textContent = at;
		atField.style.setProperty('--at', Math.round(S.at / LAST * atField.clientWidth) + 'px');
		exeRunning(runBtn, playing);
		ends(S.at <= 0, S.at >= LAST);
		const round = exeFmt(+(TAU / w[S.pair]).toPrecision(3));
		say(`${exeState(playing, S.at >= LAST)} · ${at} · pair ${S.pair}, a turn in ${round} · d = ${2 * PAIRS}, base ${exeFmt(S.base)}`);
	}

	// ---- the transport: Run goes along the places, seven a second at ×1; a step glides to a whole one ----
	let speed = 1, to = S.at;
	function goTo(p) {
		delete movers.run;
		to = within(p, 0, LAST);
		const from = S.at;
		ease('at', 320, u => { S.at = lerp(from, to, u); });
	}
	function run() {
		if (movers.run) return goTo(place());
		if (S.at >= LAST) S.at = 0;
		delete movers.at;
		let then = performance.now();
		movers.run = now => {
			S.at = to = Math.min(LAST, S.at + Math.max(0, now - then) / 1000 * 7 * speed);
			then = now;
			return S.at < LAST;
		};
		wake();
	}
	const ACTS = {
		run,
		start: () => goTo(0),
		back: n => goTo(Math.round(to) - n),
		next: n => goTo(Math.round(to) + n),
		end: () => goTo(LAST),
	};
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	$$('[data-act]').forEach(b => b.addEventListener('click', () => ACTS[b.dataset.act](1)));
	exeSeekBar(atField, share => {
		delete movers.run;
		delete movers.at;
		S.at = to = Math.round(share * LAST);
		wake();
	});
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; });
	// the keys wherever the focus is in the window but on a control, whose keys are its own; presses
	// keep them with the window but for a slider's
	root.addEventListener('keydown', e => {
		if (e.target.closest('button, select, input, summary') || !KEYS[e.key]) return;
		e.preventDefault();
		ACTS[KEYS[e.key]](e.shiftKey ? 10 : 1);
	});
	root.addEventListener('pointerdown', e => {
		if (!e.target.closest('input, select')) setTimeout(() => root.focus({ preventScroll: true }));
	});

	// ---- the toolbar's settings and the views ----
	// a set of buttons, one of them pressed; `pick` is told the one chosen
	function choice(key, pick) {
		const buttons = $$(`button[data-${key}]`), press = v => buttons.forEach(b => exePress(b, b.dataset[key] === String(v)));
		buttons.forEach(b => b.addEventListener('click', () => pick(b.dataset[key])));
		return press;
	}
	const gapIn = $('[data-in="gap"]');
	function setGap(v) {
		S.gap = v;
		gapIn.value = v;
		$('[data-out="gap"]').textContent = v;
		wake();
	}
	gapIn.addEventListener('input', () => setGap(+gapIn.value));
	$('[data-in="base"]').addEventListener('change', e => {
		S.base = +e.target.value;
		w = speeds(S.base);
		wake();
	});
	// the What's This? cards tell of what is on screen
	function pickNotes() {
		const now = [family.near ? 'near' : 'cards', S.view === 'goal' ? 'goal' : 'room'];
		$$('[data-for]').forEach(p => { p.hidden = !now.includes(p.dataset.for); });
	}
	const pressView = choice('view', show);
	function show(view) {
		S.view = root.dataset.view = view;
		pressView(view);
		if (view === 'family') openCard(null);
		else openSection('score', view);
		$$('[data-way]').forEach(cell => cell.classList.toggle('on', cell.dataset.way === view));
		pickNotes();
		if (WAYS[view]) {
			const from = { ...S.blend };
			ease('blend', 1100, u => { for (const key in S.blend) S.blend[key] = lerp(from[key], +(key === view), u); });
		}
		wake();
	}

	// ---- the bar: a pair, x held still, and a drag to turn it ----
	const pressPair = choice('pair', i => {
		S.pair = +i;
		pressPair(i);
		wake();
	});
	const heldBtn = $('[data-held]');
	heldBtn.addEventListener('click', () => {
		const from = S.still;
		S.held = !S.held;
		exePress(heldBtn, S.held);
		ease('still', 1600, u => { S.still = lerp(from, +S.held, u); });
	});
	main.addEventListener('pointerdown', e => main.setPointerCapture(e.pointerId));
	main.addEventListener('pointermove', e => {
		if (!e.buttons || !WAYS[S.view]) return;
		S.yaw = within(S.yaw + e.movementX * 0.007, 0, 1.35);
		S.pitch = within(S.pitch + e.movementY * 0.006, 0, 0.9);
		wake();
	});

	// ---- the cards: sorted, turned over and opened ----
	const table = $('.pos-table'), allBtn = $('[data-all]'), farBtn = $('[data-far]');
	// the maps drawn back to a longer text, or in to the places trained on
	function reach(span) {
		const from = family.span;
		exePress(farBtn, span > N);
		if (from !== span) ease('span', 900, u => { family.span = lerp(from, span, u); });
	}
	const usual = () => (family.sort === 'long' ? LONG : N);
	const pressSort = choice('sort', sort => {
		family.sort = table.dataset.sort = sort;
		pressSort(sort);
		cards.forEach(({ id, el }) => {
			const [c, r] = SORTS[sort][id];
			el.style.setProperty('--c', c);
			el.style.setProperty('--r', r);
		});
		reach(usual());
		wake();
	});
	function turnOver(el, over) {
		el.classList.toggle('over', over);
		el.querySelector('.pos-front').inert = over;
		el.querySelector('.pos-back').inert = !over;
	}
	// one card's map, large, its rule beside it; null goes back to them all
	function openCard(card) {
		family.near = card;
		near.hidden = !card;
		table.inert = !!card;
		root.classList.toggle('pos-close', !!card);
		if (card) {
			const name = $('.pos-about b');
			name.textContent = card.name;
			name.style.color = card.ink;
			$('.pos-about .pos-tex').innerHTML = card.el.querySelector('.pos-tex').innerHTML;
			$('[data-room]').hidden = !card.room;
			openSection('family', card.id);
		} else {
			reach(usual());
		}
		pickNotes();
		wake();
	}
	// a press by a key (its detail 0) hands the focus on to what it shows, which a pointer's leaves with
	// the window for its keys; Escape goes back
	const passOn = (e, el) => { if (!e.detail) el.focus(); };
	const homeBtn = $('[data-home]');
	cards.forEach(card => {
		const { el } = card, front = el.querySelector('.pos-front'), closer = el.querySelector('[data-near]');
		function flip(over) {
			turnOver(el, over);
			exePress(allBtn, cards.every(c => c.el.classList.contains('over')));
			if (over) openSection('family', card.id);
		}
		closer.addEventListener('click', e => {
			e.stopPropagation();
			openCard(card);
			passOn(e, homeBtn);
		});
		el.addEventListener('click', e => {
			const over = !el.classList.contains('over');
			flip(over);
			passOn(e, over ? closer : front);
		});
		el.addEventListener('keydown', e => {
			if (e.key !== 'Escape' || !el.classList.contains('over')) return;
			flip(false);
			front.focus();
		});
	});
	near.addEventListener('keydown', e => { if (e.key === 'Escape') homeBtn.click(); });
	allBtn.addEventListener('click', () => {
		const over = !allBtn.classList.contains('on');
		cards.forEach(({ el }, n) => setTimeout(turnOver, 60 * n, el, over));
		exePress(allBtn, over);
	});
	homeBtn.addEventListener('click', e => {
		const { el } = family.near;
		openCard(null);
		passOn(e, el.querySelector(el.classList.contains('over') ? '[data-near]' : '.pos-front'));
	});
	$('[data-room]').addEventListener('click', () => show(family.near.room));
	farBtn.addEventListener('click', () => reach(farBtn.classList.contains('on') ? N : LONG));
	// a press or a drag on the open map puts the words there, y never before x
	function putWords(e) {
		const size = largeSize(large.clientWidth, large.clientHeight), at = v => Math.floor((v - EDGE) / size * family.span);
		const n = at(e.offsetX), m = at(e.offsetY);
		if (e.type === 'pointerdown' && (Math.min(m, n) < 0 || Math.max(m, n) >= family.span)) return;
		const row = within(m, 0, LAST);
		setGap(Math.max(0, Math.min(n, Math.ceil(family.span) - 1) - row));
		goTo(row);
	}
	large.addEventListener('pointerdown', e => {
		large.setPointerCapture(e.pointerId);
		putWords(e);
	});
	large.addEventListener('pointermove', e => { if (e.buttons) putWords(e); });

	exePress(heldBtn, false);
	exePress(allBtn, false);
	pressPair(S.pair);
	setGap(S.gap);
	$('button[data-sort="kind"]').click();
	show('family');
	exeResized(root, wake, $('.exe-body'));
})();
