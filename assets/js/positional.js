// positional.exe, for 307: how a Transformer is told where a token stands. Two
// tokens, x at position m and y at position n = m + Δ, eight entries each, taken in
// pairs, a pair a frequency; the score is x·y, each token its own query and key.
// Seven methods have a card each with that score at every m and n, which sort
// by kind or by year and turn over. Blue is a method whose score sees only the
// distance n − m, red one whose score does not. The text can be longer than the
// positions a learnt method was trained on. The cards of Sinusoidal and RoPE open
// into one pair of each token in 3D: its two arms and the axis make a triangle,
// and the triangle pushed along the positions is a bar, which keeps its shape only
// if the score keeps its value. Down the right, a page of the maths, three
// methods of it in folds, written in the program's HTML with its numbers as they are.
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
	// to n places with a true minus sign, and none on a zero
	const signed = (v, n = 2) => { const s = Math.abs(v).toFixed(n); return (v < 0 && +s ? '−' : '') + s; };
	const degrees = t => `${signed(t * 180 / Math.PI, 0)}°`;
	const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

	// ---- the encodings, and two tokens in made-up numbers ----
	const PAIRS = 4;
	const X = [1.1, 0.6, -0.9, 1.1, 0.7, 1.1, -0.9, 0.3], Y = [0.3, 0.6, 1.1, 0.7, -0.4, 0.7, 0.5, 0.9];
	const pairOf = (v, i) => [v[2 * i], v[2 * i + 1]];
	const frequencies = base => range(PAIRS, i => base ** (-i / PAIRS)); // ω_i = base^(−2i/d), d = 2 × PAIRS
	const sinusoid = (p, w) => w.flatMap(o => [Math.sin(o * p), Math.cos(o * p)]);
	const turn = ([a, b], t) => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
	const rotary = (v, p, w) => w.flatMap((o, i) => turn(pairOf(v, i), o * p));
	const add = (a, b) => a.map((v, j) => v + b[j]);
	const dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0);
	const length = v => Math.hypot(...v), heading = v => Math.atan2(v[1], v[0]);
	// the angle between two arms, whichever comes first
	const between = ([a, b]) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)));

	const INK = {
		// a score that sees only the distance, one that does not or has changed, and one that has no position at all
		kept: '#23518f', broken: '#b03a2e', none: '#4d4852', x: '#4a6f8f', y: '#7a6a94', low: '#a9a5ad',
		text: '#4d4852', grey: '#6d6771', line: '#8d8791', axis: '#d8d2c8',
	};
	// the three ways a pair's arm can stand at position p, its pair turning at o
	const WAYS = {
		pe: {
			name: 'PE alone', sum: 'PE(m),  PE(n)', say: 'the triangle is unchanged', ink: '#000000',
			at: (v, p, o) => [Math.sin(o * p), Math.cos(o * p)],
		},
		added: {
			name: 'Sinusoidal', sum: 'x + PE(m),  y + PE(n)', say: 'added to the tokens, the triangle changes', ink: INK.broken,
			at: (v, p, o) => [v[0] + Math.sin(o * p), v[1] + Math.cos(o * p)],
		},
		turned: {
			name: 'RoPE', sum: 'R_m x,  R_n y', say: 'the tokens rotated, the triangle is unchanged', ink: INK.kept,
			at: (v, p, o) => turn(v, o * p),
		},
	};
	// pair i of x at m and of y at n, and what it adds to the score
	const armsAt = (way, i, m, n) => [way.at(pairOf(X, i), m, w[i]), way.at(pairOf(Y, i), n, w[i])];
	const partAt = (way, i, m, n) => dot(...armsAt(way, i, m, n));
	const sumAt = (way, m, n) => w.reduce((s, _, i) => s + partAt(way, i, m, n), 0);

	// ---- what the controls set ----
	const S = {
		room: false, way: 'added', // whether the room is up or the cards, and the room's way
		len: 64, at: 44, gap: 5, base: 10000, pair: 1,
		yaw: 0.34, pitch: 0.36, held: false,
		made: 1, // how much of the way to x's position the bar has come, less than all while a card opens
		still: 0, // how far the picture has gone, 0 to 1, to turning with x
		blend: { pe: 1, added: 0, turned: 0 }, // how much of each way the bar has, on its way from one to another
	};
	let w = frequencies(S.base); // the pairs' frequencies
	const position = () => Math.round(S.at), last = () => S.len - 1 - S.gap; // x's position, and its last, with y at the text's end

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
	const FONT = '11px ' + SERIF, BOLD = 'bold 12px ' + SERIF;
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
	const WHITE = [255, 255, 255], FLOOR = [243, 243, 243], PAPER = [251, 250, 251];
	const pale = (hex, u, to = WHITE) => mix(rgb(hex), to, u);

	// ---- a solid view: from a position and a pair's two entries to a point of the screen and how near it is ----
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
	const farWall = () => S.len * 1.14, WALL = 2.15; // the end wall's position, and how far the walls are from the axis
	const TWO = [[X, 0, INK.x, 'cat'], [Y, 1, INK.y, 'dog']]; // the two tokens, which arm each is, its ink and its name
	const letter = k => (S.blend.pe > 0.5 ? 'mn' : 'xy')[k]; // PE alone has the positions and no tokens
	// the pair's arms with x at p, in the blend of ways now
	const armsNow = (i, p) => Object.keys(WAYS).filter(key => S.blend[key]).reduce((sum, key) =>
		armsAt(WAYS[key], i, p, p + S.gap).map((arm, k) => arm.map((e, c) => sum[k][c] + S.blend[key] * e)), [[0, 0], [0, 0]]);

	// the bar's cuts from 0 to the end, one of them as far as it is made, its index `head`; untwisted, each is
	// turned back by as much as x has turned since 0
	function cuts() {
		const fine = Math.max(2, Math.ceil(w[S.pair] * 5)), here = S.at * S.made, done = here * fine, at = range(last() * fine + 1, n => n / fine);
		if (done % 1) at.splice(Math.ceil(done), 0, here);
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
	// the view that fits the whole room in the pane, clear of the words over it
	function frameRoom(W, H) {
		const FAR = farWall(), first = { mx: 0, my: 0, unit: 44, long: 470, last: FAR }, trial = camera(first), L = WALL;
		const corners = [0, FAR].flatMap(p => [-L, L].flatMap(a => [-L, L].map(b => trial(p, a, b))));
		const [xs, ys] = [0, 1].map(n => corners.map(q => q[n]));
		const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
		const fit = Math.min((W - 36) / (x1 - x0), (H - 80) / (y1 - y0), 1.15);
		return {
			unit: first.unit * fit,
			on: camera({
				...first, unit: first.unit * fit, long: first.long * fit,
				mx: W / 2 - (x0 + x1) / 2 * fit, my: 40 + (H - 80) / 2 - (y0 + y1) / 2 * fit,
			}),
		};
	}
	function drawRoom() {
		const { cx, W, H } = fitCanvas(main), { on, unit } = frameRoom(W, H), L = WALL, FAR = farWall();
		const flat = (...pts) => pts.map(p => on(...p));
		// the floor, the wall behind and the end wall, a line every quarter of the text
		area(cx, flat([0, -L, -L], [FAR, -L, -L], [FAR, L, -L], [0, L, -L]), '#f3f3f3', INK.axis);
		area(cx, flat([0, -L, -L], [FAR, -L, -L], [FAR, -L, L], [0, -L, L]), '#f8f8f8', INK.axis);
		area(cx, flat([FAR, -L, -L], [FAR, L, -L], [FAR, L, L], [FAR, -L, L]), '#efefef', INK.axis);
		const stands = [S.at * S.made, S.at * S.made + S.gap]; // the two tokens' positions, whose numbers the ticks give way to
		for (let p = 0; p <= S.len; p += S.len / 4) {
			stroke(cx, flat([p, L, -L], [p, -L, -L], [p, -L, L]), '#e4dfd5');
			const [x, y] = on(p, L, -L);
			if (stands.every(q => Math.abs(q - p) > S.len / 13)) words(cx, p, x - 2, y + 14, INK.text, FONT, 'center');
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
		// a cut every sixteenth of the text on the end wall, and the one now
		const gather = ([a, b]) => flat([FAR, 0, 0], [FAR, ...a], [FAR, ...b]);
		made.forEach(q => { if (q.p % (S.len / 16) === 0) area(cx, gather(q.arms), null, 'rgba(120, 112, 126, 0.38)'); });
		area(cx, gather(end.arms), 'rgba(255, 255, 255, 0.6)', INK.grey);
		TWO.forEach(([, k, ink]) => {
			const tip = on(FAR, ...end.arms[k]);
			stroke(cx, [on(FAR, 0, 0), tip], ink, 1.8);
			disc(cx, tip, 3, ink, '#ffffff');
		});

		// the bar as far as it is made, its three faces and x's and y's edges, and the way still to go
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

		// its near end: a token in its own colour, and the sinusoid's part of an arm in red
		let first = null; // where x's name is; y's takes the first side of its dot that is clear of it
		const O = on(end.p, 0, 0), tips = end.arms.map(a => on(end.p, ...a));
		area(cx, [O, ...tips], 'rgba(255, 255, 255, 0.82)', '#000000', 1.2);
		TWO.forEach(([v, k, ink, name]) => {
			const stem = on(end.p, ...turn(pairOf(v, S.pair).map(e => e * S.blend.added), end.back)), tip = tips[k];
			const out = Math.hypot(tip[0] - O[0], tip[1] - O[1]) || 1;
			stroke(cx, [O, stem], ink, 2.6);
			stroke(cx, [stem, tip], S.blend.turned > 0.5 ? ink : INK.broken, 2.6);
			disc(cx, tip, 4.2, ink, '#ffffff');
			const outward = [0, 1].map(c => tip[c] + (tip[c] - O[c]) / out * 13 + 4 * c), right = [tip[0] + 14, tip[1] + 4], below = [tip[0] - 7, tip[1] + 22];
			const spot = [outward, right, below].find(s => !first || Math.abs(s[0] - first[0]) > 38 || Math.abs(s[1] - first[1]) > 15) || below;
			first = spot;
			words(cx, letter(k), ...spot, ink, 'italic bold 14px ' + SERIF, 'center');
			if (S.blend.pe < 0.5) words(cx, name, spot[0] + 7, spot[1], ink, BOLD);
			// and its position, on the floor's edge
			const foot = on(stands[k], L, -L);
			disc(cx, foot, 3.4, ink, '#ffffff');
			if (!k || S.gap > S.len / 16) words(cx, Math.round(stands[k]), foot[0] + (k ? 3 : -4), foot[1] + 15, ink, BOLD, 'center');
		});

		// what it is, its part of the score, and what is on each wall
		const way = WAYS[S.way], [a, b] = end.arms;
		maths(cx, way.sum, 18 + words(cx, way.name, 10, 18, way.ink, BOLD), 18);
		words(cx, S.held ? `${way.say}, untwisted` : way.say, 10, 33);
		const lead = words(cx, `pair ${S.pair} adds `, 10, 49, '#000000', BOLD);
		const wide = words(cx, `${signed(length(a))} × ${signed(length(b))} × cos ${degrees(between([a, b]))}`, 10 + lead, 49);
		words(cx, `= ${signed(dot(a, b))}`, 14 + lead + wide, 49, way.ink, BOLD);
		const along = (from, to, text, dy, share) => {
			const [u, v] = flat(from, to);
			cx.save();
			cx.translate(u[0], u[1]);
			cx.rotate(Math.atan2(v[1] - u[1], v[0] - u[0]));
			words(cx, text, Math.hypot(v[0] - u[0], v[1] - u[1]) * share, dy, INK.text, 'italic 11.5px ' + SERIF, 'center');
			cx.restore();
		};
		along([0, L, -L], [FAR, L, -L], S.held ? 'its shadow on the floor' : `entry ${2 * S.pair}, on the floor`, 28, 0.5);
		along([0, -L, L], [FAR, -L, L], S.held ? 'its shadow on the wall' : `entry ${2 * S.pair + 1}, on the wall`, 15, 0.3);
		if (S.yaw > 0.25) along([FAR, -L, L], [FAR, L, L], `every ${S.len / 16}${S.len === 32 ? 'nd' : 'th'}`, -5, 0.5);
	}

	// under it, the text round the two tokens: a box per position, the two in theirs, and Δ between
	const text = $('.pos-text canvas');
	function drawText() {
		const { cx, W, H } = fitCanvas(text), m = S.at, n = m + S.gap, top = 21, high = 18;
		const box = Math.min(31, (W - 20) / (S.gap + 9)), px = p => W / 2 + (p - (m + n) / 2) * box, round = Math.ceil(W / box / 2);
		for (let p = Math.max(0, Math.floor(m - round)); p <= Math.min(S.len - 1, n + round); p++) {
			cx.fillStyle = '#ffffff';
			cx.fillRect(px(p) - box / 2, top, box - 1, high);
			cx.strokeStyle = '#d6cfd9';
			cx.lineWidth = 1;
			cx.strokeRect(px(p) - box / 2 + 0.5, top + 0.5, box - 2, high - 1);
			if (box > 24 || p % 2 === 0) words(cx, p, px(p), H - 4, INK.grey, '10px ' + SERIF, 'center');
		}
		TWO.forEach(([, k, ink, name]) => {
			const wide = S.gap ? Math.max(box, 27) : 27, x = S.gap ? px(k ? n : m) : px(m) + (k - 0.5) * wide; // side by side at one position
			cx.fillStyle = ink;
			cx.fillRect(x - wide / 2, top, wide - 1, high);
			words(cx, S.blend.pe > 0.5 ? letter(k) : name, x, top + 13, '#ffffff', BOLD, 'center');
		});
		if (S.gap > 1) stroke(cx, [[px(m), top - 3], [px(m), top - 8], [px(n), top - 8], [px(n), top - 3]], '#000000');
		cx.fillStyle = '#fbfafb';
		cx.fillRect(W / 2 - 20, top - 16, 40, 14);
		words(cx, `Δ = ${S.gap}`, W / 2, top - 5, '#000000', BOLD, 'center');
		words(cx, 'the text', 8, 13, '#000000', BOLD);
		words(cx, `${S.len} positions`, W - 8, 13, INK.text, FONT, 'right');
	}

	// and under it a pair a column: its two entries of x and of y, the hands they make on a clock, how far round the
	// clock has gone since 0, and what the pair adds to the score
	const clocks = $$('[data-pair] canvas');
	function drawPairs() {
		const way = WAYS[S.way], longest = 1.12 * S.blend.pe + 2.3 * S.blend.added + 1.5 * S.blend.turned, R = 35, SCALE = 0.92;
		clocks.forEach((cv, i) => {
			const { cx, W, H } = fitCanvas(cv), arms = armsNow(i, S.at), adds = signed(dot(...arms));
			// drawn a little smaller than its column, for room around it
			cx.translate(W * (1 - SCALE) / 2, H * (1 - SCALE) / 2);
			cx.scale(SCALE, SCALE);
			words(cx, `pair ${i}`, 7, 14, '#000000', i === S.pair ? BOLD : FONT);
			words(cx, `entries ${2 * i}, ${2 * i + 1}`, W - 7, 14, INK.text, FONT, 'right');
			TWO.forEach(([, k, ink]) => {
				const y = 21 + 19 * k, wide = (W - 28) / 2;
				words(cx, letter(k), 7, y + 12, ink, 'italic bold 12px ' + SERIF);
				arms[k].forEach((v, c) => {
					cx.fillStyle = pale(ink, 0.82);
					cx.fillRect(22 + c * wide, y, wide - 1, 17);
					words(cx, signed(v), 22 + (c + 0.5) * wide, y + 12.5, '#000000', FONT, 'center');
				});
			});

			const O = [W / 2, 66 + R], unit = R / longest, put = v => [O[0] + v[0] * unit, O[1] - v[1] * unit];
			const rim = (a, r = R + 2.5) => [O[0] + r * Math.cos(a), O[1] - r * Math.sin(a)];
			disc(cx, O, R, '#ffffff', INK.axis);
			range(12, t => stroke(cx, [rim(t * TAU / 12, R - (t % 3 ? 2.5 : 5)), rim(t * TAU / 12, R)], '#bdb6c0'));
			// a whole turn is a pale rim, and what is over is in ink: RoPE's from x's own angle, the sinusoid's from the top, clockwise
			const turned = w[i] * S.at, over = turned % TAU, turns = S.way === 'turned';
			if (turned >= TAU) stroke(cx, range(73, n => rim(n * TAU / 72)), pale(way.ink, 0.72), 3);
			stroke(cx, range(73, n => rim(turns ? heading(pairOf(X, i)) + over * n / 72 : TAU / 4 - over * n / 72)), way.ink, 3);
			wedge(cx, O, 15, ...arms);
			TWO.forEach(([v, k, ink]) => {
				const stem = put(pairOf(v, i).map(e => e * S.blend.added)), tip = put(arms[k]);
				stroke(cx, [O, stem], ink, 2);
				stroke(cx, [stem, tip], S.blend.turned > 0.5 ? ink : INK.broken, 2);
				disc(cx, tip, 3, ink, '#ffffff');
			});
			words(cx, turned < TAU ? `${+(turned * 180 / Math.PI).toPrecision(3)}°` : `${(turned / TAU).toFixed(1)} turns`, 7, H - 6);
			words(cx, (adds.startsWith('−') ? '' : '+') + adds, W - 7, H - 6, way.ink, BOLD, 'right');
		});
	}

	// ==== Methods: every method's score at every m and n ====
	const N = 64, LONG = 256; // the positions trained on, and the longest text's
	// what training would find is made up here: a table's rows, T5's bias a bucket and learnt RoPE's frequencies
	const random = exeRng(5);
	const TABLE = range(N, () => range(2 * PAIRS, () => 0.75 * exeNormal(random)));
	const BIAS = range(32, b => 0.9 - 0.16 * (b % 16) + 0.35 * exeNormal(random));
	const LEARNT = [0.71, 0.23, 0.052, 0.011], SLOPE = 1 / 8;
	// T5's bucket for an offset, 16 a side: its own up to 7, then ever wider ones up to 128
	function bucket(by) {
		const a = Math.abs(by);
		return (by > 0 ? 16 : 0) + (a < 8 ? a : Math.min(15, 8 + Math.floor(Math.log(a / 8) / Math.log(16) * 8)));
	}
	// A method is a score of m and n, or the two vectors it is the product of, null where a position has none;
	// `base` if its frequencies are the base's
	const adds = row => [X, Y].map(v => p => row(p) && add(v, row(p)));
	const turns = of => [X, Y].map(v => p => rotary(v, p, of()));
	const RULES = {
		sin: { ends: adds(p => sinusoid(p, w)), base: true },
		alibi: { at: (m, n) => dot(X, Y) - SLOPE * Math.abs(m - n) },
		rope: { ends: turns(() => w), base: true },
		table: { ends: adds(p => TABLE[p]) },
		t5: { at: (m, n) => dot(X, Y) + BIAS[bucket(n - m)] },
		mixed: { ends: turns(() => LEARNT) },
		none: { at: () => dot(X, Y) },
	};
	const product = (a, b) => (a && b ? dot(a, b) : null);
	const cards = $$('.pos-card').map(el => {
		const { card: id, room } = el.dataset, rule = RULES[id];
		return {
			id, room, el, front: el.querySelector('.pos-front'), canvas: el.querySelector('canvas'), name: el.querySelector('b').textContent, ink: INK[el.dataset.ink],
			at: (m, n) => product(rule.ends[0](m), rule.ends[1](n)), ...rule, map: {},
		};
	});
	const told = v => (v === null ? 'none' : signed(v));
	// where each card goes, its column and row, in the two ways to sort them
	const SORTS = {
		kind: { sin: [0, 0], alibi: [1, 0], rope: [2, 0], table: [0, 1], t5: [1, 1], mixed: [2, 1], none: [0, 2] },
		year: { table: [0, 0], sin: [1, 0], t5: [2, 0], rope: [0, 1], alibi: [1, 1], none: [2, 1], mixed: [0, 2] },
	};
	const maps = { span: S.len }; // how many positions the maps have, on its way from one length to another

	// a card's map, a pixel a pair of positions, made once for a base, from grey up to the card's ink; how strong is set by the positions trained on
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
		const LOW = rgb(INK.low), HIGH = rgb(card.ink), mid = (lo + hi) / 2, most = Math.max(1e-6, (hi - lo) / 2);
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = LONG;
		const cx = canvas.getContext('2d'), img = cx.createImageData(LONG, LONG);
		for (let m = 0, i = 0; m < LONG; m++) for (let n = 0; n < LONG; n++, i += 4) {
			const v = at(m, n), u = v === null ? 0 : within((v - mid) / most, -1, 1), ink = u < 0 ? LOW : HIGH;
			// hatched where there is no score
			const none = (m + n) % 12 < 3 ? 214 : 240;
			for (let e = 0; e < 3; e++) img.data[i + e] = v === null ? none : lerp(255, ink[e], 0.8 * Math.abs(u));
			img.data[i + 3] = 255;
		}
		cx.putImageData(img, 0, 0);
		return card.map = { key, canvas, lo, hi };
	}
	// the map in a square of a canvas
	const inMap = (v, size) => (v + 0.5) / maps.span * size;
	function paintMap(cx, card, x, y, size) {
		cx.imageSmoothingEnabled = maps.span > 1.5 * N;
		cx.drawImage(mapOf(card).canvas, 0, 0, maps.span, maps.span, x, y, size, size);
	}
	// and the stripe Δ apart on it, from x at 0 to x at its last position
	const stripeOf = (x, y, size) => [[0, S.gap], [maps.span - 1 - S.gap, maps.span - 1]].map(([m, n]) => [x + inMap(n, size), y + inMap(m, size)]);
	// a card's, with a ring on the tokens
	function drawMap(card) {
		const { cx, W: size } = fitCanvas(card.canvas), box = N / maps.span * size;
		paintMap(cx, card, 0, 0, size);
		stroke(cx, stripeOf(0, 0, size), 'rgba(0, 0, 0, 0.45)', 1, [2, 3]);
		if (maps.span > N) stroke(cx, [[box, 0], [box, box], [0, box]], '#000000', 1.2, [4, 3]);
		if (S.at + S.gap < maps.span) disc(cx, [inMap(S.at + S.gap, size), inMap(S.at, size)], 4, '#ffffff', '#000000');
	}

	// every method's score at each m, Δ held, in the page's second table: a mark per position and a ring now, a
	// strip a row over one axis, and the score in numbers now and at 0
	const spread = $('.pos-spread'), strips = [...spread.rows].slice(1), TICK = '11px KaTeX_Main, "Times New Roman", serif';
	let marks = {}, drawn = '';
	function drawScores() {
		const key = [S.gap, S.base, S.len].join(), m = position();
		// drawn again only for new numbers, a new size or the page's face coming in
		const seen = [key, m, spread.offsetWidth, devicePixelRatio, document.fonts.check(TICK)].join();
		if (seen === drawn) return;
		drawn = seen;
		if (marks.key !== key) {
			const at = cards.map(card => range(last() + 1, p => card.at(p, p + S.gap))), all = at.flat().filter(v => v !== null);
			const lo = Math.min(-3, ...all) - 0.5, hi = Math.max(12, ...all) + 0.5, first = Math.ceil(lo / 5);
			marks = { key, at, lo, hi, ticks: range(Math.floor(hi / 5) - first + 1, n => 5 * (first + n)) };
		}
		const { at, lo, hi, ticks } = marks;
		strips.forEach((row, k) => {
			const { cx, W, H } = fitCanvas(row.querySelector('canvas')), [now, was] = [...row.cells].slice(-2), px = v => lerp(4, W - 4, (v - lo) / (hi - lo));
			// the last row is the axis
			if (k === cards.length) {
				stroke(cx, [[0, 0.5], [W, 0.5]], '#111111', 0.8);
				ticks.forEach(v => {
					stroke(cx, [[px(v), 0], [px(v), 4]], '#111111', 0.8);
					words(cx, signed(v, 0), px(v), 14, '#111111', TICK, 'center');
				});
				return;
			}
			ticks.forEach(v => stroke(cx, [[px(v), 0], [px(v), H]], v ? '#ebe7ee' : '#c4bec8'));
			const { ink } = cards[k], [here, start] = [at[k][m], at[k][0]];
			cx.globalAlpha = 0.45;
			at[k].forEach(v => { if (v !== null) stroke(cx, [[px(v), 4], [px(v), H - 4]], ink, 1.2); });
			cx.globalAlpha = 1;
			if (here !== null) disc(cx, [px(here), H / 2], 3.2, '#ffffff', '#000000');
			now.textContent = told(here);
			was.textContent = told(start);
			now.classList.toggle('pos-broken', told(here) !== told(start));
		});
	}

	// ==== the page of maths ====
	// one pair of a few tokens, the picture's two and three more: a position turns the whole map, or shifts it by PE
	const WORDS = [['cat', X], ['dog', Y], ['king', [-0.9, -0.55]], ['queen', [-0.3, -1]], ['mat', [0.42, -0.78]]];
	const wordMaps = $$('.pos-map'), FAINT = '#c4bec8';
	function drawWords(cv) {
		const { cx, H } = fitCanvas(cv), way = WAYS[cv.dataset.map], turns = way === WAYS.turned, o = w[S.pair];
		const unit = (H / 2 - 13) / (turns ? 1.5 : 2.4), O = [H / 2 + 30, H / 2], put = v => [O[0] + v[0] * unit, O[1] - v[1] * unit];
		const was = WORDS.map(([, v]) => (v.length > 2 ? pairOf(v, S.pair) : v)), now = was.map(v => way.at(v, S.at, o));
		// round from an arm by an angle
		const arc = (v, by) => range(73, n => put(turn(v, by * n / 72)));
		stroke(cx, [[-1.15, 0], [1.15, 0]].map(put), '#e3dee5');
		stroke(cx, [[0, -1.15], [0, 1.15]].map(put), '#e3dee5');
		// where the cat's arm may end and still be as long
		stroke(cx, arc(was[0], TAU), FAINT, 1, [2, 3]);
		was.forEach((v, n) => {
			stroke(cx, [O, put(v)], FAINT, 1, [2, 2]);
			disc(cx, put(v), 2.4, FAINT);
			if (!turns) stroke(cx, [put(v), put(now[n])], n ? '#e3b7b1' : INK.broken, n ? 1 : 2.2);
		});
		// the way the cat has come, once round at most
		if (turns) stroke(cx, arc(was[0], Math.min(o * S.at, TAU)), INK.kept, 2.2);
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
		const x = H + 50, y = O[1] - 50;
		words(cx, `at position ${position()}`, x, y, '#000000', BOLD);
		words(cx, turns ? `rotated by ${exeFmt(Math.round(o * S.at * 180 / Math.PI))}°` : `shifted by PE(${position()})`, x, y + 15, way.ink);
		[['norm of cat', at => signed(length(at[0]))], ['cat to dog', at => degrees(between(at))]].forEach(([name, tell], k) => {
			const v = tell(now), old = tell(was), top = y + 42 + 36 * k;
			words(cx, name, x, top);
			const wide = words(cx, v, x, top + 15, v === old ? '#000000' : INK.broken, 'bold 13px ' + SERIF);
			words(cx, v === old ? 'as it was' : `was ${old}`, x + 8 + wide, top + 15);
		});
	}
	// the numbers in its text and in the readings, written when a position, Δ or the base changes, red where one is
	// not as it was at 0
	let written = '';
	function writeNumbers() {
		const m = position(), n = m + S.gap, key = [m, S.gap, S.base].join();
		if (key === written) return;
		written = key;
		const leak = p => signed(dot(X, sinusoid(p + S.gap, w)) + dot(sinusoid(p, w), Y));
		const score = (way, p) => signed(sumAt(way, p, p + S.gap));
		const texts = {
			m, where: `${m}, ${n}`, gap: S.gap, self: score(WAYS.pe, m), leak: leak(m), leakWas: leak(0),
			turned: score(WAYS.turned, m),
		};
		$$('[data-n]').forEach(el => {
			el.textContent = texts[el.dataset.n];
			if (el.dataset.was) el.classList.toggle('pos-broken', el.textContent !== texts[el.dataset.was]);
		});
		$$('[data-sum]').forEach(dd => {
			const way = WAYS[dd.dataset.sum];
			dd.innerHTML = `${score(way, m)} <span>was ${score(way, 0)} at m = 0</span>`;
		});
	}
	// ==== a card opening into its view in 3D: its map grows, the stripe on it, which is every m at this Δ, swings
	// round to be the axis of positions, and the bar is made along it ====
	const over = $('.pos-over');
	let opening = null; // the card that opens or closes, and how far it has, 0 a card and 1 a view
	// from 0 to 1 between two moments of it
	const part = (u, a, b) => { const v = within((u - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
	function drawOpening() {
		const { card, u } = opening, { cx, W, H } = fitCanvas(over), corner = over.getBoundingClientRect();
		const at = cv => { const box = cv.getBoundingClientRect(); return [box.left - corner.left, box.top - corner.top]; };
		const grown = part(u, 0, 0.35), swung = part(u, 0.38, 0.68), most = Math.min(W, H) - 90;
		const [x0, y0] = at(card.canvas), x = lerp(x0, (W - most) / 2, grown), y = lerp(y0, (H - most) / 2, grown);
		const size = lerp(card.canvas.clientWidth, most, grown);
		cx.globalAlpha = 1 - part(u, 0.38, 0.62);
		paintMap(cx, card, x, y, size);

		const { on } = frameRoom(main.clientWidth, main.clientHeight), [left, top] = at(main);
		const axis = [on(0, 0, 0), on(last(), 0, 0)].map(p => [p[0] + left, p[1] + top]);
		const mid = (a, b, v) => a.map((c, k) => lerp(c, b[k], v));
		const line = stripeOf(x, y, size).map((p, k) => mid(p, axis[k], swung));
		cx.globalAlpha = 1 - part(u, 0.8, 0.95);
		stroke(cx, line, '#000000', lerp(1, 1.6, swung), [2, 3]);
		disc(cx, mid(...line, S.made * S.at / last()), 4.2, '#ffffff', '#000000');

		const shown = { cards: 1 - part(u, 0, 0.3), room: part(u, 0.45, 0.72), graphs: part(u, 0.8, 1) };
		for (const name in shown) root.style.setProperty(`--${name}`, shown[name]);
	}

	// ==== everything on screen ====
	const homeBtn = $('[data-home]'), cardNow = () => cards.find(c => c.room === (S.way === 'turned' ? 'turned' : 'added'));
	const runBtn = $('.exe-run'), atField = $('.exe-at'), ends = exeEnds(root);
	function draw() {
		if (S.room || opening) {
			drawText();
			drawRoom();
			drawPairs();
		}
		if (!S.room || opening) cards.forEach(drawMap);
		drawScores();
		if (opening) drawOpening();
		wordMaps.forEach(cv => { if (cv.offsetWidth) drawWords(cv); });
		writeNumbers();
		const playing = !!movers.run, at = `position ${position()} of ${last()}`;
		atField.textContent = at;
		atField.style.setProperty('--at', Math.round(S.at / last() * atField.clientWidth) + 'px');
		exeRunning(runBtn, playing);
		ends(S.at <= 0, S.at >= last());
		const round = exeFmt(+(TAU / w[S.pair]).toPrecision(3));
		say(`${exeState(playing, S.at >= last())} · ${at} · pair ${S.pair}, a turn in ${round} · length ${S.len}, d = ${2 * PAIRS}, base ${exeFmt(S.base)}`);
	}

	// ---- the transport: Run goes along the positions, seven a second at ×1; a step glides to a whole one ----
	let speed = 1, to = S.at;
	function goTo(p) {
		delete movers.run;
		to = within(p, 0, last());
		const from = S.at;
		ease('at', 320, u => { S.at = lerp(from, to, u); });
	}
	function run() {
		if (movers.run) return goTo(position());
		if (S.at >= last()) S.at = 0;
		delete movers.at;
		let then = performance.now();
		movers.run = now => {
			S.at = to = Math.min(last(), S.at + Math.max(0, now - then) / 1000 * 7 * speed);
			then = now;
			return S.at < last();
		};
		wake();
	}
	const ACTS = {
		run,
		start: () => goTo(0),
		back: n => goTo(Math.round(to) - n),
		next: n => goTo(Math.round(to) + n),
		end: () => goTo(last()),
	};
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	$$('[data-act]').forEach(b => b.addEventListener('click', () => ACTS[b.dataset.act](1)));
	exeSeekBar(atField, share => {
		delete movers.run;
		delete movers.at;
		S.at = to = Math.round(share * last());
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
		buttons.forEach(b => b.addEventListener('click', e => pick(b.dataset[key], e)));
		return press;
	}
	const gapIn = $('[data-in="gap"]');
	function setGap(v) {
		S.gap = v;
		gapIn.value = v;
		$('[data-out="gap"]').textContent = v;
		// back to where both tokens are in the text
		if (Math.max(S.at, to) > last()) {
			delete movers.at;
			S.at = to = Math.min(to, last());
		}
		wake();
	}
	$('[data-in="length"]').addEventListener('change', e => {
		const from = maps.span;
		S.len = +e.target.value;
		setGap(S.gap);
		ease('span', 900, u => { maps.span = lerp(from, S.len, u); });
	});
	gapIn.addEventListener('input', () => setGap(+gapIn.value));
	$('[data-in="base"]').addEventListener('change', e => {
		S.base = +e.target.value;
		w = frequencies(S.base);
		wake();
	});
	// the folds at the page's foot, which the View menu lists by their names; it opens one and brings it up, or closes
	// it, and so a name in the page's first table opens two of them
	const paper = $('.pos-page');
	$$('[data-fold]').forEach(fold => {
		const name = fold.querySelector('[data-view]'), link = $(`[data-opens="${fold.dataset.fold}"]`);
		const bringUp = () => {
			fold.open = true;
			paper.scrollBy({ top: fold.getBoundingClientRect().top - paper.getBoundingClientRect().top - 8, behavior: REDUCED ? 'auto' : 'smooth' });
		};
		fold.addEventListener('toggle', () => {
			name.classList.toggle('on', fold.open);
			wake();
		});
		// the menu's press has no pointer behind it, and a pointer's own opens the fold where it is
		name.addEventListener('click', e => {
			if (e.detail || fold.open) return;
			e.preventDefault();
			bringUp();
		});
		link?.addEventListener('click', bringUp);
	});

	// ---- from the cards to the room by one of them opening, and back by its closing ----
	const bareBtn = $('[data-bare]');
	function setWay(way) {
		S.way = way;
		exePress(bareBtn, way === 'pe');
		bareBtn.hidden = way === 'turned';
	}
	async function openCard(into, byKey) {
		if (opening || into === S.room) return;
		const card = cardNow();
		S.room = into;
		opening = { card };
		root.classList.toggle('in-room', into);
		root.classList.add('opening');
		card.el.classList.add('opens');
		await new Promise(done => {
			const step = u => {
				opening.u = into ? u : 1 - u;
				// back to the first position as the stripe swings, and out again along the axis
				S.made = lerp(1, part(opening.u, 0.66, 1), part(opening.u, 0.4, 0.62));
				if (u === 1) done();
			};
			step(0);
			draw();
			ease('open', 1400, step);
		});
		opening = null;
		root.classList.remove('opening');
		card.el.classList.remove('opens');
		wake();
		// a key's press hands the focus on to what it shows; a pointer's leaves it with the window for its keys
		if (byKey) (into ? homeBtn : card.front).focus();
	}
	homeBtn.addEventListener('click', e => openCard(false, !e.detail));
	root.addEventListener('keydown', e => { if (e.key === 'Escape') openCard(false, true); });

	// ---- the bar: a pair, the tokens taken out, the bar untwisted, and a drag to turn it ----
	const pressPair = choice('pair', i => {
		S.pair = +i;
		pressPair(i);
		wake();
	});
	bareBtn.addEventListener('click', () => {
		const from = { ...S.blend };
		setWay(S.way === 'pe' ? 'added' : 'pe');
		ease('blend', 1100, u => { for (const key in S.blend) S.blend[key] = lerp(from[key], +(key === S.way), u); });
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
		if (!e.buttons) return;
		S.yaw = within(S.yaw + e.movementX * 0.007, 0, 1.35);
		S.pitch = within(S.pitch + e.movementY * 0.006, 0, 0.9);
		wake();
	});

	// ---- the cards: sorted, and turned over by a press, but for the two that open into a view of their own ----
	const table = $('.pos-table');
	const pressSort = choice('sort', sort => {
		table.dataset.sort = sort;
		pressSort(sort);
		cards.forEach(({ id, el }) => {
			const [c, r] = SORTS[sort][id];
			el.style.setProperty('--c', c);
			el.style.setProperty('--r', r);
		});
	});
	cards.forEach(({ el, room }) => el.addEventListener('click', e => {
		if (!room) {
			el.classList.toggle('over');
			return;
		}
		if (opening) return;
		setWay(room);
		for (const key in S.blend) S.blend[key] = +(key === room);
		openCard(true, !e.detail);
	}));

	exePress(heldBtn, false);
	pressPair(S.pair);
	setGap(S.gap);
	$('button[data-sort="kind"]').click();
	setWay(S.way);
	exeResized(root, wake, $('.exe-body'));
	document.fonts.ready.then(wake); // the axis in the page's face
})();
