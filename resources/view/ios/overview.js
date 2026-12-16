'use strict';
'require view';
'require rpc';
'require poll';
'require network';
'require ui';
'require iosCharts as charts';

const callTelemetry = rpc.declare({ object: 'luci.ios', method: 'telemetry', expect: {} });
const callAdguardStats = rpc.declare({ object: 'luci.ios', method: 'adguard_stats', expect: {} });
const callAdguardToggle = rpc.declare({ object: 'luci.ios', method: 'adguard_toggle', params: ['enabled'], expect: {} });
const callPingProbe = rpc.declare({ object: 'luci.ios', method: 'ping_probe', params: ['targets'], expect: {} });
const callWifiPasses = rpc.declare({ object: 'luci.ios', method: 'wifi_passes', expect: {} });
const callNlbw = rpc.declare({ object: 'luci.ios', method: 'nlbw_stats', expect: {} });
const callHotspotsList = rpc.declare({ object: 'luci.ios', method: 'hotspots_list', expect: {} });
const callHotspotScan = rpc.declare({ object: 'luci.ios', method: 'hotspot_scan', expect: {} });
const callHotspotConnect = rpc.declare({ object: 'luci.ios', method: 'hotspot_connect', params: ['ssid', 'key', 'save_only'], expect: {} });
const callHotspotRemove = rpc.declare({ object: 'luci.ios', method: 'hotspot_remove', params: ['ssid'], expect: {} });
const callQuickAction = rpc.declare({ object: 'luci.ios', method: 'quick_action', params: ['action'], expect: {} });

function svgIcon(pathD) {
	const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	el.setAttribute('viewBox', '0 0 24 24');
	el.setAttribute('width', '16');
	el.setAttribute('height', '16');
	el.setAttribute('fill', 'none');
	el.setAttribute('stroke', 'currentColor');
	el.setAttribute('stroke-width', '2');
	el.setAttribute('stroke-linecap', 'round');
	el.setAttribute('stroke-linejoin', 'round');
	const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
	p.setAttribute('d', pathD);
	el.appendChild(p);
	return el;
}

function calcCpuPct(prev, curr) {
	if (!prev || !curr || !prev.cpu || !curr.cpu) return 0;
	const a = prev.cpu, b = curr.cpu;
	const totA = a.reduce((s, v) => s + v, 0);
	const totB = b.reduce((s, v) => s + v, 0);
	const idleA = (a[3] || 0) + (a[4] || 0);
	const idleB = (b[3] || 0) + (b[4] || 0);
	const dTot = Math.max(1, totB - totA);
	const dIdle = Math.max(0, idleB - idleA);
	return Math.max(0, Math.min(100, ((dTot - dIdle) / dTot) * 100));
}

