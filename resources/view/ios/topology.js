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
	filterMode: 'all',
	searchTerm: '',

	load() {
		return Promise.all([
			callTelemetry(),
			callWifiClients(),
			callNlbw(),
			network.getWANNetworks(),
			network.getHostHints(),
			L.resolveDefault(callDhcpLeases(), {}),
			L.resolveDefault(callUsteerLocal(), {})
		]);
	},

	render([tel, wifiRes, nlbw, wans, hosthints, leasesRes, usteer]) {
		const root = E('div', { class: 'ios-page' });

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

		const clientsByMac = {};
		const leases = leasesRes?.dhcp_leases || [];
		leases.forEach((l) => {
			const mac = (l.macaddr || '').toUpperCase();
			if (!mac) return;
			const u = usageByMac[mac] || usageByIp[l.ipaddr] || { rx: 0, tx: 0 };
			clientsByMac[mac] = {
				mac,
				ip: l.ipaddr || '—',
				name: l.hostname || hosthints?.getHostnameByMACAddr?.(mac) || mac,
				type: 'wired',
				band: 'Wired',
				ssid: 'Ethernet / LAN',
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
				const rank = { '5g': 0, '2g': 1, 'wired': 2 };
				return (rank[a.type] ?? 3) - (rank[b.type] ?? 3);
			}
			return (b.rx + b.tx) - (a.rx + a.tx);
		});

		const cnt5 = allClients.filter((c) => c.type === '5g').length;
		const cnt2 = allClients.filter((c) => c.type === '2g').length;
		const cntWired = allClients.filter((c) => c.type === 'wired').length;

		const seg = E('div', { class: 'ios-seg' });
		const filters = [
			['all', `All (${allClients.length})`],
			['5g', `5 GHz (${cnt5})`],
			['2g', `2.4 GHz (${cnt2})`],
			['wired', `Wired (${cntWired})`]
		];

		const searchInput = E('input', {
			type: 'search',
			placeholder: 'Search device, IP, MAC…',
			style: 'min-width:210px'
		});

		const clientGrid = E('div', { class: 'ios-client-grid' });

		const openInspector = (c) => {
			ui.showModal(c.name, [
				E('div', { class: 'ios-list' }, [
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['IP Address']), E('strong', {}, [c.ip])]),
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['MAC Address']), E('code', {}, [c.mac])]),
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Connection']), E('span', {}, [`${c.band} · ${c.ssid}`])]),
					c.rssi != null ? E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Signal / Noise']), E('span', {}, [`${c.rssi} dBm / ${c.noise ?? '—'} dBm`])]) : null,
					c.txRate ? E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Link PHY Rate']), E('span', {}, [`↓ ${c.txRate} Mbps · ↑ ${c.rxRate || '—'} Mbps`])]) : null,
					E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Total Data Used']), E('strong', {}, [`${charts.fmtBytes(c.rx + c.tx)} (↓ ${charts.fmtBytes(c.rx)} · ↑ ${charts.fmtBytes(c.tx)})`])]),
					c.connectedTime != null ? E('div', { class: 'ios-list-row' }, [E('span', { class: 'ios-list-sub' }, ['Connected For']), E('span', {}, [charts.fmtUptime(c.connectedTime)])]) : null
				].filter(Boolean)),
				E('div', { class: 'right', style: 'margin-top:16px' }, [
					E('button', { class: 'btn primary', click: ui.hideModal }, ['Done'])
				])
			]);
		};

		const renderClients = () => {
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
				const totalUsed = charts.fmtBytes(c.rx + c.tx);
				const card = E('div', { class: 'ios-client-card', style: `animation-delay:${Math.min(idx, 12) * 35}ms` }, [
					E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px' }, [
						E('div', { style: 'display:flex;align-items:center;gap:7px;min-width:0' }, [
							c.type !== 'wired' ? E('span', { style: 'color:var(--ios-blue);display:inline-flex;flex-shrink:0' }, [wifiSvgIcon()]) : null,
							E('div', { style: 'font-weight:600;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, [c.name])
						].filter(Boolean)),
						c.rssi != null ? signalBars(c.rssi) : E('span', { class: 'badge info' }, ['LAN'])
					]),
					E('div', { class: 'ios-list-sub', style: 'margin-bottom:8px' }, [`${c.ip} · ${c.band} · ${c.ssid}`]),
					E('div', { style: 'display:flex;justify-content:space-between;font-size:12px;color:var(--ios-muted)' }, [
						E('span', {}, [c.rssi != null ? `${c.rssi} dBm${c.txRate ? ` · ${c.txRate}M` : ''}` : c.mac]),
						E('span', { style: 'color:var(--ios-text);font-weight:600' }, [totalUsed])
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
				renderClients();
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

		root.appendChild(E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['Network Topology']),
				E('p', { class: 'ios-page-sub' }, [
					`Total Data Used: ${charts.fmtBytes(wanTotalBytes)} · ${cnt5 + cnt2} Wireless · ${cntWired} Wired (tap any device for details)`
				])
			]),
			E('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:center' }, [seg, searchInput])
		]));
		root.appendChild(topoCanvas);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
