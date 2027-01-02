// position.exe, for 305, the layer: how a Transformer is told where a token stands. Six words
// in made-up numbers, eight entries each, taken in pairs, a pair a frequency, slide
// along a text; x is one of them, at m, and y another, at n = m + Δ, and the score
// is x·y, each its own query and key, with a bias where the method has one. Seven
// methods, blue if their score sees only the distance Δ and red if it does not, in
// three views: Shapes, the score of x and y at every m and n as a ground in 3D;
// Scores, the six words' own by three of the methods, and x and y's over the whole
// text; and Embedding, the words in the plane of each pair. Down the right, a page
// of the maths, three parts of it in folds, written in the program's HTML with its
// numbers as they are.
//
// From the top: the methods, the settings, the frames and the pen, then what each
// view draws, the page, the controls, and the shapes, last as they wait for
// three.js. The desktop runs a window's scripts each time it opens one, so this
// runs once per window and claims it with data-ready.
(async function () {
	const root = document.querySelector('.pos:not([data-ready])');
	if (!root) return;
	root.dataset.ready = '1';
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const say = exeStatus(root);
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const loading = exeThree('environments/RoomEnvironment.js');

	// ---- numbers ----
	const TAU = 2 * Math.PI;
	const within = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, u) => a + (b - a) * u, ease = u => u * u * (3 - 2 * u);
	const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
	// to n places with a true minus sign, and none on a zero; a hair up, so that a half rounds alike whichever way its sum was made
	const signed = (v, n = 2) => { const s = (Math.abs(v) * (1 + 1e-10)).toFixed(n); return (v < 0 && +s ? '−' : '') + s; };
	const dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0);
	const plus = ([a, b], [c, d]) => [a + c, b + d];
	const turn = ([a, b], t) => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
	const norm = v => Math.hypot(...v), heading = v => Math.atan2(v[1], v[0]);
	const between = (a, b) => { const by = Math.abs(heading(a) - heading(b)); return Math.min(by, TAU - by); };

	// ---- the sentence in made-up numbers, “dog” the nearest to “cat”, and the methods ----
	const SENTENCE = [
		['cat', [1.1, 0.6, -0.9, 1.1, 0.7, 1.1, -0.9, 0.3]],
		['sat', [-1.1, 0.2, 1, 0.6, -0.6, -1.2, 0.9, 0]],
		['by', [-1.1, -0.6, 0.8, -0.6, 0.4, -0.6, 0.8, -1]],
		['the', [0.8, -0.9, -0.9, -0.1, -0.2, 0.4, -0.4, -0.7]],
		['old', [-0.1, 0.7, -0.6, -0.8, -1, -0.3, 1, -0.5]],
		['dog', [0.7, 1.3, -0.5, 0.9, 1.5, 0.7, -0.5, 0.5]],
	];
	const T = SENTENCE.length, PAIRS = 4, LONG = 32; // the words, the pairs of entries, and the longest text's positions
	const S = { x: 0, y: 5, at: 0, apart: 5, len: LONG, base: 10000 }; // which words x and y are, x's position, the Δ the toolbar holds them at in Shapes, null where the sentence does, and its other settings
	const nameOf = t => SENTENCE[t][0], pairOf = (v, i) => [v[2 * i], v[2 * i + 1]];
	// Δ, and x's positions: those with both words in the text, or with all six
	const gap = () => S.apart ?? S.y - S.x, first = () => (S.apart === null ? S.x : Math.max(0, -S.apart)), last = () => S.len - (S.apart === null ? T - S.x : 1 + Math.max(0, S.apart));
	const position = () => Math.round(S.at);
	let w; // the pairs' frequencies, ω_i = base^(−2i/d), d = 2 × PAIRS
	const setBase = base => { S.base = base; w = range(PAIRS, i => base ** (-i / PAIRS)); };
	setBase(S.base);

	// what training would find is made up here: a table's rows, T5's bias a bucket and learnt RoPE's frequencies
	const random = exeRng(5);
	const TABLE = range(64, () => range(2 * PAIRS, () => 0.75 * exeNormal(random)));
	const BIAS = range(32, b => 0.9 - 0.16 * (b % 16) + 0.35 * exeNormal(random));
	const LEARNT = [0.71, 0.23, 0.052, 0.011], SLOPE = 1 / 8;
	// the table's row at p, on the line between two of them, and T5's bucket for a distance, 16 a side: its own up to 7, then ever wider ones up to 128
	const rowAt = (p, i) => { const k = Math.floor(p), [a, b] = [TABLE[k], TABLE[k + 1]].map(row => pairOf(row, i)); return a.map((v, c) => lerp(v, b[c], p - k)); };
	const bucket = by => { const a = Math.abs(by); return (by > 0 ? 16 : 0) + (a < 8 ? a : Math.min(15, 8 + Math.floor(Math.log(a / 8) / Math.log(16) * 8))); };
	const wave = (p, i) => [Math.sin(w[i] * p), Math.cos(w[i] * p)];
	// A method is what it makes of pair i of a word, v, at position p, and what it adds to a score at distance d. Its name and
	// ink are its row's on the page, but for PE alone, which is the sinusoid with no words
	const METHODS = {
		pe: { ink: 'kept', arm: (v, p, i) => wave(p, i) },
		sin: { arm: (v, p, i) => plus(v, wave(p, i)) },
		alibi: { bias: d => -SLOPE * Math.abs(d) },
		rope: { arm: (v, p, i) => turn(v, w[i] * p) },
		table: { arm: (v, p, i) => plus(v, rowAt(p, i)) },
		t5: { bias: d => BIAS[bucket(Math.round(d))] },
		mixed: { arm: (v, p, i) => turn(v, LEARNT[i] * p) },
		none: {},
	};
	const spread = $('.pos-spread'), strips = [...spread.querySelectorAll('[data-method]')];
	strips.forEach(row => { METHODS[row.dataset.method].ink = row.dataset.ink; });
	for (const method of Object.values(METHODS)) {
		method.arm ||= v => v;
		method.bias ||= () => 0;
	}
	const vectorAt = (id, t, p) => range(PAIRS, i => METHODS[id].arm(pairOf(SENTENCE[t][1], i), p, i)).flat();

	// what f makes, made again only once a word, the text, the base or something `more` of its own has changed
	function kept(f, more = () => '') {
		let key, made;
		return () => {
			const now = [S.x, S.y, S.len, S.base, more()].join();
			if (now !== key) [key, made] = [now, f()];
			return made;
		};
	}
	// each method's score of x at any m and y at any n, for whole surfaces of them: both words' vectors made once, every
	// quarter of a position, and between two of those taken on the line
	const FINE = 4;
	const scores = kept(() => Object.fromEntries(Object.entries(METHODS).map(([id, { bias }]) => {
		const [xs, ys] = [S.x, S.y].map(t => range(LONG * FINE, q => vectorAt(id, t, q / FINE)));
		return [id, (m, n) => {
			const a = Math.floor(m * FINE), f = m * FINE - a, b = Math.floor(n * FINE), g = n * FINE - b, [x0, x1, y0, y1] = [xs[a], xs[a + 1], ys[b], ys[b + 1]];
			let s = bias(n - m);
			for (let j = 0; j < 2 * PAIRS; j++) s += lerp(x0[j], x1[j], f) * lerp(y0[j], y1[j], g);
			return s;
		}];
	})));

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
	// Run goes from a position to the next in a share of the time and rests there for what is left, so that the numbers can be read
	let speed = 1;
	const hop = moving => {
		const at = Math.floor(S.at);
		return movers.run && speed <= 2 ? Math.min(last(), at + ease(Math.min(1, (S.at - at) / moving))) : S.at;
	};

	const behind = { at: 0, gap: 0 }; // how far the ball still is from x's position and from Δ, once Δ is changed
	const apart = () => gap() + behind.gap;
	// where the ball has x and y, both kept in the text
	function pairNow() {
		const by = apart(), L = S.len - 1, m = within(hop(0.72) + behind.at, Math.max(0, -by), L - Math.max(0, by));
		return [m, within(m + by, 0, L)];
	}

	// ---- the pen ----
	const INK = {
		// a method whose score sees only the distance, one whose score does not, and one with no position at all, as .pos-kept has them
		kept: '#23518f', broken: '#b83227', none: '#4d4852', x: '#2f7fb8', y: '#8a5bb0',
		dark: '#1c1e21', soft: '#6b6570', low: '#77717c', grey: '#a59dab', line: '#bdb6c0', grid: '#e3dfe6',
		along: '#f1eff5', // the ground of what runs along the text, a shade off the planes'
	};
	const SERIF = 'Georgia, "Times New Roman", serif', MAIN = 'KaTeX_Main, "Times New Roman", serif', LETTER = 'KaTeX_Math, "Times New Roman", serif';
	const FACE = {
		title: `bold 12px ${SERIF}`, note: `11px ${SERIF}`, bold: `bold 11px ${SERIF}`, text: `10px ${SERIF}`, small: `9px ${SERIF}`, smallbold: `bold 9px ${SERIF}`,
		// the page's maths: figures and brackets, letters, and what hangs under or stands over them
		up: `11px ${MAIN}`, upbold: `bold 12px ${MAIN}`, tick: `9.5px ${MAIN}`, tickbold: `bold 9.5px ${MAIN}`, supbold: `bold 8px ${MAIN}`,
		var: `italic 11.5px ${LETTER}`, varbold: `italic bold 12.5px ${LETTER}`, tickvar: `italic 10px ${LETTER}`, sub: `italic 8.5px ${LETTER}`, subbold: `italic bold 9px ${LETTER}`,
	};
	const DROP = { sub: 2.5, subbold: 2.5, supbold: -4 };
	// words on one line in several faces, each [text, face, ink], from x, up to it or about it
	function words(cx, parts, x, y, to = 'left') {
		const wide = parts.map(([text, face]) => { cx.font = FACE[face]; return cx.measureText(text).width; }), all = wide.reduce((a, b) => a + b, 0);
		let at = x - (to === 'right' ? all : to === 'centre' ? all / 2 : 0);
		parts.forEach(([text, face, ink = INK.dark], k) => {
			cx.font = FACE[face];
			cx.fillStyle = ink;
			cx.fillText(text, at, y + (DROP[face] || 0));
			at += wide[k];
		});
		return all;
	}
	const inked = (parts, ink) => parts.map(([text, face]) => [text, face, ink]);
	function line(cx, points, ink, wide = 1, dash = []) {
		cx.beginPath();
		points.forEach(([x, y], k) => (k ? cx.lineTo(x, y) : cx.moveTo(x, y)));
		cx.strokeStyle = ink;
		cx.lineWidth = wide;
		cx.setLineDash(dash);
		cx.stroke();
		cx.setLineDash([]);
	}
	function disc(cx, [x, y], r, ink, edge) {
		cx.beginPath();
		cx.arc(x, y, r, 0, TAU);
		cx.fillStyle = ink;
		cx.fill();
		if (edge) { cx.strokeStyle = edge; cx.lineWidth = 1; cx.stroke(); }
	}
	function circle(cx, [x, y], r, ink) {
		cx.beginPath();
		cx.arc(x, y, r, 0, TAU);
		cx.strokeStyle = ink;
		cx.lineWidth = 0.9;
		cx.setLineDash([2, 3]);
		cx.stroke();
		cx.setLineDash([]);
	}
	// from the angle a round to b, the short way, y up
	function wedge(cx, [x, y], r, a, b, ink) {
		const by = Math.atan2(Math.sin(b - a), Math.cos(b - a));
		cx.beginPath();
		cx.moveTo(x, y);
		cx.arc(x, y, r, -a, -(a + by), by > 0);
		cx.fillStyle = ink;
		cx.fill();
	}
	function frameBox(cx, x, y, wide, tall) {
		cx.strokeStyle = INK.line;
		cx.lineWidth = 1;
		cx.strokeRect(x - 0.5, y - 0.5, wide + 1, tall + 1);
	}
	// a value from −1 to 1 as a colour, white at 0, a method's ink above it and grey below
	const rgb = hex => [1, 3, 5].map(n => parseInt(hex.slice(n, n + 2), 16));
	function shadeOf(ink) {
		const over = rgb(ink), under = rgb(INK.low);
		return u => (u < 0 ? under : over).map(c => Math.round(lerp(255, c, 0.86 * Math.min(1, Math.abs(u)))));
	}

	// ==== the figures of Scores and Embedding, on one sheet laid out WIDE across, larger in a larger window ====
	const sheet = $('.pos-sheet'), board = sheet.querySelector('canvas'), WIDE = 562, HIGH = 516;
	function fit(cv = board) {
		const W = cv.clientWidth, H = cv.clientHeight, k = Math.min(W / WIDE, Math.max(1, H / HIGH));
		return { k, left: (W / k - WIDE) / 2, H: H / k };
	}
	function drawSheet() {
		const { cx, W } = fitCanvas(board);
		if (!W) return;
		const { k, left, H } = fit(), p = hop(0.4);
		cx.scale(k, k);
		cx.translate(left, 0);
		(view === 'space' ? drawSpace : drawScores)(cx, p, H);
	}
	// the text as a ruler, a cell a position with its number under it, and words along it where `spots` has them, those followed in their own colours
	const RULER = 32, CELLS = 17; // how far down it is, and how tall
	const sentenceAt = (p, followed) => SENTENCE.map(([word], t) => ({ word, at: p + t - S.x, colours: followed[t] }));
	function ruler(cx, spots, Y = RULER) {
		const X = 18, EACH = 522 / S.len;
		const cell = (x, y, fill, edge) => { cx.fillStyle = fill; cx.fillRect(x, y, EACH, CELLS); cx.strokeStyle = edge; cx.lineWidth = 1; cx.strokeRect(x + 0.5, y + 0.5, EACH - 1, CELLS - 1); };
		for (let q = 0; q < S.len; q++) {
			const [ink] = spots.findLast(({ at, colours }) => colours && Math.round(at) === q)?.colours || [];
			cell(X + q * EACH, Y, '#f1eef3', '#d2ccd6');
			words(cx, [[String(q), ink ? 'smallbold' : 'small', ink || INK.soft]], X + (q + 0.5) * EACH, Y + CELLS + 10, 'centre');
		}
		spots.forEach(({ word, at, colours: [ink, fill] = [], up = 0, alpha = 1 }) => {
			const x = X + at * EACH, y = Y - up * CELLS;
			cx.globalAlpha = alpha;
			cell(x, y, fill || '#e2dce5', ink || INK.grey);
			words(cx, [[word, 'small', ink || INK.dark]], x + EACH / 2, y + 11.5, 'centre');
			cx.globalAlpha = 1;
		});
	}
	const FOLLOWED = { x: [INK.x, '#d3e4ef'], y: [INK.y, '#e4d8ee'] };
	// the numbers of an axis of positions, 0 and halfway, and its letter at the end
	function axis(cx, x, y, wide, name) {
		words(cx, [['0', 'tick', INK.soft]], x, y);
		words(cx, [[String(S.len / 2), 'tick', INK.soft]], x + wide / 2, y, 'centre');
		words(cx, [[name, 'var']], x + wide, y, 'right');
	}

	// ==== Scores: a row a method, its scores of the six words, of x and y at every m and n, and of the two as they go along the text ====
	const BAND = 13; // a box's own band over what it draws, for its words
	const HEAD = 98, CELL = 27.5, GRID = 34, MAP = 238, CHART = 384, ACROSS = 156; // where the first row starts, a score's width, and where the three are
	let via = 'sin'; // the shape last pressed, whose method has the first row unless it has one of the others
	const cases = () => [via === 'sin' || via === 'rope' ? 'pe' : via, 'sin', 'rope'];
	// a method's row by its title, in TeX's faces
	const PE = [['PE(', 'upbold'], ['m', 'varbold'], [')', 'upbold']], QK = [['QK', 'varbold'], ['⊤', 'supbold']];
	const ADDED = [['x', 'varbold'], [' + ', 'upbold']], TURNED = [['R', 'varbold'], ['m', 'subbold'], [' x', 'varbold']], BIASED = [...QK, [' + ', 'upbold'], ['b', 'varbold'], ['Δ', 'subbold']];
	const TITLES = {
		pe: [...PE, ['  alone', 'bold']], sin: [...ADDED, ...PE], rope: TURNED, table: [...ADDED, ['P', 'varbold'], ['m', 'subbold'], ['  learnt', 'bold']],
		alibi: [...BIASED, ['  in ALiBi', 'bold']], t5: [...BIASED, ['  in T5', 'bold']], mixed: [...TURNED, ['  learnt', 'bold']], none: [['x', 'varbold'], ['  alone', 'bold']],
	};
	// the rows as tall as the sheet lets them be, in whole pixels a word, and from one to the next
	function rowsOf(H) {
		const room = H - HEAD - 22, tall = T * Math.min(20, Math.floor((room - 108) / (3 * T)));
		return { tall, step: Math.min(tall + 60, Math.floor((room - tall) / 2)) };
	}
	const largest = all => Math.max(...all.map(Math.abs));
	// a method's scores of every word with every other, x at p
	function gridOf(id, p) {
		const all = SENTENCE.map((_, t) => vectorAt(id, t, p + t - S.x)), { bias } = METHODS[id];
		return all.map((a, r) => all.map((b, c) => dot(a, b) + bias(c - r)));
	}
	// for each row, what is the same at every m: the largest score of its grid along the text, its map, a pixel a pair of positions, and
	// its scores Δ apart; and the least and the most of those
	const book = kept(() => {
		const rows = cases().map(id => {
			const score = scores()[id], all = range(S.len ** 2, k => score(Math.floor(k / S.len), k % S.len)), most = largest(all), shade = shadeOf(INK[METHODS[id].ink]);
			const map = Object.assign(document.createElement('canvas'), { width: S.len, height: S.len }), cx = map.getContext('2d'), image = cx.createImageData(S.len, S.len);
			const even = all.every(v => Math.abs(v - all[0]) < 1e-9) ? 1 / 3 : 1; // paler if it is one score all over
			all.forEach((v, k) => image.data.set([...shade(v / most * even), 255], 4 * k));
			cx.putImageData(image, 0, 0);
			return {
				id, map, most: largest(range(last() - first() + 1, k => gridOf(id, first() + k)).flat(2)),
				along: range(FINE * (last() - first()) + 1, q => score(first() + q / FINE, first() + q / FINE + gap())),
			};
		});
		const all = rows.flatMap(row => row.along), low = Math.min(0, ...all), high = Math.max(...all), room = (high - low) * 0.08;
		return { rows, low: low < 0 ? low - room : 0, high: high + room };
	}, () => via);

	function drawScores(cx, p, H) {
		const { rows, low, high } = book(), { tall, step } = rowsOf(H), m = Math.round(p);
		words(cx, [['The scores ', 'title'], ...QK, ['   ', 'note'], ...inked([[`“${nameOf(S.x)}” at `, 'note'], ['m', 'var'], [` = ${m} with “${nameOf(S.y)}” at `, 'note'], ['n', 'var'], [` = ${m + gap()}, press any score to follow it`, 'note']], INK.soft)], 10, 17);
		ruler(cx, sentenceAt(p, { [S.y]: FOLLOWED.y, [S.x]: FOLLOWED.x }));
		rows.forEach((row, k) => {
			const y = HEAD + k * step, under = y + tall + 12, ink = INK[METHODS[row.id].ink];
			words(cx, inked(TITLES[row.id], ink), GRID, y - 19);
			drawGrid(cx, row, ink, y, tall, p);
			SENTENCE.forEach((_, t) => words(cx, [[String(m + t - S.x), t === S.y ? 'tickbold' : 'tick', t === S.y ? INK.y : INK.soft]], GRID + (t + 0.5) * CELL, under, 'centre'));
			drawMap(cx, row, y, tall, p);
			axis(cx, MAP, under, tall, 'n');
			drawChart(cx, row, ink, low, high, y, tall, p);
			axis(cx, CHART, under, ACROSS, 'm');
		});
	}
	// the six words' scores in numbers, x's with y's outlined
	function drawGrid(cx, { id, most }, ink, y, tall, p) {
		const shade = shadeOf(ink), cell = tall / T;
		gridOf(id, p).forEach((row, r) => row.forEach((v, c) => {
			cx.fillStyle = `rgb(${shade(v / most)})`;
			cx.fillRect(GRID + c * CELL, y + r * cell, CELL, cell);
			words(cx, [[signed(v, 1), 'tick', Math.abs(v / most) > 0.6 ? '#ffffff' : INK.dark]], GRID + (c + 0.5) * CELL, y + (r + 0.5) * cell + 3.2, 'centre');
		}));
		SENTENCE.forEach(([word], t) => {
			if (t) {
				line(cx, [[GRID + t * CELL, y], [GRID + t * CELL, y + tall]], '#ffffff');
				line(cx, [[GRID, y + t * cell], [GRID + T * CELL, y + t * cell]], '#ffffff');
			}
			words(cx, [[word, 'text', t === S.x ? INK.x : INK.soft]], GRID - 6, y + (t + 0.5) * cell + 3.4, 'right');
			words(cx, [[word, 'small', t === S.y ? INK.y : INK.soft]], GRID + (t + 0.5) * CELL, y - 5, 'centre');
		});
		frameBox(cx, GRID, y, T * CELL, tall);
		cx.strokeStyle = INK.dark;
		cx.lineWidth = 1.5;
		cx.strokeRect(GRID + S.y * CELL, y + S.x * cell, CELL, cell);
	}
	// x and y's score at every m and n, those Δ apart dashed, and where the two are now
	function drawMap(cx, { map }, y, tall, p) {
		const put = (m, n) => [MAP + (n + 0.5) * tall / S.len, y + (m + 0.5) * tall / S.len], now = put(p, p + gap());
		cx.imageSmoothingEnabled = false;
		cx.drawImage(map, MAP, y, tall, tall);
		frameBox(cx, MAP, y, tall, tall);
		line(cx, [first(), last()].map(m => put(m, m + gap())), INK.dark, 1, [3, 2]);
		line(cx, [[MAP, now[1]], now], INK.dark, 0.8);
		disc(cx, now, 2.6, INK.dark, '#ffffff');
		words(cx, [['0', 'tick', INK.soft]], MAP - 5, y + 8, 'right');
		words(cx, [[String(S.len / 2), 'tick', INK.soft]], MAP - 5, y + tall / 2 + 3, 'right');
		words(cx, [['m', 'var']], MAP - 5, y + tall, 'right');
	}
	// and the scores along that dashed line, the one now said in a band over them
	function drawChart(cx, { id, along }, ink, low, high, y, tall, p) {
		const PAD = 5, up = v => y + tall - PAD - (v - low) / (high - low) * (tall - BAND - 2 * PAD), over = m => CHART + (m + 0.5) * ACROSS / S.len;
		const tick = [1, 2, 5, 10].find(s => (high - low) / s <= 4.5) || 20, now = scores()[id](p, p + gap());
		for (let v = Math.ceil(low / tick) * tick; v <= high; v += tick) {
			line(cx, [[CHART, up(v)], [CHART + ACROSS, up(v)]], INK.grid);
			words(cx, [[signed(v, 0), 'tick', INK.soft]], CHART - 5, up(v) + 3, 'right');
		}
		line(cx, [[over(p), y + BAND + 2], [over(p), y + tall]], INK.grey, 0.8);
		line(cx, along.map((v, q) => [over(first() + q / FINE), up(v)]), ink);
		frameBox(cx, CHART, y, ACROSS, tall);
		disc(cx, [over(p), up(now)], 2.2, ink);
		words(cx, [...inked([['s', 'var'], ['(', 'up'], ['m', 'var'], [', ', 'up'], ['n', 'var'], [') = ', 'up']], INK.soft), [signed(now), 'smallbold', ink]], CHART + ACROSS - 5, y + 11, 'right');
	}
	// a press on a score follows its two words, which stay where they are in the text
	board.addEventListener('click', e => {
		if (view !== 'scores') return;
		const box = board.getBoundingClientRect(), { k, left, H } = fit(), { tall, step } = rowsOf(H);
		const c = Math.floor(((e.clientX - box.left) / k - left - GRID) / CELL), y = (e.clientY - box.top) / k - HEAD, r = Math.floor((y % step) / (tall / T));
		if (y < 0 || y >= 3 * step || c < 0 || c >= T || r >= T) return;
		const by = r - S.x;
		Object.assign(S, { x: r, y: c, at: S.at + by });
		to += by;
		wake();
	});

	// ==== Embedding: a column a pair, the words in its plane by each method, and the norm and the angle of x along the text ====
	const COLUMN = 34, BOX = 116, NEXT = 130, REACH = 2.45; // the first column, a box's width, a column to the next, and how far from its middle a plane goes
	const BOTH = [['sin', 'Sinusoidal', ' slides every word from its grey dot'], ['rope', 'RoPE', ' turns every word from its grey dot round the origin']];
	const bare = i => SENTENCE.map(([, v]) => pairOf(v, i)), moved = (id, i, p) => bare(i).map((v, t) => METHODS[id].arm(v, p + t - S.x, i));
	// of the words in a plane, the one at the smallest angle from x
	const nearest = at => at.reduce((best, v, t) => (t !== S.x && (best < 0 || between(v, at[S.x]) < between(at[best], at[S.x])) ? t : best), -1);
	// for each pair, what is the same at every m: the two words named beside x, RoPE's nearest and the one that is most often nearest
	// instead by the sinusoid, and x's norm and its angle from its grey dot
	const planes = kept(() => range(PAIRS, i => {
		const own = bare(i)[S.x], turned = moved('rope', i, first()), near = nearest(turned), often = SENTENCE.map(() => 0);
		for (let m = first(); m <= last(); m++) often[nearest(moved('sin', i, m))]++;
		const other = range(T, t => t).filter(t => t !== S.x && t !== near).sort((a, b) => often[b] - often[a] || between(turned[a], turned[S.x]) - between(turned[b], turned[S.x]))[0];
		const along = f => Object.fromEntries(BOTH.map(([id]) => [id, range(FINE * (last() - first()) + 1, q => f(METHODS[id].arm(own, first() + q / FINE, i)))]));
		return { named: [S.x, near, other], norm: along(norm), angle: along(v => between(v, own)) };
	}));
	const CHARTS = [
		{ of: 'norm', say: [['Norm  ', 'bold'], ['∥', 'up'], ['q', 'var'], ['m', 'sub'], ['∥', 'up']], then: x => `  the length of the arrow of ${x}`, most: 2.75, ticks: [[0, ['0', 'tick']], [1, ['1', 'tick']], [2, ['2', 'tick']]] },
		{ of: 'angle', say: [['Angle  ', 'bold'], ['θ', 'var']], then: x => `  how far ${x} has turned from its grey dot`, most: Math.PI, ticks: [[0, ['0', 'tick']], [Math.PI / 2, ['π', 'tickvar'], ['/2', 'tick']], [Math.PI, ['π', 'tickvar']]] },
	];

	function drawSpace(cx, p, H) {
		// two rows of planes as tall as they can be, up to square, and the charts, a little over half as tall, each row under its title
		const TOP = 84, TITLE = 23, tall = Math.min(BOX + BAND, Math.floor((H - TOP - 3 * TITLE - 20) / 2 / 1.56)), charts = TOP + 2 * (tall + TITLE), low = Math.floor((H - charts - TITLE - 20) / 2);
		const m = Math.round(p), x = `“${nameOf(S.x)}”`;
		words(cx, [['The words in every pair', 'title'], ['   ', 'note'], ...inked([['m', 'var'], [` = ${m}, ${m || 'no'} token${m === 1 ? '' : 's'} before ${x}`, 'note']], INK.soft)], 10, 17);
		ruler(cx, sentenceAt(p, { [S.x]: FOLLOWED.x }));
		BOTH.forEach(([id, name, does], k) => {
			const y = TOP + k * (tall + TITLE);
			words(cx, [[name, 'bold', INK[METHODS[id].ink]], [`${does}, the nearest to ${x} in bold`, 'text', INK.soft]], COLUMN, y - 6);
			range(PAIRS, i => drawPlane(cx, id, i, p, COLUMN + i * NEXT, y, tall));
		});
		CHARTS.forEach((chart, k) => {
			const y = charts + k * (low + TITLE);
			words(cx, [...chart.say, [chart.then(x), 'text', INK.soft]], COLUMN, y - 6);
			range(PAIRS, i => drawAlong(cx, chart, i, p, COLUMN + i * NEXT, y, low));
		});
		range(PAIRS, i => axis(cx, COLUMN + i * NEXT, charts + 2 * low + TITLE + 12, BOX, 'm'));
	}
	function arrow(cx, [x, y], [a, b], ink, wide) {
		const far = Math.hypot(a - x, b - y) || 1, [u, v] = [(a - x) / far, (b - y) / far], h = Math.min(6, far / 2);
		line(cx, [[x, y], [a - u * h * 0.8, b - v * h * 0.8]], ink, wide);
		cx.beginPath();
		cx.moveTo(a, b);
		cx.lineTo(a - u * h - v * h * 0.45, b - v * h + u * h * 0.45);
		cx.lineTo(a - u * h + v * h * 0.45, b - v * h - u * h * 0.45);
		cx.fillStyle = ink;
		cx.fill();
	}
	// the words in one pair's plane, with no position in grey and moved in the method's ink, x and two others as arrows
	function drawPlane(cx, id, i, p, x, y, tall) {
		const ink = INK[METHODS[id].ink], was = bare(i), now = moved(id, i, p), near = nearest(now), { named } = planes()[i];
		const three = named.includes(near) ? named : [named[0], named[1], near]; // the nearest always has its name
		const top = y + BAND, k = (tall - BAND) / 2 / REACH, O = [x + BOX / 2, (top + y + tall) / 2], put = ([a, b]) => [O[0] + a * k, O[1] - b * k];
		cx.save();
		cx.beginPath();
		cx.rect(x, y, BOX, tall);
		cx.clip();
		line(cx, [[x, O[1]], [x + BOX, O[1]]], INK.grid);
		line(cx, [[O[0], top], [O[0], y + tall]], INK.grid);
		// all the way x goes
		if (id === 'sin') circle(cx, put(was[S.x]), k, ink);
		else circle(cx, O, norm(was[S.x]) * k, ink);
		// the three as one shape, before and after
		[[was, INK.dark, 0.08], [now, ink, 0.15]].forEach(([at, colour, strong]) => {
			cx.beginPath();
			three.forEach((t, n) => (n ? cx.lineTo(...put(at[t])) : cx.moveTo(...put(at[t]))));
			cx.globalAlpha = strong;
			cx.fillStyle = colour;
			cx.fill();
		});
		cx.globalAlpha = 0.34;
		was.forEach((v, t) => disc(cx, put(v), three.includes(t) ? 1.9 : 1.4, INK.dark));
		wedge(cx, O, 15, heading(was[S.x]), heading(now[S.x]), ink); // θ
		cx.globalAlpha = 1;
		line(cx, [O, put(was[S.x])], INK.grey, 0.8);
		now.forEach((v, t) => { if (three.includes(t)) arrow(cx, O, put(v), ink, t === S.x ? 2 : 1); else disc(cx, put(v), 1.7, ink); });
		// their names past their tips, a line apart where two would meet, and beside the tip where the box leaves no room past it
		const names = three.map(t => {
			const [a, b] = put(now[t]), far = Math.hypot(a - O[0], b - O[1]) || 1, past = b + (b - O[1]) / far * 8 + 3, high = within(past, top + 8, y + tall - 4);
			const aside = Math.min(14, 3 * Math.abs(high - past)) * (a < O[0] ? -1 : 1);
			return { t, x: within(a + (a - O[0]) / far * 11 + aside, x + 11, x + BOX - 11), y: high };
		}).sort((a, b) => a.y - b.y);
		names.forEach((name, n) => names.slice(0, n).forEach(o => { if (Math.abs(o.x - name.x) < 21 && name.y - o.y < 9) name.y = o.y + 9; }));
		names.forEach(o => words(cx, [[nameOf(o.t), o.t === S.x || o.t === near ? 'smallbold' : 'small', ink]], o.x, o.y, 'centre'));
		cx.restore();
		frameBox(cx, x, y, BOX, tall);
		words(cx, [[`pair ${i}`, 'text']], x + 5, y + 12);
	}
	// x's norm or angle in one pair along the text, by both methods, the two now said in a band over the lines
	function drawAlong(cx, { of, most, ticks }, i, p, x, y, tall) {
		const all = planes()[i][of], PAD = 5, up = v => y + tall - PAD - v / most * (tall - BAND - 2 * PAD), over = m => x + (m + 0.5) * BOX / S.len;
		const q = FINE * (p - first()), k = Math.floor(q), now = BOTH.map(([id]) => lerp(all[id][k], all[id][k + 1] ?? all[id][k], q - k));
		cx.fillStyle = INK.along;
		cx.fillRect(x, y, BOX, tall);
		ticks.forEach(([v, ...text]) => {
			line(cx, [[x, up(v)], [x + BOX, up(v)]], INK.grid);
			if (!i) words(cx, inked(text, INK.soft), x - 5, up(v) + 3, 'right');
		});
		line(cx, [[over(p), y + BAND + 2], [over(p), y + tall]], INK.grey, 0.8);
		BOTH.forEach(([id]) => line(cx, all[id].map((v, n) => [over(first() + n / FINE), up(v)]), INK[METHODS[id].ink]));
		BOTH.forEach(([id], n) => disc(cx, [over(p), up(now[n])], 2.2, INK[METHODS[id].ink]));
		frameBox(cx, x, y, BOX, tall);
		words(cx, [[signed(now[0]), 'smallbold', INK.broken], ['   ', 'small'], [signed(now[1]), 'smallbold', INK.kept]], x + BOX - 5, y + 11, 'right');
	}

	// ==== the page of maths ====
	// every method's score at each m, Δ held, in its second table: a mark a position and a ring now, a strip a row over one
	// axis, and the score in numbers now and at the first position
	const marks = kept(() => {
		const at = strips.map(({ dataset }) => range(last() - first() + 1, k => scores()[dataset.method](first() + k, first() + k + gap()))), all = at.flat();
		return { at, lo: Math.min(-3, ...all) - 0.5, hi: Math.max(12, ...all) + 0.5 };
	}, () => S.apart);
	const foot = spread.querySelector('tr:last-child canvas');
	function drawStrips() {
		const { at, lo, hi } = marks(), ticks = range(Math.floor(hi / 5) - Math.ceil(lo / 5) + 1, n => 5 * (Math.ceil(lo / 5) + n)), px = (v, W) => lerp(4, W - 4, (v - lo) / (hi - lo));
		strips.forEach((row, k) => {
			const { cx, W, H } = fitCanvas(row.querySelector('canvas')), here = at[k][position() - first()], [now, was] = [here, at[k][0]].map(v => signed(v)), cells = [...row.cells].slice(-2);
			ticks.forEach(v => line(cx, [[px(v, W), 0], [px(v, W), H]], v ? INK.grid : INK.line));
			cx.globalAlpha = 0.45;
			at[k].forEach(v => line(cx, [[px(v, W), 4], [px(v, W), H - 4]], INK[row.dataset.ink], 1.2));
			cx.globalAlpha = 1;
			disc(cx, [px(here, W), H / 2], 3.2, '#ffffff', '#000000');
			[now, was].forEach((v, n) => { cells[n].textContent = v; });
			cells[0].classList.toggle('pos-broken', now !== was);
		});
		const { cx, W } = fitCanvas(foot);
		line(cx, [[0, 0.5], [W, 0.5]], '#111111', 0.8);
		ticks.forEach(v => {
			line(cx, [[px(v, W), 0], [px(v, W), 4]], '#111111', 0.8);
			words(cx, [[signed(v, 0), 'up', '#111111']], px(v, W), 14, 'centre');
		});
	}

	// one pair of a few tokens in a fold's figure, x and y and three more: a position turns them all, or shifts them by PE
	const PAIR = 1, MORE = [['king', [-0.9, -0.55]], ['queen', [-0.3, -1]], ['mat', [0.42, -0.78]]];
	function drawTokens(cv) {
		const id = cv.dataset.map, turns = id === 'rope', ink = INK[METHODS[id].ink], m = position(), by = w[PAIR] * m, { cx, H } = fitCanvas(cv);
		const tokens = [...[...new Set([S.x, S.y])].map(t => [nameOf(t), pairOf(SENTENCE[t][1], PAIR)]), ...MORE], was = tokens.map(([, v]) => v), now = was.map(v => METHODS[id].arm(v, m, PAIR));
		const unit = (H / 2 - 13) / (turns ? 1.5 : 2.4), O = [H / 2 + 30, H / 2], put = v => [O[0] + v[0] * unit, O[1] - v[1] * unit], y = S.x === S.y ? 0 : 1;
		line(cx, [[-1.15, 0], [1.15, 0]].map(put), INK.grid);
		line(cx, [[0, -1.15], [0, 1.15]].map(put), INK.grid);
		// where x's arm may end and still be as long
		circle(cx, O, norm(was[0]) * unit, INK.line);
		was.forEach((v, n) => {
			line(cx, [O, put(v)], INK.line, 1, [2, 2]);
			disc(cx, put(v), 2.4, INK.line);
			if (!turns) line(cx, [put(v), put(now[n])], n ? '#e3b7b1' : ink, n ? 1 : 2.2);
		});
		// the way x has come, once round at most
		if (turns) line(cx, range(73, n => put(turn(was[0], Math.min(by, TAU) * n / 72))), ink, 2.2);
		wedge(cx, O, unit * (turns ? 0.3 : 0.45), heading(now[0]), heading(now[y]), 'rgba(109, 103, 113, 0.2)');
		now.forEach((v, n) => {
			const p = put(v), out = Math.hypot(p[0] - O[0], p[1] - O[1]) || 1, name = [[tokens[n][0], n ? 'note' : 'title', n ? INK.soft : ink]];
			line(cx, [O, p], n ? INK.soft : ink, n ? 1.1 : 2.4);
			disc(cx, p, n ? 3 : 4.4, n ? INK.soft : ink, '#ffffff');
			words(cx, name, p[0] + (p[0] - O[0]) / out * 15, p[1] + (p[1] - O[1]) / out * 11 + 4, 'centre');
		});
		// beside it, what is kept and what is not
		const X = H + 50, Y = O[1] - 50, [x, other] = [tokens[0], tokens[y]].map(([name]) => name);
		words(cx, [[`at position ${m}`, 'title']], X, Y);
		words(cx, [[turns ? `rotated by ${+by.toPrecision(3)} rad` : `shifted by PE(${m})`, 'note', ink]], X, Y + 15);
		[[`norm of ${x}`, at => signed(norm(at[0]))], [`${x} to ${other}`, at => `${signed(between(at[0], at[y]))} rad`]].forEach(([name, tell], k) => {
			const [v, old] = [tell(now), tell(was)], top = Y + 42 + 36 * k;
			words(cx, [[name, 'note', INK.none]], X, top);
			words(cx, [[v, 'title', v === old ? INK.dark : INK.broken], [v === old ? '  as it was' : `  was ${old}`, 'note', INK.none]], X, top + 15);
		});
	}
	// the numbers in its text, red where one is not as it was at the first position
	const numbered = $$('[data-n]');
	function writeNumbers() {
		const m = position(), leak = p => signed(dot(SENTENCE[S.x][1], vectorAt('pe', 0, p + gap())) + dot(vectorAt('pe', 0, p), SENTENCE[S.y][1])), score = id => signed(scores()[id](m, m + gap()));
		const texts = { m, where: `${m}, ${m + gap()}`, gap: signed(gap(), 0), first: first(), pe: score('pe'), rope: score('rope'), leak: leak(m), leakWas: leak(first()) };
		numbered.forEach(el => {
			el.textContent = texts[el.dataset.n];
			if (el.dataset.was) el.classList.toggle('pos-broken', el.textContent !== texts[el.dataset.was]);
		});
	}
	const tokenMaps = $$('.pos-map');
	let written = '';
	function drawPage() {
		// again only for new numbers, a new size, a fold opened or the page's face coming in
		const key = [position(), S.x, S.y, S.apart, S.len, S.base, spread.offsetWidth, devicePixelRatio, document.fonts.check(FACE.up), ...tokenMaps.map(cv => cv.offsetWidth)].join();
		if (key === written) return;
		written = key;
		drawStrips();
		tokenMaps.filter(cv => cv.offsetWidth).forEach(drawTokens);
		writeNumbers();
	}

	// ==== everything on screen ====
	let view = 'shapes', diving = false; // the view up, and whether it is on its way to another
	let scene = null; // the shapes, once three.js is in
	const runBtn = $('.exe-run'), atField = $('.exe-at'), ends = exeEnds(root);
	const title = $('.pos-head b'), text = $('.pos-text');
	// over the shapes the text again, x and y where the ball has them, one over the other where they meet, and the rest of
	// the sentence while they are as far apart as it has them
	function drawText() {
		const { cx, W } = fitCanvas(text);
		if (!W) return;
		const { k, left } = fit(text), [m, n] = pairNow(), own = 1 - Math.abs(apart() - (S.y - S.x)), up = S.x === S.y ? 0 : Math.max(0, 1 - Math.abs(n - m));
		cx.scale(k, k);
		cx.translate(left, 0);
		const rest = own > 0 ? sentenceAt(m, {}).filter(({ at }, t) => t !== S.x && t !== S.y && at >= 0 && at <= S.len - 1) : [];
		ruler(cx, [...rest.map(o => ({ ...o, alpha: own })), { word: nameOf(S.y), at: n, colours: FOLLOWED.y, up }, { word: nameOf(S.x), at: m, colours: FOLLOWED.x }], RULER + 8);
	}
	function draw() {
		apartOut.textContent = signed(gap(), 0);
		title.textContent = `The score of “${nameOf(S.x)}” with “${nameOf(S.y)}”`;
		if (view === 'shapes') drawText();
		else drawSheet();
		if (view === 'shapes' || diving) scene?.draw();
		drawPage();
		const playing = !!movers.run, at = `position ${position()} of ${last()}`;
		atField.textContent = at;
		atField.style.setProperty('--at', Math.round((S.at - first()) / (last() - first()) * atField.clientWidth) + 'px');
		exeRunning(runBtn, playing);
		ends(S.at <= first(), S.at >= last());
		say(`${exeState(playing, S.at >= last())} · ${at} · length ${S.len}, d = ${2 * PAIRS}, base ${exeFmt(S.base)}`);
	}

	// ---- the transport: Run goes along the positions, eight in five seconds at ×1; a step glides to a whole one ----
	let to = S.at;
	function goTo(p) {
		delete movers.run;
		to = within(p, first(), last());
		const from = S.at, t0 = performance.now();
		movers.at = now => {
			const u = REDUCED ? 1 : within((now - t0) / 320, 0, 1);
			S.at = lerp(from, to, ease(u));
			return u < 1;
		};
		wake();
	}
	function run() {
		if (movers.run) return goTo(position());
		if (S.at >= last()) S.at = first();
		delete movers.at;
		let then = performance.now();
		movers.run = now => {
			S.at = to = Math.min(last(), S.at + Math.max(0, now - then) / 1000 * 1.6 * speed);
			then = now;
			return S.at < last();
		};
		wake();
	}
	// back to the positions there are, where the text or Δ has left fewer
	function stayIn() {
		if (within(S.at, first(), last()) === S.at && within(to, first(), last()) === to) return;
		delete movers.at;
		S.at = to = within(to, first(), last());
	}
	// x and y held `apart` positions apart, or by null where the sentence has them; the ball glides from where it was
	function hold(apart) {
		const was = { at: S.at + behind.at, gap: gap() + behind.gap }, t0 = performance.now();
		S.apart = apart;
		stayIn();
		const far = { at: was.at - S.at, gap: was.gap - gap() };
		movers.apart = now => {
			const left = REDUCED ? 0 : 1 - ease(within((now - t0) / 700, 0, 1));
			Object.assign(behind, { at: far.at * left, gap: far.gap * left });
			return left > 0;
		};
		wake();
	}
	const ACTS = {
		run,
		start: () => goTo(first()),
		back: n => goTo(Math.round(to) - n),
		next: n => goTo(Math.round(to) + n),
		end: () => goTo(last()),
	};
	const KEYS = { ' ': 'run', ArrowLeft: 'back', ArrowRight: 'next', Home: 'start', End: 'end' };
	$$('[data-act]').forEach(b => b.addEventListener('click', () => ACTS[b.dataset.act](1)));
	exeSeekBar(atField, share => {
		delete movers.run;
		delete movers.at;
		S.at = to = Math.round(lerp(first(), last(), share));
		wake();
	});
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; });
	// the keys wherever the focus is in the window but on a control, whose keys are its own; presses
	// keep them with the window but for a slider's and a select's
	root.addEventListener('keydown', e => {
		if (e.key === 'Escape') return see('shapes');
		if (e.target.closest('button, select, input, summary') || !KEYS[e.key]) return;
		e.preventDefault();
		ACTS[KEYS[e.key]](e.shiftKey ? 10 : 1);
	});
	root.addEventListener('pointerdown', e => {
		if (!e.target.closest('input, select')) setTimeout(() => root.focus({ preventScroll: true }));
	});

	// ---- the toolbar's settings ----
	$('[data-in="length"]').addEventListener('change', e => {
		S.len = +e.target.value;
		stayIn();
		wake();
	});
	const apartIn = $('[data-in="apart"]'), apartOut = $('[data-out="apart"]');
	apartIn.addEventListener('input', () => hold(+apartIn.value));
	$('[data-in="base"]').addEventListener('change', e => {
		setBase(+e.target.value);
		wake();
	});

	// ---- the page's folds, which the View menu lists by their names; it opens one and brings it up, or closes it, and so a
	// name in the page's first table opens two of them ----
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

	// ---- from one view to another: a shape is seen from above, as its map, which goes to its place in Scores, and back the same way ----
	const viewBtns = $$('button[data-view]');
	let next = null; // a view asked for while another is on its way, gone to once it is there
	const rest = ms => new Promise(done => setTimeout(done, REDUCED ? 0 : ms));
	function show(name) {
		view = name;
		root.dataset.view = name;
		$('.pos-apart').hidden = name !== 'shapes';
		if (name === 'shapes') {
			apartIn.value = gap();
			hold(gap());
		} else sheet.dataset.wt = name; // its What's This? cards
		wake();
	}
	async function see(name, id = via) {
		if (diving) { next = [name, id]; return; }
		viewBtns.forEach(b => exePress(b, b.dataset.view === name));
		if (name === view) return scene?.straighten();
		if (name !== 'shapes') hold(null);
		// from one figure to the other there is nothing to go through
		if (!scene || ![name, view].includes('shapes')) return show(name);
		diving = true;
		const into = name !== 'shapes', mapped = [name, view].includes('scores'); // only Scores has the map to go to
		via = id;
		if (into && mapped) {
			scene.face(id);
			await rest(950);
		}
		root.classList.add('diving');
		if (into) show(name);
		draw();
		const how = { duration: REDUCED ? 0 : 800, easing: 'ease-in-out', fill: 'both', direction: into ? 'normal' : 'reverse' };
		const moves = [sheet.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1 }], how)], flown = mapped && flyer(id);
		if (flown) moves.push(flown.map.animate(flown.way, how));
		await Promise.all(moves.map(a => a.finished));
		moves.forEach(a => a.cancel());
		if (flown) flown.map.remove();
		root.classList.remove('diving');
		diving = false;
		if (!into) {
			scene.face(null);
			show(name);
		}
		const then = next;
		next = null;
		if (then) see(...then);
	}
	// a method's map, and its way from its shape, seen from above, to its place in Scores
	function flyer(id) {
		const { rows } = book(), k = rows.findIndex(row => row.id === id), { k: scale, left, H } = fit(), { tall, step } = rowsOf(H), map = document.createElement('canvas'), square = rows[k].map;
		map.width = map.height = square.width;
		map.getContext('2d').drawImage(square, 0, 0);
		map.className = 'pos-flown';
		sheet.after(map);
		const pose = ([x, y, wide, high], opacity) => ({ transform: `translate(${x + 2}px, ${y + 2}px) scale(${wide / 100}, ${high / 100})`, opacity }); // past the pane's edge
		const from = scene.boxOf(id), there = [(left + MAP) * scale, (HEAD + k * step) * scale, tall * scale, tall * scale];
		return { map, way: [pose(from, 0), { ...pose(from, 1), offset: 0.3 }, pose(there, 1)] };
	}
	viewBtns.forEach(b => b.addEventListener('click', () => see(b.dataset.view)));

	see('shapes');
	exeResized(root, wake, $('.exe-body'));
	document.fonts.ready.then(() => Promise.all(Object.values(FACE).map(face => document.fonts.load(face)))).then(wake); // the figures in the page's faces

	// ==== Shapes: a ground a method, as high as the score of x and y at every m, down, and n, across, and a ball that keeps the two Δ apart ====
	// Without three.js or WebGL 2 the pane says so, and the rest of the window stands
	const pane = $('.pos-open'), canvas = $('.pos-gl');
	let THREE, RoomEnvironment, renderer;
	try {
		[THREE, { RoomEnvironment }] = await loading;
		if (!root.isConnected) return;
		renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
	} catch (e) {
		$('.pos-lost').hidden = false;
		return;
	}
	scene = shapes();
	wake();

	function shapes() {
		const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
		// 303's stage and its light: a floor the air's colour, with only the shadows on it, which hides what waits under it
		const air = new THREE.Color(getComputedStyle(pane).getPropertyValue('--air').trim()), stage = new THREE.Scene(), camera = new THREE.PerspectiveCamera(7, 1, 2, 160), FLOOR = -0.12;
		renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
		renderer.setClearColor(air);
		renderer.toneMapping = THREE.LinearToneMapping;
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		const room = new THREE.PMREMGenerator(renderer);
		stage.environment = room.fromScene(new RoomEnvironment(renderer), 0.04).texture;
		room.dispose();
		const sun = new THREE.DirectionalLight('#fffaf2', 1.25), rim = new THREE.DirectionalLight('#ffffff', 0.25);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		sun.shadow.bias = -0.0006;
		sun.shadow.normalBias = 0.02;
		Object.assign(sun.shadow.camera, { left: -4.4, right: 4.4, top: 4, bottom: -4, near: 0.1, far: 16 });
		const plane = new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2);
		const cover = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: air, toneMapped: false }));
		const shade = new THREE.Mesh(plane, new THREE.ShadowMaterial({ color: '#2a2620', opacity: 0.2 }));
		cover.position.y = FLOOR - 0.002;
		shade.position.y = FLOOR;
		shade.receiveShadow = true;
		stage.add(sun, sun.target, rim, rim.target, cover, shade);

		// ---- a ground: its top a grid of heights, inked by the score from its least to its most and ruled at even heights, and its cut sides, paler in the same ink ----
		const TINT = { // a method's low, middle and high, its ruling and its sides
			kept: ['#eef3f8', '#9fb9d6', '#3a649c', '#23406d', '#a9bcd6'],
			broken: ['#faf1ee', '#e3b3a8', '#b9493b', '#7d2a20', '#e2b9b0'],
			none: ['#f4f2f3', '#cfcacf', '#908a93', '#5d5861', '#dcd8dd'],
		};
		const G = 120, ROW = G + 1, DASHES = 60; // the squares along a side, and the dashes of the ball's way
		const quads = [], walls = [];
		// each square cut from corner to corner along the diagonal, so that a ridge at one distance is one line
		range(G, j => range(G, i => { const a = j * ROW + i; quads.push(a, a + ROW, a + ROW + 1, a, a + ROW + 1, a + 1); }));
		const rimOf = [...range(G, i => i), ...range(G, j => j * ROW + G), ...range(G, i => G * ROW + G - i), ...range(G, j => (G - j) * ROW)];
		rimOf.forEach((_, k) => { const n = (k + 1) % rimOf.length; walls.push(2 * k, 2 * n, 2 * k + 1, 2 * k + 1, 2 * n, 2 * n + 1); });
		const matte = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.5, side: THREE.DoubleSide, ...more });
		function inkedTop(tint) {
			const material = matte('#ffffff');
			material.onBeforeCompile = shader => {
				['low', 'mid', 'high', 'edge'].forEach((name, k) => { shader.uniforms[name] = { value: new THREE.Color(tint[k]) }; });
				shader.vertexShader = 'attribute vec2 rise; varying vec2 vRise;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRise = rise;');
				shader.fragmentShader = 'varying vec2 vRise; uniform vec3 low, mid, high, edge;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
					vec3 ground = mix(mix(low, mid, smoothstep(0.0, 0.45, vRise.y)), high, smoothstep(0.45, 1.0, vRise.y));
					float off = abs(fract(vRise.x - 0.5) - 0.5) / max(fwidth(vRise.x), 1e-5);
					diffuseColor.rgb = mix(ground, edge, 0.4 * (1.0 - smoothstep(0.2, 1.1, off)));`);
			};
			return material;
		}
		function attribute(geometry, name, count, size) {
			const made = new THREE.BufferAttribute(new Float32Array(count * size), size);
			geometry.setAttribute(name, made);
			return made;
		}
		const TOUCH = new THREE.BoxGeometry(1.1, 0.9, 1.1), globe = new THREE.SphereGeometry(0.038, 32, 20), dash = new THREE.CylinderGeometry(0.007, 0.007, 1, 8, 1, true).rotateX(Math.PI / 2);
		const BALL = new THREE.MeshPhysicalMaterial({ color: '#262626', roughness: 0.25, clearcoat: 1, envMapIntensity: 0.8 }), DASH = new THREE.MeshBasicMaterial({ color: '#262626', toneMapped: false });
		class Ground {
			constructor(id, home) {
				const top = new THREE.BufferGeometry(), sides = new THREE.BufferGeometry(), tint = TINT[METHODS[id].ink];
				Object.assign(this, { id, home, up: 1, group: new THREE.Group(), ball: new THREE.Mesh(globe, BALL), way: new THREE.InstancedMesh(dash, DASH, DASHES) });
				this.at = attribute(top, 'position', ROW * ROW, 3);
				this.normal = attribute(top, 'normal', ROW * ROW, 3);
				this.rise = attribute(top, 'rise', ROW * ROW, 2); // for its ruling and its ink
				this.wall = attribute(sides, 'position', 2 * rimOf.length, 3);
				top.setIndex(quads);
				sides.setIndex(walls);
				this.top = new THREE.Mesh(top, inkedTop(tint));
				this.group.add(this.top, new THREE.Mesh(sides, matte(tint[4], { flatShading: true })), this.ball, this.way);
				this.group.children.forEach(part => { part.castShadow = part.receiveShadow = part !== this.way; part.frustumCulled = false; });
				// what a press on it hits, a box round it that is not drawn
				this.touch = new THREE.Mesh(TOUCH);
				this.touch.visible = false;
				this.touch.position.copy(home);
				stage.add(this.group, this.touch);
			}
			// how high the score at m and n stands on it, and that point
			high(v) { return Math.max(FLOOR + 0.02, (v + this.least) * this.tall); }
			put(m, n) { const L = S.len - 1; return V3(n / L - 0.5, this.high(this.score(m, n)), m / L - 0.5); }
			lay() {
				// as high as its score over the lowest RoPE could give x and y, and lower where the two could rise too far
				const sizes = range(PAIRS, i => [S.x, S.y].map(t => norm(pairOf(SENTENCE[t][1], i)))), L = S.len - 1, h = L / G, e = h / 2;
				this.score = scores()[this.id];
				this.least = sizes.reduce((s, [a, b]) => s + a * b, 0);
				this.tall = 0.021 * Math.min(1, 22 / (this.least + sizes.reduce((s, [a, b]) => s + (a + 1) * (b + 1), 0)));
				const all = range(ROW * ROW, k => this.score(Math.floor(k / ROW) * h, (k % ROW) * h)), lo = Math.min(...all), hi = Math.max(...all), even = hi - lo < 1e-6;
				const slope = (m, n, dm, dn) => {
					const [a, b] = [-1, 1].map(s => this.high(this.score(within(m + s * dm, 0, L), within(n + s * dn, 0, L))));
					return (b - a) / (2 * e / L);
				};
				all.forEach((v, k) => {
					const m = Math.floor(k / ROW) * h, n = (k % ROW) * h, y = this.high(v), sx = slope(m, n, 0, e), sz = slope(m, n, e, 0), long = Math.hypot(sx, 1, sz);
					this.at.array.set([n / L - 0.5, y, m / L - 0.5], 3 * k);
					this.normal.array.set([-sx / long, 1 / long, -sz / long], 3 * k);
					this.rise.array.set([y / 0.0315, even ? 0.3 : (v - lo) / (hi - lo)], 2 * k);
				});
				rimOf.forEach((k, n) => { const [x, y, z] = this.at.array.subarray(3 * k, 3 * k + 3); this.wall.array.set([x, y, z, x, FLOOR, z], 6 * n); });
				[this.at, this.normal, this.rise, this.wall].forEach(a => { a.needsUpdate = true; });
			}
			// the ball's way, in dashes along the ground
			lead(by) {
				const L = S.len - 1, from = Math.max(0, -by), long = L - Math.abs(by), part = new THREE.Object3D();
				range(DASHES, k => {
					const [a, b] = [k, k + 0.5].map(n => from + long * n / DASHES).map(m => this.put(m, within(m + by, 0, L)).add(V3(0, 0.004, 0)));
					part.position.copy(a).lerp(b, 0.5);
					part.scale.z = a.distanceTo(b);
					part.lookAt(b);
					part.updateMatrix();
					this.way.setMatrixAt(k, part.matrix);
				});
				this.way.instanceMatrix.needsUpdate = true;
			}
		}
		// where each goes: by what it is added to, across, and whether a formula or training sets it, down
		const APART = [1.42, 1.62], PLACES = { sin: [-1, -1], alibi: [0, -1], rope: [1, -1], table: [-1, 0], t5: [0, 0], mixed: [1, 0], none: [-1, 1] };
		const grounds = Object.entries(PLACES).map(([id, [c, r]]) => new Ground(id, V3(c * APART[0], 0, r * APART[1])));
		const layAll = kept(() => grounds.forEach(ground => ground.lay())), leadAll = kept(() => grounds.forEach(ground => ground.lead(apart())), apart);

		// ---- the camera: over them all, or straight over one; a drag turns it and a wheel draws it nearer, till it goes to another ----
		const ALL = { at: [0, 0, -0.12], pitch: 0.98, wide: 5.9, high: 6 };
		let faced = null, shot = ALL, eye = null, turned = { yaw: 0, pitch: 0, near: 1 }; // the shape faced, where it goes, where it is on its way, and the hand's own turn
		const tilted = pitch => within(pitch, 0.03, 1.54); // never under the ground, nor over the top
		function goalOf() {
			const { at, pitch, wide, high = 0 } = shot, seen = pane.clientWidth / pane.clientHeight;
			return [...at, 0, pitch, Math.max(wide, high * seen) / 2];
		}
		function aim() {
			const [x, y, z, yaw, pitch, half] = eye, d = half * turned.near / Math.tan(camera.fov * Math.PI / 360) / camera.aspect, a = yaw + turned.yaw, p = tilted(pitch + turned.pitch);
			camera.position.set(x + d * Math.sin(a) * Math.cos(p), y + d * Math.sin(p), z + d * Math.cos(a) * Math.cos(p));
			camera.lookAt(x, y, z);
			camera.updateMatrixWorld();
			sun.target.position.set(x, 0, z);
			sun.position.set(x - 2.8, 6, z + 3);
			rim.target.position.set(x, 0, z);
			rim.position.set(x + 3, 2, z - 4);
		}
		// the hand's turn let go, to glide back from
		function straighten() {
			if (!eye) return;
			eye[3] += turned.yaw;
			eye[4] += turned.pitch;
			eye[5] *= turned.near;
			turned = { yaw: 0, pitch: 0, near: 1 };
		}

		// ---- the names, under their shapes, and what each column's methods act on, over it ----
		const tags = [...$('.pos-tags').children].map((el, k) => {
			const under = grounds.find(ground => ground.id === el.dataset.method);
			return { el, at: under ? under.home.clone().add(V3(0, -0.1, 0.68)) : V3((k - grounds.length - 1) * APART[0], 0.2, -APART[1] - 0.8) };
		});
		const onPane = at => { const p = at.clone().project(camera); return [(p.x + 1) / 2 * pane.clientWidth, (1 - p.y) / 2 * pane.clientHeight]; };

		// ---- the frame, drawn only when something in it changes ----
		let dirty = true, then = performance.now(), size = '';
		function frame(now) {
			// a closed window lets go of its GPU, of which a browser gives a page only a few contexts, and of every shape
			if (!root.isConnected) {
				stage.traverse(part => part.geometry?.dispose());
				renderer.dispose();
				renderer.forceContextLoss();
				return;
			}
			requestAnimationFrame(frame);
			const W = pane.clientWidth, H = pane.clientHeight, dt = Math.min(0.05, Math.max(0, now - then) / 1000);
			then = now;
			if (!W || !H) return;
			// the others go down into the ground from one faced, and come up again
			grounds.forEach(ground => {
				const goal = +(!faced || ground.id === faced), up = REDUCED ? goal : ground.up + Math.sign(goal - ground.up) * Math.min(Math.abs(goal - ground.up), dt / 0.6);
				dirty ||= up !== ground.up;
				ground.up = up;
			});
			const goal = goalOf(), by = REDUCED ? 1 : 1 - Math.exp(-dt * 4.2);
			eye ||= goal;
			if (goal.some((v, k) => Math.abs(v - eye[k]) > 1e-4)) {
				eye = eye.map((v, k) => lerp(v, goal[k], by));
				dirty = true;
			}
			if (size !== W + 'x' + H) {
				size = W + 'x' + H;
				renderer.setSize(W, H, false);
				camera.aspect = W / H;
				camera.updateProjectionMatrix();
				dirty = true;
			}
			if (!dirty) return;
			dirty = false;
			grounds.forEach(({ group, home, up }) => {
				group.visible = up > 0;
				group.position.copy(home).setY(-1.1 * (1 - ease(up)));
			});
			aim();
			renderer.render(stage, camera);
			pane.classList.toggle('faced', !!faced || grounds.some(ground => ground.up < 0.95));
			tags.forEach(({ el, at }) => { const [x, y] = onPane(at); el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`; });
		}
		requestAnimationFrame(frame);

		// ---- a drag turns them, and a press that does not move goes into the one pressed ----
		canvas.addEventListener('pointerdown', e => {
			const x0 = e.clientX, y0 = e.clientY, was = { ...turned };
			let dragged = false;
			canvas.setPointerCapture(e.pointerId);
			const drag = m => {
				dragged ||= Math.hypot(m.clientX - x0, m.clientY - y0) > 4;
				if (!dragged) return;
				Object.assign(turned, { yaw: was.yaw - (m.clientX - x0) * 0.008, pitch: tilted(eye[4] + was.pitch + (m.clientY - y0) * 0.006) - eye[4] });
				dirty = true;
			};
			const up = () => {
				canvas.removeEventListener('pointermove', drag);
				canvas.removeEventListener('pointercancel', up);
				canvas.removeEventListener('pointerup', done);
			};
			const done = () => {
				up();
				if (dragged || faced) return;
				const box = pane.getBoundingClientRect(), ray = new THREE.Raycaster();
				ray.setFromCamera(new THREE.Vector2((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2), camera);
				const [hit] = ray.intersectObjects(grounds.map(ground => ground.touch));
				if (hit) see('scores', grounds.find(ground => ground.touch === hit.object).id);
			};
			canvas.addEventListener('pointermove', drag);
			canvas.addEventListener('pointercancel', up);
			canvas.addEventListener('pointerup', done);
		});
		canvas.addEventListener('wheel', e => {
			turned.near = within(turned.near * Math.exp(exeWheel(e) * 0.0012), 0.3, 2.6);
			dirty = true;
		}, { passive: false });

		return {
			straighten,
			draw() {
				layAll();
				leadAll();
				const now = pairNow();
				grounds.forEach(ground => ground.ball.position.copy(ground.put(...now)).add(V3(0, 0.04, 0)));
				dirty = true;
			},
			// one seen from straight above, as its map, or all of them again
			face(id) {
				faced = id;
				straighten();
				shot = id ? { at: grounds.find(ground => ground.id === id).home.toArray(), pitch: 1.54, wide: 1.75 } : ALL;
			},
			// where one's square is on the pane
			boxOf(id) {
				const { home } = grounds.find(ground => ground.id === id), [a, b] = [-0.5, 0.5].map(s => onPane(home.clone().add(V3(s, 0.08, s))));
				return [...a, b[0] - a[0], b[1] - a[1]];
			},
		};
	}
})();