return view.extend({
	prevTelemetry: null,
	pingHistory: [],

	load() {
		return Promise.all([
			callTelemetry(),
			callAdguardStats(),
			network.getWANNetworks(),
			callPingProbe(['1.1.1.1']),
			callWifiPasses(),
			network.getHostHints(),
			callNlbw(),
			callHotspotsList().catch(() => ({ active: null, saved: [] }))
		]);
	},

	buildDom([tel, ag, wans, ping, wifi, hosthints, nlbw, hotspots]) {
		const root = E('div', { class: 'ios-page' });
		this.prevTelemetry = tel;
		const firstPingRaw = ping?.results?.[0]?.avg_ms;
		const firstPing = firstPingRaw != null ? +Number(firstPingRaw).toFixed(1) : null;
		if (firstPing != null) this.pingHistory.push(firstPing);

		// Universal persistent monthly WAN data usage
		const wanIf = tel?.default_wan_iface || (wans || []).find((w) => w.isUp())?.getL3Device()?.getName() || 'br-lan';
		const wanDevStats = tel?.net?.[wanIf] || {};
		const totalDataBytes = tel?.monthly?.total_bytes ?? ((Number(wanDevStats.rx_bytes) || 0) + (Number(wanDevStats.tx_bytes) || 0));
		const headSub = E('div', { class: 'ios-page-sub', style: 'margin-top:3px' }, [
			'Uptime ', charts.fmtUptime(tel?.uptime || 0),
			' · Month Data ', charts.fmtBytes(totalDataBytes), ` (resets day ${tel?.monthly?.reset_day || 1})`
		]);

		const head = E('div', { class: 'ios-card', style: 'padding:14px 18px' }, [
			E('div', { style: 'display:flex;align-items:center;gap:16px;flex-wrap:nowrap' }, [
				E('img', {
					src: (L.env.media || '/luci-static/ios') + '/images/router-jio.png?v=2.3.0',
					alt: 'JioRouter AX6000',
					style: 'width:68px;height:68px;flex-shrink:0;object-fit:contain;filter:drop-shadow(0 8px 18px rgba(0,0,0,0.45))'
				}),
				E('div', { style: 'min-width:0;flex:1' }, [
					E('h2', { class: 'ios-page-title', style: 'font-size:26px;margin:0' }, ['Dashboard']),
					E('div', { style: 'font-size:14px;font-weight:600;color:var(--ios-text-2);margin-top:3px' }, [
						`${tel?.hostname || 'OpenWrt'}${tel?.model ? ' · ' + tel.model : ''}`
					]),
					headSub
				])
			])
		]);

		// Top 3 Cards (Screenshot 1 layout)
		const agStatus = ag?.status || {};
		const agStats = ag?.stats || {};
		const isProtected = agStatus.protection_enabled !== false && ag?.reachable;
		const totalQueries = Number(agStats.num_dns_queries || 0);
		const blockedQueries = Number(agStats.num_blocked_filtering || 0);
		const blockPct = totalQueries > 0 ? ((blockedQueries / totalQueries) * 100).toFixed(1) : '0.0';
		const avgProcMs = agStats.avg_processing_time ? +(agStats.avg_processing_time * 1000).toFixed(1) : (firstPing ?? 0);

		const toggleInput = E('input', { type: 'checkbox' });
		toggleInput.checked = !!isProtected;
		toggleInput.addEventListener('change', () => {
			const next = toggleInput.checked;
			callAdguardToggle(next).then((res) => {
				const on = res?.protection_enabled ?? next;
				heroCard.classList.toggle('is-paused', !on);
				heroTitle.textContent = on ? 'Protected' : 'Paused';
				heroSub.textContent = on
					? `AdGuard Home filtering active · ${blockedQueries.toLocaleString()} blocked (${blockPct}%)`
					: 'DNS filtering is temporarily paused';
			}).catch(() => {
				toggleInput.checked = !next;
			});
		});

		const heroTitle = E('div', { class: 'ios-hero-status' }, [
			ag?.reachable ? (isProtected ? 'Protected' : 'Paused') : 'Offline'
		]);
		const heroSub = E('div', { class: 'ios-hero-desc' }, [
			ag?.reachable
				? (isProtected
					? `AdGuard Home filtering active · ${blockedQueries.toLocaleString()} blocked (${blockPct}%)`
					: 'DNS filtering is temporarily paused')
				: 'AdGuard Home API unreachable'
		]);

		const heroCard = E('div', { class: 'ios-card ios-hero-protect' + (isProtected ? '' : ' is-paused') }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, [
					svgIcon('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'),
					'AdGuard DNS'
				]),
				E('span', { style: 'font-size:12px;opacity:0.82' }, [agStatus.version ? `v${agStatus.version}` : 'DNS:53'])
			]),
			E('div', { class: 'ios-hero-bottom' }, [
				E('div', {}, [heroTitle, heroSub]),
				E('label', { class: 'ios-switch', title: 'Toggle DNS Protection' }, [
					toggleInput,
					E('span', { class: 'ios-switch-track' })
				])
			])
		]);

		// Response card
		const latencySeries = this.pingHistory.length >= 2
			? this.pingHistory
			: [avgProcMs || 12, (avgProcMs || 12) * 0.9, (avgProcMs || 12) * 1.15, avgProcMs || 12];
		const respVal = E('div', { class: 'ios-metric' }, [
			String(avgProcMs),
			E('span', { class: 'ios-metric-unit' }, ['ms'])
		]);
		const respChartWrap = E('div', { class: 'ios-chart-box' }, [
			charts.buildSparkline(latencySeries, { color: '#64D2FF', height: 64 })
		]);
		const respCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, [
					svgIcon('M13 2L3 14h9l-1 8 10-12h-9l1-8z'),
					'Response'
				]),
				E('span', { class: 'ios-list-sub' }, [firstPing != null ? `WAN ${firstPing} ms` : 'DNS avg'])
			]),
			respVal,
			respChartWrap
		]);

		// Requests bar chart card
		const hourly = Array.isArray(agStats.dns_queries) ? agStats.dns_queries.slice(-14) : [0, 0, 0, 0];
		const reqCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, [
					svgIcon('M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20zm0 0c2.5 2.7 4 6.2 4 10s-1.5 7.3-4 10m0-20c-2.5 2.7-4 6.2-4 10s1.5 7.3 4 10M2 12h20'),
					'Requests'
				])
			]),
			E('div', { class: 'ios-metric' }, [totalQueries.toLocaleString()]),
			E('div', { class: 'ios-chart-box' }, [
				charts.buildBarChart(hourly, { color: '#5E5CE6', height: 54 })
			]),
			E('div', { class: 'ios-metric-foot' }, [
				`Last ${hourly.length} ${agStats.time_units || 'intervals'} · ${blockedQueries.toLocaleString()} blocked`
			])
		]);

		// Uplink / Internet Setup card (Screenshot 3 style)
		const activeWan = (wans || []).find((w) => w.isUp()) || (wans || [])[0];
		const wanUp = activeWan ? activeWan.isUp() : false;
		const wanName = activeWan ? activeWan.getName().toUpperCase() : 'WAN';
		const wanL3 = activeWan ? (activeWan.getL3Device()?.getName() || activeWan.getDevice()?.getName() || '—') : '—';
		const wanIp = activeWan ? (activeWan.getIPAddrs()?.[0]?.split('/')[0] || 'No IP') : 'Disconnected';
		const wanGw = activeWan ? (activeWan.getGatewayAddr() || '—') : '—';

		const uplinkCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['Internet & Wi-Fi']),
				E('a', { href: L.url('admin/network/network'), style: 'font-size:13px;font-weight:600' }, ['Configure'])
			]),
			E('div', { class: 'ios-list' }, [
				E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('img', {
							src: (L.env.media || '/luci-static/ios') + '/images/' + (wanUp ? 'wan.svg' : 'wan_disabled.svg') + '?v=3.3.0',
							alt: 'WAN',
							style: 'width:32px;height:32px;border-radius:8px;flex-shrink:0'
						}),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, [
								wanUp ? `Online via ${wanName} (${wanL3})` : 'Internet Disconnected'
							]),
							E('div', { class: 'ios-list-sub' }, [`IP ${wanIp} · Gateway ${wanGw}`])
						])
					]),
					E('div', { class: 'ios-list-right' }, [
						E('span', { class: 'ios-dot ' + (wanUp ? 'green' : 'red') }),
						E('span', {}, [wanUp ? 'Connected' : 'Down'])
					])
				]),
				...(wifi?.passes || []).slice(0, 3).map((w) => E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('span', { class: 'ios-app-ico blue' }, [
							svgIcon('M2 8.82a15 15 0 0 1 20 0M5 12.859a10 10 0 0 1 14 0M8.5 16.429a5 5 0 0 1 7 0M12 20h.01')
						]),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, [w.ssid || w.section]),
							E('div', { class: 'ios-list-sub' }, [
								`${w.band || w.device} · ${w.encryption === 'none' ? 'Open' : 'WPA2/3'}`
							])
						])
					]),
					E('div', { class: 'ios-list-right' }, [
						E('span', { class: 'ios-dot ' + (w.disabled ? 'gray' : 'green') }),
						E('span', {}, [w.disabled ? 'Off' : 'Active'])
					])
				]))
			])
		]);

		// Top Data & DNS Devices card (Screenshot 1 Devices card + per-device data)
		const nlbwCols = nlbw?.columns || [];
		const idxIp = nlbwCols.indexOf('ip');
		const idxMac = nlbwCols.indexOf('mac');
		const idxRx = nlbwCols.indexOf('rx_bytes');
		const idxTx = nlbwCols.indexOf('tx_bytes');
		const dataByIp = {};
		(nlbw?.data || []).forEach((r) => {
			const ip = r[idxIp];
			if (!ip) return;
			if (!dataByIp[ip]) dataByIp[ip] = { rx: 0, tx: 0, mac: (r[idxMac] || '').toUpperCase() };
			dataByIp[ip].rx += Number(r[idxRx]) || 0;
			dataByIp[ip].tx += Number(r[idxTx]) || 0;
		});

		const topClients = Array.isArray(agStats.top_clients) ? agStats.top_clients.slice(0, 5) : [];
		const devicesCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['Top Devices (DNS & Data)']),
				E('a', { href: L.url('admin/ios/topology'), style: 'font-size:13px;font-weight:600' }, ['Topology ›'])
			]),
			topClients.length
				? E('div', { class: 'ios-list' }, topClients.map((entry, idx) => {
					const ip = Object.keys(entry)[0];
					const count = entry[ip];
					const devUsage = dataByIp[ip];
					const name = hosthints?.getHostnameByIPAddr?.(ip) || ip;
					const devTotal = devUsage ? charts.fmtBytes(devUsage.rx + devUsage.tx) : null;
					return E('div', { class: 'ios-list-row' }, [
						E('div', { class: 'ios-list-left' }, [
							E('span', { class: 'ios-rank-badge' }, [String(idx + 1)]),
							E('div', {}, [
								E('div', { class: 'ios-list-title' }, [name]),
								E('div', { class: 'ios-list-sub' }, [
									(name !== ip ? ip + ' · ' : '') + (devTotal ? `${devTotal} used` : `${Number(count).toLocaleString()} queries`)
								])
							])
						]),
						E('div', { class: 'ios-list-right' }, [
							E('span', { style: 'color:var(--ios-text);font-weight:600' }, [devTotal || Number(count).toLocaleString()]),
							E('span', {}, [devTotal ? `${Number(count).toLocaleString()} dns` : 'queries'])
						])
					]);
				}))
				: E('div', { class: 'ios-list-sub' }, ['No DNS client activity recorded yet.'])
		]);

		// System Health Card (Screenshot 1 Settings/Status style)
		const mem = tel?.memory || {};
		const memPct = mem.total ? Math.round((mem.used / mem.total) * 100) : 0;
		const tempC = tel?.thermal?.[0]?.celsius;
		const conntrack = tel?.conntrack || {};
		const cores = Math.max(1, Object.keys(tel?.cpus || {}).filter((k) => /^cpu[0-9]+$/.test(k)).length);
		const initCpu = Math.min(100, ((Number(tel?.load?.[0]) || 0) / cores) * 100);
		const cpuSpan = E('span', { style: 'color:var(--ios-text);font-weight:600' }, [`${initCpu.toFixed(1)}%`]);
		const tempSpan = E('span', { style: 'color:var(--ios-text);font-weight:600' }, [tempC != null ? `${tempC} °C` : '—']);
		const memSpan = E('span', { style: 'color:var(--ios-text);font-weight:600' }, [
			`${charts.fmtBytes(mem.used)} / ${charts.fmtBytes(mem.total)} (${memPct}%)`
		]);
		const connSpan = E('span', { style: 'color:var(--ios-text);font-weight:600' }, [
			`${conntrack.count || 0} / ${conntrack.max || 0}`
		]);

		const healthCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['System Telemetry']),
				E('a', { href: L.url('admin/ios/graphs'), style: 'font-size:13px;font-weight:600' }, ['Live Graphs ›'])
			]),
			E('div', { class: 'ios-list' }, [
				E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('span', { class: 'ios-app-ico indigo' }, [svgIcon('M4 4h16v16H4z')]),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, ['CPU Load & Utilization']),
							E('div', { class: 'ios-list-sub' }, ['Load avg: ' + (tel?.load?.join(', ') || '—')])
						])
					]),
					E('div', { class: 'ios-list-right' }, [cpuSpan])
				]),
				E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('span', { class: 'ios-app-ico purple' }, [svgIcon('M3 7h18v10H3z')]),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, ['Memory']),
							E('div', { class: 'ios-list-sub' }, ['RAM active & buffers'])
						])
					]),
					E('div', { class: 'ios-list-right' }, [memSpan])
				]),
				E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('span', { class: 'ios-app-ico orange' }, [svgIcon('M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z')]),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, ['SoC Temperature']),
							E('div', { class: 'ios-list-sub' }, ['Thermal sensor 0'])
						])
					]),
					E('div', { class: 'ios-list-right' }, [tempSpan])
				]),
				E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('span', { class: 'ios-app-ico cyan' }, [svgIcon('M22 12h-4l-3 9L9 3l-3 9H2')]),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, ['Active Connections']),
							E('div', { class: 'ios-list-sub' }, ['Netfilter conntrack table'])
						])
					]),
					E('div', { class: 'ios-list-right' }, [connSpan])
				])
			])
		]);

		// Top Blocked Domains card
		const topBlocked = Array.isArray(agStats.top_blocked_domains) ? agStats.top_blocked_domains.slice(0, 5) : [];
		const blockedCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['Top Blocked Domains']),
				E('a', { href: `http://${window.location.hostname}:3000`, target: '_blank', rel: 'noreferrer', style: 'font-size:13px;font-weight:600' }, ['Open AdGuard ↗'])
			]),
			topBlocked.length
				? E('div', { class: 'ios-list' }, topBlocked.map((entry) => {
					const dom = Object.keys(entry)[0];
					const cnt = entry[dom];
					return E('div', { class: 'ios-list-row' }, [
						E('div', { class: 'ios-list-left' }, [
							E('span', { class: 'ios-dot red', style: 'flex-shrink:0' }),
							E('div', {}, [
								E('div', { class: 'ios-list-title', title: dom }, [dom])
							])
						]),
						E('div', { class: 'ios-list-right' }, [
							E('span', { style: 'color:var(--ios-red);font-weight:600' }, [Number(cnt).toLocaleString()])
						])
					]);
				}))
				: E('div', { class: 'ios-list-sub' }, ['No blocked domains logged yet.'])
		]);

		// Quick Actions bar
		const qaStatus = E('span', { class: 'ios-list-sub', style: 'margin-left:auto' }, ['']);
		const runAction = (btn, label, action) => {
			btn.disabled = true;
			qaStatus.textContent = `Running ${label}…`;
			callQuickAction(action).then((res) => {
				btn.disabled = false;
				qaStatus.textContent = res?.ok ? (res.message || `${label} done`) : (res?.error || 'Action failed');
				ui.addNotification(null, E('p', res?.message || `${label} completed`), res?.ok ? 'info' : 'danger');
			}).catch((err) => {
				btn.disabled = false;
				qaStatus.textContent = String(err?.message || err);
			});
		};

		const mkQaBtn = (label, colorCls, dPath, onClick) => {
			const b = E('button', { type: 'button', class: 'ios-qa-btn' }, [
				E('span', { class: `ios-app-ico ${colorCls}` }, [svgIcon(dPath)]),
				E('span', {}, [label])
			]);
			b.addEventListener('click', () => onClick(b));
			return b;
		};

		const quickActions = E('div', { class: 'ios-qa-grid' }, [
			mkQaBtn('Restart Wi-Fi', 'blue', 'M2 8.82a15 15 0 0 1 20 0M5 12.859a10 10 0 0 1 14 0M8.5 16.429a5 5 0 0 1 7 0M12 20h.01', (b) => runAction(b, 'Restart Wi-Fi', 'restart_wifi')),
			mkQaBtn('Reconnect Uplink', 'green', 'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16M16 16h5v5', (b) => runAction(b, 'Reconnect Uplink', 'reconnect_wan')),
			mkQaBtn('Flush DNS', 'purple', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', (b) => runAction(b, 'Flush DNS', 'flush_dns')),
			E('a', { href: L.url('admin/ios/speedtest'), class: 'ios-qa-btn' }, [
				E('span', { class: 'ios-app-ico orange' }, [svgIcon('M12 14l4-4M3.34 19a10 10 0 1 1 17.32 0')]),
				E('span', {}, ['Run Speed Test'])
			])
		]);

		// Backup Hotspots & Quick Failover Card
		const hsActive = hotspots?.active || null;
		const hsSavedBox = E('div', { class: 'ios-list', style: 'margin-top:10px;padding-top:6px;border-top:1px solid var(--ios-divider)' });
		const hsScanBox = E('div', { style: 'margin-top:10px;display:none' });
		const ssidInput = E('input', { type: 'text', class: 'ios-hs-input', placeholder: 'Hotspot Name (SSID)' });
		const keyInput = E('input', { type: 'password', class: 'ios-hs-input', placeholder: 'Wi-Fi Password (blank if open)' });
		const hsMsg = E('div', { class: 'ios-list-sub', style: 'margin-top:8px' }, [
			hsActive ? `Active uplink: ${hsActive.ssid || '—'} (${hsActive.device || 'wwan'})` : 'No wireless client uplink configured'
		]);

		const renderSavedHotspots = (savedList, activeObj) => {
			hsSavedBox.innerHTML = '';
			const items = Array.isArray(savedList) ? savedList : [];
			if (!items.length) {
				hsSavedBox.appendChild(E('div', { class: 'ios-list-sub' }, ['No backup hotspots saved yet. Enter credentials below or scan nearby Wi-Fi.']));
				return;
			}
			items.forEach((h) => {
				const isCurrent = activeObj && activeObj.ssid === h.ssid && !activeObj.disabled;
				const row = E('div', { class: 'ios-list-row' }, [
					E('div', { class: 'ios-list-left' }, [
						E('span', { class: 'ios-app-ico ' + (isCurrent ? 'green' : 'indigo') }, [
							svgIcon('M2 8.82a15 15 0 0 1 20 0M5 12.859a10 10 0 0 1 14 0M8.5 16.429a5 5 0 0 1 7 0M12 20h.01')
						]),
						E('div', {}, [
							E('div', { class: 'ios-list-title' }, [h.ssid]),
							E('div', { class: 'ios-list-sub' }, [
								(h.has_key ? 'WPA2/PSK' : 'Open') + (isCurrent ? ' · Currently Active' : ' · Saved Backup')
							])
						])
					]),
					E('div', { class: 'ios-hs-actions' }, [
						isCurrent
							? E('span', { class: 'ios-badge green' }, ['Active'])
							: (() => {
								const sw = E('button', { type: 'button', class: 'ios-mini-btn primary' }, ['Switch']);
								sw.addEventListener('click', () => {
									sw.disabled = true;
									sw.textContent = 'Switching…';
									callHotspotConnect(h.ssid, null, false).then((r) => {
										hsMsg.textContent = r?.ok ? `Switched uplink to ${h.ssid}` : (r?.error || 'Switch failed');
										return callHotspotsList();
									}).then((next) => {
										if (next) renderSavedHotspots(next.saved, next.active);
									}).catch(() => { sw.disabled = false; sw.textContent = 'Switch'; });
								});
								return sw;
							})(),
						(() => {
							const rm = E('button', { type: 'button', class: 'ios-mini-btn danger' }, ['Remove']);
							rm.addEventListener('click', () => {
								callHotspotRemove(h.ssid).then(() => callHotspotsList()).then((next) => {
									if (next) renderSavedHotspots(next.saved, next.active);
								});
							});
							return rm;
						})()
					])
				]);
				hsSavedBox.appendChild(row);
			});
		};
		renderSavedHotspots(hotspots?.saved || [], hsActive);

		const scanBtn = E('button', { type: 'button', class: 'ios-mini-btn' }, ['Find Nearby Hotspots']);
		scanBtn.addEventListener('click', () => {
			hsScanBox.style.display = 'block';
			hsScanBox.innerHTML = '';
			for (let i = 0; i < 3; i++) {
				hsScanBox.appendChild(E('div', { class: 'ios-skeleton', style: 'height:38px;margin-bottom:8px' }));
			}
			callHotspotScan().then((res) => {
				hsScanBox.innerHTML = '';
				const nets = res?.networks || [];
				if (!nets.length) {
					hsScanBox.appendChild(E('div', { class: 'ios-list-sub' }, ['No nearby hotspots found on ' + (res?.device || 'radio0')]));
					return;
				}
				const list = E('div', { class: 'ios-list' });
				nets.slice(0, 8).forEach((n) => {
					const pick = E('button', { type: 'button', class: 'ios-mini-btn' }, ['Select']);
					pick.addEventListener('click', () => {
						ssidInput.value = n.ssid;
						hsScanBox.style.display = 'none';
						keyInput.focus();
					});
					list.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', { class: 'ios-list-left' }, [
							E('div', {}, [
								E('div', { class: 'ios-list-title' }, [n.ssid]),
								E('div', { class: 'ios-list-sub' }, [`Signal ${n.signal || '?'} dBm · ${n.encryption || 'Unknown'}`])
							])
						]),
						pick
					]));
				});
				hsScanBox.appendChild(list);
			}).catch((err) => {
				hsScanBox.innerHTML = '';
				hsScanBox.appendChild(E('div', { class: 'ios-list-sub' }, ['Scan failed: ' + String(err?.message || err)]));
			});
		});

		const connectBtn = E('button', { type: 'button', class: 'ios-mini-btn primary' }, ['Connect']);
		const saveOnlyBtn = E('button', { type: 'button', class: 'ios-mini-btn' }, ['Save Backup']);
		const submitHotspot = (saveOnly) => {
			const s = ssidInput.value.trim();
			if (!s) { ssidInput.focus(); return; }
			connectBtn.disabled = saveOnlyBtn.disabled = true;
			hsMsg.textContent = saveOnly ? `Saving ${s}…` : `Connecting to ${s}…`;
			callHotspotConnect(s, keyInput.value, !!saveOnly).then((r) => {
				connectBtn.disabled = saveOnlyBtn.disabled = false;
				hsMsg.textContent = r?.ok ? (saveOnly ? `Saved backup ${s}` : `Switched uplink to ${s}`) : (r?.error || 'Failed');
				if (r?.ok) { ssidInput.value = ''; keyInput.value = ''; }
				return callHotspotsList();
			}).then((next) => {
				if (next) renderSavedHotspots(next.saved, next.active);
			}).catch((e) => {
				connectBtn.disabled = saveOnlyBtn.disabled = false;
				hsMsg.textContent = String(e?.message || e);
			});
		};
		connectBtn.addEventListener('click', () => submitHotspot(false));
		saveOnlyBtn.addEventListener('click', () => submitHotspot(true));

		const hotspotsCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['Backup Hotspots & Quick Failover']),
				scanBtn
			]),
			hsMsg,
			hsScanBox,
			hsSavedBox,
			E('div', { class: 'ios-hs-form' }, [
				ssidInput,
				keyInput,
				E('div', { class: 'ios-hs-actions' }, [connectBtn, saveOnlyBtn])
			])
		]);

		const suiteBar = E('div', { class: 'ios-suite-strip' }, [
			['Devices & Block', 'Fixed IP, Pause & WoL', L.url('admin/ios/topology') + '#devices', 'var(--ios-blue)'],
			['Parental Rules', 'Bedtime Schedules', L.url('admin/ios/topology') + '#schedules', 'var(--ios-orange)'],
			['VPN & Tailscale', 'WireGuard & Mesh', L.url('admin/ios/untangled') + '#vpn', 'var(--ios-green)'],
			['QoS Smart Queue', 'CAKE Bufferbloat', L.url('admin/ios/untangled') + '#sqm', 'var(--ios-purple)'],
			['Network Doctor', 'Health Diagnostics', L.url('admin/ios/doctor') + '#doctor', 'var(--ios-cyan)'],
			['USB & Snapshots', 'SMB, DLNA & Backups', L.url('admin/ios/doctor') + '#admin', 'var(--ios-indigo)']
		].map(([title, sub, href, col]) => E('a', { href, class: 'ios-suite-tile' }, [
			E('span', { class: 'ios-suite-dot', style: `background:${col}` }),
			E('div', { style: 'min-width:0' }, [
				E('div', { class: 'ios-suite-t' }, [title]),
				E('div', { class: 'ios-suite-s' }, [sub])
			])
		])));

		root.appendChild(head);
		root.appendChild(quickActions);
		root.appendChild(suiteBar);
		root.appendChild(E('div', { class: 'ios-grid-top' }, [heroCard, respCard, reqCard]));
		root.appendChild(E('div', { class: 'ios-grid-2' }, [uplinkCard, healthCard]));
		root.appendChild(hotspotsCard);
		root.appendChild(E('div', { class: 'ios-grid-2' }, [devicesCard, blockedCard]));

		window.__iosPublishTelemetry?.(tel);
		// Live poll every 2.5s for CPU, RAM, Temp, Conntrack, and header throughput
		let pingTick = 0;
		let ovInflight = false;
		if (this.timerId) clearInterval(this.timerId);
		this.timerId = window.setInterval(() => {
			if (!root.isConnected) {
				clearInterval(this.timerId);
				this.timerId = null;
				return;
			}
			if (document.hidden || ovInflight) return;
			ovInflight = true;
			const jobs = [callTelemetry()];
			if ((pingTick++ % 3) === 0) jobs.push(callPingProbe(['1.1.1.1']));
			Promise.all(jobs).then(([nextTel, nextPing]) => {
				ovInflight = false;
				window.__iosPublishTelemetry?.(nextTel);
				const cpu = calcCpuPct(this.prevTelemetry?.cpus, nextTel?.cpus);
				this.prevTelemetry = nextTel;
				cpuSpan.textContent = `${cpu.toFixed(1)}%`;

				const m = nextTel?.memory || {};
				const mp = m.total ? Math.round((m.used / m.total) * 100) : 0;
				memSpan.textContent = `${charts.fmtBytes(m.used)} / ${charts.fmtBytes(m.total)} (${mp}%)`;

				const t = nextTel?.thermal?.[0]?.celsius;
				if (t != null) tempSpan.textContent = `${t} °C`;

				const ct = nextTel?.conntrack || {};
				connSpan.textContent = `${ct.count || 0} / ${ct.max || 0}`;

				if (nextTel?.monthly) {
					headSub.textContent = `Uptime ${charts.fmtUptime(nextTel.uptime || 0)} · Month Data ${charts.fmtBytes(nextTel.monthly.total_bytes || 0)} (resets day ${nextTel.monthly.reset_day || 1})`;
				}

				const msRaw = nextPing?.results?.[0]?.avg_ms;
				const ms = msRaw != null ? +Number(msRaw).toFixed(1) : null;
				if (ms != null) {
					this.pingHistory.push(ms);
					if (this.pingHistory.length > 24) this.pingHistory.shift();
					respVal.firstChild.textContent = String(ms);
					respChartWrap.innerHTML = '';
					respChartWrap.appendChild(charts.buildSparkline(this.pingHistory, { color: '#64D2FF', height: 64, animate: false }));
				}
			}).catch(() => { ovInflight = false; });
		}, 2500);

		return root;
	},

	render(data) {
		return this.buildDom(data);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
