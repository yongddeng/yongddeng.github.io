// device.exe's other machine, a Mac Studio on an M5 Max: train_mlx.py, a LoRA fine-tune in MLX, a line at a time beside
// the board it runs on. The CPU and the GPU share one memory, so nothing is moved to a device, and MLX records the work
// until mx.eval() asks for it. device.js calls this the first time a reader switches to the Mac, with its pane, three.js
// and the setter of the status bar's word; what the two machines share is in device-stage.js. Gives what the switch
// needs of it, to pause its run and to say again where it is.
function deviceMac(modules, root, say) {
	const { THREE, RoundedBoxGeometry } = modules;
	const $ = sel => root.querySelector(sel), $$ = sel => [...root.querySelectorAll(sel)];
	const MONO = getComputedStyle(root).getPropertyValue('--mono').trim();
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const view = $('.trn-view'), canvas = $('.trn-gl'), hudPanel = $('.trn-hud'), legend = $('.trn-legend');
	const { scene, camera, key, rim, ROLE: SHARED, FLOOR_Y, lerp, smooth, texture, rand, grain, std, phys,
		box, many, lettering, markOn, balls, hubLink, machineCase, dmaView, post } = deviceStage(modules, view, canvas);
	key.intensity = 2.3;
	key.shadow.bias = -0.0002;
	rim.position.set(-0.3, 0.25, -0.35);
	const ROLE = { ...SHARED, Memory: '#5a7cff', GPU: '#e060c8' };
	const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
	const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
	const APPLE = $('[data-machine="mac"] path').getAttribute('d');

	// ---- where things are, in metres, after ChargerLAB's photographs of the M5 Max Mac Studio's logic board (A3545),
	// read off in the photograph's pixels from the middle of the chip, a quarter of a millimetre each. What is under the
	// chip's lid is not photographed: two dies as Counterpoint has them, and memory where the lid's paste marks it ----
	const PX = 0.00025, at = (x, y) => [(x - 587) * PX, (y - 390) * PX];
	function rect(x0, y0, x1, y1) {
		const [x, z] = at((x0 + x1) / 2, (y0 + y1) / 2);
		return { x, z, w: (x1 - x0) * PX, d: (y1 - y0) * PX };
	}
	const SOC = rect(511, 272, 663, 508);
	// the two dies, which touch
	const GPU = { x: -0.00555, z: 0, w: 0.0205, d: 0.022 }, CPU = { x: 0.01095, z: 0, w: 0.0125, d: 0.022 };
	const MEM = [-1, 1].flatMap(r => [-1, 1].map(s => [s * 0.0085, r * 0.0195]));
	const TOP = 0.0026, LID = 0.0042; // the dies' top, and the lid's
	const SSD = rect(249, 563, 385, 671), NET = rect(652, 117, 694, 159), JACK = { x: 0.1085, z: -0.0595 };
	const HUB = { x: 0.089, z: -0.444, w: 0.18, h: 0.054, d: 0.125 };
	// beside the board, what the memory holds: four blocks of sixteen cubes, one for each package
	const CUBE = 0.0058, TRAY = { x: -0.1085, z: -0.004, gap: 0.0262 };
	// the buses on the board, as polylines in x and z
	const BUS = {
		lan: [[0.083, -0.0605], [NET.x + 0.005, -0.0605]],
		net: [[0.0252, NET.z + 0.005], [0.0252, -0.0245], [SOC.w / 2, -0.0183]],
		ssd: [[-0.0445, SSD.z], [-0.0305, SSD.z], [-0.0232, SSD.z - 0.0073], [-0.0232, 0.0252], [-SOC.w / 2, 0.021]],
	};

	// ---- the textures. The board's mask is near black and a little warm, with fine traces fanned from the chip and gold
	// test points in their clusters ----
	const SPAN = 0.18; // the metres its texture covers
	const PCB = texture(3200, 3200, (cx, W) => {
		const X = v => (v / SPAN + 0.5) * W;
		function trace(pts) {
			cx.beginPath();
			pts.forEach(([x, y], i) => {
				const [a, b] = at(x, y);
				if (i) cx.lineTo(X(a), X(b));
				else cx.moveTo(X(a), X(b));
			});
			cx.stroke();
		}
		cx.fillStyle = '#25262a';
		cx.fillRect(0, 0, W, W);
		grain(cx, W, W, 90000, 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.07)');
		// copper poured under the mask in large patches, a shade apart
		cx.fillStyle = '#292a2f';
		for (const [x, y, w, h] of [[500, 262, 175, 8], [478, 310, 30, 160], [664, 310, 30, 160], [400, 120, 210, 46],
			[255, 330, 66, 130], [852, 330, 50, 130], [420, 580, 84, 90]]) {
			const [a, b] = at(x, y);
			cx.fillRect(X(a), X(b), w * PX / SPAN * W, h * PX / SPAN * W);
		}
		// bundles of traces, each a run, a bend and a run
		cx.lineWidth = 2;
		for (let b = 0; b < 46; b++) {
			cx.strokeStyle = b % 3 ? '#2f3136' : '#1f2023';
			const x = 255 + rand() * 640, y = 95 + rand() * 580, L = 18 + rand() * 60, bend = 8 + rand() * 26,
				s = rand() < 0.5 ? 1 : -1, n = 3 + Math.floor(rand() * 6), tall = rand() < 0.5;
			for (let i = 0; i < n; i++) {
				const o = i * 2.2, run = [[0, o], [L, o], [L + bend, o + s * bend], [L + bend + 24, o + s * bend]];
				trace(run.map(([u, v]) => (tall ? [x + v, y + u] : [x + u, y + v])));
			}
		}
		const dot = (x, y, r, colour) => {
			cx.fillStyle = colour;
			cx.beginPath();
			cx.arc(x, y, r, 0, 7);
			cx.fill();
		};
		for (const [x, y, w, h, n] of [[486, 290, 18, 180, 30], [668, 290, 20, 180, 26], [520, 520, 130, 14, 22],
			[380, 130, 60, 40, 20], [700, 90, 190, 60, 46], [690, 555, 50, 20, 12], [340, 590, 40, 60, 16],
			[860, 340, 50, 20, 9]]) {
			for (let i = 0; i < n; i++) {
				const [a, b] = at(x + rand() * w, y + rand() * h);
				dot(X(a), X(b), 3.6, '#b08a45');
				dot(X(a), X(b), 1.5, '#3a2f1a');
			}
		}
		// the smallest vias, tented by the mask
		cx.fillStyle = '#35373c';
		for (let i = 0; i < 2600; i++) {
			const [a, b] = at(250 + rand() * 675, 90 + rand() * 598);
			cx.fillRect(X(a), X(b), 3, 3);
		}
	});

	// ---- the two dies, in mm about the centre of each, x across and z down, looking as a die shot does. Which parts are
	// on which die is known, and the memory's connections are along the edges facing it; the cores' places are our guess,
	// laid out as the M1's die shot has them: the GPU's either side of the logic they share, the CPU's in clusters round
	// their L2 ----
	const GPU_CORES = Array.from({ length: 40 }, (_, i) => {
		const col = i % 8, row = Math.floor(i / 8);
		return { x: -9.35 + col * 2.1 + (col > 3 ? 1.5 : 0), z: -8.2 + row * 3.32, w: 1.95, d: 3.12 };
	});
	// six super cores in two rows, and twelve performance cores in four
	const CPU_CORES = Array.from({ length: 18 }, (_, i) => {
		const row = Math.floor(i / 3);
		return { x: -5.1 + i % 3 * 3.7, z: [-10.5, -6, -3.05, -0.55, 1.2, 3.7][row], w: 3.5, d: row < 2 ? 2.6 : 1.45 };
	});
	const MM = 64; // a texture's pixels to a millimetre
	// fine lines over a block: memory arrays closer and both ways, logic one way
	function block(cx, { x, z, w, d }, fill, line, step = 0.1, cross = 0) {
		cx.fillStyle = fill;
		cx.fillRect(x, z, w, d);
		cx.fillStyle = line;
		for (let v = z; v < z + d; v += step) cx.fillRect(x, v, w, step * 0.3);
		if (cross) for (let v = x; v < x + w; v += cross) cx.fillRect(v, z, step * 0.5, d);
	}
	// one core: its units in two banks with a memory between them, in the inks of the die, or in white for the light it
	// gives
	function core(cx, { x, z, w, d }, [ground, unit, line, memory]) {
		cx.fillStyle = ground;
		cx.fillRect(x, z, w, d);
		const n = Math.round(w / 0.5), u = (w - 0.1) / n, h = d * 0.36;
		for (let i = 0; i < n; i++) for (const v of [z + 0.07, z + d - h - 0.07]) {
			block(cx, { x: x + 0.07 + i * u, z: v, w: u - 0.06, d: h }, unit, line, 0.16);
		}
		block(cx, { x: x + 0.07, z: z + h + 0.14, w: w - 0.14, d: d - 2 * h - 0.28 }, memory, line, 0.11, 0.3);
	}
	// synthesised logic: no plan to see, only patches
	function logic(cx, { x, z, w, d }) {
		const INKS = ['#525974', '#625942', '#4b595e', '#59506e'];
		block(cx, { x, z, w, d }, '#42485b', '#505870', 0.09);
		for (let i = 0; i < w * d * 2.2; i++) {
			const a = Math.min(w, 0.25 + rand() * 0.8), b = Math.min(d, 0.2 + rand() * 0.6);
			block(cx, { x: x + rand() * (w - a), z: z + rand() * (d - b), w: a, d: b },
				INKS[Math.floor(rand() * 4)], '#677090', 0.09);
		}
	}
	const die = (D, draw) => texture(Math.round(D.w * 1000 * MM), Math.round(D.d * 1000 * MM), (cx, W, H) => {
		cx.fillStyle = '#20222b';
		cx.fillRect(0, 0, W, H);
		cx.setTransform(MM, 0, 0, MM, W / 2, H / 2);
		draw(cx);
		cx.setTransform(1, 0, 0, 1, 0, 0);
		grain(cx, W, H, 30000, 'rgba(130,140,180,0.07)', 'rgba(0,0,0,0.14)');
	});
	const SRAM = ['#776c4d', '#9e9067', 0.1, 0.35], PHY = ['#5b668c', '#828ebd'];
	const GPU_TEX = die(GPU, cx => {
		// the memory's connections along both edges, and a cache by them
		for (const z of [-10.85, 9.95]) for (let i = 0; i < 8; i++) {
			block(cx, { x: -9.9 + i * 2.48, z, w: 2.3, d: 0.9 }, ...PHY, 0.16, 0.24);
		}
		for (const z of [-9.75, 8.55]) for (let i = 0; i < 6; i++) {
			block(cx, { x: -9.4 + i * 3.14, z, w: 3, d: 1.2 }, ...SRAM);
		}
		logic(cx, { x: -0.9, z: -8.2, w: 1.35, d: 16.4 });
		block(cx, { x: 9.15, z: -8.2, w: 0.95, d: 16.4 }, ...PHY, 0.18); // the link to the other die
		for (const c of GPU_CORES) core(cx, c, ['#424b67', '#6679ad', '#839ad9', '#757052']);
	});
	const CPU_TEX = die(CPU, cx => {
		block(cx, { x: -6.1, z: -8.2, w: 0.8, d: 16.4 }, ...PHY, 0.18); // the link
		// the super cores' L2, and the performance cores'
		block(cx, { x: -5.1, z: -7.75, w: 10.9, d: 1.6 }, ...SRAM);
		for (const z of [-1.45, 2.8]) block(cx, { x: -5.1, z, w: 10.9, d: 0.75 }, ...SRAM);
		// the Neural Engine's sixteen cores
		for (let i = 0; i < 16; i++) {
			core(cx, { x: -5.1 + i % 8 * 0.95, z: 5.45 + Math.floor(i / 8) * 1.3, w: 0.88, d: 1.2 },
				['#4b3f60', '#8266a1', '#a382c8', '#695d54']);
		}
		logic(cx, { x: 2.65, z: 5.45, w: 3.15, d: 4.1 });
		logic(cx, { x: -5.1, z: 8.1, w: 7.6, d: 1.45 });
		// Thunderbolt and the SSD
		for (let i = 0; i < 5; i++) block(cx, { x: -5.1 + i * 2.2, z: 9.8, w: 2.05, d: 1 }, ...PHY, 0.14, 0.5);
		for (const c of CPU_CORES) core(cx, c, ['#4f4a54', '#857a8c', '#aa9eb2', '#776c4d']);
	});
	// a memory package's top: black, its marking engraved, and a dot at its first pin. In use, the marking and the edge
	// light more than the black between
	const dram = (ground, ink, edge) => texture(620, 500, (cx, W, H) => {
		cx.fillStyle = ground;
		cx.fillRect(0, 0, W, H);
		grain(cx, W, H, 26000, 'rgba(255,255,255,0.035)', 'rgba(0,0,0,0.2)');
		cx.strokeStyle = edge;
		cx.lineWidth = 14;
		cx.strokeRect(0, 0, W, H);
		cx.fillStyle = ink;
		cx.beginPath();
		cx.arc(50, 50, 13, 0, 7);
		cx.fill();
		cx.font = '500 62px "Helvetica Neue", Arial, sans-serif';
		cx.fillText('LPDDR5X-9600', 40, 400);
		cx.font = '500 46px "Helvetica Neue", Arial, sans-serif';
		cx.fillText('16 GB', 40, 458);
	});
	const NAND_TEX = texture(480, 520, (cx, W, H) => {
		cx.fillStyle = '#85878a';
		cx.fillRect(0, 0, W, H);
		grain(cx, W, H, 30000, 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.14)');
		cx.fillStyle = '#4b4d50';
		cx.font = '600 58px "Helvetica Neue", Arial, sans-serif';
		['SDSMIKIO2', '256G'].forEach((t, i) => cx.fillText(t, 48, 400 + i * 66));
	});
	// what is printed on the lid: the mark in the middle, a square code at the foot and a dot at the first pin
	const LID_TEX = texture(760, 1180, cx => {
		cx.fillStyle = '#3b3a39';
		cx.save();
		cx.translate(285, 485);
		cx.scale(7.9, 7.9);
		cx.fill(new Path2D(APPLE));
		cx.restore();
		cx.beginPath();
		cx.arc(720, 42, 8, 0, 7);
		cx.fill();
		for (let i = 0; i < 196; i++) {
			const col = i % 14, row = Math.floor(i / 14);
			if (!col || row === 13 || rand() < 0.5) cx.fillRect(345 + col * 5, 1050 + row * 5, 5, 5);
		}
	});

	// ---- materials ----
	const MAT = {
		print: std({ map: LID_TEX, transparent: true, roughness: 0.6, depthWrite: false }),
		edge: std({ color: '#131417', roughness: 0.8 }),
		gold: std({ color: '#c9a25a', metalness: 0.9, roughness: 0.55 }),
		epoxy: std({ color: '#121317', roughness: 0.42 }),
		plastic: std({ color: '#0f1012', roughness: 0.7 }),
		coil: std({ color: '#49494a', roughness: 0.75 }),
		pmic: std({ color: '#161c27', roughness: 0.5 }),
		cap: std({ color: '#7d6a52', roughness: 0.6 }),
		hole: std({ color: '#08090a', roughness: 1, envMapIntensity: 0 }),
		tin: std({ color: '#a9acb0', metalness: 0.6, roughness: 0.45, envMapIntensity: 0.5 }),
		steel: std({ color: '#85888c', metalness: 0.7, roughness: 0.42, envMapIntensity: 0.6 }),
		ferrite: std({ color: '#74797f', roughness: 0.65 }),
		can: std({ color: '#6f6e6a', metalness: 0.55, roughness: 0.6, envMapIntensity: 0.5 }),
		substrate: std({ color: '#1c201f', roughness: 0.8, envMapIntensity: 0.1 }),
		resin: phys({ color: '#0e0f12', roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.2 }),
		lid: std({ color: '#8b8a88', metalness: 0.45, roughness: 0.62, envMapIntensity: 0.5, transparent: true }),
		dieSide: std({ color: '#2b2d34', metalness: 0.5, roughness: 0.35 }),
		// so little of the studio's lamps, as the H100's has, and the faint colours a bare die takes
		die: map => phys({ map, color: '#9a9aa4', metalness: 0.15, roughness: 0.45, clearcoat: 0.3,
			clearcoatRoughness: 0.25, envMapIntensity: 0.06, iridescence: 0.2, iridescenceIOR: 1.7,
			iridescenceThicknessRange: [180, 560] }),
		memory: std({ map: dram('#1b1c1f', '#85888e', '#202125'), roughness: 0.65,
			emissiveMap: dram('#383838', '#ffffff', '#d0d0d0'), emissive: ROLE.Memory, emissiveIntensity: 0 }),
		card: std({ color: '#26272c', roughness: 0.6 }),
		pad: std({ color: '#1a1b1e', roughness: 0.9 }),
		nand: std({ map: NAND_TEX, metalness: 0.2, roughness: 0.6, emissive: ROLE.SSD, emissiveIntensity: 0 }),
		jack: std({ color: '#74787d', metalness: 0.5, roughness: 0.55, envMapIntensity: 0.4 }),
		cube: std({ roughness: 0.5 }),
	};

	// ---- the board: nearly square, a tab at the back for the ports and one at the front, its corners eased ----
	{
		const OUT = [[248, 88], [722, 88], [722, 52], [927, 52], [927, 690], [410, 690], [410, 718], [307, 718],
			[307, 690], [248, 690]].map(p => at(...p)), R = 0.0024, outline = new THREE.Shape();
		OUT.forEach(([x, z], i) => {
			const [px, pz] = OUT[(i + OUT.length - 1) % OUT.length], [nx, nz] = OUT[(i + 1) % OUT.length],
				a = Math.hypot(px - x, pz - z), b = Math.hypot(nx - x, nz - z);
			outline[i ? 'lineTo' : 'moveTo'](x + (px - x) / a * R, -(z + (pz - z) / a * R));
			outline.quadraticCurveTo(x, -z, x + (nx - x) / b * R, -(z + (nz - z) / b * R));
		});
		const face = new THREE.ShapeGeometry(outline, 6).rotateX(-Math.PI / 2), { uv, position } = face.attributes;
		for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / SPAN + 0.5, 0.5 - position.getZ(i) / SPAN);
		const top = new THREE.Mesh(face, phys({ map: PCB, roughness: 0.7, envMapIntensity: 0.12 }));
		top.receiveShadow = true;
		const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.0016, bevelEnabled: false })
			.rotateX(-Math.PI / 2), MAT.edge);
		slab.position.y = -0.00164;
		slab.castShadow = true;
		scene.add(top, slab);
	}

	// ---- the board's parts, each where the photograph has it. A kind of part is drawn many at a time: its body, its top
	// as it is printed, and the metal at its ends or the legs round it. A place is the photograph's x and y, and whether
	// the part is turned a quarter ----
	function parts(places, { w, d, h, mat, round = 0.00015, end, legs, top }) {
		const stands = places.map(([x, y, turned]) => [...at(x, y), turned ? Math.PI / 2 : 0]);
		// one piece of every part, at its offsets from the part's middle, each turned `more` than the part
		const piece = (geo, m, offsets, y, cast = false) => many(geo, m, stands.flatMap(([x, z, a]) =>
			offsets.map(([u, v, more = 0]) =>
				[x + u * Math.cos(a) + v * Math.sin(a), y, z - u * Math.sin(a) + v * Math.cos(a), a + more])), { cast });
		piece(new RoundedBoxGeometry(end ? w - 2 * end : w, h, d, 2, Math.min(round, h / 2.1)), mat, [[0, 0]], h / 2,
			h > 0.0009);
		if (end) {
			piece(new RoundedBoxGeometry(end, h * 0.96, d * 0.97, 1, 0.00008), MAT.tin,
				[[end / 2 - w / 2, 0], [w / 2 - end / 2, 0]], h * 0.48);
		}
		if (legs) {
			piece(new THREE.BoxGeometry(0.0003, 0.0002, 0.0006), MAT.tin, Array.from({ length: legs * 4 }, (_, i) => {
				const along = (i % legs - (legs - 1) / 2) * 0.86 / legs, side = Math.floor(i / legs), s = side % 2 ? 1 : -1;
				return side < 2 ? [along * w, s * (d / 2 + 0.0002)] : [s * (w / 2 + 0.0002), along * d, Math.PI / 2];
			}), 0.0001);
		}
		if (top) piece(flat(w - 2 * (end || 0) - 0.0002, d - 0.0002), top, [[0, 0]], h + 0.00002);
	}
	// a printed top: its ground, a little grain, and its marking in lines
	const print = (w, d, ground, ink, lines, { size = 0.34, dot, light = 0.05 } = {}) =>
		std({ roughness: 0.6, envMapIntensity: 0.25, map: texture(Math.round(w * 5e4), Math.round(d * 5e4), (cx, W, H) => {
			cx.fillStyle = ground;
			cx.fillRect(0, 0, W, H);
			grain(cx, W, H, W * H / 9, 'rgba(255,255,255,' + light + ')', 'rgba(0,0,0,0.16)');
			cx.fillStyle = ink;
			cx.textAlign = 'center';
			cx.textBaseline = 'middle';
			cx.font = '600 ' + Math.round(H * size) + 'px "Helvetica Neue", Arial, sans-serif';
			lines.forEach((t, i) =>
				cx.fillText(t, W / 2, H * (0.5 + (i - (lines.length - 1) / 2) * size * 1.08), W * 0.84));
			if (!dot) return;
			cx.beginPath();
			cx.arc(H * 0.13, H * 0.13, H * 0.045, 0, 7);
			cx.fill();
		}) });
	const grid = (x, y, cols, rows, dx, dy = 0, turned = 0) =>
		Array.from({ length: cols * rows }, (_, i) => [x + i % cols * dx, y + Math.floor(i / cols) * dy, turned]);

	// the screw holes in their gold rings, the four the heatsink's screws pass through, threaded standoffs, and the
	// rubber feet at the sides
	function ring(places, r0, r1, h, mat) {
		const edge = [[r0, 0], [r1, 0], [r1, h * 0.8], [r1 - h * 0.2, h], [r0 + h * 0.2, h], [r0, h * 0.8], [r0, 0]];
		many(new THREE.LatheGeometry(edge.map(([r, v]) => new THREE.Vector2(r, v)), 36), mat,
			places.map(([px, py]) => {
				const [x, z] = at(px, py);
				return [x, 0, z];
			}), { cast: h > 0.001 });
	}
	function hole(places, r, y) {
		many(new THREE.CircleGeometry(r, 30).rotateX(-Math.PI / 2), MAT.hole, places.map(([px, py]) => {
			const [x, z] = at(px, py);
			return [x, y, z];
		}), { cast: false });
	}
	{
		const RINGS = [[267, 155], [907, 155], [263, 617], [907, 617], [907, 655], [673, 662], [722, 662]],
			THROUGH = [[410, 292], [762, 292], [410, 488], [762, 488]],
			NUTS = [[353, 100], [259, 237], [492, 322], [680, 322], [492, 460], [680, 460]];
		ring(RINGS, 0.0018, 0.0034, 0.0003, MAT.gold);
		hole(RINGS, 0.0019, 0.00005);
		ring(THROUGH, 0.0031, 0.0034, 0.0002, MAT.gold);
		hole(THROUGH, 0.0032, 0.00005);
		ring(NUTS, 0.0009, 0.0018, 0.0022, MAT.steel);
		hole(NUTS, 0.001, 0.0004);
		ring(NUTS, 0.0017, 0.0023, 0.0001, MAT.gold);
		ring([[528, 100], [733, 62], [902, 62], [584, 668]], 0.0006, 0.002, 0.004, MAT.plastic);
		for (const foot of [[248, 295, 271, 355], [904, 295, 927, 355], [248, 545, 273, 606], [902, 545, 927, 606]]) {
			const r = rect(...foot);
			box(r.w, 0.0035, r.d, MAT.plastic, r.x, 0, r.z, { round: 0.0016 });
		}
	}

	// the metal cans round the chip, their covers off: a rim folded from one sheet, notched along its outer edge, with a
	// plate left across some of its corners, each given by its side in x and in z
	{
		const CANS = [[495, 175, 680, 262, [[1, 1]]], [281, 220, 375, 313, [[-1, -1], [-1, 1]]],
			[327, 316, 478, 468, [[1, 1]]], [282, 470, 375, 562, [[-1, -1], [-1, 1]]],
			[800, 220, 893, 313, [[-1, -1], [1, 1]]], [695, 316, 848, 468, [[-1, -1]]],
			[798, 472, 891, 563, [[1, -1], [-1, 1]]], [511, 562, 663, 655, [[1, -1]]]];
		const QUARTER = { '-1,1': 0, '1,1': Math.PI / 2, '1,-1': Math.PI, '-1,-1': -Math.PI / 2 };
		const notches = [], plates = [], T = 0.0009, H = 0.0024, PITCH = 0.0021;
		for (const [x0, y0, x1, y1, corners] of CANS) {
			const r = rect(x0, y0, x1, y1);
			for (const s of [-1, 1]) {
				box(r.w, H, T, MAT.can, r.x, 0, r.z + s * (r.d / 2 - T / 2), { round: 0.0002 });
				box(T, H, r.d - T, MAT.can, r.x + s * (r.w / 2 - T / 2), 0, r.z, { round: 0.0002 });
				for (let v = 0.002; v < r.w - 0.0015; v += PITCH) {
					notches.push([r.x - r.w / 2 + v, H - 0.0004, r.z + s * r.d / 2]);
				}
				for (let v = 0.002; v < r.d - 0.0015; v += PITCH) {
					notches.push([r.x + s * r.w / 2, H - 0.0004, r.z - r.d / 2 + v, Math.PI / 2]);
				}
			}
			for (const [s, q] of corners) {
				plates.push([r.x + s * (r.w / 2 - 0.0005), H - 0.0003, r.z + q * (r.d / 2 - 0.0005), QUARTER[s + ',' + q]]);
			}
		}
		many(new THREE.BoxGeometry(0.0003, 0.0009, 0.0007), MAT.hole, notches, { cast: false });
		const corner = new THREE.Shape([[0, 0], [0.0048, 0], [0, 0.0048]].map(p => new THREE.Vector2(...p)));
		many(new THREE.ExtrudeGeometry(corner, { depth: 0.0002, bevelEnabled: false }).rotateX(-Math.PI / 2),
			MAT.can, plates);
	}

	{
		// the controllers, bare silicon with the small coils they drive packed round them, a pad to each
		const POWER = [[597, 213, 38], [384, 358, 38], [845, 516, 32]], around = [], pads = [];
		for (const [x, y, s] of POWER) for (let i = 0; i < 20; i++) {
			const along = (i % 5 - 2) * s * 0.235, side = Math.floor(i / 5), out = (side % 2 ? -1 : 1) * (s / 2 + 6.4);
			around.push(side < 2 ? [x + along, y - out, 1] : [x + out, y + along]);
			pads.push(side < 2 ? [x + along + s * 0.11, y - out, 1] : [x + out, y + along + s * 0.11]);
		}
		const silicon = (w, d, lines) => ({ w, d, h: 0.0009, mat: MAT.pmic,
			top: print(w, d, '#26303f', '#5c6a7e', lines, { size: 0.1, dot: true }) });
		parts(POWER.slice(0, 2), silicon(0.0092, 0.0092, ['343S00967']));
		parts(POWER.slice(2), silicon(0.0078, 0.0078, []));
		parts([[777, 392, 1]], silicon(0.0084, 0.0068, []));
		// the small coils, a dimple in the top of each, and the stages that switch the chip's supplies, legged, each
		// between two
		parts([...around, ...grid(380, 411, 3, 1, 24), ...grid(380, 449, 3, 1, 24), [438, 321, 1], [438, 360, 1],
			[438, 400, 1], [457, 340], [457, 381], ...grid(507, 196, 1, 3, 0, 23), ...grid(544, 196, 1, 3, 0, 23)],
			{ w: 0.0021, d: 0.0016, h: 0.0012, end: 0.0003, mat: MAT.ferrite,
				top: print(0.0015, 0.0014, '#7b8087', '#5f646b', ['•'], { size: 0.8 }) });
		const QFN = print(0.0042, 0.0042, '#17181c', '#7d8288', [], { dot: true });
		parts([[438, 340], [438, 381], ...grid(380, 430, 3, 1, 24), ...grid(525, 196, 1, 3, 0, 23), [311, 252],
			[820, 265], [832, 296], [817, 400], [303, 576], [352, 650], [374, 650], [388, 107]],
			{ w: 0.0042, d: 0.0042, h: 0.0009, mat: MAT.epoxy, legs: 6, top: QFN });
		parts([[777, 361], [777, 423], [533, 622], [592, 622]], { w: 0.0034, d: 0.0034, h: 0.0008, mat: MAT.epoxy,
			legs: 4, top: print(0.0034, 0.0034, '#1b1b1d', '#a98d55', ['▪'], { size: 0.5 }) });
		parts([[560, 622]], { w: 0.0068, d: 0.0068, h: 0.0009, mat: MAT.epoxy, legs: 9,
			top: print(0.0068, 0.0068, '#1c212b', '#6d7685', [], { dot: true }) });
		parts([[728, 108], [820, 108], [778, 188], [913, 95]],
			{ w: 0.0046, d: 0.0046, h: 0.001, mat: MAT.epoxy, legs: 7, top: QFN });
		// the large coils by their value, moulded in iron powder or paler in ferrite, and the tantalum capacitors
		const coil = (w, text) => ({ w, d: w * 0.94, h: 0.0034, end: 0.0004, round: 0.0005, mat: MAT.coil,
			top: print(w, w, '#4b4b4c', '#17181a', [text], { size: 0.3, light: 0.09 }) });
		const pale = (w, text) => ({ ...coil(w, text), h: 0.0024, mat: MAT.ferrite,
			top: print(w, w, '#8e9297', '#2c2e31', [text], { size: 0.3, light: 0.09 }) });
		parts([[750, 345, 1], [750, 440, 1]], coil(0.0084, 'R15'));
		parts([[345, 243, 1], [610, 597, 1]], coil(0.0078, 'R22'));
		parts([[868, 276, 1]], pale(0.0098, 'R68'));
		parts([[748, 402, 1], [327, 532, 1], [555, 593, 1], [411, 217, 1]], pale(0.0046, '1R0'));
		parts([[302, 288, 1], [320, 288, 1], [286, 110, 1], [306, 110, 1], [678, 598, 1], [718, 376]],
			{ w: 0.0076, d: 0.0042, h: 0.0019, end: 0.0006, mat: MAT.epoxy,
				top: print(0.0064, 0.004, '#1a1b1e', '#a8abb0', ['686', '16E'], { size: 0.32 }) });
		// ceramic capacitors, in the sizes and the clusters they come in
		parts([...grid(338, 275, 2, 2, 13, 11), ...grid(530, 592, 1, 2, 0, 13), ...grid(518, 592, 1, 2, 0, 13),
			[308, 530, 1], [318, 490, 1], [333, 490, 1], ...grid(835, 235, 5, 1, 11), [452, 645, 1], [466, 645, 1],
			[482, 660, 1], [698, 630], [698, 646]],
			{ w: 0.0024, d: 0.0015, h: 0.0012, end: 0.0005, mat: MAT.cap });
		// the smallest, by the chip's corners, along the cans and among the coils
		const scattered = [];
		for (const [x, y, w, h, n] of [[484, 288, 12, 30, 6], [670, 286, 14, 30, 6], [484, 470, 12, 34, 7],
			[672, 470, 16, 34, 7], [690, 484, 60, 60, 12], [384, 500, 90, 50, 12], [690, 200, 90, 90, 14],
			[390, 200, 90, 60, 12], [520, 520, 130, 26, 12], [640, 235, 24, 18, 4], [345, 405, 16, 48, 6],
			[715, 405, 14, 48, 8], [800, 340, 34, 30, 5], [800, 425, 34, 30, 5], [630, 620, 20, 24, 5],
			[295, 540, 50, 14, 4], [815, 540, 60, 12, 5]]) {
			for (let i = 0; i < n; i++) scattered.push([x + rand() * w, y + rand() * h, rand() < 0.5]);
		}
		for (const [x, y, cols, rows] of [[352, 138, 5, 4], [400, 140, 7, 3], [770, 74, 6, 5], [850, 74, 6, 5],
			[745, 100, 4, 6], [875, 100, 4, 6], [340, 610, 6, 2], [330, 640, 3, 5], [632, 175, 2, 2], [744, 576, 3, 6],
			[890, 570, 2, 6]]) scattered.push(...grid(x, y, cols, rows, 6.4, 7));
		// none of them over the wires the bytes take
		const nearWire = (x, z, [ax, az], [bx, bz]) => {
			const dx = bx - ax, dz = bz - az,
				t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
			return Math.hypot(x - ax - t * dx, z - az - t * dz) < 0.0026;
		};
		const clear = ([px, py]) => {
			const [x, z] = at(px, py);
			return !Object.values(BUS).some(pts => pts.slice(1).some((p, i) => nearWire(x, z, pts[i], p)));
		};
		const TINY = { w: 0.001, d: 0.0005, h: 0.0005, end: 0.00027, mat: MAT.cap, round: 0.00005 };
		parts([...scattered.filter(clear), ...pads], TINY);
		// round the network's controller
		parts([...grid(655, 110, 6, 1, 7), ...grid(646, 120, 1, 5, 0, 8, 1), ...grid(655, 168, 6, 1, 7)], TINY);
		// the Wi-Fi module under its shield
		const wifi = rect(868, 374, 918, 434);
		box(wifi.w, 0.0016, wifi.d, MAT.can, wifi.x, 0, wifi.z, { round: 0.0003 });
	}

	// ---- the chip: its package, held at the corners by black resin, the two dies and the memory on it, and over them the
	// lid, with what lies under it marked on top, which lifts away as the camera comes in ----
	const lid = new THREE.Group(), faces = new THREE.Group(); // the lid, and the tops of the chips under it
	scene.add(lid, faces);
	faces.position.y = TOP;
	function face(w, d, mat, x, z, { to = faces, y = 0.00006 } = {}) {
		const m = new THREE.Mesh(flat(w, d), mat);
		m.position.set(x, y, z);
		m.receiveShadow = true;
		to.add(m);
	}
	{
		box(SOC.w, 0.001, SOC.d, MAT.substrate, 0, 0, 0);
		const PACKAGE = texture(SOC.w * 4e4, SOC.d * 4e4, (cx, W, H) => {
			cx.fillStyle = '#1d2221';
			cx.fillRect(0, 0, W, H);
			grain(cx, W, H, 40000, 'rgba(255,255,255,0.025)', 'rgba(0,0,0,0.1)');
			cx.translate(W / 2, H / 2);
			cx.scale(40, 40); // in mm
			// the memory's lines, fanned from each package to the die's edge
			cx.lineWidth = 0.07;
			for (const q of [-1, 1]) for (let i = 0; i < 96; i++) {
				const x = (i - 47.5) / 47.5 * 15.8;
				cx.strokeStyle = i % 4 ? '#2b3331' : '#343d3a';
				cx.beginPath();
				cx.moveTo(x, q * 14);
				cx.lineTo(x, q * 12.9);
				cx.lineTo(x * 0.9, q * 10.6);
				cx.stroke();
			}
			cx.strokeStyle = '#2a3130';
			cx.lineWidth = 0.12;
			cx.strokeRect(-18.4, -28.9, 36.8, 57.8);
			// the pads its tester lands on, and the corner marks the machines line up by
			cx.fillStyle = '#9b7d45';
			for (const q of [-1, 1]) for (let i = 0; i < 26; i++) cx.fillRect(-15.9 + i * 1.25, q * 27.4 - 0.2, 0.5, 0.4);
			for (const [x, z] of [[-17.3, -27.6], [17.3, -27.6], [17.3, 27.6]]) {
				cx.beginPath();
				cx.arc(x, z, 0.35, 0, 7);
				cx.fill();
			}
		});
		face(SOC.w, SOC.d, std({ map: PACKAGE, roughness: 0.75, envMapIntensity: 0.1 }), 0, 0, { to: scene, y: 0.00102 });
		for (const s of [-1, 1]) for (const q of [-1, 1]) {
			box(0.0125, 0.0014, 0.0022, MAT.resin, s * (SOC.w / 2 - 0.005), -0.0002, q * (SOC.d / 2 + 0.0006),
				{ round: 0.0007 });
			box(0.0022, 0.0014, 0.0115, MAT.resin, s * (SOC.w / 2 + 0.0006), -0.0002, q * (SOC.d / 2 - 0.0044),
				{ round: 0.0007 });
		}
		for (const [D, map] of [[GPU, GPU_TEX], [CPU, CPU_TEX]]) {
			box(D.w, TOP - 0.001, D.d, MAT.dieSide, D.x, 0.001, D.z);
			face(D.w, D.d, MAT.die(map), D.x, D.z);
		}
		for (const [x, z] of MEM) {
			box(0.0155, TOP - 0.001, 0.0125, MAT.epoxy, x, 0.001, z, { round: 0.0002 });
			face(0.0153, 0.0123, MAT.memory, x, z);
		}
		// the small capacitors beside the dies, in two columns and two rows
		const column = Array.from({ length: 9 }, (_, i) => (i - 4) * 0.0023),
			row = Array.from({ length: 13 }, (_, i) => (i - 6) * 0.0024);
		const caps = [-0.01755, -0.01665].flatMap(x => column.map(z => [x, 0.0012, z, Math.PI / 2]))
			.concat([-1, 1].flatMap(q => row.map(x => [x, 0.0012, q * 0.01212])));
		many(new THREE.BoxGeometry(0.0011, 0.0005, 0.0006), MAT.cap, caps, { cast: false });
		many(new THREE.BoxGeometry(0.0004, 0.0005, 0.0006), MAT.epoxy,
			caps.map(([x, y, z, a]) => [x, y + 0.00003, z, a]), { cast: false });
		box(SOC.w, 0.0012, SOC.d, MAT.lid, 0, LID - 0.0012, 0, { round: 0.0005, to: lid });
		const mark = new THREE.Mesh(flat(SOC.w, SOC.d), MAT.print);
		mark.position.y = LID + 0.00003;
		lid.add(mark);
	}
	// the light a busy core gives: its own circuits over again, added to the die's
	const DARK = new THREE.Color('#000000');
	function lights(D, cores) {
		const { w, d } = cores[0], map = texture(Math.round(w * MM), Math.round(d * MM), cx => {
			cx.scale(MM, MM);
			core(cx, { x: 0, z: 0, w, d }, ['#262626', '#cccccc', '#707070', '#565656']);
		});
		const m = new THREE.InstancedMesh(flat(w / 1000, d / 1000), new THREE.MeshBasicMaterial({ map, transparent: true,
			blending: THREE.AdditiveBlending, depthWrite: false }), cores.length);
		cores.forEach((c, i) => {
			m.setMatrixAt(i, new THREE.Matrix4().makeScale(c.w / w, 1, c.d / d)
				.setPosition(D.x + (c.x + c.w / 2) / 1000, 0.00012, D.z + (c.z + c.d / 2) / 1000));
			m.setColorAt(i, DARK);
		});
		faces.add(m);
		return m;
	}
	const gpuCores = lights(GPU, GPU_CORES), cpuCores = lights(CPU, CPU_CORES);

	// ---- the SSD, a card of flash in its slot, as its controller is on the chip; the second slot stands empty ----
	{
		for (const x of [399, 773]) {
			const r = rect(x - 11, 577, x + 11, 657);
			box(r.w, 0.0042, r.d, MAT.plastic, r.x, 0, r.z, { round: 0.0004 });
		}
		box(SSD.w, 0.001, SSD.d, MAT.card, SSD.x, 0.0026, SSD.z);
		const Y = 0.0036, screw = SSD.x - SSD.w / 2 + 0.0035;
		for (const q of [-1, 1]) {
			const z = SSD.z + q * 0.0066;
			box(0.0098, 0.0012, 0.0106, MAT.pad, SSD.x - 0.0016, Y, z, { round: 0.0002 });
			face(0.0096, 0.0104, MAT.nand, SSD.x - 0.0016, z, { to: scene, y: Y + 0.00122 });
			// a pad that carries the heat off
			box(0.0092, 0.0011, 0.0104, MAT.pad, SSD.x + 0.0104, Y, z, { round: 0.0002 });
		}
		const caps = [-0.0079, 0.0044].flatMap(x =>
			Array.from({ length: 20 }, (_, i) => [SSD.x + x, Y + 0.00025, SSD.z - 0.0114 + i * 0.0012]));
		many(new THREE.BoxGeometry(0.0011, 0.0005, 0.0006), MAT.cap, caps, { cast: false });
		many(new THREE.CylinderGeometry(0.0028, 0.0028, 0.0012, 28), MAT.steel, [[screw, Y + 0.0006, SSD.z]]);
		many(new THREE.CylinderGeometry(0.0011, 0.0011, 0.0001, 6), MAT.hole, [[screw, Y + 0.00122, SSD.z]],
			{ cast: false });
	}

	// ---- the network: Realtek's 10 Gb controller on the board, the jack on a small board of its own, joined by a flat
	// cable, and in it the cable to the Hub's server ----
	parts([[673, 138]], { w: 0.0092, d: 0.0092, h: 0.0009, mat: MAT.epoxy, legs: 20,
		top: print(0.0092, 0.0092, '#191a1e', '#8d9299', ['REALTEK', 'RTL8127APA'], { size: 0.11, dot: true }) });
	box(0.027, 0.0014, 0.019, MAT.edge, JACK.x + 0.0015, -0.0014, JACK.z);
	box(0.0155, 0.012, 0.0165, MAT.jack, JACK.x + 0.003, 0, JACK.z - 0.002, { round: 0.0005 });
	// the springs cut in its shield, and the shield's seam
	many(new THREE.BoxGeometry(0.0016, 0.0001, 0.005), MAT.hole,
		[-1, 1].map(s => [JACK.x + 0.003 + s * 0.0042, 0.01202, JACK.z - 0.0065]), { cast: false });
	many(new THREE.BoxGeometry(0.0154, 0.0001, 0.0002), MAT.hole, [[JACK.x + 0.003, 0.01202, JACK.z + 0.0025]],
		{ cast: false });
	box(0.0125, 0.0004, 0.0058, std({ color: '#1a1b1e', roughness: 0.6 }), 0.0915, 0.0008, -0.0605);
	box(0.003, 0.0014, 0.0078, MAT.plastic, 0.0838, 0, -0.0605);
	// from the jack to the chip, by the network's controller
	const onBoard = pts => pts.map(([x, z]) => [x, 0.0014, z]);
	const INWARD = [[JACK.x - 0.008, 0.0024, -0.0605], ...onBoard(BUS.lan), [NET.x + 0.004, 0.0018, NET.z],
		...onBoard(BUS.net), [CPU.x, TOP + 0.0004, -0.009]];
	const link = hubLink({ hub: HUB, plug: V3(JACK.x + 0.003, 0.006, JACK.z - 0.011),
		ask: INWARD.slice().reverse(), r: 0.0021, sway: 0.032,
		home: () => { since = 0; } });

	// the buses, four lanes each
	const strips = {};
	for (const [bus, pts] of Object.entries(BUS)) {
		const mat = strips[bus] = std({ color: '#50545d', roughness: 0.45, metalness: 0.5 });
		for (let lane = 0; lane < 4; lane++) for (let i = 1; i < pts.length; i++) {
			const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), o = (lane - 1.5) * 0.0009;
			const m = new THREE.Mesh(new THREE.BoxGeometry(L + 0.0004, 0.00004, 0.0004), mat);
			m.position.set((ax + bx) / 2 - (bz - az) / L * o, 0.00005, (az + bz) / 2 + (bx - ax) / L * o);
			m.rotation.y = -Math.atan2(bz - az, bx - ax);
			scene.add(m);
		}
	}

	// ---- what the memory holds, a cube a GiB: beside the board, the chip's four packages drawn out from under its lid,
	// and on the packages themselves. Addresses go round all four, so what is held is spread over them ----
	const aside = new THREE.Group(), jackName = new THREE.Group(); // both come out as the case lifts
	scene.add(aside, jackName);
	{
		const mat = std({ color: '#0b0d11', roughness: 0.7 }), side = 4 * CUBE + 0.0014;
		for (let p = 0; p < 4; p++) {
			box(side, 0.0012, side, mat, TRAY.x, -0.0016, TRAY.z + (p - 1.5) * TRAY.gap, { round: 0.0003, to: aside });
		}
	}
	lettering('MEMORY', [TRAY.x, 0.0004, TRAY.z + 0.0585], 0.0066, { to: aside });
	lettering('IN THE CHIP', [TRAY.x, 0.0004, TRAY.z + 0.0655], 0.0042,
		{ ink: 'rgba(232, 236, 228, 0.55)', to: aside });
	lettering('SSD', [SSD.x, 0.0006, SSD.z + 0.0168], 0.0062);
	lettering('NETWORK', [JACK.x + 0.0005, 0.0004, JACK.z + 0.0165], 0.0066, { to: jackName });
	const GIBS = 64, EDGE = 0.0049, CELL = 0.0015;
	const cubes = new THREE.InstancedMesh(new RoundedBoxGeometry(EDGE, EDGE, EDGE, 2, 0.0004), MAT.cube, GIBS);
	const cells = new THREE.InstancedMesh(new RoundedBoxGeometry(CELL, CELL / 3, CELL, 2, 0.0001), MAT.cube, GIBS);
	cubes.castShadow = true;
	aside.add(cubes);
	scene.add(cells);
	const KIND = { weights: ['Weights', '#2a78d6'], adam: ['Adapters, Adam', '#eb6834'],
		acts: ['Activations, estimated', '#1baf7a'] };
	function fillTray(held) {
		const kinds = Object.keys(KIND).filter(kind => held[kind]), put = new THREE.Matrix4(), tint = new THREE.Color();
		// each cube's kind, and how much of it is filled
		const list = kinds.flatMap(kind =>
			Array.from({ length: Math.ceil(held[kind]) }, (_, i) => ({ kind, full: Math.min(1, held[kind] - i) })));
		for (let i = 0; i < GIBS; i++) {
			const { kind, full = 1 } = list[i] || {}, p = i % 4, slot = Math.floor(i / 4), [x, z] = MEM[p];
			const wide = Math.max(0.16, full), high = kind ? 1 : 0.1;
			// filled from its left
			const stand = (mesh, x, y, z, edge, tall, bare) => {
				mesh.setMatrixAt(i, put.makeScale(wide, high, 1)
					.setPosition(x - edge / 2 * (1 - wide), y + tall / 2 * high, z));
				mesh.setColorAt(i, tint.set(kind ? KIND[kind][1] : bare));
			};
			stand(cubes, TRAY.x + (slot % 4 - 1.5) * CUBE, -0.0004,
				TRAY.z + (p - 1.5) * TRAY.gap + (Math.floor(slot / 4) - 1.5) * CUBE, EDGE, EDGE, '#272d38');
			stand(cells, x + (slot % 8 - 3.5) * 0.00175, TOP + 0.00002, z + Math.floor(slot / 8) * 0.00175 - 0.0027,
				CELL, CELL / 3, '#24262c');
		}
		for (const mesh of [cubes, cells]) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
		legend.innerHTML = '<b>a cube a GiB, of ' + GIBS + '</b>' + kinds.map(kind =>
			'<span><i style="background:' + KIND[kind][1] + '"></i>' + KIND[kind][0] + '</span>').join('');
	}

	// ---- the Mac Studio's own case, 197 mm square and 95 high, a little larger here, as the jack stands out from the
	// board further than it does in life: one piece of aluminium, two USB-C ports and a card slot at the front, and its
	// light ----
	const CASE = { x: 0.0175, z: -0.001, w: 0.21, h: 0.101, r: 0.036 };
	function drawCase(to) {
		const E = 0.0028; // its edge, rounded off
		const rounded = (w, h, r) => {
			const s = new THREE.Shape(), a = w / 2 - r, b = h / 2 - r;
			s.moveTo(-a, -h / 2);
			for (const [x, y, from] of [[a, -b, -0.5], [a, b, 0], [-a, b, 0.5], [-a, -b, 1]]) {
				s.absarc(x, y, r, from * Math.PI, (from + 0.5) * Math.PI, false);
			}
			return s;
		};
		const body = new THREE.Mesh(new THREE.ExtrudeGeometry(rounded(CASE.w - 2 * E, CASE.w - 2 * E, CASE.r - E),
			{ depth: CASE.h - 2 * E, bevelSize: E, bevelThickness: E, bevelSegments: 5, curveSegments: 28 })
			.rotateX(-Math.PI / 2), std({ color: '#909296', metalness: 0.85, roughness: 0.36, envMapIntensity: 0.85 }));
		body.position.set(CASE.x, FLOOR_Y + E + 0.0008, CASE.z);
		body.castShadow = body.receiveShadow = true;
		const mark = markOn(APPLE, 0.05, '#1c1d20');
		mark.rotation.x = -Math.PI / 2;
		mark.position.set(CASE.x, FLOOR_Y + CASE.h + 0.001, CASE.z);
		to.add(body, mark);
		const dark = std({ color: '#0b0c0e', roughness: 0.6 }), glow = new THREE.MeshBasicMaterial({ color: '#e8ebf0' });
		for (const [x, w, h, mat] of [[-0.066, 0.0098, 0.0036, dark], [-0.047, 0.0098, 0.0036, dark],
			[-0.019, 0.0265, 0.003, dark], [0.066, 0.0022, 0.0022, glow]]) {
			const port = new THREE.Mesh(new THREE.ShapeGeometry(rounded(w, h, h / 2 - 0.00001), 10), mat);
			port.position.set(CASE.x + x, FLOOR_Y + 0.037, CASE.z + CASE.w / 2 + 0.0002);
			to.add(port);
		}
	}
	// seen so that its foot, its middle and the Hub's server behind it stand where the H100's do
	const shell = machineCase({ build: drawCase, at: V3(0.026, 0.02, -0.048), far: 1.08, az: -0.5, el: 0.56,
		lift: 0.13, away: 0.5 });
	// what comes out from under it as it lifts
	function reveal() {
		const out = 1 - shell.seen;
		aside.position.set(0.08 * (1 - out), -0.012 * (1 - out), 0);
		aside.visible = out > 0.3;
		jackName.visible = out > 0.7;
	}
	reveal();

	// ---- the bytes: the ways they go, as paths, lit in their colour while a line sends them that way ----
	const HUE = { net: ROLE.Network, ssd: ROLE.SSD, save: ROLE.SSD, gpu: ROLE.Memory };
	const WAYS = {};
	{
		const up = TOP + 0.0004, FLASH = [SSD.x + 0.004, 0.0056, SSD.z];
		const ways = {
			// in by the cable, through the network's controller to the chip, and out to the SSD to be kept
			net: [[...link.inward, ...INWARD, [0.0181, up, -0.009], [0.0181, up, 0.012],
				...onBoard(BUS.ssd).reverse(), FLASH]],
			// to the memory under the die, and past the CPU's cores to the memory over it
			ssd: [[[0.0085, up, 0.0195]], [[0.0181, up, 0.0125], [0.0181, up, -0.0125], [0.0085, up, -0.0195]]]
				.map(end => [FLASH, ...onBoard(BUS.ssd), [CPU.x, up, 0.012], ...end]),
			// and from the one by the CPU out to the SSD
			save: [[[0.0085, up, 0.0195], [CPU.x, up, 0.012], ...onBoard(BUS.ssd).reverse(), FLASH]],
			// to the GPU and back, in turn
			gpu: [-1, 1].flatMap(r => [-0.0125, -0.008, -0.003, 0.0026].map((x, i) => {
				const ends = [[x, up, r * 0.0195], [x, up, r * 0.0045]];
				return i % 2 ? ends.reverse() : ends;
			})),
		};
		for (const [way, list] of Object.entries(ways)) WAYS[way] = list.map(pts => {
			const path = new THREE.CurvePath();
			for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(V3(...pts[i - 1]), V3(...pts[i])));
			return path;
		});
	}
	// the ways that go by the SSD
	const BY_SSD = new Set(['net', 'ssd', 'save']);
	const pellets = balls(600);
	// the download is written to memory by the network's controller, and from there to the SSD by the SSD's, which is on
	// the chip
	const ON_CHIP = { at: [CPU.x - 0.0015, LID, 0.0095] };
	const dma = dmaView({ unit: 0.0008, pace: 0.07, hue: way => HUE[way],
		engines: { net: [{ at: [NET.x, 0.0012, NET.z] }, ON_CHIP], ssd: [ON_CHIP], save: [ON_CHIP] } });

	// ---- the script, and what each line of it does ----
	const CODE = `import mlx.core as mx
import mlx.nn as nn
import mlx.optimizers as optim
import numpy as np
from mlx.utils import tree_flatten
from mlx_lm import load
from mlx_lm.tuner.utils import linear_to_lora_layers


def loss_fn(model, inputs, targets):
    logits = model(inputs).astype(mx.float32)
    return nn.losses.cross_entropy(logits, targets, reduction="mean")


def main():
    model, _ = load("meta-llama/Llama-3.2-1B")
    model.freeze()
    lora = {"rank": 8, "scale": 20.0, "dropout": 0.0}
    linear_to_lora_layers(model, 16, lora)

    optimizer = optim.Adam(learning_rate=1e-5)
    loss_and_grad = nn.value_and_grad(model, loss_fn)
    tokens = np.memmap("tokens.bin", dtype=np.uint32, mode="r")

    model.train()
    for step in range(1000):
        at = np.random.randint(0, len(tokens) - 1025, size=4)
        batch = mx.array(np.stack([tokens[i : i + 1025] for i in at]))
        inputs, targets = batch[:, :-1], batch[:, 1:]

        loss, grads = loss_and_grad(model, inputs, targets)
        optimizer.update(model, grads)
        mx.eval(model.trainable_parameters(), optimizer.state, loss)
        if step % 100 == 0:
            print(f"step {step}: loss {loss.item():.3f}")

    adapters = dict(tree_flatten(model.trainable_parameters()))
    mx.save_safetensors("adapters.safetensors", adapters)


if __name__ == "__main__":
    main()`.split('\n');
	const lineOf = start => CODE.findIndex(l => l.trim().startsWith(start));
	// the timeline's rows; its end, and where its step begins and is over. Time is not to scale
	const LANES = ['Network', 'SSD', 'CPU', 'Recorded', 'GPU'], END = 49.6, STEP = 22.6, AFTER = 46;
	// a stop, one to each line python runs: the line, by how it starts; its name; what the CPU and the GPU are at; the
	// ways bytes go; whether MLX only records it, and whether it is in the step, or after the loop; its bars, as [lane,
	// from, to, name]; what the memory holds after it, in GiB; and what it does, in words. load() is in two parts, the
	// download and the read after it, when the CPU is at `then`
	const WEIGHTS = { weights: 2.302 }, TRAINED = { ...WEIGHTS, adam: 0.063 };
	const STOPS = [
		{ at: 'import mlx.core', short: 'python train_mlx.py', cpu: 'runs the script', bars: [['CPU', 0, 0.3]], held: {},
			text: 'Python starts and imports MLX. Nothing is on the GPU yet.' },
		{ at: 'import mlx.nn', short: 'import mlx.nn', cpu: 'runs the imports', bars: [['CPU', 0.3, 0.6]], held: {},
			text: 'MLX’s layers and its losses.' },
		{ at: 'import mlx.optimizers', short: 'import mlx.optimizers', cpu: 'runs the imports', bars: [['CPU', 0.6, 0.9]],
			held: {}, text: 'MLX’s optimisers, Adam among them.' },
		{ at: 'import numpy', short: 'import numpy', cpu: 'runs the imports', bars: [['CPU', 0.9, 1.2]], held: {},
			text: 'NumPy, which opens the token file.' },
		{ at: 'from mlx.utils', short: 'import tree_flatten', cpu: 'runs the imports', bars: [['CPU', 1.2, 1.35]],
			held: {}, text: 'A helper that names every array of a model, for saving them.' },
		{ at: 'from mlx_lm import', short: 'import load', cpu: 'runs the imports', bars: [['CPU', 1.35, 1.5]], held: {},
			text: 'mlx_lm, which has the code of the model.' },
		{ at: 'from mlx_lm.tuner', short: 'import linear_to_lora_layers', cpu: 'runs the imports',
			bars: [['CPU', 1.5, 1.8]], held: {}, text: 'Its part for fine-tuning, which has LoRA.' },
		{ at: 'def loss_fn', short: 'def loss_fn()', cpu: 'defines loss_fn', bars: [['CPU', 1.8, 2.1]], held: {},
			text: 'Defines loss_fn(). Its body runs only when the step calls it.' },
		{ at: 'def main', short: 'def main()', cpu: 'defines main', bars: [['CPU', 2.1, 2.4]], held: {},
			text: 'Defines main(). Its body runs only when the foot of the file calls it.' },
		{ at: 'if __name__', short: '__name__ == "__main__"', cpu: 'checks it', bars: [['CPU', 2.4, 2.7]], held: {},
			text: 'True, as the file runs as the program, so main() is called.' },
		{ at: 'main()', short: 'main()', cpu: 'calls main()', bars: [['CPU', 2.7, 3]], held: {},
			text: 'Calls main(), and the debugger steps into it.' },
		{ at: 'model, _ = load', short: 'load()', cpu: 'downloads it', then: 'reads it in', ways: ['net', 'ssd'],
			bars: [['Network', 3, 11], ['SSD', 4, 12], ['SSD', 12, 17], ['CPU', 3, 4], ['CPU', 12, 17, 'waits']],
			held: WEIGHTS, text: 'The first run downloads 2.3 GiB to the SSD, then reads it into memory, once. The SSD’s '
				+ 'controller, on the chip, writes it there by itself (DMA). The GPU uses it where it lies, so the script '
				+ 'has no .to(device).' },
		{ at: 'model.freeze', short: 'model.freeze()', cpu: 'marks the weights', bars: [['CPU', 17, 18]], held: WEIGHTS,
			text: 'The pretrained weights take no gradients. Only the adapters will.' },
		{ at: 'lora =', short: 'lora', cpu: 'sets the adapters', bars: [['CPU', 18, 18.5]], held: WEIGHTS,
			text: 'The adapters’ rank and scale, in a dictionary.' },
		{ at: 'linear_to_lora', short: 'linear_to_lora_layers()', cpu: 'records adapters', rec: true,
			bars: [['CPU', 18.5, 19.5], ['Recorded', 18.5, 19.5]], held: WEIGHTS,
			text: 'A rank 8 adapter beside each of the 7 linear layers in all 16 blocks, 5.6 million weights. Their first '
				+ 'values are recorded and not worked out.' },
		{ at: 'optimizer =', short: 'optim.Adam()', cpu: 'sets it up', bars: [['CPU', 19.5, 20.3]], held: WEIGHTS,
			text: 'Adam, over the adapters alone.' },
		{ at: 'loss_and_grad =', short: 'nn.value_and_grad()', cpu: 'wraps loss_fn', bars: [['CPU', 20.3, 21.1]],
			held: WEIGHTS, text: 'A function that gives the loss and the gradients of whatever trains.' },
		{ at: 'tokens =', short: 'np.memmap()', cpu: 'opens the file', bars: [['CPU', 21.1, 21.9]], held: WEIGHTS,
			text: 'The token file is mapped. Its pages are read as they are touched.' },
		{ at: 'model.train', short: 'model.train()', cpu: 'sets a flag', bars: [['CPU', 21.9, 22.6]], held: WEIGHTS,
			text: 'Training mode.' },
		{ at: 'for step', short: 'for step', cpu: 'starts step 0', step: true, bars: [['CPU', 22.6, 22.9]], held: WEIGHTS,
			text: 'The loop runs on the CPU.' },
		{ at: 'at = np', short: 'np.random.randint()', cpu: 'picks 4 places', step: true, bars: [['CPU', 22.9, 23.2]],
			held: WEIGHTS, text: 'Where in the file each of the four samples starts, at random.' },
		{ at: 'batch =', short: 'mx.array(batch)', cpu: 'copies 4 samples', ways: ['ssd'], step: true,
			bars: [['SSD', 23.2, 23.8], ['CPU', 23.2, 24.2]], held: WEIGHTS,
			text: 'Four samples of 1,025 tokens, copied into an MLX array. Both the CPU and the GPU can read it.' },
		{ at: 'inputs, targets', short: 'inputs, targets', cpu: 'records two slices', rec: true, step: true,
			bars: [['CPU', 24.2, 25], ['Recorded', 24.2, 25]], held: WEIGHTS, text: 'Two slices, recorded.' },
		{ at: 'loss, grads', short: 'loss_and_grad()', cpu: 'records both passes', rec: true, step: true,
			bars: [['CPU', 25, 28.4], ['Recorded', 25, 26.7], ['Recorded', 26.7, 28.4]], held: WEIGHTS,
			text: 'The line returns at once with a loss and gradients that have no values yet. Both passes are recorded, '
				+ 'and the GPU is idle.' },
		{ at: 'optimizer.update', short: 'optimizer.update()', cpu: 'records the update', rec: true, step: true,
			bars: [['CPU', 28.4, 29.6], ['Recorded', 28.4, 29.6]], held: WEIGHTS,
			text: 'The adapters’ new values, recorded on top of the two passes. Still nothing has run.' },
		{ at: 'mx.eval', short: 'mx.eval()', cpu: 'waits', gpu: 'runs all of it', ways: ['gpu'], step: true,
			bars: [['CPU', 29.6, 30.2], ['CPU', 30.2, 45, 'waits'], ['GPU', 30.2, 35.4, 'forward'],
				['GPU', 35.4, 43.8, 'backward'], ['GPU', 43.8, 45, 'Adam']], held: { ...TRAINED, acts: 4.6 },
			text: 'Everything recorded runs now, in one go on the GPU, which reads the weights where the CPU put them. The '
				+ 'CPU waits for it.' },
		{ at: 'if step', short: 'step % 100', cpu: 'checks the step', step: true, bars: [['CPU', 45, 45.5]], held: TRAINED,
			text: 'Step 0 is one that prints.' },
		{ at: 'print(f', short: 'loss.item()', cpu: 'prints the loss', step: true, bars: [['CPU', 45.5, 46]], held: TRAINED,
			text: 'The loss already has its value. Had it not, item() would have run what it needs.' },
		{ at: 'adapters =', short: 'tree_flatten()', cpu: 'names the adapters', after: true, bars: [['CPU', 46, 46.6]],
			held: TRAINED,
			text: 'The loop is over, cut here to its first step. The adapters alone are kept, each by its name.' },
		{ at: 'mx.save', short: 'mx.save_safetensors()', cpu: 'writes the file', ways: ['save'], after: true,
			bars: [['SSD', 46.6, 49.6], ['CPU', 46.6, 49.6]], held: TRAINED, text: 'The adapters go from memory to the SSD, '
				+ '22.5 MB in fp32. The pretrained weights have not changed, so they are not written again.' },
	].map(s => ({ ...s, line: lineOf(s.at) }));
	const FINAL = STOPS.length - 1;
	const phase = s => (s.step ? 'step 0' : s.after ? 'after the loop' : 'before the loop');
	// the stop; the seconds since it was taken or its download came home, and whether its read has begun
	let k = 0, since = 0, reading = false;
	const cur = () => STOPS[k];
	// the way bytes go now, if any: none while the request for a download is on its way out
	const wayNow = () => (cur().ways && link.stage !== 'ask' ? cur().ways[reading ? 1 : 0] : undefined);

	// ---- the editor ----
	{
		const { hl } = devicePython();
		let depth = 0;
		$('.trn-code').innerHTML = CODE.map((text, i) => {
			const line = hl(text, depth), stop = STOPS.findIndex(s => s.line === i);
			depth = line.depth;
			return '<li data-line="' + i + '"' + (stop < 0 ? '' : ' data-stop="' + stop + '"') + '><span>' + (i + 1)
				+ '</span><i></i><code>' + (line.html || ' ') + '</code></li>';
		}).join('');
	}

	// ---- the labels: over the board the GPU and the CPU, and while bytes come in the part that writes them to memory by
	// itself, the network's controller beside the CPU and the SSD's, on the chip, under the board; and at the Hub's server
	// the files it holds ----
	const wires = $('.trn-wires'), tagBox = $('.trn-tags'), over = $('.trn-over');
	function tag(html, pos) {
		const el = document.createElement('div');
		el.className = 'trn-tag';
		el.innerHTML = html;
		tagBox.append(el);
		return { el, pos: V3(...pos) };
	}
	// where a label's line ends, and how far from there the edge of its DMA block is
	const TAGS = {
		gpu: tag('', [GPU.x, LID, -0.0084]),
		cpu: tag('', [CPU.x, LID, -0.0082]),
		net: { ...tag('', [NET.x + 0.003, 0.001, NET.z]), edge: V3(0.006, 0, -0.0042) },
		ssd: { ...tag('', [CPU.x - 0.004, LID, 0.0103]), edge: V3(0, 0, 0.0042) },
	};
	const AT_HUB = [
		tag('huggingface.co<em>meta-llama/Llama-3.2-1B</em>', [HUB.x - 0.02, FLOOR_Y + HUB.h, HUB.z - 0.02]),
		tag('model.safetensors<em>2.47 GB</em>', [HUB.x + 0.075, 0.01, HUB.z + HUB.d / 2]),
		tag('config.json, tokenizer.json', [HUB.x + 0.045, -0.017, HUB.z + HUB.d / 2]),
	];
	const P = new THREE.Vector3();
	function onScreen(p) {
		P.copy(p).project(camera);
		return [(P.x + 1) / 2 * view.clientWidth, (1 - P.y) / 2 * view.clientHeight];
	}
	// a label's line to its part, and a dot on the part
	const QUIET = 'rgba(255, 255, 255, 0.45)';
	const wire = (x0, y0, [x, y], ink, opacity) => '<g opacity="' + opacity + '" stroke="' + ink + '" fill="' + ink
		+ '"><path stroke-width="0.9" d="M' + x0 + ' ' + y0 + 'L' + x + ' ' + y + '"/><circle stroke="none" cx="' + x
		+ '" cy="' + y + '" r="2.4"/></g>';
	function place() {
		const home = (1 - smooth(0, 0.1, link.at)) * shell.shown, there = smooth(0.9, 1, link.at);
		const close = level === 'chip' && link.at < 0.5;
		tagBox.classList.toggle('square', link.at < 0.5);
		view.classList.toggle('close', close);
		legend.style.visibility = home ? 'visible' : 'hidden';
		wires.innerHTML = trayLines(home) + hubLabels(there) + boardLabels(home);
		const near = link.at > 0.5 ? 'hub' : shell.shut ? 'machine' : level;
		for (const b of crumbs.children) exePress(b, b.dataset.level === near);
	}
	// the blocks drawn out of the chip, a line from corner to corner at either end
	function trayLines(home) {
		if (!home || level === 'chip') return '';
		const lines = [-1, 1].map(s => {
			const from = onScreen(V3(TRAY.x + 2 * CUBE + 0.001, 0, TRAY.z + s * (1.5 * TRAY.gap + 2 * CUBE))),
				to = onScreen(V3(-SOC.w / 2, LID, s * SOC.d / 2));
			return 'M' + from.join(' ') + 'L' + to.join(' ');
		});
		return '<path opacity="' + home + '" fill="none" stroke="rgba(255, 255, 255, 0.28)" stroke-width="0.9" d="'
			+ lines.join('') + '"/>';
	}
	// the server's name at the left over it, and its files at the right, level with their drives
	function hubLabels(there) {
		for (const { el } of AT_HUB) {
			el.style.visibility = there ? 'visible' : 'hidden';
			el.style.opacity = there;
		}
		if (!there) return '';
		return AT_HUB.map(({ el, pos }, i) => {
			const [x, y] = onScreen(pos), left = i ? view.clientWidth - el.offsetWidth - 14 : 14,
				top = i ? y - 9 + (i - 1) * 14 : 36;
			el.style.left = left + 'px';
			el.style.top = top + 'px';
			return wire(i ? left - 4 : x, i ? top + 9 : top + el.offsetHeight, [x, y], QUIET, there);
		}).join('');
	}
	function boardLabels(home) {
		const s = cur(), way = s.ways && s.ways[reading ? 1 : 0];
		const does = (what, ink) => '<em' + (ink ? ' style="color:' + ink + '"' : '') + '>' + what + '</em>';
		const says = {
			gpu: ['GPU' + (s.gpu ? does(s.gpu) : does('idle', '#8e9792')), s.gpu ? ROLE.GPU : QUIET],
			cpu: ['CPU' + does(reading ? s.then : s.cpu), '#ffffff'],
			net: [way === 'net' ? 'Network controller' : '', ROLE.Network],
			ssd: [BY_SSD.has(way) ? 'SSD controller' : '', ROLE.SSD],
		};
		// where the edges of the board, or of the chip up close, are on the screen
		const edge = level === 'chip' ? SOC.d / 2 : 0.0845,
			[far, near] = [-edge, edge].map(z => onScreen(V3(0, 0, z))[1]);
		let lines = '', right = 0;
		for (const [name, { el, pos, edge: beside }] of Object.entries(TAGS)) {
			const [html, ink] = says[name];
			el.innerHTML = html;
			const w = el.offsetWidth, h = el.offsetHeight, under = name === 'ssd',
				[x, y] = onScreen(beside ? pos.clone().addScaledVector(beside, blockScale()) : pos);
			const shown = html && home && y > 60;
			el.style.opacity = home;
			el.style.visibility = shown ? 'visible' : 'hidden';
			if (!shown) continue;
			const left = name === 'gpu' ? x - w + 16 : name === 'net' ? Math.max(x - 12, right + 8) : x - 12;
			// clear of the key above and of the line's panel below
			const top = under ? Math.min(near + 4, over.offsetTop - h - 4)
				: Math.max(legend.offsetHeight + 14, far - 10 - h);
			el.style.left = left + 'px';
			el.style.top = top + 'px';
			right = left + w;
			lines += wire(Math.max(x, left + 12), under ? top : top + h, [x, y], ink, home);
		}
		return lines;
	}

	// ---- the timeline: what MLX records drawn open, and the GPU's work in full once mx.eval() asks for it ----
	function drawLanes() {
		const { cx, W, H } = fitCanvas($('.trn-lanes')), LEFT = 82, TOP_Y = 20, ROW = 17,
			X = v => LEFT + (W - LEFT - 14) * v / END, foot = TOP_Y + LANES.length * ROW, s = cur();
		cx.textBaseline = 'middle';
		cx.font = '9px ' + MONO;
		cx.fillStyle = 'rgba(232, 235, 231, 0.035)';
		cx.fillRect(X(STEP), TOP_Y - 6, X(AFTER) - X(STEP), foot - TOP_Y + 6);
		LANES.forEach((lane, i) => {
			const y = TOP_Y + (i + 0.5) * ROW;
			cx.fillStyle = 'rgba(232, 235, 231, 0.55)';
			cx.fillText(lane.toUpperCase(), 12, y);
			cx.fillStyle = 'rgba(232, 235, 231, 0.07)';
			cx.fillRect(LEFT, y, W - LEFT - 14, 1);
		});
		cx.fillStyle = 'rgba(232, 235, 231, 0.4)';
		cx.fillText('BEFORE THE LOOP', X(0), 9);
		cx.fillText('STEP 0', X(STEP) + 4, 9);
		cx.fillText('not to scale', 12, H - 8);
		STOPS.forEach((t, j) => t.bars.forEach(([lane, from, to, name]) => {
			const x = X(from), y = TOP_Y + LANES.indexOf(lane) * ROW + 4, w = X(to) - 1.5 - x, h = ROW - 8;
			// the line's own, and as the GPU runs what the step recorded, that too
			cx.globalAlpha = j === k || (lane === 'Recorded' && s.gpu && t.step) ? 1 : 0.28;
			cx.fillStyle = cx.strokeStyle = lane === 'Recorded' ? ROLE.GPU : ROLE[lane];
			if (lane === 'Recorded' || name === 'waits') cx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
			else cx.fillRect(x, y, w, h);
			if (lane === 'GPU' && cx.measureText(name).width + 6 < w) {
				cx.fillStyle = '#14171b';
				cx.fillText(name, x + 4, y + h / 2 + 0.5);
			}
		}));
		cx.globalAlpha = 1;
		cx.fillStyle = '#ffffff';
		cx.fillRect(Math.round(X(s.bars[0][1])), TOP_Y - 6, 1, foot - TOP_Y + 8);
	}

	// ---- a line taken: the editor, the panels, the picture ----
	function hold(held) {
		const sum = Object.values(held).reduce((a, b) => a + b, 0);
		$('.trn-panel small').textContent = !sum ? 'nothing yet'
			: (held.acts ? 'about ' : '') + sum.toFixed(1) + ' GiB of ' + GIBS + ', one copy for both';
		fillTray(held);
	}
	const swatch = $('[data-out="swatch"]'), seek = $('[data-out="at"]'), ends = exeEnds(root);
	let speed = 1, playing = null;
	// played fast, or with less motion asked for, a download leaves the camera at our machine
	const strolls = s => s.then && !REDUCED && speed < 4;
	function tell() {
		say(exeState(!!playing, k === FINAL) + ' · ' + cur().short + (cur().step || cur().after ? ', ' + phase(cur()) : ''));
	}
	function show() {
		const s = cur();
		since = 0;
		reading = false;
		dirty = true;
		link.start(strolls(s));
		for (const li of $$('.trn-code li')) {
			const on = +li.dataset.line === s.line;
			li.classList.toggle('on', on);
			li.classList.toggle('head', on);
		}
		const box = $('.trn-text'), row = $('[data-line="' + s.line + '"]').offsetTop;
		if (row < box.scrollTop + 20 || row > box.scrollTop + box.clientHeight - 40) {
			box.scrollTop = row - box.clientHeight / 2;
		}
		const when = s.step || s.after ? phase(s) : 'setup';
		seek.textContent = 'line ' + (s.line + 1) + ' · ' + when + ' · ' + (k + 1) + ' of ' + STOPS.length;
		seek.style.setProperty('--at', k / FINAL * 100 + '%');
		ends(k === 0, k === FINAL);
		hold(s.then ? {} : s.held);
		$('[data-out="where"]').textContent = 'Python Debugger  ·  ' + phase(s);
		$('[data-out="lncol"]').textContent = 'Ln ' + (s.line + 1) + '    Python 3.12';
		$('[data-out="short"]').textContent = s.short;
		swatch.style.background = s.gpu ? ROLE.GPU : s.ways ? HUE[s.ways[0]] : 'transparent';
		swatch.style.boxShadow = s.rec ? 'inset 0 0 0 1.5px ' + ROLE.GPU : '';
		$('[data-out="time"]').textContent = s.rec ? 'recorded' : '';
		$('[data-out="text"]').textContent = s.text;
		drawLanes();
		tell();
	}
	function go(i) {
		k = Math.max(0, Math.min(FINAL, i));
		shell.lift();
		flyTo(cur().gpu ? 'chip' : 'board'); // in to the chip while the GPU works, as train.py's camera goes
		show();
	}
	const WATCH = 4.8; // seconds the bytes of each way are watched for, a download's before its read begins
	// Run: a line that moves bytes long enough to watch them go, and a download its trip as well
	function dwell() {
		const s = cur(), time = s.ways ? s.ways.length * WATCH * 1000 : s.rec ? 3000 : 1500;
		return (time + (strolls(s) ? link.span * 1000 : 0)) / speed;
	}
	function play(on = !playing) {
		clearTimeout(playing);
		playing = null;
		if (on) {
			if (k === FINAL) go(0);
			const tick = () => {
				if (!root.isConnected || k === FINAL) return play(false);
				go(k + 1);
				playing = setTimeout(tick, dwell());
			};
			playing = setTimeout(tick, 500);
		}
		exeRunning($('[data-act="run"]'), on);
		tell();
	}
	function explain() {
		const open = hudPanel.classList.toggle('open');
		$('[data-act="explain"]').setAttribute('aria-expanded', open);
		dirty = true;
	}
	function timeline() {
		root.classList.toggle('bare');
		resize();
	}
	// a step by hand pauses a run
	function step(to) {
		play(false);
		go(to);
	}
	const ACT = { run: () => play(), start: () => step(0), back: () => step(k - 1), next: () => step(k + 1),
		end: () => step(FINAL), explain };
	for (const b of $$('[data-act]')) b.addEventListener('click', () => ACT[b.dataset.act]());
	for (const li of $$('[data-stop]')) li.addEventListener('click', () => step(+li.dataset.stop));
	const KEYS = { ' ': 'run', F5: 'run', ArrowRight: 'next', F10: 'next', ArrowLeft: 'back', Home: 'start', End: 'end',
		e: 'explain', E: 'explain' };
	root.addEventListener('keydown', e => {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		// a focused button takes its own Space and Enter
		if ((e.key === ' ' || e.key === 'Enter') && e.target.closest('button')) return;
		const act = e.key === 't' || e.key === 'T' ? timeline : ACT[KEYS[e.key]];
		if (!act) return;
		e.preventDefault();
		act();
	});
	exeSpeed($('[data-in="speed"]'), speed, v => { speed = v; }, [0.25, 0.5, 1, 2, 4]);
	exeSeekBar(seek, share => step(Math.round(share * FINAL)));

	// ---- the camera, from straight above: the board, or the chip close to. `dist` goes to `goal` by itself, and `turn` is
	// how far a drag has turned the view, let go as the camera flies ----
	const DOWN = Math.PI / 2 - 0.001; // a hair off, as lookAt needs a way up
	const NEAR = { board: { d: 0.59, x: 0.0025, z: -0.004 }, chip: { d: 0.185, x: 0, z: 0 } };
	let level = 'board', dist = NEAR.board.d, goal = dist, turn = { az: 0, el: 0 }, letGo = false, drag = null;
	const look = V3(NEAR.board.x, 0, NEAR.board.z);
	function flyTo(to) {
		level = to;
		goal = NEAR[to].d;
		letGo = true;
		dirty = true;
	}
	const SCALE = { hub: 'the server the model is downloaded from', machine: 'the Mac Studio with its case on',
		board: 'its logic board', chip: 'the M5 Max, its lid off' };
	const crumbs = $('.trn-crumbs');
	crumbs.innerHTML = Object.entries(SCALE).map(([to, title]) =>
		'<button type="button" data-level="' + to + '" title="' + title + '">' + to + '</button>').join('');
	for (const b of crumbs.children) b.addEventListener('click', () => {
		const to = b.dataset.level;
		link.go(to === 'hub');
		if (to === 'machine') shell.close();
		else shell.lift();
		if (to !== 'hub') flyTo(to === 'chip' ? 'chip' : 'board');
	});
	canvas.addEventListener('wheel', e => {
		e.preventDefault();
		if (link.at) return; // away from our machine, which the zoom is of
		shell.lift();
		goal = dist = Math.max(0.16, Math.min(0.9, dist * Math.exp(e.deltaY * 0.0022)));
	}, { passive: false });
	canvas.addEventListener('pointerdown', e => {
		drag = { x: e.clientX, y: e.clientY, ...turn };
		letGo = false;
		canvas.setPointerCapture(e.pointerId);
		view.classList.add('drag');
	});
	canvas.addEventListener('pointermove', e => {
		if (!drag) return;
		turn = { az: drag.az - (e.clientX - drag.x) * 0.006,
			el: Math.max(0.3 - DOWN, Math.min(0, drag.el + (e.clientY - drag.y) * 0.006)) };
	});
	for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => {
		drag = null;
		view.classList.remove('drag');
		// a slip of the mouse squares itself
		letGo = Math.abs(turn.az) < 0.05 && turn.el > -0.05;
	});
	canvas.addEventListener('dblclick', () => { letGo = true; });

	// what stands over the picture: its key at the top, and at its foot the timeline and the line's panel over that
	const HEAD = 24, KEYS_H = 50, PANEL = 40;
	let foot = 0;
	function resize() {
		const w = view.clientWidth, h = view.clientHeight;
		if (!w || !h) return;
		foot = parseFloat(getComputedStyle(view).getPropertyValue('--foot')) || 0;
		// the board whole, clear of both, in a short window too
		const was = NEAR.board.d;
		NEAR.board.d = Math.max(0.59, 0.37 * h / (h - foot - PANEL - KEYS_H));
		if (goal === was) goal = NEAR.board.d;
		if (dist === was) dist = NEAR.board.d;
		picture.resize(w, h);
		drawLanes();
		dirty = true;
	}
	function aim(dt) {
		const ease = 1 - Math.exp(-dt * 3.4), W = view.clientWidth, H = view.clientHeight, to = NEAR[level];
		dist += (goal - dist) * ease;
		if (letGo) turn = { az: turn.az * (1 - ease), el: turn.el * (1 - ease) };
		// the lid lifts away on the way in, its shadow with it
		const off = Math.max(0, Math.min(1, (0.46 - dist) / 0.16));
		if (lid.position.y !== off * 0.02) dirty = true;
		lid.position.y = off * 0.02;
		lid.visible = off < 1;
		MAT.lid.opacity = MAT.print.opacity = 1 - off;
		// the middle of the room between the key and the line's panel, rather than of the pane
		const pixel = 2 * dist * Math.tan(Math.PI / 12) / H;
		look.lerp(P.set(to.x, 0, to.z + (foot + PANEL - KEYS_H) / 2 * pixel), ease);
		// at the machine while it is shut, and along the cable on a trip, where it is framed as the H100's is: what is above
		// the timeline, under the key
		const v = link.aim(shell.aim({ at: look.clone(), far: dist, el: DOWN, az: 0 })), low = smooth(0, 0.75, link.at);
		const el = Math.max(0.12, v.el + turn.el), az = v.az + turn.az, away = Math.max(low, shell.seen),
			tall = H - (foot + HEAD) * away;
		camera.aspect = W / tall;
		camera.setViewOffset(W, tall, 0, -HEAD * away, W, H);
		camera.position.set(v.at.x + v.far * Math.cos(el) * Math.sin(az), v.at.y + v.far * Math.sin(el),
			v.at.z + v.far * Math.cos(el) * Math.cos(az));
		camera.lookAt(v.at);
		scene.fog.near = v.far * 1.35;
		scene.fog.far = v.far * 3.6;
		// the key light and its shadow go with it along the cable
		key.target.position.set(v.at.x * low, 0, v.at.z * low);
		key.position.set(0.16, 0.4, 0.12).add(key.target.position);
		const r = lerp(0.17, 0.5, low);
		Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.05, far: 1.4 });
		key.shadow.camera.updateProjectionMatrix();
	}

	// ---- the bytes laid out, and the parts they work lit ----
	// the DMA blocks are drawn smaller over the chip, seen from nearer
	const blockScale = () => 1 - 0.55 * Math.min(1, Math.max(0, (NEAR.board.d - dist) / (NEAR.board.d - NEAR.chip.d)));
	const Q = new THREE.Matrix4(), TINT = new THREE.Color();
	let moving;
	function flow() {
		const s = cur(), pulse = 0.85 + 0.15 * Math.sin(clock * 5);
		if (s.then && !link.stage && !reading && since > WATCH) {
			reading = dirty = true;
			hold(s.held);
			swatch.style.background = ROLE.SSD;
		}
		const way = wayNow(), size = Math.max(0.0008, dist * 0.0031);
		if (way !== moving) {
			moving = way;
			dma.set(way ? [way] : [], false);
			dirty = true;
		}
		dma.tick(clock, false, blockScale());
		const [count, pace] = way === 'gpu' ? [5, 0.7] : [22, 0.24];
		let n = 0;
		for (const path of way ? WAYS[way] : []) {
			if (dma.carry(way, path, 1, clock)) continue;
			for (let j = 0; j < count; j++, n++) {
				path.getPointAt(Math.min(0.9995, (clock * pace + j / count) % 1), P);
				pellets.setMatrixAt(n, Q.makeScale(size, size, size).setPosition(P));
				pellets.setColorAt(n, TINT.set(HUE[way]).multiplyScalar(3.4));
			}
		}
		dma.laid();
		pellets.count = n;
		pellets.instanceMatrix.needsUpdate = pellets.instanceColor.needsUpdate = true;
		link.light(way === 'net', pulse);
		MAT.nand.emissiveIntensity = BY_SSD.has(way) ? 0.55 * pulse : 0;
		MAT.memory.emissiveIntensity = way && way !== 'net' ? 0.7 * pulse : 0;
		for (const [bus, mat] of Object.entries(strips)) {
			// the request for a download goes out by the network's
			const by = link.asking && bus !== 'ssd' ? 'net' : way, lit = by === 'net' || (BY_SSD.has(by) && bus === 'ssd');
			mat.emissive.set(lit ? HUE[by] : '#000000');
			mat.emissiveIntensity = lit ? 0.8 : 0;
		}
		// one core runs the script, and waits dimmed while the GPU works
		cpuCores.setColorAt(0, TINT.set('#ffffff').multiplyScalar(s.gpu ? 0.45 : 1.25));
		for (let i = 0; i < GPU_CORES.length; i++) {
			gpuCores.setColorAt(i, s.gpu ? TINT.set(ROLE.GPU).multiplyScalar(0.76 + 0.12 * Math.sin(clock * 2.5 + i * 1.7))
				: DARK);
		}
		cpuCores.instanceColor.needsUpdate = gpuCores.instanceColor.needsUpdate = true;
	}

	// ---- the frame, drawn only when something in it changes: the camera, the line, or the bytes in flight ----
	const picture = post({ bloom: [0.36, 0.35], flying: [pellets, dma.trains, link.request], sharp: 2 });
	let last = performance.now(), clock = 0, ready = false, dirty = true;
	const was = new THREE.Matrix4();
	function frame(now) {
		if (!root.isConnected) return picture.dispose();
		requestAnimationFrame(frame);
		const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
		last = now;
		if (!ready || !view.clientWidth) return; // its shaders compiling, or the other machine on show
		clock += REDUCED ? 0 : dt;
		since += dt * speed;
		if (link.step(dt * speed)) dirty = true;
		if (shell.step(dt)) {
			// however the case was turned, the board comes out square
			dirty = letGo = true;
			reveal();
		}
		aim(REDUCED ? 1 : dt);
		camera.updateMatrixWorld();
		// by enough to see: the last of its easing in is under a hundredth of a millimetre, and goes on for seconds
		const moved = camera.matrixWorld.elements.some((v, i) => Math.abs(v - was.elements[i]) > 1e-5);
		if (!moved && !dirty && !cur().ways) return;
		if (moved) picture.reach(dist * 0.014);
		flow();
		const changed = moved || dirty;
		dirty = false;
		picture.draw(dt, changed);
		canvas.style.visibility = 'visible';
		if (!changed) return;
		place();
		was.copy(camera.matrixWorld);
	}
	exeResized(root, resize, view);
	resize();
	show();
	picture.compile().then(() => { ready = true; });
	requestAnimationFrame(frame);
	return { pause: () => play(false), tell };
}
