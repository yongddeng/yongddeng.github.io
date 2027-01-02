(function() {
	// My Computer itself is explorer.js; this opens the windows it and the
	// desktop launch: posts, and the folder windows of the desktop's icons
	var posts = window.searchIndex;

	var DET_HEAD = '<div class="det-head"><span class="dh-name">Name</span>'
		+ '<span class="dh-size" data-sort="size">Size</span>'
		+ '<span class="dh-type">Type</span>'
		+ '<span class="dh-date" data-sort="date">Date</span></div>';

	// post.type is the Type column, named from _data/types.yml as the built list is
	function itemHtml(post) {
		return '<li data-date="' + (post.sortdate || '') + '" data-size="' + (post.size || '') + '"><a href="' + post.url + '" title="' + escapeHtml(post.title) + '">'
			+ '<img src="/assets/img/' + post.icon + '" title="' + escapeHtml(post.title) + '" />'
			+ '<span class="nm">' + escapeHtml(post.title) + '</span>'
			+ '<span class="sz">' + (post.size || '') + '</span>'
			+ '<span class="ty">' + post.type + '</span>'
			+ '<span class="dt">' + (post.date || '') + '</span></a></li>';
	}

	function escapeHtml(text) {
		var div = document.createElement('div');
		div.textContent = text;
		// quotes escaped too: titles land inside title="..." attributes
		return div.innerHTML.replace(/"/g, '&quot;');
	}

	function postsForTag(tagName) {
		return posts.filter(function(post) {
			return post.tags.indexOf(tagName) !== -1;
		});
	}

	// A tag folder is its own window: files only, no drive tree.
	// geom (optional) restores a saved position instead of a random one.
	function openFolderWindow(tagName, geom) {
		var existing = document.querySelector('.folder-win[data-tag="' + tagName + '"]');
		if (existing) {
			existing.dispatchEvent(new MouseEvent('mousedown'));
			return;
		}
		var filtered = postsForTag(tagName);
		var items = '';
		for (var i = 0; i < filtered.length; i++) {
			items += itemHtml(filtered[i]);
		}
		var win = document.createElement('div');
		win.className = 'content folder-win';
		win.setAttribute('data-tag', tagName);
		win.innerHTML =
			'<div class="post_title"><img src="/assets/img/folder-16.png" /><h1>' + escapeHtml(tagName) + '</h1>'
			+ '<a href="/"><div class="btn"><span class="cap-x"></span></div></a>'
			+ '<div class="btn btn_max"><span class="cap-max"></span></div>'
			+ '<div class="btn btn_min"><span class="cap-min"></span></div></div>'
			+ '<div class="post_content">' + DET_HEAD + '<ul>' + items + '</ul></div>'
			+ '<div class="folder-status">' + filtered.length + ' object(s)</div>'
			+ '<div class="win-grip"></div>';
		document.body.insertBefore(win, document.querySelector('.taskbar'));
		win.querySelector('ul').addEventListener('click', function(e) {
			var link = e.target.closest('a');
			if (!link) return;
			e.preventDefault();
			loadPost(link.getAttribute('href'));
		});
		placeWindow(win, geom);
		// windows.js adds drag/raise/close/resize, taskbar adds a button
		document.dispatchEvent(new CustomEvent('content:swapped'));
		win.dispatchEvent(new MouseEvent('mousedown'));
	}

	// "12KB" / "9.3MB" as a comparable number of kilobytes
	function sizeValue(text) {
		var m = /([\d.]+)\s*(KB|MB)/i.exec(text || '');
		if (!m) return 0;
		return parseFloat(m[1]) * (m[2].toUpperCase() === 'MB' ? 1024 : 1);
	}

	// Size and Date headers sort the sibling list, toggling direction
	document.addEventListener('click', function(e) {
		var head = e.target.closest('.det-head [data-sort]');
		if (!head) return;
		var list = head.parentNode.nextElementSibling;
		var asc = head.dataset.dir !== 'asc';
		// only the sorted column carries an arrow
		head.parentNode.querySelectorAll('[data-sort]').forEach(function(other) {
			delete other.dataset.dir;
		});
		head.dataset.dir = asc ? 'asc' : 'desc';
		var bySize = head.dataset.sort === 'size';
		function valueOf(li) {
			return bySize ? sizeValue(li.dataset.size) : (parseInt(li.dataset.date, 10) || 0);
		}
		Array.prototype.slice.call(list.children).sort(function(a, b) {
			return asc ? valueOf(a) - valueOf(b) : valueOf(b) - valueOf(a);
		}).forEach(function(li) { list.appendChild(li); });
	});

	// Tag shortcuts open folder windows, post shortcuts open post windows
	function openShortcut(href) {
		var tagMatch = href && href.match(/^\/\?tag=([^&]+)/);
		if (tagMatch) {
			openFolderWindow(decodeURIComponent(tagMatch[1]));
			return true;
		}
		if (href && href.charAt(0) === '/' && href.length > 1) {
			loadPost(href);
			return true;
		}
		return false;
	}

	// Delegated: this script loads before the taskbar markup exists
	document.addEventListener('click', function(e) {
		var link = e.target.closest('#task-menu a');
		if (!link) return;
		var href = link.getAttribute('href') || '';
		if (href === '#' || href.indexOf('http') === 0) return;
		e.preventDefault();
		openShortcut(href);
	});

	document.querySelector('.desktop-icons').addEventListener('click', function(e) {
		var link = e.target.closest('a');
		if (!link) return;
		var href = link.getAttribute('href');
		if (openShortcut(href)) {
			e.preventDefault();
		} else if (href === '/') {
			// My Computer opens at its top, or comes forward where it is,
			// minimized included
			e.preventDefault();
			var wrapper = document.querySelector('.wrapper');
			if (wrapper.style.display === 'none' && !wrapper.dataset.min) {
				wrapper.style.display = '';
				window.explorer.home();
				placeWindow(wrapper);
			}
			wrapper.dispatchEvent(new MouseEvent('mousedown'));
		}
	});

	// A window past an edge of the desktop, which ends at the taskbar, slides
	// back in, its title bar first if it is too large to fit: one dragged there
	// (windows.js), My Computer, which widens when a folder opens in Details, or a
	// window put back where it was on a screen now smaller
	var onScreen = new ResizeObserver(function(entries) {
		entries.forEach(function(e) { keepOnScreen(e.target); });
	});
	// The place asked for, or its own, is brought in before it is set, and the
	// top first: a window below the taskbar lends the page a scrollbar, which
	// clientWidth would be read short by
	function keepOnScreen(win, left, top) {
		if (phone() || !win.isConnected || win.style.position !== 'absolute') return;
		var st = win.style, r = win.getBoundingClientRect();
		if (left === undefined) {
			left = parseFloat(st.left);
			top = parseFloat(st.top);
		}
		var bar = document.querySelector('.taskbar').getBoundingClientRect().top + window.scrollY;
		st.top = Math.max(0, Math.min(top, bar - r.height)) + 'px';
		st.left = Math.max(0, Math.min(left, document.documentElement.clientWidth - r.width)) + 'px';
	}
	// once the page has its taskbar, whose markup is below this script
	document.addEventListener('DOMContentLoaded', function() {
		document.querySelectorAll('.wrapper, .content').forEach(function(w) { onScreen.observe(w); });
	});
	window.addEventListener('resize', function() {
		document.querySelectorAll('.wrapper, .content').forEach(function(w) { keepOnScreen(w); });
	});

	// Random spot overlapping the open windows least (zero if possible),
	// unless geom pins it to a remembered one; either way kept on the screen
	function placeWindow(win, geom) {
		onScreen.observe(win);
		if (geom) return preGeom(win, geom);
		var others = [];
		var wrapper = document.querySelector('.wrapper');
		if (wrapper !== win && wrapper.style.display !== 'none') others.push(wrapper.getBoundingClientRect());
		document.querySelectorAll('.content').forEach(function(w) {
			if (w !== win) others.push(w.getBoundingClientRect());
		});
		var ww = win.offsetWidth, wh = win.offsetHeight;
		// Never cover the desktop-icon column
		var icons = document.querySelector('.desktop-icons');
		var minX = 0;
		if (icons && getComputedStyle(icons).display !== 'none') {
			minX = icons.getBoundingClientRect().right + 10;
		}
		var maxX = Math.max(minX, window.innerWidth - ww - 20);
		var maxY = Math.max(40, window.innerHeight - wh - 60);
		function overlap(x, y) {
			var area = 0;
			others.forEach(function(r) {
				area += Math.max(0, Math.min(x + ww, r.right) - Math.max(x, r.left)) *
					Math.max(0, Math.min(y + wh, r.bottom) - Math.max(y, r.top));
			});
			return area;
		}
		var best = null;
		for (var i = 0; i < 12; i++) {
			var x = minX + Math.round(Math.random() * (maxX - minX));
			var y = 30 + Math.round(Math.random() * (maxY - 30));
			var a = overlap(x, y);
			if (!best || a < best.a) best = { x: x, y: y, a: a };
			if (a === 0) break;
		}
		win.style.position = 'absolute';
		win.style.margin = '0';
		win.style.left = (best.x + window.scrollX) + 'px';
		win.style.top = (best.y + window.scrollY) + 'px';
	}

	// Windows that count against the cap: posts only, not chrome
	function openPosts() {
		return Array.prototype.slice.call(document.querySelectorAll('.content')).filter(function(w) {
			return !w.classList.contains('settings-win') && !w.classList.contains('folder-win');
		});
	}

	function showError(message) {
		var old = document.querySelector('.err-win');
		if (old) old.remove();
		var box = document.createElement('div');
		box.className = 'err-win active-win';
		box.innerHTML = '<div class="post_title"><h1>Hikikomori</h1></div>'
			+ '<div class="err-body"><img class="err-ic" src="/assets/img/warning.svg" alt=""><p>' + message + '</p></div>'
			+ '<div class="err-btnrow"><button>OK</button></div>';
		document.body.appendChild(box);
		box.querySelector('button').addEventListener('click', function() { box.remove(); });
	}

	// Posts still on their way in, by URL: a double-click's second click
	// lands before the first one's window exists, and must not open another
	var loading = {};

	// Opens a post as a window; at most five, counting any still loading, a
	// sixth is refused. opts.geom pins the position, opts.force waives the
	// cap (session restore). Returns a promise so a restore can reopen
	// windows in their saved order.
	function loadPost(url, opts) {
		opts = opts || {};
		// ?tag= variants of the same URL are the same post
		var key = url.split('?')[0];
		var dup = document.querySelector('.content[data-url="' + key + '"]');
		if (dup) {
			dup.dispatchEvent(new MouseEvent('mousedown'));
			return Promise.resolve();
		}
		if (loading[key]) return loading[key];
		// "/" is no post: Back to it closes the post windows, however many
		if (!opts.force && key !== '/' && openPosts().length + Object.keys(loading).length >= 5) {
			showError('There is not enough memory to open another window. '
				+ 'Close one of the open posts, and then try again.');
			return Promise.resolve();
		}
		loading[key] = fetch(url).then(function(res) { return res.text(); }).then(function(html) {
			var parser = new DOMParser();
			var doc = parser.parseFromString(html, 'text/html');
			var newContent = doc.querySelector('.content');
			var open = openPosts();
			if (newContent) {
				var anchor = open.length ? open[open.length - 1] : document.querySelector('.wrapper');
				anchor.parentNode.insertBefore(newContent, anchor.nextSibling);
				newContent.setAttribute('data-url', key);
				// A click-opened post gets a history entry so Back walks the
				// opened posts. Not on restore (force), and not on popstate
				// re-entry, where location already matches key.
				if (!opts.force && location.pathname !== key) {
					history.pushState(null, '', key);
				}
				placeWindow(newContent, opts.geom);
				// DOMParser scripts are inert; recreate them so they run. A
				// created script is async by default; async = false runs them
				// in document order, as the page would, so a script can rely on
				// a library loaded above it
				newContent.querySelectorAll('script').forEach(function(old) {
					var s = document.createElement('script');
					Array.prototype.forEach.call(old.attributes, function(a) { s.setAttribute(a.name, a.value); });
					s.async = false;
					if (!old.src) s.textContent = old.textContent;
					old.replaceWith(s);
				});
				document.dispatchEvent(new CustomEvent('content:swapped'));
				if (newContent.hasAttribute('data-math')) typesetMath(newContent);
			} else {
				// navigated to an index page: close all post windows
				open.forEach(function(w) { w.remove(); });
				document.dispatchEvent(new CustomEvent('content:swapped'));
			}
			var newTitle = doc.querySelector('title');
			if (newTitle) document.title = newTitle.textContent;
		}).catch(function() {
			// a restore of a post since renamed must not navigate away
			if (!opts.force) window.location.href = url;
		}).then(function() {
			delete loading[key];
		});
		return loading[key];
	}

	window.addEventListener('popstate', function() {
		if (phone()) return;
		loadPost(location.pathname + location.search);
	});

	// session.js reopens windows through the same paths a click takes, and
	// explorer.js lists its posts with the same helpers
	window.desktop = {
		loadPost: loadPost,
		openFolderWindow: openFolderWindow,
		// a remembered spot, as the session and Cascade put windows back, kept on the screen
		applyGeom: function(win, g) {
			preGeom(win, g);
			keepOnScreen(win);
		},
		keepOnScreen: keepOnScreen,
		escapeHtml: escapeHtml,
		sizeValue: sizeValue
	};
})();
