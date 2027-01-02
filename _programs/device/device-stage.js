// What device.exe's two machines share, the H100 server (device.js) and the Mac Studio (device-mac.js): the stage each
// is drawn on, its textures and solids, the Hugging Face Hub's server with the cable and the trip to it, the case that
// lifts off a machine, the copies a part makes by itself, and Python in the editor's colours. Declared as functions, as
// the desktop runs this file again for each window.

// three.js and the add-ons the machines are drawn with, by name
async function deviceModules() {
	const [THREE, { RoomEnvironment }, { EffectComposer }, { RenderPass }, { GTAOPass },
		{ UnrealBloomPass }, { OutputPass }, { RoundedBoxGeometry }] = await exeThree('environments/RoomEnvironment.js',
		'postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/GTAOPass.js',
		'postprocessing/UnrealBloomPass.js', 'postprocessing/OutputPass.js', 'geometries/RoundedBoxGeometry.js');
	return { THREE, RoomEnvironment, EffectComposer, RenderPass, GTAOPass,
		UnrealBloomPass, OutputPass, RoundedBoxGeometry };
}

// A stage in the pane `view`, drawn on its `canvas`, and what builds a machine on it
function deviceStage(modules, view, canvas) {
	const { THREE, RoomEnvironment, EffectComposer, RenderPass, GTAOPass,
		UnrealBloomPass, OutputPass, RoundedBoxGeometry } = modules;
	const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const lerp = THREE.MathUtils.lerp;
	// from 0 at a to 1 at b, whichever is the greater, slow at both ends
	const smooth = (a, b, v) => {
		const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
		return u * u * (3 - 2 * u);
	};

	// ---- the render, its camera and its light ----
	let renderer;
	try {
		renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
	} catch (e) {
		view.textContent = 'The render needs WebGL 2, which this browser did not give.';
		throw e;
	}
	renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	// drawn again only as the camera or the line changes, the frame says when:
	// nothing else moves what casts a shadow
	renderer.shadowMap.autoUpdate = false;
	const scene = new THREE.Scene();
	scene.background = new THREE.Color('#14171b');
	// the far end of the floor and what stands on it sink into the dark
	scene.fog = new THREE.Fog('#14171b', 1, 3);
	const pmrem = new THREE.PMREMGenerator(renderer);
	scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
	const camera = new THREE.PerspectiveCamera(30, 1, 0.001, 10);
	const key = new THREE.DirectionalLight('#fff3e4');
	key.castShadow = true;
	key.shadow.mapSize.set(2048, 2048);
	const rim = new THREE.DirectionalLight('#9db2ff', 0.45);
	scene.add(key, key.target, rim, rim.target);
	// the colours of the parts both machines have, lit
	const ROLE = { Network: '#ff9a4a', CPU: '#e8e8e8', SSD: '#c8b838' };

	// ---- the textures, drawn on canvases ----
	const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
	function texture(w, h, draw, repeat) {
		const cv = document.createElement('canvas');
		cv.width = w;
		cv.height = h;
		draw(cv.getContext('2d'), w, h);
		const t = new THREE.CanvasTexture(cv);
		t.colorSpace = THREE.SRGBColorSpace;
		t.anisotropy = MAX_ANISO;
		if (repeat) {
			t.wrapS = t.wrapT = THREE.RepeatWrapping;
			t.repeat.set(...repeat);
		}
		return t;
	}
	const rand = (() => {
		let s = 7;
		return () => ((s = (s * 16807) % 2147483647) / 2147483647);
	})();
	function grain(cx, w, h, n, light, dark) {
		for (let i = 0; i < n; i++) {
			cx.fillStyle = rand() < 0.5 ? light : dark;
			cx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
		}
	}
	const std = o => new THREE.MeshStandardMaterial(o), phys = o => new THREE.MeshPhysicalMaterial(o);

	// ---- building blocks: a box sits on y; many of one shape are instanced ----
	function box(w, h, d, mat, x, y, z, o = {}) {
		const geo = o.round ? new RoundedBoxGeometry(w, h, d, 2, o.round) : new THREE.BoxGeometry(w, h, d);
		const m = new THREE.Mesh(geo, mat);
		m.position.set(x, y + h / 2, z);
		m.castShadow = o.cast !== false;
		m.receiveShadow = true;
		(o.to || scene).add(m);
		return m;
	}
	function many(geo, mat, places, o = {}) {
		const m = new THREE.InstancedMesh(geo, mat, places.length), q = new THREE.Matrix4(),
			r = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
		places.forEach(([x, y, z, ry = 0], i) => m.setMatrixAt(i,
			q.compose(new THREE.Vector3(x, y, z), r.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), s)));
		m.castShadow = o.cast !== false;
		m.receiveShadow = true;
		(o.to || scene).add(m);
		return m;
	}
	// names in white print, lying flat, turned a quarter along an edge or across
	function lettering(text, [x, y, z], size, { turned, ink = 'rgba(232, 236, 228, 0.86)', to = scene } = {}) {
		const font = '700 64px Arial, sans-serif';
		const measure = document.createElement('canvas').getContext('2d');
		measure.font = font;
		const w = Math.ceil(measure.measureText(text).width) + 8, h = 80;
		const map = texture(w, h, cx => {
			cx.font = font;
			cx.fillStyle = ink;
			cx.textBaseline = 'middle';
			cx.fillText(text, 4, 42);
		});
		const name = new THREE.Mesh(new THREE.PlaneGeometry(size * w / h, size),
			new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
		name.rotation.set(-Math.PI / 2, 0, turned ? -Math.PI / 2 : 0);
		name.position.set(x, y, z);
		to.add(name);
	}
	// a maker's mark, the path of its 24 by 24 drawing, upright on a plane of its own
	function markOn(path, size, color) {
		const map = texture(480, 480, cx => {
			cx.fillStyle = '#ffffff';
			cx.scale(20, 20);
			cx.fill(new Path2D(path));
		});
		return new THREE.Mesh(new THREE.PlaneGeometry(size, size),
			std({ map, color, transparent: true, roughness: 0.25, metalness: 0.3 }));
	}
	// a dark floor under the boards, whose tops are at 0, to cast onto
	const FLOOR_Y = -0.03;
	{
		const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8),
			std({ color: '#060708', roughness: 0.95, envMapIntensity: 0.1 }));
		floor.rotation.x = -Math.PI / 2;
		floor.position.y = FLOOR_Y;
		floor.receiveShadow = true;
		scene.add(floor);
	}
	// bytes in flight: small balls, as many as a frame puts in, bright enough to bloom
	function balls(most) {
		const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 10, 8),
			new THREE.MeshBasicMaterial({ color: '#ffffff' }), most);
		m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		m.frustumCulled = false;
		for (let i = 0; i < most; i++) m.setColorAt(i, new THREE.Color(0, 0, 0));
		scene.add(m);
		return m;
	}

	// ---- the Hub's server a model is downloaded from, at `hub` behind the machine, two rows of drives across its front
	// with a light on each; a cable, `r` thick, lying loose on the floor from it to the machine's `plug`; and the trip
	// the camera makes along the cable as a model is downloaded, out with the request, a stop at the server and home with
	// the bytes. `arrived` is told of the stop, and `home` of the end ----
	function hubLink({ hub, plug, ask, r, sway, arrived = () => {}, home = () => {} }) {
		const cableMat = std({ color: '#454b55', roughness: 0.6, emissive: ROLE.Network, emissiveIntensity: 0 });
		const driveMat = std({ color: '#3b414b', roughness: 0.5, metalness: 0.4,
			emissive: ROLE.Network, emissiveIntensity: 0 });
		// the cable swings twice to either side of the straight line between the two, less towards our machine
		const socket = new THREE.Vector3(hub.x - 0.075, -0.0155, hub.z + hub.d / 2);
		const slack = Array.from({ length: 9 }, (_, i) => {
			const from = [hub.x - 0.078, hub.z + 0.1], dx = plug.x - from[0], dz = plug.z - 0.041 - from[1], t = i / 8,
				off = sway * Math.sin(4 * Math.PI * t) * (1 - 0.45 * t) / Math.hypot(dx, dz);
			return new THREE.Vector3(from[0] + dx * t - dz * off, FLOOR_Y + r + 0.0005, from[1] + dz * t + dx * off);
		});
		const curve = new THREE.CatmullRomCurve3([plug, plug.clone().add(new THREE.Vector3(0, -0.001, -0.014)),
			...slack.reverse(), socket.clone().add(new THREE.Vector3(0, -0.002, 0.01)), socket]);
		const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 420, r, 8), cableMat);
		cable.castShadow = cable.receiveShadow = true;
		scene.add(cable);
		box(hub.w, hub.h, hub.d, std({ color: '#23272e', roughness: 0.55, metalness: 0.3 }), hub.x, FLOOR_Y, hub.z,
			{ round: 0.003 });
		// the first bay holds the cable's port in place of a drive
		const drives = Array.from({ length: 11 }, (_, i) =>
			[hub.x - 0.075 + (i + 1) % 6 * 0.03, FLOOR_Y + 0.0045 + (i > 4 ? 0.0235 : 0), hub.z + hub.d / 2]);
		many(new THREE.BoxGeometry(0.0262, 0.0205, 0.003), driveMat, drives);
		many(new THREE.BoxGeometry(0.0035, 0.0025, 0.001), new THREE.MeshBasicMaterial({ color: '#6fae8d' }),
			drives.map(([x, y, z]) => [x + 0.0085, y + 0.0145, z + 0.002]), { cast: false });
		const top = FLOOR_Y + hub.h + 0.0006;
		lettering('SERVER', [hub.x - 0.036, top, hub.z + 0.022], 0.024);
		lettering('🤗', [hub.x + 0.042, top, hub.z + 0.014], 0.062); // for whoever makes the trip
		// the request for the model, on its way out
		const request = new THREE.Mesh(new THREE.SphereGeometry(r * 1.5, 14, 10),
			new THREE.MeshBasicMaterial({ color: new THREE.Color(ROLE.Network).multiplyScalar(5) }));
		request.visible = false;
		scene.add(request);

		// its way over the board first, from the CPU to the jack
		const out = new THREE.CurvePath(), stops = [...ask.map(p => new THREE.Vector3(...p)), plug];
		for (let i = 1; i < stops.length; i++) out.add(new THREE.LineCurve3(stops[i - 1], stops[i]));

		const SEND = 1.6, LEG = 2, STAY = 2.4; // seconds
		// how far along the camera is, 0 at our machine and 1 at the server, and where it is going; and the part of a
		// download it is at, 'ask', 'there' or 'home'
		let at = 0, to = 0, stage = null, stay = 0, sent = 1;
		return {
			request,
			get at() { return at; },
			get stage() { return stage; },
			// while the request is still on our board, the camera waiting to follow it
			get asking() { return stage === 'ask' && sent < 1; },
			// how long a download's trip takes
			span: SEND + 2 * LEG + STAY,
			// the way in by the cable, riding on top of it
			inward: curve.getSpacedPoints(260).reverse().map(p => [p.x, p.y + r + 0.0005, p.z]),
			// a download sets out, or what is not one comes home
			start(download) {
				stage = download ? 'ask' : null;
				to = download ? 1 : 0;
				sent = download && !at && !REDUCED ? 0 : 1;
			},
			// to the server or back, as the reader asks
			go(away) {
				stage = null;
				to = away ? 1 : 0;
			},
			// true while the camera is on its way, which it is not yet as the request crosses our board
			step(dt) {
				request.visible = stage === 'ask';
				if (request.visible && sent < 1) {
					sent = Math.min(1, sent + dt / SEND);
					out.getPointAt(Math.min(0.9995, smooth(0, 1, sent)), request.position);
					return false;
				}
				const moves = at !== to;
				if (moves) {
					const by = REDUCED ? 1 : dt / LEG;
					at = to ? Math.min(1, at + by) : Math.max(0, at - by);
				}
				if (stage === 'ask' && at === 1) {
					stage = 'there';
					stay = STAY;
					arrived();
				} else if (stage === 'there' && (stay -= dt) <= 0) {
					stage = 'home';
					to = 0;
				} else if (stage === 'home' && at === 0) {
					stage = null;
					home();
				}
				if (stage === 'ask') request.position.copy(curve.getPointAt(smooth(0, 1, at)));
				else request.visible = false;
				return moves;
			},
			// the camera's place drawn that far along, looking low over the cable through a wider lens, and then at the
			// server's front; it keeps to the straight line between the two, so that it does not swing as the cable does
			aim(v) {
				const low = smooth(0, 0.75, at);
				camera.fov = lerp(30, 46, low);
				if (!at) return v;
				const over = plug.clone().lerp(socket, smooth(0.08, 0.95, at)).setY(0);
				v.at.lerp(over, low).lerp(new THREE.Vector3(hub.x + 0.045, 0, hub.z + 0.035), smooth(0.6, 1, at));
				v.far = lerp(v.far, 0.56, low);
				v.el = lerp(v.el, 0.46, low);
				v.az = lerp(v.az, -0.42, smooth(0.4, 1, at));
				return v;
			},
			// lit while bytes come in
			light(on, pulse) {
				cableMat.emissiveIntensity = on ? 0.16 : 0;
				driveMat.emissiveIntensity = on ? 0.1 * pulse : 0;
			},
		};
	}

	// ---- the machine shut, as it is first seen, and its case lifted off what is inside: up, and back out of the picture,
	// as the camera climbs to look straight down. `build` draws the case into its group; `at`, `far`, `az` and `el` are
	// where the camera stands to see it, and `lift` and `away` how far up and back the case goes ----
	function machineCase({ build, at, far, az, el, lift, away }) {
		const WAIT = 1.1, SPAN = 2.8, cover = new THREE.Group(); // seconds
		let open = 0, to = 1, wait = WAIT;
		function put() {
			cover.visible = open < 1;
			cover.position.set(0, lift * smooth(0, 0.5, open), -away * smooth(0.3, 1, open));
		}
		build(cover);
		scene.add(cover);
		put();
		return {
			get shut() { return open < 0.5; },
			// how far what is inside is shown, for its labels, and how far the camera stands at the machine
			get shown() { return smooth(0.88, 1, open); },
			get seen() { return 1 - smooth(0.06, 1, open); },
			lift() { to = 1; },
			close() { to = 0; },
			// true while it moves
			step(dt) {
				if (open === to || (wait -= dt) > 0) return false;
				open = REDUCED ? to : to ? Math.min(1, open + dt / SPAN) : Math.max(0, open - dt / SPAN);
				put();
				return true;
			},
			// the camera's place, drawn to the machine's as far as it is shut
			aim(v) {
				const shut = this.seen;
				if (!shut) return v;
				v.at.lerp(at, shut);
				v.far = lerp(v.far, far, shut);
				v.az = lerp(v.az, az, shut);
				v.el = lerp(v.el, el, shut);
				return v;
			},
		};
	}

	// ---- the copies a part makes by itself (DMA), told apart from the CPU's: a block named DMA on the part, and its bytes
	// in square trains. `engines` has where each hop's blocks stand, those that are the second GPU's marked; `hue` a hop's
	// colour; `unit` the scale; and `pace` how fast the trains go, where the hops are far from each other in length ----
	function dmaView({ engines, hue, unit, pace }) {
		const MOST = 1200, blocks = [], put = new THREE.Matrix4(), at = new THREE.Vector3(), along = new THREE.Vector3(),
			tint = new THREE.Color(), scale = new THREE.Vector3();
		let hops = new Set(), two = false, seen = true, size = 1;
		const plate = ink => texture(512, 256, (cx, W, H) => {
			cx.fillStyle = '#0d0f13';
			cx.beginPath();
			cx.roundRect(6, 6, W - 12, H - 12, 34);
			cx.fill();
			cx.strokeStyle = ink;
			cx.lineWidth = 18;
			cx.beginPath();
			cx.roundRect(15, 15, W - 30, H - 30, 28);
			cx.stroke();
			cx.fillStyle = '#ffffff';
			cx.font = '700 138px "Helvetica Neue", Arial, sans-serif';
			cx.textAlign = 'center';
			cx.textBaseline = 'middle';
			cx.fillText('DMA', W / 2, H / 2 + 8);
		});
		for (const [hop, list] of Object.entries(engines)) for (const { at: [x, y, z], second } of list) {
			const w = unit * 20, d = w / 2, h = unit * 1.6, block = new THREE.Group();
			box(w, h, d, std({ color: '#15181d', roughness: 0.5 }), 0, 0, 0, { round: h * 0.3, to: block });
			const face = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
				new THREE.MeshBasicMaterial({ map: plate(hue(hop)), transparent: true }));
			face.position.y = h * 1.02;
			block.add(face);
			block.position.set(x, y, z);
			block.visible = false;
			scene.add(block);
			blocks.push({ hop, second, block, face });
		}
		const trains = new THREE.InstancedMesh(new THREE.BoxGeometry(unit * 3, unit * 1.5, unit * 2),
			new THREE.MeshBasicMaterial(), MOST);
		trains.frustumCulled = false;
		for (let i = 0; i < MOST; i++) trains.setColorAt(i, tint.set('#000000'));
		trains.count = 0;
		scene.add(trains);
		function turnOn() {
			for (const b of blocks) b.block.visible = seen && hops.has(b.hop) && (!b.second || two);
		}
		return {
			trains,
			// the hops of a new line, and whether both GPUs copy
			set(list, both) {
				hops = new Set([...list].filter(hop => engines[hop]));
				two = both;
				trains.count = 0;
				turnOn();
			},
			// the bytes of a hop along one of its paths, `thick` across; false where no part moves them by itself, or seen
			// too near
			carry(hop, curve, thick, t) {
				if (!hops.has(hop) || !seen || thick < unit) return false;
				const L = curve.getLength(), gap = unit * 4.2 * size / L, n = Math.max(1, Math.round(L / (unit * 30)));
				for (let j = 0; j < n; j++) for (let c = 0; c < 4 && trains.count < MOST; c++) {
					const u = Math.min(0.9995, (t * (pace ? pace / L : 0.2) + j / n + c * gap) % 1);
					curve.getPointAt(u, at);
					curve.getTangentAt(u, along);
					trains.setMatrixAt(trains.count, put.makeRotationY(-Math.atan2(along.z, along.x))
						.scale(scale.setScalar(size)).setPosition(at));
					trains.setColorAt(trains.count++, tint.set(hue(hop)).multiplyScalar(1.5));
				}
				return true;
			},
			// before the bytes are laid out, the blocks beating and drawn to scale `as`, and put away from near; true when
			// that changes what the labels say
			tick(t, near, as = 1) {
				trains.count = 0;
				if (as !== size) {
					size = as;
					for (const b of blocks) b.block.scale.setScalar(as);
				}
				for (const b of blocks) b.face.material.color.setScalar(0.85 + 0.35 * Math.sin(t * 5));
				if (near !== seen) return false;
				seen = !near;
				turnOn();
				return true;
			},
			// after them
			laid() {
				trains.instanceMatrix.needsUpdate = trains.instanceColor.needsUpdate = true;
			},
			// what a label adds: nothing where the block itself is in view
			get says() { return seen ? '' : 'DMA'; },
		};
	}

	// ---- the post, once the machine stands: ambient occlusion, bloom, and the tone mapping. `flying` is the bytes in
	// flight, which move every frame and are left out of the occlusion; `sharp` the most pixels it draws to one of the
	// page's ----
	function post({ bloom: [strength, radius], flying, sharp = 1.5 }) {
		// the studio's light, less on the board's broad surfaces than on its metal
		scene.traverse(o => {
			for (const m of [].concat(o.material || [])) {
				if (m.envMapIntensity === 1) m.envMapIntensity = m.metalness > 0.5 ? 0.45 : 0.3;
			}
		});
		const composer = new EffectComposer(renderer);
		composer.addPass(new RenderPass(scene, camera));
		const gtao = new GTAOPass(scene, camera, 1, 1);
		gtao.output = GTAOPass.OUTPUT.Default;
		gtao.blendIntensity = 0.85;
		composer.addPass(gtao);
		// the occlusion worked out again only as the camera or the line changes, and between those the last of it laid over
		// the frame as the pass's own output lays it
		let stale = true;
		const occlude = gtao.render.bind(gtao), occluded = gtao.overrideVisibility.bind(gtao);
		gtao.overrideVisibility = () => {
			occluded();
			for (const m of flying) m.visible = false;
		};
		gtao.render = (r, writeBuffer, readBuffer) => {
			if (stale) return occlude(r, writeBuffer, readBuffer);
			gtao.copyMaterial.uniforms.tDiffuse.value = readBuffer.texture;
			gtao.copyMaterial.blending = THREE.NoBlending;
			gtao.renderPass(r, gtao.copyMaterial, writeBuffer);
			gtao.blendMaterial.uniforms.intensity.value = gtao.blendIntensity;
			gtao.blendMaterial.uniforms.tDiffuse.value = gtao.pdRenderTarget.texture;
			gtao.renderPass(r, gtao.blendMaterial, writeBuffer);
		};
		composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), strength, radius, 1.0));
		composer.addPass(new OutputPass());
		return {
			resize(w, h) {
				renderer.setSize(w, h, false);
				composer.setPixelRatio(Math.min(sharp, window.devicePixelRatio || 1));
				composer.setSize(w, h);
			},
			// how far the occlusion reaches
			reach(radius) { gtao.updateGtaoMaterial({ radius }); },
			// a frame; its shadows and its occlusion drawn again only if the camera or the line `changed`: while only the
			// bytes move, they stand
			draw(dt, changed) {
				renderer.shadowMap.needsUpdate = stale = changed;
				composer.render(dt);
			},
			// the shaders compiled first, in the background and at once where the browser can
			// (KHR_parallel_shader_compile): a first visit's can take seconds, through which the window and the program's
			// side stay alive. They are compiled for the composer's buffer, which the scene is drawn into, untoned
			async compile() {
				renderer.setRenderTarget(composer.readBuffer);
				const done = renderer.compileAsync(scene, camera);
				renderer.setRenderTarget(null);
				await done;
			},
			// a closed window lets go of its GPU, of which a browser gives a page only a few contexts. three.js draws every
			// pass on one shape its windows share, which would keep this one's render if the passes did not let go of it
			dispose() {
				composer.passes.forEach(pass => pass.dispose());
				composer.dispose();
				renderer.dispose();
				renderer.forceContextLoss();
			},
		};
	}

	return { renderer, scene, camera, key, rim, ROLE, FLOOR_Y, lerp, smooth, texture, rand, grain, std, phys,
		box, many, lettering, markOn, balls, hubLink, machineCase, dmaView, post };
}

