// By: h01000110 (hi)
// github.com/h01000110

(function () {
	var zTop = 10;
	var openSeq = 0;

	// Maximize: fill the desktop above the taskbar. Sizes are content-box,
	// so the window's own frame (bevel + padding) is subtracted. The window
	// is placed and given its height before data-premax lifts the screen-fit
	// caps, so that a tall one (optimiser, device) never stands at its full
	// height and lends the page a scrollbar that clientWidth would be read
	// short by. The pre-maximize spot is kept for Restore.
	function maximize (content) {
		// My Computer has none: its panes stretch on their own
		var cont = content.querySelector(".post_content");
		var st = content.style;
		var pre = content.dataset.premax || JSON.stringify({ position: st.position, margin: st.margin, left: st.left, top: st.top });
		var cs = getComputedStyle(content);
		var frameW = content.offsetWidth - parseFloat(cs.width);
		var frameH = content.offsetHeight - parseFloat(cs.height);
		var barH = document.querySelector(".taskbar").offsetHeight;
		window.scrollTo(0, 0);
		content.style.position = "absolute";
		content.style.margin = "0";
		content.style.left = "0";
		content.style.top = "0";
		content.style.height = (window.innerHeight - barH - frameH) + "px";
		content.dataset.premax = pre;
		content.style.width = (document.documentElement.clientWidth - frameW) + "px";
		if (cont) cont.style.width = "99.4%";
	}

	// Restore: back to the stylesheet size, which differs per window
	// class (750px reader, 860px help, ...), so clear rather than pin;
	// a maximized window also goes back to where it was
	function restore (content) {
		var cont = content.querySelector(".post_content");
		if (content.dataset.premax) {
			var pre = JSON.parse(content.dataset.premax);
			content.style.position = pre.position;
			content.style.margin = pre.margin;
			content.style.left = pre.left;
			content.style.top = pre.top;
			delete content.dataset.premax;
		}
		content.style.width = "";
		content.style.height = "";
		if (cont) cont.style.width = "";
	}

	// Minimize: hide to the taskbar button, keeping size and place;
	// content:swapped hands the focus to the window behind, as a close does.
	// The address leaves with it, else F5 would raise it as the one asked for.
	function minimize (content) {
		content.dataset.min = "1";
		content.style.display = "none";
		content.classList.remove("active-win");
		if (location.pathname === content.dataset.url) {
			history.replaceState(null, "", "/");
			document.title = document.body.dataset.site || "";
		}
		document.dispatchEvent(new CustomEvent("content:swapped"));
	}

	// Click anywhere brings the window to the front; only the front
	// window's title bar renders navy. Whatever raises a minimized
	// window (its taskbar button, its post opened again) shows it.
	function focusEl (el) {
		if (el.dataset.min) {
			delete el.dataset.min;
			el.style.display = "";
		}
		el.style.zIndex = ++zTop;
		document.querySelectorAll(".wrapper, .content").forEach(function (w) {
			w.classList.toggle("active-win", w === el);
		});
		document.dispatchEvent(new CustomEvent("window:focused", { detail: { el: el } }));
	}

	// The address bar tracks the front window: a post's permalink when a
	// post is in front, "/" otherwise (explorer, folder windows). Replace,
	// not push: focus clicks must not pile up history entries. The tab
	// title follows suit: the post's title, the site name otherwise.
	document.addEventListener("window:focused", function (e) {
		// Not on phones: there the page is the window, and keeps the
		// address it was opened at
		if (phone()) return;
		var el = e.detail.el;
		var url = el.dataset.url || "/";
		if (location.pathname + location.search !== url) {
			history.replaceState(null, "", url);
		}
		document.title = el.dataset.url
			? el.querySelector(".post_title h1").textContent
			: document.body.dataset.site;
	});

	// Maximize toggles: pressed again it restores, its glyph turning to
	// Restore's while data-premax is set
	function sizable (el) {
		var max = el.querySelector(".btn_max");
		var min = el.querySelector(".btn_min");
		if (max) max.addEventListener("click", function () {
			if (el.dataset.premax) restore(el);
			else maximize(el);
		});
		if (min) min.addEventListener("click", function () { minimize(el); });
	}

	function raisable (el) {
		el.addEventListener("mousedown", function () {
			focusEl(el);
		});
	}

	// Drag by the title bar, as far as the desktop's edges; the window leaves
	// normal flow on first grab
	function dragify (el, tbar) {
		tbar.style.cursor = "move";
		tbar.addEventListener("mousedown", function (e) {
			if (e.target.closest(".btn") || e.target.closest("a")) return;
			// A tap synthesises mousedown; without this the app bar would
			// pin the window to absolute coordinates on every touch
			if (phone()) return;
			var r = el.getBoundingClientRect();
			var ox = r.left + window.scrollX, oy = r.top + window.scrollY;
			el.style.position = "absolute";
			el.style.margin = "0";
			el.style.left = ox + "px";
			el.style.top = oy + "px";
			var sx = e.clientX, sy = e.clientY;
			function move (ev) {
				el.style.left = (ox + ev.clientX - sx) + "px";
				el.style.top = (oy + ev.clientY - sy) + "px";
				desktop.keepOnScreen(el);
			}
			function up () {
				document.removeEventListener("mousemove", move);
				document.removeEventListener("mouseup", up);
			}
			document.addEventListener("mousemove", move);
			document.addEventListener("mouseup", up);
			e.preventDefault();
		});
	}

	// Resize from the corner grip, as far as the desktop's edges;
	// double-clicking it restores the window's default size. Sizes are
	// content-box, as maximize's are.
	function resizable (el) {
		var grip = el.querySelector(".win-grip");
		if (!grip) return;
		grip.addEventListener("dblclick", function () {
			if (phone()) return;
			el.style.width = "";
			el.style.height = "";
		});
		grip.addEventListener("mousedown", function (e) {
			if (phone()) return;
			var cs = getComputedStyle(el), r = el.getBoundingClientRect();
			var sw = parseFloat(cs.width), sh = parseFloat(cs.height);
			var maxW = sw + document.documentElement.clientWidth - r.right;
			var maxH = sh + document.querySelector(".taskbar").getBoundingClientRect().top - r.bottom;
			var sx = e.clientX, sy = e.clientY;
			function move (ev) {
				el.style.width = Math.max(420, Math.min(maxW, sw + ev.clientX - sx)) + "px";
				el.style.height = Math.max(300, Math.min(maxH, sh + ev.clientY - sy)) + "px";
			}
			function up () {
				document.removeEventListener("mousemove", move);
				document.removeEventListener("mouseup", up);
			}
			document.addEventListener("mousemove", move);
			document.addEventListener("mouseup", up);
			e.preventDefault();
		});
	}

	function initWrapper () {
		var wrapper = document.querySelector(".wrapper");
		if (wrapper.dataset.win) return;
		wrapper.dataset.win = "1";
		wrapper.style.zIndex = ++zTop;
		raisable(wrapper);
		sizable(wrapper);
		dragify(wrapper, wrapper.querySelector(".default_title"));
		// The grid layout stretches the tree and file panes on its own
		resizable(wrapper);
	}

	function initWindow (content) {
		if (content.dataset.win) return;
		content.dataset.win = "1";
		// Taskbar buttons keep opening order, not DOM order
		content.dataset.seq = ++openSeq;
		content.style.zIndex = ++zTop;

		var tbar = content.querySelector(".post_title");
		var close = tbar.querySelector("a");
		sizable(content);

		// X closes just this window; when the last one goes, restore the
		// desktop title and (only off "/") a clean URL
		close.addEventListener("click", function (e) {
			// On a phone the explorer behind this window is hidden, so
			// removing the window would leave a blank page: let the link
			// navigate home instead
			if (phone()) return;
			e.preventDefault();
			content.remove();
			if (!document.querySelector(".content")) {
				if (location.pathname !== "/") history.pushState(null, "", "/");
				// Tab title carries the site name, not the window title
				document.title = document.body.dataset.site || "";
			}
			document.dispatchEvent(new CustomEvent("content:swapped"));
		});

		raisable(content);
		dragify(content, tbar);
		resizable(content);
	}

	function init () {
		initWrapper();
		document.querySelectorAll(".content").forEach(initWindow);
		// Focus whichever window is in front (highest z), so closing a
		// background window never steals focus
		var front = null, frontZ = -1;
		document.querySelectorAll(".wrapper, .content").forEach(function (w) {
			var z = parseInt(w.style.zIndex, 10) || 0;
			if (w.style.display !== "none" && z >= frontZ) { frontZ = z; front = w; }
		});
		if (front) focusEl(front);
	}

	init();
	document.addEventListener("content:swapped", init);
})();
