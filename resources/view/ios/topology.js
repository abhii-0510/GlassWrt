'use strict';
'require view';
'require rpc';
'require network';
'require ui';
'require iosCharts as charts';

const callTelemetry = rpc.declare({ object: 'luci.ios', method: 'telemetry', expect: {} });
const callWifiClients = rpc.declare({ object: 'luci.ios', method: 'wifi_clients', expect: {} });
const callNlbw = rpc.declare({ object: 'luci.ios', method: 'nlbw_stats', expect: {} });
const callDhcpLeases = rpc.declare({ object: 'luci-rpc', method: 'getDHCPLeases', expect: { '': {} } });
const callUsteerLocal = rpc.declare({ object: 'usteer', method: 'local_info', expect: {} });
const callDevicesList = rpc.declare({ object: 'luci.ios', method: 'devices_list', expect: {} });
const callNetExtras = rpc.declare({ object: 'luci.ios', method: 'net_extras', expect: {} });
const callDevReserve = rpc.declare({ object: 'luci.ios', method: 'device_reserve', params: ['mac', 'ip', 'name', 'remove'], expect: {} });
const callDevBlock = rpc.declare({ object: 'luci.ios', method: 'device_block', params: ['mac', 'name', 'blocked', 'minutes'], expect: {} });
const callDevWake = rpc.declare({ object: 'luci.ios', method: 'device_wake', params: ['mac'], expect: {} });
const callSchedSave = rpc.declare({ object: 'luci.ios', method: 'schedule_save', params: ['mac', 'name', 'weekdays', 'start_time', 'stop_time', 'enabled', 'remove'], expect: {} });
const callMeshSave = rpc.declare({ object: 'luci.ios', method: 'mesh_save', params: ['roaming'], expect: {} });

function signalBars(rssi) {
	const el = E('span', { class: 'ios-signal-bars' });
	let bars = 0;
	if (typeof rssi === 'number') {
		if (rssi >= -55) bars = 4;
		else if (rssi >= -67) bars = 3;
		else if (rssi >= -78) bars = 2;
		else bars = 1;
	}
	if (bars === 2) el.classList.add('med');
	if (bars <= 1) el.classList.add('weak');
	[4, 7, 10, 13].forEach((h, i) => {
		el.appendChild(E('span', {
			class: i < bars ? 'on' : '',
			style: `height:${h}px`
		}));
	});
	return el;
}

function wifiSvgIcon() {
	const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	s.setAttribute('viewBox', '0 0 24 24');
	s.setAttribute('width', '15');
	s.setAttribute('height', '15');
	s.setAttribute('fill', 'none');
	s.setAttribute('stroke', 'currentColor');
	s.setAttribute('stroke-width', '2.2');
	s.setAttribute('stroke-linecap', 'round');
	['M5 12.55a11 11 0 0 1 14.08 0', 'M8.53 16.11a6 6 0 0 1 6.95 0'].forEach((d) => {
		const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
		p.setAttribute('d', d);
		s.appendChild(p);
	});
	const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
	c.setAttribute('cx', '12'); c.setAttribute('cy', '19.5'); c.setAttribute('r', '1'); c.setAttribute('fill', 'currentColor');
	s.appendChild(c);
	return s;
}