// Python as Dark+ colours it: TextMate's scopes with Pylance's semantic tokens over them, and bracket pairs coloured by
// how deep they sit. `hl` gives a line's HTML and the depth it ends at, and `esc` text safe in HTML
function devicePython() {
	const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
	const TOKEN = /(#.*$)|([rbfRBF]{0,2}"(?:[^"\\]|\\.)*"|[rbfRBF]{0,2}'(?:[^'\\]|\\.)*')|(\b\d[\d_]*(?:\.\d+)?(?:e-?\d+)?\b)|([A-Za-z_]\w*)|([()[\]{}])|(\s+)|(.)/g;
	const CONTROL = new Set(['import', 'from', 'as', 'for', 'in', 'while', 'if', 'elif', 'else',
		'with', 'return', 'yield', 'break', 'continue', 'pass', 'raise', 'try', 'except', 'finally']);
	const STORAGE = new Set(['def', 'class', 'lambda', 'and', 'or', 'not', 'is', 'None', 'True', 'False', 'self']);
	const MODULES = new Set(['np', 'torch', 'os', 'kvikio', 'dist', 'mx', 'nn', 'optim']);
	const CLASSES = new Set(['range', 'enumerate', 'int', 'DDP']),
		MEMBER_CLASSES = new Set(['memmap', 'autocast', 'uint32', 'device']);
	const tok = (cls, t) => '<span class="' + cls + '">' + esc(t) + '</span>';
	function hl(line, depth = 0) {
		const out = [], toks = [...line.matchAll(TOKEN)], imports = /^\s*(import|from)\b/.test(line);
		let from = /^\s*from\b/.test(line), last = null;
		toks.forEach((m, i) => {
			const t = m[0], prev = i ? toks[i - 1][0] : '',
				ahead = line.slice(m.index + t.length).match(/^\s*(\S)/), next = ahead && ahead[1];
			if (m[6]) return out.push(t);
			if (m[1]) return out.push(tok('m', t));
			if (m[2]) return out.push(string(t));
			if (m[3]) return out.push(tok('n', t));
			if (m[5]) {
				const open = '([{'.includes(t);
				if (!open) depth = Math.max(0, depth - 1);
				out.push(tok('b' + (depth % 3), t));
				if (open) depth++;
				return;
			}
			if (!m[4]) return out.push(tok('o', t));
			const member = prev === '.';
			let cls;
			if (CONTROL.has(t)) {
				cls = 'k';
				if (t === 'import') from = false;
			} else if (STORAGE.has(t)) cls = 's';
			else if (imports && (from || !/^[A-Z]/.test(t))) cls = 'c';
			else if (!member && MODULES.has(t)) cls = 'c';
			else if (member && last === 'c' && next === '.') cls = 'c';
			else if (/^[A-Z][A-Z0-9_]+$/.test(t) && !CLASSES.has(t)) cls = 'u';
			else if (/^[A-Z]/.test(t) || (member ? MEMBER_CLASSES : CLASSES).has(t)) cls = 'c';
			else cls = next === '(' ? 'f' : 'v';
			last = cls;
			out.push(tok(cls, t));
		});
		return { html: out.join(''), depth };
	}
	// a string, and an f-string's fields as code, their format specs as Dark+ marks them
	function string(t) {
		const q = t.search(/["']/), prefix = t.slice(0, q), body = t.slice(q);
		if (!/f/i.test(prefix)) return (prefix ? tok('s', prefix) : '') + tok('q', body);
		return tok('s', prefix) + body.replace(/\{([^{}]*)\}|[^{]+/g, (whole, field) => {
			if (field === undefined) return tok('q', whole);
			let d = 0, cut = field.length;
			for (let i = 0; i < field.length; i++) {
				if ('([{'.includes(field[i])) d++;
				else if (')]}'.includes(field[i])) d--;
				else if (field[i] === ':' && !d) {
					cut = i;
					break;
				}
			}
			return tok('s', '{') + hl(field.slice(0, cut)).html
				+ (cut < field.length ? tok('s', field.slice(cut)) : '') + tok('s', '}');
		});
	}
	return { esc, hl };
}
