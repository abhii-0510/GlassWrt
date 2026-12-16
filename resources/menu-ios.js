'use strict';
'require baseclass';
'require rpc';
'require ui';

const callHeaderTelemetry = rpc.declare({ object: 'luci.ios', method: 'telemetry', expect: {} });
const callPaletteDevices = rpc.declare({ object: 'luci.ios', method: 'devices_list', expect: {} });
const callHdrQuick = rpc.declare({ object: 'luci.ios', method: 'quick_action', params: ['action'], expect: {} });
const callHdrReboot = rpc.declare({ object: 'luci.ios', method: 'system_reboot', expect: {} });

function fmtHdrRate(bps) {
	const m = (bps * 8) / 1e6;
	if (m >= 100) return `${m.toFixed(0)}M`;
	if (m >= 0.1) return `${m.toFixed(1)}M`;
	const k = (bps * 8) / 1e3;
	return k >= 1 ? `${Math.round(k)}k` : '0.0M';
}

return baseclass.extend({
	_prevTel: null,

	__init__() {
		this.bindMobileDrawer();
		this.ensureRefreshIndicator();
		this.mountHeaderTools();
		this.mountQuickDock();
		this.observeView();
		ui.menu.load().then((tree) => this.render(tree));
	},

	mountHeaderTools() {
		const box = document.getElementById('indicators');
		if (!box) return;

		if (!box.querySelector('.ios-hdr-search')) {
			const searchBtn = E('button', {
				type: 'button',
				class: 'ios-hdr-search',
				title: _('Quick Search (Ctrl+K / ⌘K)')
			}, ['Search']);
			searchBtn.addEventListener('click', () => this.openCommandPalette());
			box.prepend(searchBtn);
		}

		if (!this._cmdKeyBound) {
			this._cmdKeyBound = true;
			document.addEventListener('keydown', (ev) => {
				if ((ev.metaKey || ev.ctrlKey) && (ev.key || '').toLowerCase() === 'k') {
					ev.preventDefault();
					this.openCommandPalette();
				}
			});
		}

		if (!box.querySelector('.ios-hdr-speed')) {
			const pill = E('a', {
				href: L.url('admin/ios/graphs'),
				class: 'ios-hdr-speed',
				title: _('Live WAN throughput — open Traffic & Graphs')
			}, [
				E('span', { class: 'ios-hdr-speed-dot' }),
				E('span', { class: 'ios-hdr-dl' }, ['↓ --']),
				E('span', { class: 'ios-hdr-sep' }, ['/']),
				E('span', { class: 'ios-hdr-ul' }, ['↑ --'])
			]);
			box.prepend(pill);

			const dlEl = pill.querySelector('.ios-hdr-dl');
			const ulEl = pill.querySelector('.ios-hdr-ul');
			let lastPub = 0;
			let inflight = false;

			const applyTel = (tel) => {
				if (!tel) return;
				lastPub = Date.now();
				const wanIf = tel.default_wan_iface || 'br-lan';
				const cur = tel.net?.[wanIf];
				if (this._prevTel && cur && this._prevTel.cur) {
					const dt = Math.max(0.5, ((tel.ts || 0) - (this._prevTel.ts || 0)) / 1000 || 2.5);
					const dlBps = Math.max(0, (cur.rx_bytes - this._prevTel.cur.rx_bytes) / dt);
					const ulBps = Math.max(0, (cur.tx_bytes - this._prevTel.cur.tx_bytes) / dt);
					if (dlEl) dlEl.textContent = `↓ ${fmtHdrRate(dlBps)}`;
					if (ulEl) ulEl.textContent = `↑ ${fmtHdrRate(ulBps)}`;
					pill.classList.toggle('is-active', dlBps + ulBps > 4096);
				}
				this._prevTel = { ts: tel.ts, cur };
			};
			window.__iosPublishTelemetry = applyTel;

			const pollSpeed = () => {
				if (document.hidden || inflight) return;
				if (Date.now() - lastPub < 3200) return;
				inflight = true;
				callHeaderTelemetry().then((tel) => {
					inflight = false;
					applyTel(tel);
				}).catch(() => { inflight = false; });
			};
			const page = document.body?.dataset?.page || '';
			if (page !== 'admin-ios-overview' && page !== 'admin-ios-graphs')
				pollSpeed();
			window.setInterval(pollSpeed, 3500);
		}
	},

	observeView() {
		const page = document.body?.dataset?.page || '';
		const wanPage = (page === 'admin-network-network' || page === 'admin-status-overview');
		const applyWanIcons = () => {
			if (!wanPage) return;
			document.querySelectorAll('.ifacebox').forEach((box) => {
				const headTxt = (box.querySelector('.ifacebox-head')?.textContent || '').trim().toLowerCase();
				const body = box.querySelector('.ifacebox-body');
				if (!body) return;
				const img = body.querySelector('img');
				if (!img) return;
				if (headTxt === 'wan' || headTxt === 'wan6' || headTxt.includes('ipv4 upstream') || headTxt.includes('ipv6 upstream')) {
					const isUp = box.querySelector('.ifacebox-head.active') || !/disabled|not present|not connected/i.test((img.getAttribute('src') || '') + ' ' + body.textContent);
					const want = '/luci-static/ios/images/' + (isUp ? 'wan.svg' : 'wan_disabled.svg') + '?v=3.3.0';
					if (img.getAttribute('src') !== want) img.setAttribute('src', want);
				} else if (headTxt === 'wwan') {
					const want = '/luci-static/ios/images/wwan.svg?v=3.3.0';
					if (img.getAttribute('src') !== want) img.setAttribute('src', want);
				}
			});
		};
		const labelMobileTables = () => {
			document.querySelectorAll('.table').forEach((tbl) => {
				if (tbl.classList.contains('ios-kv-table')) return;
				const hdrRow = tbl.querySelector('.tr.table-titles, thead > tr');
				if (!hdrRow) {
					const firstRow = tbl.querySelector('.tr, tbody > tr');
					if (firstRow && firstRow.children.length === 2 && !firstRow.classList.contains('cbi-section-table-titles') && !firstRow.querySelector('.cbi-section-actions')) {
						tbl.classList.add('ios-kv-table');
					}
					return;
				}
				const headers = Array.from(hdrRow.children).map((th) => (th.textContent || '').trim());
				tbl.querySelectorAll('.tr, tbody > tr').forEach((tr) => {
					if (tr === hdrRow || tr.classList.contains('table-titles') || tr.classList.contains('cbi-section-table-titles') || tr.classList.contains('placeholder')) return;
					Array.from(tr.children).forEach((td, idx) => {
						const lbl = headers[idx];
						if (lbl && !td.dataset.thLabel && !td.classList.contains('cbi-section-actions')) {
							td.dataset.thLabel = lbl;
						}
					});
				});
			});
		};
		const run = () => {
			applyWanIcons();
			labelMobileTables();
		};
		run();
		const target = document.getElementById('view') || document.body;
		let scheduled = false;
		new MutationObserver(() => {
			if (scheduled) return;
			scheduled = true;
			requestAnimationFrame(() => { scheduled = false; run(); });
		}).observe(target, { childList: true, subtree: true });
	},

	ensureRefreshIndicator() {
		const box = document.getElementById('indicators');
		if (!box) return;

		const key = 'vanta.autorefresh';
		const isAutoOn = () => localStorage.getItem(key) !== 'off';

		const startAutoTimer = () => {
			if (this._autoTimer) clearInterval(this._autoTimer);
			this._autoTimer = window.setInterval(() => {
				if (!isAutoOn() || document.hidden) return;
				if (document.getElementById('modal_overlay')?.classList?.contains('in')) return;
				if (document.getElementById('ios-cmdk-overlay')) return;
				const activeEl = document.activeElement;
				if (activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)) return;

				const page = document.body?.dataset?.page || '';
				// Overview and Graphs already poll via RPC every 1.5-2.5s cleanly without full reload;
				// trigger soft view re-render on Topology / Doctor / Guest when auto-refresh is enabled.
				if (page === 'admin-ios-topology' || page === 'admin-ios-doctor') {
					const curTab = window.location.hash;
					if (curTab !== '#schedules' && curTab !== '#admin' && curTab !== '#software') {
						if (window.L && L.ui && typeof L.Poll?.run === 'function') {
							L.Poll.run();
						}
						if (typeof window.__iosPublishTelemetry === 'function') {
							callHeaderTelemetry().then((t) => window.__iosPublishTelemetry(t)).catch(() => {});
						}
					}
				}
			}, 5000);
		};

		const syncBtn = () => {
			if (box.querySelector('[data-indicator="poll-status"]')) {
				const fb = box.querySelector('[data-indicator="ios-refresh"]');
				if (fb) fb.remove();
				return;
			}
			let btn = box.querySelector('[data-indicator="ios-refresh"]');
			if (!btn) {
				btn = E('button', {
					type: 'button',
					'data-indicator': 'ios-refresh'
				});
				btn.addEventListener('click', () => {
					const next = !isAutoOn();
					localStorage.setItem(key, next ? 'on' : 'off');
					updateVisual();
					if (next) {
						ui.addNotification(null, E('p', _('Auto-Refresh enabled (live sync)')));
						window.location.reload();
					} else {
						ui.addNotification(null, E('p', _('Auto-Refresh paused (tap again to resume)')));
					}
				});
				box.appendChild(btn);
			}
			const updateVisual = () => {
				const on = isAutoOn();
				btn.setAttribute('data-style', on ? 'active' : 'inactive');
				btn.title = on ? _('Auto-Refresh ON — tap to pause') : _('Auto-Refresh paused — tap to enable & refresh');
				btn.setAttribute('aria-label', btn.title);
			};
			updateVisual();
		};

		syncBtn();
		startAutoTimer();
		setTimeout(syncBtn, 500);
	},

	mountQuickDock() {
		if (document.getElementById('ios-quick-dock')) {
			this.highlightQuickDock();
			return;
		}
		const mkIco = (paths) => {
			const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
			s.setAttribute('viewBox', '0 0 24 24');
			s.setAttribute('fill', 'none');
			s.setAttribute('stroke', 'currentColor');
			s.setAttribute('stroke-width', '2');
			s.setAttribute('stroke-linecap', 'round');
			s.setAttribute('stroke-linejoin', 'round');
			paths.forEach((d) => {
				const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
				p.setAttribute('d', d);
				s.appendChild(p);
			});
			return s;
		};
		const items = [
			['Overview', 'admin-ios-overview', L.url('admin/ios/overview'), ['M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M9 22V12h6v10']],
			['Graphs', 'admin-ios-graphs', L.url('admin/ios/graphs'), ['M3 3v18h18', 'M18 9l-5 5-4-4-3 3']],
			['Topology', 'admin-ios-topology', L.url('admin/ios/topology'), ['M12 2v6', 'M6 14v4', 'M18 14v4', 'M6 14h12', 'M9 2h6v6H9z', 'M3 18h6v4H3z', 'M15 18h6v4h-6z']],
			['Guest', 'admin-ios-guestpass', L.url('admin/ios/guestpass'), ['M5 12.55a11 11 0 0 1 14.08 0', 'M8.53 16.11a6 6 0 0 1 6.95 0', 'M12 20h.01']],
			['Hub', 'admin-ios-untangled', L.url('admin/ios/untangled'), ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z']],
			['Doctor', 'admin-ios-doctor', L.url('admin/ios/doctor'), ['M22 12h-4l-3 9L9 3l-3 9H2']]
		];
		const dock = E('nav', {
			id: 'ios-quick-dock',
			class: 'ios-quick-dock',
			'aria-label': _('Quick Navigation')
		}, items.map(([label, match, href, paths]) => E('a', {
			href,
			class: 'ios-dock-pill',
			'data-match': match
		}, [
			mkIco(paths),
			E('span', {}, [label])
		])));
		document.body.appendChild(dock);
		this.highlightQuickDock();
	},

	highlightQuickDock() {
		const page = document.body?.dataset?.page || '';
		document.querySelectorAll('#ios-quick-dock .ios-dock-pill').forEach((pill) => {
			const match = pill.dataset.match || '';
			const active = match && (page === match || page.indexOf(match) === 0);
			pill.classList.toggle('active', active);
		});
	},

	bindMobileDrawer() {
		const drawer = document.getElementById('ios-mobile-drawer');
		const toggle = document.getElementById('ios-mobile-toggle');
		const closeBtn = document.getElementById('ios-mobile-close');
		const backdrop = document.getElementById('ios-mobile-backdrop');
		if (!drawer || !toggle) return;

		const setOpen = (open) => {
			drawer.classList.toggle('open', open);
			drawer.setAttribute('aria-hidden', String(!open));
			toggle.setAttribute('aria-expanded', String(open));
			document.body.style.overflow = open ? 'hidden' : '';
		};

		toggle.addEventListener('click', () => setOpen(!drawer.classList.contains('open')));
		closeBtn?.addEventListener('click', () => setOpen(false));
		backdrop?.addEventListener('click', () => setOpen(false));
		document.addEventListener('keydown', (ev) => {
			if (ev.key === 'Escape') {
				setOpen(false);
				document.querySelectorAll('#topmenu > li.open').forEach((el) => el.classList.remove('open'));
			}
		});
	},

	render(tree) {
		let node = tree;
		let url = '';

		this.renderModeMenu(tree);

		if (L.env.dispatchpath.length >= 3) {
			for (let i = 0; i < 3 && node; i++) {
				node = node.children[L.env.dispatchpath[i]];
				url = url + (url ? '/' : '') + L.env.dispatchpath[i];
			}
			if (node)
				this.renderTabMenu(node, url);
		}
	},

	renderTabMenu(tree, url, level) {
		const container = document.querySelector('#tabmenu');
		if (!container) return E([]);

		const ul = E('ul', { 'class': 'tabs' });
		const children = ui.menu.getChildren(tree);
		let activeNode = null;

		children.forEach((child) => {
			const isActive = (L.env.dispatchpath[3 + (level || 0)] == child.name);
			const activeClass = isActive ? ' active' : '';
			const className = 'tabmenu-item-%s%s'.format(child.name, activeClass);
			ul.appendChild(E('li', { 'class': className }, [
				E('a', { 'href': L.url(url, child.name) }, [_(child.title)])
			]));
			if (isActive) activeNode = child;
		});

		if (ul.children.length === 0)
			return E([]);

		container.appendChild(ul);
		container.style.display = '';

		if (activeNode)
			this.renderTabMenu(activeNode, url + '/' + activeNode.name, (level || 0) + 1);

		return ul;
	},

	renderMainMenu(tree, url, level) {
		const ul = level ? E('ul', { 'class': 'dropdown-menu' }) : document.querySelector('#topmenu');
		if (!ul) return E([]);

		const children = ui.menu.getChildren(tree);
		if (children.length === 0 || level > 1)
			return E([]);

		children.forEach((child, idx) => {
			const submenu = this.renderMainMenu(child, url + '/' + child.name, (level || 0) + 1);
			const hasSub = !!submenu.firstElementChild;
			const isActive = L.env.dispatchpath[1 + (level || 0)] === child.name;
			const subclass = (!level && hasSub ? 'dropdown' : '') + (isActive ? ' active' : '');
			const linkurl = hasSub ? '#' : L.url(url, child.name);

			const link = E('a', {
				'class': (!level && hasSub) ? 'menu' : '',
				'href': linkurl
			}, [_(child.title)]);

			if (!level && hasSub) {
				link.addEventListener('click', (ev) => {
					ev.preventDefault();
					const li = link.parentNode;
					const wasOpen = li.classList.contains('open');
					document.querySelectorAll('#topmenu > li.open').forEach((el) => el.classList.remove('open'));
					if (!wasOpen) li.classList.add('open');
				});
			}

			const li = E('li', { 'class': subclass.trim() }, [link, submenu]);
			if (!level && hasSub && window.matchMedia?.('(hover: hover)')?.matches) {
				let hoverClose = null;
				li.addEventListener('mouseenter', () => {
					clearTimeout(hoverClose);
					document.querySelectorAll('#topmenu > li.open').forEach((el) => {
						if (el !== li) el.classList.remove('open');
					});
					li.classList.add('open');
				});
				li.addEventListener('mouseleave', () => {
					hoverClose = setTimeout(() => li.classList.remove('open'), 150);
				});
			}
			ul.appendChild(li);
		});

		if (!level) {
			ul.style.display = '';
			document.addEventListener('click', (ev) => {
				if (!ul.contains(ev.target))
					document.querySelectorAll('#topmenu > li.open').forEach((el) => el.classList.remove('open'));
			});
			this.renderMobileNav(tree, url);
		}

		return ul;
	},

	renderMobileNav(tree, baseUrl) {
		const mobileList = document.getElementById('ios-mobile-nav');
		if (!mobileList) return;
		mobileList.innerHTML = '';

		const groups = ui.menu.getChildren(tree);
		groups.forEach((group) => {
			const children = ui.menu.getChildren(group);
			if (!children.length) {
				const active = L.env.dispatchpath[1] === group.name;
				mobileList.appendChild(E('li', {}, [
					E('ul', { 'class': 'ios-mobile-sub' }, [
						E('li', { 'class': active ? 'active' : '' }, [
							E('a', { 'href': L.url(baseUrl, group.name) }, [_(group.title)])
						])
					])
				]));
				return;
			}

			const subUl = E('ul', { 'class': 'ios-mobile-sub' });
			children.forEach((child) => {
				const active = L.env.dispatchpath[1] === group.name && L.env.dispatchpath[2] === child.name;
				subUl.appendChild(E('li', { 'class': active ? 'active' : '' }, [
					E('a', { 'href': L.url(baseUrl, group.name, child.name) }, [_(child.title)])
				]));
			});

			mobileList.appendChild(E('li', {}, [
				E('div', { 'class': 'ios-mobile-group-label' }, [_(group.title)]),
				subUl
			]));
		});
	},

	renderModeMenu(tree) {
		const ul = document.querySelector('#modemenu');
		const children = ui.menu.getChildren(tree);

		children.forEach((child, index) => {
			const isActive = L.env.requestpath.length
				? child.name === L.env.requestpath[0]
				: index === 0;

			if (ul) {
				ul.appendChild(E('li', { 'class': isActive ? 'active' : '' }, [
					E('a', { 'href': L.url(child.name) }, [_(child.title)])
				]));
			}

			if (isActive)
				this.renderMainMenu(child, child.name);
		});

		if (ul && ul.children.length > 1)
			ul.style.display = '';
	},

	openRebootConfirm() {
		ui.showModal(_('Reboot router?'), [
			E('p', { style: 'font-size:14px;line-height:1.5;color:var(--ios-text-2);margin:0 0 16px' }, [
				'Your Wi-Fi and Internet connection will briefly drop for about 60 seconds while the router restarts.'
			]),
			E('div', { style: 'display:flex;justify-content:flex-end;gap:10px' }, [
				E('button', { class: 'btn', click: ui.hideModal }, [_('Cancel')]),
				E('button', {
					class: 'btn cbi-button-negative',
					style: 'background:var(--ios-red);color:#fff;border:none',
					click: () => {
						ui.hideModal();
						callHdrReboot().then(() => {
							ui.addNotification(null, E('p', _('Router is rebooting now…')));
						}).catch(() => {});
					}
				}, [_('Reboot now')])
			])
		]);
	},

	openCommandPalette() {
		const existing = document.getElementById('ios-cmdk-overlay');
		if (existing) { existing.remove(); return; }

		const entries = [
			{ cat: 'Page', label: 'Overview · AdGuard & Hotspots', sub: 'Dashboard main view', href: L.url('admin/ios/overview') },
			{ cat: 'Page', label: 'Graphs, Traffic Monitor & Usage History', sub: 'Live Mbps, Daily & Monthly charts', href: L.url('admin/ios/graphs') },
			{ cat: 'Page', label: 'Network Topology Map', sub: 'WAN → Router → Client tree', href: L.url('admin/ios/topology') + '#map' },
			{ cat: 'Page', label: 'Devices · Fixed IP, Pause & Wake on LAN', sub: 'Block internet, reserve DHCP, WoL', href: L.url('admin/ios/topology') + '#devices' },
			{ cat: 'Page', label: 'Parental Controls & Schedules', sub: 'Weekday & bedtime firewall rules', href: L.url('admin/ios/topology') + '#schedules' },
			{ cat: 'Page', label: 'Mesh Wi-Fi (802.11r / k / v)', sub: 'Seamless roaming & AP guide', href: L.url('admin/ios/topology') + '#mesh' },
			{ cat: 'Page', label: 'Guest Pass & Wi-Fi QR Timers', sub: 'Guest SSIDs, isolation & QR', href: L.url('admin/ios/guestpass') },
			{ cat: 'Page', label: 'Speed Test & Latency Probes', sub: 'Cloudflare IPv4/IPv6 benchmark', href: L.url('admin/ios/speedtest') },
			{ cat: 'Page', label: 'VPN · Tailscale, WireGuard & OpenVPN', sub: 'Tunnels, peers & QR config', href: L.url('admin/ios/untangled') + '#vpn' },
			{ cat: 'Page', label: 'QoS Smart Queue (CAKE / SQM)', sub: 'Bufferbloat limiter', href: L.url('admin/ios/untangled') + '#sqm' },
			{ cat: 'Page', label: 'Dynamic DNS (DDNS) & UPnP', sub: 'Hostnames & automatic port mapping', href: L.url('admin/ios/untangled') + '#ddns' },
			{ cat: 'Page', label: 'Dual WAN (Failover) & IPv6', sub: 'Uplink metrics & IPv6 DNS', href: L.url('admin/ios/untangled') + '#wan' },
			{ cat: 'Page', label: 'Protection, DMZ & Port Forwarding', sub: 'Safe Browsing, DMZ & NAT rules', href: L.url('admin/ios/untangled') + '#protect' },
			{ cat: 'Page', label: 'Wireless & Radios', sub: 'Channels, width & passwords', href: L.url('admin/network/wireless') },
			{ cat: 'Page', label: 'Network Doctor', sub: 'One-tap health diagnostics', href: L.url('admin/ios/doctor') + '#doctor' },
			{ cat: 'Page', label: 'USB Storage · Samba & DLNA', sub: 'Mounted drives & media share', href: L.url('admin/ios/doctor') + '#usb' },
			{ cat: 'Page', label: 'Admin & Config Snapshots', sub: 'Hostname, timezone & restore points', href: L.url('admin/ios/doctor') + '#admin' },
			{ cat: 'Page', label: 'System & Kernel Logs', sub: 'Filtered syslog & dmesg viewer', href: L.url('admin/ios/doctor') + '#logs' },
			{ cat: 'Page', label: 'Software Packages & Firmware', sub: 'APK/OPKG packages & flash info', href: L.url('admin/ios/doctor') + '#software' },
			{ cat: 'Action', label: 'Toggle Dark / Light Theme', sub: 'Switch OLED Dark / Light mode', act: () => {
				const cur = document.documentElement.getAttribute('data-darkmode') === 'true';
				if (window.__iosSetTheme) window.__iosSetTheme(cur ? 'light' : 'dark');
			} },
			{ cat: 'Action', label: 'Restart Wi-Fi Radios', sub: 'Reload wireless interfaces', act: () => callHdrQuick('restart_wifi') },
			{ cat: 'Action', label: 'Flush DNS Cache', sub: 'Reload dnsmasq cache', act: () => callHdrQuick('flush_dns') },
			{ cat: 'Action', label: 'Reboot Router', sub: 'Safe restart with confirmation', act: () => this.openRebootConfirm() }
		];

		if (Array.isArray(this._cachedDevs)) {
			this._cachedDevs.forEach((d) => entries.push(d));
		}

		const input = E('input', {
			type: 'search',
			class: 'ios-cmdk-input',
			placeholder: 'Search pages, devices, or actions…'
		});
		const listEl = E('div', { class: 'ios-cmdk-list' });
		let filtered = entries.slice();
		let selIdx = 0;

		const runSelected = (item) => {
			if (!item) return;
			overlay.remove();
			if (item.act) item.act();
			else if (item.href) window.location.href = item.href;
		};

		const renderList = () => {
			const q = (input.value || '').trim().toLowerCase();
			filtered = !q ? entries.slice(0, 12) : entries.filter((e) =>
				e.label.toLowerCase().includes(q) || (e.sub || '').toLowerCase().includes(q)
			).slice(0, 12);
			if (selIdx >= filtered.length) selIdx = 0;
			const frag = document.createDocumentFragment();
			if (!filtered.length) {
				frag.appendChild(E('div', { class: 'ios-cmdk-empty' }, ['No matches found.']));
			} else {
				filtered.forEach((item, i) => {
					const row = E('button', {
						type: 'button',
						class: 'ios-cmdk-row' + (i === selIdx ? ' selected' : '')
					}, [
						E('div', { style: 'min-width:0;text-align:left' }, [
							E('div', { class: 'ios-cmdk-label' }, [item.label]),
							E('div', { class: 'ios-cmdk-sub' }, [item.sub || ''])
						]),
						E('span', { class: 'ios-cmdk-cat' }, [item.cat])
					]);
					row.addEventListener('click', () => runSelected(item));
					frag.appendChild(row);
				});
			}
			listEl.replaceChildren(frag);
		};

		input.addEventListener('input', () => { selIdx = 0; renderList(); });
		input.addEventListener('keydown', (ev) => {
			if (ev.key === 'Escape') { overlay.remove(); }
			else if (ev.key === 'ArrowDown') { ev.preventDefault(); selIdx = (selIdx + 1) % Math.max(1, filtered.length); renderList(); }
			else if (ev.key === 'ArrowUp') { ev.preventDefault(); selIdx = (selIdx - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length); renderList(); }
			else if (ev.key === 'Enter') { ev.preventDefault(); runSelected(filtered[selIdx]); }
		});

		const overlay = E('div', { id: 'ios-cmdk-overlay', class: 'ios-cmdk-overlay' }, [
			E('div', { class: 'ios-cmdk-box' }, [
				E('div', { class: 'ios-cmdk-head' }, [input]),
				listEl
			])
		]);
		overlay.addEventListener('click', (ev) => { if (ev.target === overlay) overlay.remove(); });
		document.body.appendChild(overlay);
		renderList();
		input.focus();

		const now = Date.now();
		if (!this._cachedDevsAt || now - this._cachedDevsAt > 30000) {
			callPaletteDevices().then((res) => {
				this._cachedDevsAt = Date.now();
				this._cachedDevs = (res?.devices || []).map((d) => ({
					cat: d.online ? 'Online' : 'Device',
					label: `${d.name} · ${d.ip}`,
					sub: `${d.mac} · ${d.band}`,
					href: L.url('admin/ios/topology') + '#devices'
				}));
				if (document.body.contains(overlay)) {
					this._cachedDevs.forEach((d) => entries.push(d));
					renderList();
				}
			}).catch(() => {});
		}
	}
});