return view.extend({
	viewTab: 'map',
	filterMode: 'all',
	searchTerm: '',

	load() {
		const h = (window.location.hash || '').replace('#', '');
		if (['map', 'devices', 'schedules', 'mesh'].includes(h))
			this.viewTab = h;
		return Promise.all([
			callTelemetry(),
			callWifiClients(),
			callNlbw(),
			network.getWANNetworks(),
			network.getHostHints(),
			L.resolveDefault(callDhcpLeases(), {}),
			L.resolveDefault(callUsteerLocal(), {}),
			callDevicesList().catch(() => ({ devices: [] })),
			callNetExtras().catch(() => ({ mesh: {} }))
		]);
	},

	render([tel, wifiRes, nlbw, wans, hosthints, leasesRes, usteer, devRes, extrasRes]) {
		const root = E('div', { class: 'ios-page' });
		const managedDevs = devRes?.devices || [];
		const devMetaByMac = {};
		managedDevs.forEach((d) => {
			if (d.mac) devMetaByMac[d.mac.toUpperCase()] = d;
		});

		const activeWan = (wans || []).find((w) => w.isUp()) || (wans || [])[0];
		const wanUp = activeWan ? activeWan.isUp() : !!tel?.default_wan_iface;
		const wanIp = activeWan ? (activeWan.getIPAddrs()?.[0]?.split('/')[0] || '—') : '—';
		const wanGw = activeWan ? (activeWan.getGatewayAddr() || '—') : '—';
		const wanDev = tel?.default_wan_iface || (activeWan ? (activeWan.getL3Device()?.getName() || activeWan.getDevice()?.getName() || 'wan') : 'wan');

		const wanNet = tel?.net?.[wanDev] || tel?.net?.['br-lan'] || {};
		const wanTotalBytes = tel?.monthly?.total_bytes ?? ((Number(wanNet.rx_bytes) || 0) + (Number(wanNet.tx_bytes) || 0));

		// Aggregate per-MAC & per-IP traffic from nlbwmon
		const nlbwCols = nlbw?.columns || [];
		const idxMac = nlbwCols.indexOf('mac');
		const idxIp = nlbwCols.indexOf('ip');
		const idxRx = nlbwCols.indexOf('rx_bytes');
		const idxTx = nlbwCols.indexOf('tx_bytes');
		const usageByMac = {};
		const usageByIp = {};

		(nlbw?.data || []).forEach((r) => {
			const mac = (r[idxMac] || '').toUpperCase();
			const ip = r[idxIp] || '';
			const rx = Number(r[idxRx]) || 0;
			const tx = Number(r[idxTx]) || 0;
			if (mac) {
				if (!usageByMac[mac]) usageByMac[mac] = { rx: 0, tx: 0 };
				usageByMac[mac].rx += rx;
				usageByMac[mac].tx += tx;
			}
			if (ip) {
				if (!usageByIp[ip]) usageByIp[ip] = { rx: 0, tx: 0 };
				usageByIp[ip].rx += rx;
				usageByIp[ip].tx += tx;
			}
		});

		const wiredMacs = wifiRes?.wired_macs || {};
		const clientsByMac = {};
		const leases = leasesRes?.dhcp_leases || [];
		leases.forEach((l) => {
			const mac = (l.macaddr || '').toUpperCase();
			if (!mac) return;
			const u = usageByMac[mac] || usageByIp[l.ipaddr] || { rx: 0, tx: 0 };
			const wiredPort = wiredMacs[mac] || null;
			clientsByMac[mac] = {
				mac,
				ip: l.ipaddr || '—',
				name: l.hostname || hosthints?.getHostnameByMACAddr?.(mac) || mac,
				type: wiredPort ? 'wired' : 'offline',
				band: wiredPort ? 'Wired' : 'Offline',
				ssid: wiredPort ? `Ethernet (${wiredPort})` : 'Sleeping / Disconnected',
				rssi: null,
				rx: u.rx,
				tx: u.tx,
				wifiRx: 0,
				wifiTx: 0,
				connectedTime: null
			};
		});

		const wifiClients = Array.isArray(wifiRes?.clients) ? wifiRes.clients : [];
		const radioCards = Array.isArray(wifiRes?.radios) ? wifiRes.radios : [];

		wifiClients.forEach((b) => {
			const mac = (b.mac || '').toUpperCase();
			if (!mac) return;
			const prev = clientsByMac[mac] || {};
			const ip = prev.ip || hosthints?.getIPAddrByMACAddr?.(mac) || '—';
			const nlbwU = usageByMac[mac] || usageByIp[ip] || null;
			const dataRx = nlbwU ? nlbwU.rx : (b.tx_bytes || 0);
			const dataTx = nlbwU ? nlbwU.tx : (b.rx_bytes || 0);
			clientsByMac[mac] = {
				mac,
				ip,
				name: hosthints?.getHostnameByMACAddr?.(mac) || prev.name || mac,
				type: b.band === '5 GHz' ? '5g' : '2g',
				band: b.band || 'Wi-Fi',
				ssid: b.ssid || 'Wi-Fi',
				rssi: typeof b.signal === 'number' ? b.signal : null,
				noise: typeof b.noise === 'number' ? b.noise : null,
				rx: dataRx,
				tx: dataTx,
				wifiRx: b.rx_bytes || 0,
				wifiTx: b.tx_bytes || 0,
				rxRate: b.rx_rate || null,
				txRate: b.tx_rate || null,
				connectedTime: b.connected_time ?? null
			};
		});

		const allClients = Object.values(clientsByMac).sort((a, b) => {
			if (a.type !== b.type) {
				const rank = { '5g': 0, '2g': 1, 'wired': 2, 'offline': 3 };
				return (rank[a.type] ?? 4) - (rank[b.type] ?? 4);
			}
			return (b.rx + b.tx) - (a.rx + a.tx);
		});

		const cnt5 = allClients.filter((c) => c.type === '5g').length;
		const cnt2 = allClients.filter((c) => c.type === '2g').length;
		const cntWired = allClients.filter((c) => c.type === 'wired').length;
		const cntOffline = allClients.filter((c) => c.type === 'offline').length;

		const seg = E('div', { class: 'ios-seg' });
		const filters = [
			['all', `All (${allClients.length})`],
			['5g', `5 GHz (${cnt5})`],
			['2g', `2.4 GHz (${cnt2})`],
			['wired', `Wired (${cntWired})`],
			...(cntOffline ? [['offline', `Offline (${cntOffline})`]] : [])
		];

		const searchInput = E('input', {
			type: 'search',
			placeholder: 'Search device, IP, MAC…',
			style: 'min-width:210px'
		});

		const clientGrid = E('div', { class: 'ios-client-grid' });

		const openInspector = (c) => {
			const meta = devMetaByMac[c.mac] || {};
			let isBlocked = !!(c.blocked ?? meta.blocked);
			let isFixed = c.fixed_ip ?? meta.fixed_ip;

			const pauseBtn15 = E('button', { type: 'button', class: 'btn', style: 'padding:6px 10px;font-size:12px' }, ['Pause 15m']);
			const pauseBtn60 = E('button', { type: 'button', class: 'btn', style: 'padding:6px 10px;font-size:12px' }, ['Pause 1h']);
			const blockBtn = E('button', {
				type: 'button',
				class: `btn ${isBlocked ? 'primary' : 'cbi-button-negative'}`,
				style: 'padding:6px 12px;font-size:12px'
			}, [isBlocked ? 'Resume Internet' : 'Block Internet']);
			const wolBtn = E('button', { type: 'button', class: 'btn', style: 'padding:6px 10px;font-size:12px' }, ['Wake on LAN']);
			const fixBtn = E('button', { type: 'button', class: 'btn', style: 'padding:6px 10px;font-size:12px' }, [
				isFixed ? `Unpin ${isFixed}` : `Pin IP (${c.ip})`
			]);

			const syncModalState = (blk, lbl) => {
				isBlocked = blk;
				c.blocked = blk;
				if (meta) meta.blocked = blk;
				blockBtn.textContent = blk ? 'Resume Internet' : 'Block Internet';
				blockBtn.className = `btn ${blk ? 'primary' : 'cbi-button-negative'}`;
				renderClients(false);
				charts.toast(lbl, blk ? 'warn' : 'ok');
			};

			pauseBtn15.addEventListener('click', () => {
				callDevBlock(c.mac, c.name, true, 15).then(() => syncModalState(true, `Paused ${c.name} for 15 minutes`));
			});
			pauseBtn60.addEventListener('click', () => {
				callDevBlock(c.mac, c.name, true, 60).then(() => syncModalState(true, `Paused ${c.name} for 1 hour`));
			});
			blockBtn.addEventListener('click', () => {
				const next = !isBlocked;
				callDevBlock(c.mac, c.name, next, 0).then(() => syncModalState(next, `${c.name}: ${next ? 'Internet Blocked' : 'Internet Resumed'}`));
			});
			wolBtn.addEventListener('click', () => {
				callDevWake(c.mac).then((r) => charts.toast(r?.output || r?.error || 'WoL sent', r?.ok ? 'ok' : 'err'));
			});
			fixBtn.addEventListener('click', () => {
				if (isFixed) {
					callDevReserve(c.mac, '', '', true).then(() => {
						isFixed = null;
						if (meta) meta.fixed_ip = null;
						fixBtn.textContent = `Pin IP (${c.ip})`;
						charts.toast(`Removed fixed IP for ${c.name}`, 'ok');
					});
				} else if (c.ip && c.ip !== '—') {
					callDevReserve(c.mac, c.ip, c.name, false).then((r) => {
						if (r?.ok) {
							isFixed = c.ip;
							if (meta) meta.fixed_ip = c.ip;
							fixBtn.textContent = `Unpin ${c.ip}`;
							charts.toast(`Reserved ${c.ip} for ${c.name}`, 'ok');
						}
					});
				}
			});

			ui.showModal(c.name, [
				E('div', { class: 'ios-list' }, [
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['IP Address']), E('strong', {}, [c.ip])]),
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['MAC Address']), E('code', {}, [c.mac])]),
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Connection']), E('span', {}, [`${c.band} · ${c.ssid}`])]),
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Internet Access']), E('span', { class: `badge ${isBlocked ? 'danger' : 'success'}` }, [isBlocked ? 'Paused / Blocked' : 'Allowed'])]),
					c.rssi != null ? E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Signal / Noise']), E('span', {}, [`${c.rssi} dBm / ${c.noise ?? '—'} dBm`])]) : null,
					c.txRate ? E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Link PHY Rate']), E('span', {}, [`↓ ${c.txRate} Mbps · ↑ ${c.rxRate || '—'} Mbps`])]) : null,
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Total Data Used']), E('strong', {}, [`${charts.fmtBytes(c.rx + c.tx)} (↓ ${charts.fmtBytes(c.rx)} · ↑ ${charts.fmtBytes(c.tx)})`])]),
					c.connectedTime != null ? E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Connected For']), E('span', {}, [charts.fmtUptime(c.connectedTime)])]) : null
				].filter(Boolean)),
				E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--ios-divider)' }, [
					pauseBtn15, pauseBtn60, blockBtn, wolBtn, (c.ip !== '—' ? fixBtn : null)
				].filter(Boolean)),
				E('div', { class: 'right', style: 'margin-top:14px' }, [
					E('button', { class: 'btn primary', click: ui.hideModal }, ['Done'])
				])
			]);
		};

		const renderClients = (animateCards = true) => {
			clientGrid.innerHTML = '';
			const q = this.searchTerm.trim().toLowerCase();
			const filtered = allClients.filter((c) => {
				if (this.filterMode !== 'all' && c.type !== this.filterMode) return false;
				if (!q) return true;
				return (c.name || '').toLowerCase().includes(q)
					|| (c.ip || '').toLowerCase().includes(q)
					|| (c.mac || '').toLowerCase().includes(q)
					|| (c.ssid || '').toLowerCase().includes(q);
			});

			if (!filtered.length) {
				clientGrid.appendChild(E('div', { class: 'ios-list-sub', style: 'padding:12px' }, ['No matching devices in this category.']));
				return;
			}

			filtered.forEach((c, idx) => {
				const meta = devMetaByMac[c.mac] || {};
				const isBlk = !!(c.blocked ?? meta.blocked);
				const totalUsed = charts.fmtBytes(c.rx + c.tx);

				const quickPause = E('button', {
					type: 'button',
					class: `ios-mini-btn ${isBlk ? 'primary' : 'danger'}`
				}, [isBlk ? 'Resume' : 'Pause']);
				quickPause.addEventListener('click', (ev) => {
					ev.stopPropagation();
					const next = !isBlk;
					callDevBlock(c.mac, c.name, next, 0).then(() => {
						c.blocked = next;
						if (meta) meta.blocked = next;
						charts.toast(`${c.name}: ${next ? 'Internet Paused' : 'Internet Resumed'}`, next ? 'warn' : 'ok');
						renderClients(false);
					});
				});

				const quickWake = E('button', { type: 'button', class: 'ios-mini-btn' }, ['Wake']);
				quickWake.addEventListener('click', (ev) => {
					ev.stopPropagation();
					callDevWake(c.mac).then((r) => charts.toast(r?.output || r?.error || 'WoL sent', r?.ok ? 'ok' : 'err'));
				});

				const card = E('div', {
					class: 'ios-client-card',
					style: animateCards ? `animation-delay:${Math.min(idx, 10) * 18}ms` : 'animation:none'
				}, [
					E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px' }, [
						E('div', { style: 'display:flex;align-items:center;gap:7px;min-width:0' }, [
							(c.type === '5g' || c.type === '2g') ? E('span', { style: 'color:var(--ios-blue);display:inline-flex;flex-shrink:0' }, [wifiSvgIcon()]) : null,
							E('div', { style: 'font-weight:600;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, [c.name]),
							isBlk ? E('span', { class: 'badge danger' }, ['Paused']) : null
						].filter(Boolean)),
						c.rssi != null ? signalBars(c.rssi) : E('span', { class: `badge ${c.type === 'wired' ? 'info' : ''}` }, [c.type === 'wired' ? 'LAN' : 'Offline'])
					]),
					E('div', { class: 'ios-list-sub', style: 'margin-bottom:8px' }, [`${c.ip} · ${c.band} · ${c.ssid}`]),
					E('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:var(--ios-muted)' }, [
						E('span', {}, [c.rssi != null ? `${c.rssi} dBm${c.txRate ? ` · ${c.txRate}M` : ''}` : c.mac]),
						E('span', { style: 'color:var(--ios-text);font-weight:600' }, [totalUsed])
					]),
					E('div', { style: 'display:flex;gap:6px;margin-top:9px;padding-top:8px;border-top:1px solid var(--ios-divider)' }, [
						quickPause,
						quickWake
					])
				]);
				card.addEventListener('click', () => openInspector(c));
				clientGrid.appendChild(card);
			});
		};

		filters.forEach(([id, label]) => {
			const b = E('button', { type: 'button', class: id === this.filterMode ? 'active' : '' }, [label]);
			b.addEventListener('click', () => {
				this.filterMode = id;
				seg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
				renderClients(false);
			});
			seg.appendChild(b);
		});

		searchInput.addEventListener('input', () => {
			this.searchTerm = searchInput.value;
			renderClients();
		});

		renderClients();

		const switchPorts = (tel?.ports || []).filter((p) => ['wan', 'lan1', 'lan2', 'lan3', 'lan4'].includes(p.name));
		const tempC = tel?.thermal?.[0]?.celsius;
		const mem = tel?.memory || {};
		const memPct = mem.total ? Math.round((mem.used / mem.total) * 100) : 0;

		const topoCanvas = E('div', { class: 'ios-topo-wrap' }, [
			E('div', { class: 'ios-topo-hub' }, [
				// Tier 1: Internet Cloud
				E('div', { class: 'ios-topo-tier' }, [
					E('div', { class: 'ios-node-card', style: 'text-align:center' }, [
						E('div', { style: 'display:flex;align-items:center;justify-content:center;gap:7px;font-weight:700' }, [
							E('span', { class: 'ios-dot ' + (wanUp ? 'green' : 'red') }),
							'Internet Uplink'
						]),
						E('div', { class: 'ios-list-sub', style: 'margin-top:4px' }, [
							wanUp ? `${wanDev} · IP ${wanIp} · Gateway ${wanGw}` : 'Offline'
						]),
						E('div', { style: 'font-size:12.5px;font-weight:600;color:var(--ios-cyan);margin-top:4px' }, [
							`Total Data Used: ${charts.fmtBytes(wanTotalBytes)}`
						])
					])
				]),
				E('div', { class: 'ios-topo-connector' }),
				// Tier 2: Core Router with animated Wi-Fi beacon & uploaded hardware photo
				E('div', { class: 'ios-topo-tier' }, [
					E('div', { class: 'ios-node-card is-router ios-wifi-beacon', style: 'text-align:center' }, [
						E('div', { style: 'display:flex;align-items:center;justify-content:center;gap:14px;text-align:left' }, [
							E('img', {
								src: (L.env.media || '/luci-static/ios') + '/images/router-jio.png?v=2.3.0',
								alt: 'JioRouter AX6000',
								style: 'width:58px;height:58px;object-fit:contain;flex-shrink:0'
							}),
							E('div', {}, [
								E('div', { style: 'font-size:17px;font-weight:700' }, [`${tel?.hostname || 'Router'} · ${window.location.hostname}`]),
								E('div', { class: 'ios-list-sub' }, [tel?.model || 'OpenWrt Router']),
								E('div', { class: 'ios-list-sub', style: 'margin-top:2px' }, [
									`Uptime ${charts.fmtUptime(tel?.uptime || 0)} · RAM ${memPct}%${tempC != null ? ` · ${tempC}°C` : ''}`
								])
							])
						]),
						E('div', { class: 'ios-port-strip' }, switchPorts.map((p) => E('span', { class: 'ios-port-pill' }, [
							E('span', { class: 'ios-dot ' + (p.up ? 'green' : 'gray') }),
							p.name.toUpperCase(),
							p.speed ? ` ${p.speed}M` : ''
						])))
					])
				]),
				E('div', { class: 'ios-topo-connector' }),
				// Tier 3: Wireless Radios + usteer
				E('div', { class: 'ios-topo-tier' }, [
					...radioCards.map((r) => E('div', { class: 'ios-node-card' }, [
						E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:600' }, [
							E('span', { style: 'display:inline-flex;align-items:center;gap:6px' }, [
								E('span', { style: 'color:var(--ios-blue);display:inline-flex' }, [wifiSvgIcon()]),
								r.ssid
							]),
							E('span', { class: 'badge info' }, [r.band])
						]),
						E('div', { class: 'ios-list-sub', style: 'margin-top:4px' }, [
							`Ch ${r.channel ?? '—'} · ${r.clients} connected${r.bitrate ? ` · ${r.bitrate} Mbps` : ''}`
						])
					])),
					Object.keys(usteer || {}).length ? E('div', { class: 'ios-node-card' }, [
						E('div', { style: 'font-weight:600' }, ['usteer Roaming']),
						E('div', { class: 'ios-list-sub', style: 'margin-top:4px' }, ['Active band steering'])
					]) : null
				].filter(Boolean)),
				E('div', { class: 'ios-topo-connector' }),
				// Tier 4: Clients
				clientGrid
			])
		]);

		const viewSeg = E('div', { class: 'ios-seg' });
		const viewTabs = [
			['map', 'Map'],
			['devices', `Devices (${managedDevs.length || allClients.length})`],
			['schedules', 'Schedules'],
			['mesh', 'Mesh Wi-Fi']
		];

		root.appendChild(E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['Topology & Devices']),
				E('p', { class: 'ios-page-sub' }, [
					`Total Data Used: ${charts.fmtBytes(wanTotalBytes)} · ${cnt5 + cnt2} Wireless · ${cntWired} Wired`
				])
			]),
			viewSeg
		]));

		const tabMount = E('div', { style: 'display:flex;flex-direction:column;gap:14px' });
		root.appendChild(tabMount);

		const renderDevicesTab = () => {
			const devSearch = E('input', { type: 'search', placeholder: 'Search name, IP, or MAC…', style: 'min-width:220px' });
			const listCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('div', {}, [
						E('div', { class: 'ios-card-title', style: 'margin:0' }, ['Connected & Known Devices']),
						E('div', { class: 'ios-list-sub' }, ['Reserve Fixed IP (DHCP), Block/Pause Internet immediately, or send Wake-on-LAN'])
					]),
					devSearch
				])
			]);
			const listEl = E('div', { class: 'ios-list' });
			listCard.appendChild(listEl);

			const drawList = () => {
				const q = devSearch.value.trim().toLowerCase();
				const rows = managedDevs.filter((d) => !q || (d.name || '').toLowerCase().includes(q) || (d.ip || '').includes(q) || (d.mac || '').toLowerCase().includes(q));
				listEl.innerHTML = '';
				if (!rows.length) {
					listEl.appendChild(E('div', { class: 'ios-empty-note' }, ['No matching devices found.']));
					return;
				}
				rows.forEach((d) => {
					const blockSw = charts.iosSwitch(!!d.blocked, (blk) => {
						callDevBlock(d.mac, d.name, blk, 0).then(() => {
							d.blocked = blk;
							charts.toast(`${d.name}: ${blk ? 'Internet Blocked' : 'Internet Allowed'}`, blk ? 'warn' : 'ok');
							drawList();
						});
					});
					const reserveBtn = E('button', { type: 'button', class: `btn ${d.fixed_ip ? '' : 'primary'}`, style: 'padding:4px 10px;font-size:12px' }, [
						d.fixed_ip ? `Fixed ${d.fixed_ip} ✕` : `Reserve ${d.ip}`
					]);
					reserveBtn.addEventListener('click', () => {
						if (d.fixed_ip) {
							callDevReserve(d.mac, '', '', true).then(() => {
								d.fixed_ip = null;
								charts.toast(`Removed fixed IP for ${d.name}`, 'ok');
								drawList();
							});
						} else if (d.ip && d.ip !== '—') {
							callDevReserve(d.mac, d.ip, d.name, false).then((r) => {
								if (r?.ok) {
									d.fixed_ip = d.ip;
									charts.toast(`Reserved ${d.ip} for ${d.name}`, 'ok');
									drawList();
								} else charts.toast(r?.error || 'Reserve failed', 'err');
							});
						}
					});
					const wolBtn = E('button', { type: 'button', class: 'btn', style: 'padding:4px 10px;font-size:12px' }, ['Wake']);
					wolBtn.addEventListener('click', () => {
						callDevWake(d.mac).then((r) => charts.toast(r?.output || r?.error || 'WoL sent', r?.ok ? 'ok' : 'warn'));
					});

					listEl.appendChild(E('div', { class: 'ios-list-row', style: 'flex-wrap:wrap;gap:10px' }, [
						E('div', { style: 'min-width:190px;flex:1' }, [
							E('div', { style: 'display:flex;align-items:center;gap:6px' }, [
								E('span', { class: 'ios-dot ' + (d.online ? 'green' : 'gray') }),
								E('strong', {}, [d.name]),
								d.blocked ? E('span', { class: 'badge danger' }, ['Blocked']) : null
							].filter(Boolean)),
							E('div', { class: 'ios-list-sub' }, [`${d.ip} · ${d.mac} · ${d.band}`])
						]),
						E('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap' }, [
							d.ip !== '—' ? reserveBtn : null,
							wolBtn,
							E('span', { class: 'ios-list-sub' }, ['Block']),
							blockSw
						].filter(Boolean))
					]));
				});
			};
			devSearch.addEventListener('input', drawList);
			drawList();
			listCard.appendChild(charts.advancedDetails('How Fixed IP, Blocking & Wake work', [
				'Fixed IP writes /etc/config/dhcp host entries; Block internet writes priority -5 nftables rules + flushes conntrack sessions; Wake sends Magic Packets via etherwake.'
			]));
			tabMount.appendChild(listCard);
		};

		const renderSchedulesTab = () => {
			let selMac = managedDevs[0]?.mac || '';
			const devSel = E('select', {}, managedDevs.map((d) => E('option', { value: d.mac }, [`${d.name} (${d.ip})`])));
			const allDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
			let selDays = new Set(allDays);
			const dayBar = E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' });
			const startIn = E('input', { type: 'text', value: '22:00', style: 'width:110px' });
			const stopIn = E('input', { type: 'text', value: '06:30', style: 'width:110px' });

			const syncFromDev = () => {
				selMac = devSel.value;
				const dev = managedDevs.find((x) => x.mac === selMac);
				if (dev?.schedule) {
					selDays = new Set((dev.schedule.weekdays || 'Mon Tue Wed Thu Fri Sat Sun').split(/\s+/).filter(Boolean));
					startIn.value = (dev.schedule.start_time || '22:00:00').slice(0, 5);
					stopIn.value = (dev.schedule.stop_time || '06:30:00').slice(0, 5);
				} else {
					selDays = new Set(allDays);
					startIn.value = '22:00';
					stopIn.value = '06:30';
				}
				dayBar.querySelectorAll('button').forEach((b) => {
					const active = selDays.has(b.dataset.day);
					b.classList.toggle('primary', active);
				});
			};

			allDays.forEach((d) => {
				const b = E('button', { type: 'button', 'data-day': d, class: 'btn primary', style: 'padding:5px 10px;font-size:12px' }, [d]);
				b.addEventListener('click', () => {
					if (selDays.has(d)) selDays.delete(d); else selDays.add(d);
					b.classList.toggle('primary', selDays.has(d));
				});
				dayBar.appendChild(b);
			});
			devSel.addEventListener('change', syncFromDev);

			const saveBtn = E('button', { type: 'button', class: 'btn primary' }, ['Save Bedtime Block Rule']);
			const rmBtn = E('button', { type: 'button', class: 'btn cbi-button-negative' }, ['Remove Rule']);
			saveBtn.addEventListener('click', () => {
				const dev = managedDevs.find((x) => x.mac === devSel.value);
				if (!dev) return;
				const daysStr = Array.from(selDays).join(' ') || 'Mon Tue Wed Thu Fri Sat Sun';
				callSchedSave(dev.mac, dev.name, daysStr, startIn.value.trim(), stopIn.value.trim(), true, false)
					.then(() => {
						charts.toast(`Saved schedule for ${dev.name}`, 'ok');
						setTimeout(() => window.location.reload(), 650);
					});
			});
			rmBtn.addEventListener('click', () => {
				const dev = managedDevs.find((x) => x.mac === devSel.value);
				if (!dev) return;
				callSchedSave(dev.mac, dev.name, '', '', '', false, true).then(() => {
					charts.toast(`Removed schedule for ${dev.name}`, 'ok');
					setTimeout(() => window.location.reload(), 650);
				});
			});

			const edCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('span', { class: 'ios-card-title' }, ['Parental Controls & Bedtime Internet Schedules']),
					charts.helpTip('Firewall Bedtime Rules', 'Blocks WAN access for a selected MAC address between Start and End hours on selected weekdays using nftables time rules.')
				]),
				E('div', { class: 'ios-list' }, [
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Device']), devSel]),
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Blocked Days']), dayBar]),
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Bedtime Block Window (24h)']), E('div', { style: 'display:flex;align-items:center;gap:8px' }, [startIn, 'to', stopIn])])
				]),
				E('div', { style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px' }, [rmBtn, saveBtn])
			]);

			const activeScheds = managedDevs.filter((d) => !!d.schedule);
			const activeCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [E('span', { class: 'ios-card-title' }, [`Active Schedules (${activeScheds.length})`])])
			]);
			if (!activeScheds.length) {
				activeCard.appendChild(E('div', { class: 'ios-empty-note' }, ['No scheduled blocks configured yet.']));
			} else {
				const sl = E('div', { class: 'ios-list' });
				activeScheds.forEach((d) => {
					sl.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', {}, [E('strong', {}, [d.name]), E('div', { class: 'ios-list-sub' }, [`${d.schedule.weekdays} · ${d.schedule.start_time.slice(0, 5)}–${d.schedule.stop_time.slice(0, 5)}`])]),
						E('span', { class: 'badge warn' }, ['Scheduled'])
					]));
				});
				activeCard.appendChild(sl);
			}
			syncFromDev();
			tabMount.appendChild(edCard);
			tabMount.appendChild(activeCard);
		};

		const renderMeshTab = () => {
			const mesh = extrasRes?.mesh || {};
			const card = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('div', {}, [
						E('div', { style: 'display:flex;align-items:center;gap:6px' }, [
							E('span', { class: 'ios-card-title', style: 'margin:0' }, ['Mesh Wi-Fi & Seamless Roaming (802.11r / k / v)']),
							charts.helpTip('Fast BSS Transition', 'Enables 802.11r, 802.11k neighbor reports, and 802.11v client steering across AP interfaces so devices roam smoothly between bands and mesh nodes.')
						]),
						E('div', { class: 'ios-list-sub' }, [`Backhaul: ${mesh.backhaul || 'wireless'} · ${mesh.ap_count || radioCards.length} AP radio(s) · ${mesh.dawn_installed ? 'dawn active' : 'usteer/hostapd ready'}`])
					]),
					charts.iosSwitch(!!mesh.roaming, (en) => {
						callMeshSave(en).then(() => charts.toast(`Fast Roaming ${en ? 'enabled' : 'disabled'} (reloading Wi-Fi)`, 'ok'));
					})
				]),
				charts.advancedDetails('Extend coverage with another OpenWrt node', [
					'1. Connect your satellite OpenWrt router in Dumb AP / WDS Client mode on LAN.',
					'2. Match SSID, WPA2/WPA3 passphrase, and mobility domain with Seamless Roaming turned ON above.',
					'3. Install usteer or dawn in Software to coordinate automatic AP handoffs.'
				])
			]);
			tabMount.appendChild(card);
		};

		const switchTab = (id) => {
			this.viewTab = id;
			window.location.hash = '#' + id;
			viewSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x.dataset.tab === id));
			tabMount.innerHTML = '';
			if (id === 'map') {
				tabMount.appendChild(E('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between' }, [seg, searchInput]));
				tabMount.appendChild(topoCanvas);
			} else if (id === 'devices') renderDevicesTab();
			else if (id === 'schedules') renderSchedulesTab();
			else renderMeshTab();
		};

		viewTabs.forEach(([id, lbl]) => {
			const b = E('button', { type: 'button', 'data-tab': id, class: id === this.viewTab ? 'active' : '' }, [lbl]);
			b.addEventListener('click', () => switchTab(id));
			viewSeg.appendChild(b);
		});

		switchTab(this.viewTab);

		if (this._topoTimer) clearInterval(this._topoTimer);
		let topoInflight = false;
		this._topoTimer = window.setInterval(() => {
			if (!root.isConnected) {
				clearInterval(this._topoTimer);
				this._topoTimer = null;
				return;
			}
			if (document.hidden || topoInflight) return;
			if (localStorage.getItem('vanta.autorefresh') === 'off') return;
			if (this.viewTab !== 'map') return;
			if (document.getElementById('modal_overlay')?.classList?.contains('in')) return;
			topoInflight = true;
			Promise.all([callTelemetry(), callWifiClients()]).then(([nextTel, nextWifi]) => {
				topoInflight = false;
				window.__iosPublishTelemetry?.(nextTel);
				const list = Array.isArray(nextWifi?.clients) ? nextWifi.clients : [];
				list.forEach((b) => {
					const m = (b.mac || '').toUpperCase();
					const existing = clientsByMac[m];
					if (existing) {
						existing.type = b.band === '5 GHz' ? '5g' : '2g';
						existing.band = b.band || 'Wi-Fi';
						existing.ssid = b.ssid || existing.ssid;
						existing.rssi = typeof b.signal === 'number' ? b.signal : existing.rssi;
						existing.noise = typeof b.noise === 'number' ? b.noise : existing.noise;
						existing.rxRate = b.rx_rate || existing.rxRate;
						existing.txRate = b.tx_rate || existing.txRate;
					}
				});
				renderClients(false);
			}).catch(() => { topoInflight = false; });
		}, 5000);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
