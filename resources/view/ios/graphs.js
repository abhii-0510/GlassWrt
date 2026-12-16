'use strict';
'require view';
'require rpc';
'require network';
'require ui';
'require iosCharts as charts';

const callHistory = rpc.declare({ object: 'luci.ios', method: 'telemetry_history', expect: {} });
const callTelemetry = rpc.declare({ object: 'luci.ios', method: 'telemetry', expect: {} });
const callNlbw = rpc.declare({ object: 'luci.ios', method: 'nlbw_stats', expect: {} });
const callSetUsageConfig = rpc.declare({ object: 'luci.ios', method: 'set_usage_config', params: ['reset_day', 'reset_now'], expect: {} });

function isLanFacing(ifaceName) {
	return ifaceName === 'br-lan' || /^phy[0-9]+-ap/.test(ifaceName) || /^lan/.test(ifaceName);
}

function computeRatesFromRing(samples, ifaceName) {
	const dl = [], ul = [];
	const swapDir = isLanFacing(ifaceName);
	for (let i = 1; i < samples.length; i++) {
		const dt = Math.max(0.3, (samples[i][1] - samples[i - 1][1]) / 1000);
		const n0 = samples[i - 1][4]?.[ifaceName];
		const n1 = samples[i][4]?.[ifaceName];
		if (n0 && n1) {
			const rxRate = Math.max(0, (n1[0] - n0[0]) / dt);
			const txRate = Math.max(0, (n1[1] - n0[1]) / dt);
			dl.push(swapDir ? txRate : rxRate);
			ul.push(swapDir ? rxRate : txRate);
		} else {
			dl.push(0);
			ul.push(0);
		}
	}
	return { dl, ul };
}

function computeCpuSeries(samples) {
	const out = [];
	for (let i = 1; i < samples.length; i++) {
		const a = samples[i - 1][2]?.cpu;
		const b = samples[i][2]?.cpu;
		if (!a || !b) { out.push(0); continue; }
		const totA = a.reduce((s, v) => s + v, 0);
		const totB = b.reduce((s, v) => s + v, 0);
		const idleA = (a[3] || 0) + (a[4] || 0);
		const idleB = (b[3] || 0) + (b[4] || 0);
		const dTot = Math.max(1, totB - totA);
		const dIdle = Math.max(0, idleB - idleA);
		out.push(+Math.max(0, Math.min(100, ((dTot - dIdle) / dTot) * 100)).toFixed(1));
	}
	return out;
}

return view.extend({
	samples: [],
	selectedIface: null,
	timerId: null,

	load() {
		return Promise.all([
			L.resolveDefault(callHistory(), { samples: [] }),
			callTelemetry(),
			callNlbw(),
			network.getHostHints(),
			network.getWANNetworks()
		]);
	},

	render([hist, tel, nlbw, hosthints, wans]) {
		this.samples = Array.isArray(hist?.samples) ? hist.samples.slice() : [];

		// Universal WAN detection: kernel default route -> LuCI active WAN -> highest traffic interface
		const netMap = tel?.net || {};
		const trafficOf = (n) => (Number(netMap[n]?.rx_bytes) || 0) + (Number(netMap[n]?.tx_bytes) || 0);
		const activeWan = (wans || []).find((w) => w.isUp() && trafficOf(w.getL3Device()?.getName() || '') > 0);
		const activeNames = Object.keys(netMap).filter((n) => trafficOf(n) > 0 || n === tel?.default_wan_iface || n === 'br-lan');
		activeNames.sort((a, b) => {
			if (a === tel?.default_wan_iface) return -1;
			if (b === tel?.default_wan_iface) return 1;
			return trafficOf(b) - trafficOf(a);
		});

		this.selectedIface = (tel?.default_wan_iface && netMap[tel.default_wan_iface])
			? tel.default_wan_iface
			: (activeWan?.getL3Device()?.getName() || activeNames[0] || Object.keys(netMap)[0] || 'br-lan');

		const root = E('div', { class: 'ios-page' });
		const seg = E('div', { class: 'ios-seg' });
		const pickIfs = activeNames.length ? activeNames.slice(0, 4) : [this.selectedIface];

		const head = E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['Graphs & Stats']),
				E('p', { class: 'ios-page-sub' }, ['Real-time 1s live throughput, CPU & RAM telemetry, total & per-device data usage'])
			]),
			seg
		]);

		// KPI Row
		const cpuRingBox = E('div', { style: 'display:flex;align-items:center;gap:14px' });
		const memRingBox = E('div', { style: 'display:flex;align-items:center;gap:14px' });
		const tempKpi = E('div', { class: 'ios-metric' }, ['—']);
		const totalDataKpi = E('div', { class: 'ios-metric', style: 'font-size:28px' }, ['—']);
		const totalDataSub = E('div', { class: 'ios-metric-foot' }, ['—']);
		const resetDayBtn = E('button', {
			type: 'button',
			class: 'ios-mini-btn',
			style: 'font-size:11px;padding:2px 8px'
		}, [`Day ${tel?.monthly?.reset_day || 1} ✎`]);

		let latestMonthly = tel?.monthly || { period: '', reset_day: 1, rx_bytes: 0, tx_bytes: 0, total_bytes: 0 };
		resetDayBtn.addEventListener('click', () => {
			const sel = E('select', { class: 'ios-hs-input' },
				Array.from({ length: 28 }, (_, i) => {
					const d = i + 1;
					return E('option', { value: String(d), selected: d === (latestMonthly.reset_day || 1) ? 'selected' : null }, [`Day ${d} of every month`]);
				})
			);
			ui.showModal('Monthly Data Reset Schedule', [
				E('p', { class: 'ios-list-sub', style: 'margin-bottom:10px' }, [
					'Monthly WAN usage & per-device stats persist across reboots and reset automatically once a month on your selected billing day.'
				]),
				E('div', { style: 'margin-bottom:14px' }, [sel]),
				E('div', { style: 'display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap' }, [
					E('button', {
						type: 'button',
						class: 'btn danger',
						click: () => {
							const d = Number(sel.value) || 1;
							callSetUsageConfig(d, true).then((r) => {
								if (r?.monthly) {
									latestMonthly = r.monthly;
									resetDayBtn.textContent = `Day ${r.monthly.reset_day} ✎`;
									totalDataKpi.textContent = charts.fmtBytes(0);
									totalDataSub.textContent = `${this.selectedIface} (${r.monthly.period}): ↓ 0 B · ↑ 0 B`;
								}
								ui.hideModal();
							});
						}
					}, ['Reset Now']),
					E('div', { style: 'display:flex;gap:8px' }, [
						E('button', { type: 'button', class: 'btn', click: ui.hideModal }, ['Cancel']),
						E('button', {
							type: 'button',
							class: 'btn primary',
							click: () => {
								const d = Number(sel.value) || 1;
								callSetUsageConfig(d, false).then((r) => {
									if (r?.monthly) {
										latestMonthly = r.monthly;
										resetDayBtn.textContent = `Day ${r.monthly.reset_day} ✎`;
									}
									ui.hideModal();
								});
							}
						}, ['Save Schedule'])
					])
				])
			]);
		});

		const kpiRow = E('div', { class: 'ios-grid-4' }, [
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-kicker' }, ['CPU Load']),
				cpuRingBox
			]),
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-kicker' }, ['RAM Usage']),
				memRingBox
			]),
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-head', style: 'margin-bottom:4px' }, [
					E('span', { class: 'ios-card-kicker' }, ['Total Data Used']),
					resetDayBtn
				]),
				totalDataKpi,
				totalDataSub
			]),
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-kicker' }, ['SoC Thermal']),
				tempKpi,
				E('div', { class: 'ios-metric-foot' }, [`Conntrack: ${tel?.conntrack?.count || 0} flows`])
			])
		]);

		// Live Download & Upload Charts
		const dlBadge = E('span', { style: 'color:#64D2FF;font-weight:700;font-size:15px;font-variant-numeric:tabular-nums' }, ['↓ 0 bps']);
		const ulBadge = E('span', { style: 'color:#BF5AF2;font-weight:700;font-size:15px;font-variant-numeric:tabular-nums' }, ['↑ 0 bps']);
		const dlChartWrap = E('div', { class: 'ios-chart-box' });
		const ulChartWrap = E('div', { class: 'ios-chart-box' });
		const cpuChartWrap = E('div', { class: 'ios-chart-box' });

		const chartsRow = E('div', { class: 'ios-grid-3' }, [
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-head' }, [
					E('span', { class: 'ios-card-kicker' }, ['Live Download']),
					dlBadge
				]),
				dlChartWrap
			]),
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-head' }, [
					E('span', { class: 'ios-card-kicker' }, ['Live Upload']),
					ulBadge
				]),
				ulChartWrap
			]),
			E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-head' }, [
					E('span', { class: 'ios-card-kicker' }, ['CPU Utilization']),
					E('span', { class: 'ios-list-sub' }, ['1s live'])
				]),
				cpuChartWrap
			])
		]);

		// nlbwmon Top Talkers & Protocols (clean aligned layout)
		const nlbwRows = Array.isArray(nlbw?.data) ? nlbw.data : [];
		const cols = nlbw?.columns || [];
		const idxProto = cols.indexOf('layer7');
		const idxRawProto = cols.indexOf('proto');
		const idxIp = cols.indexOf('ip');
		const idxMac = cols.indexOf('mac');
		const idxRx = cols.indexOf('rx_bytes');
		const idxTx = cols.indexOf('tx_bytes');

		const byClient = {};
		const byProto = {};
		let totalNlbw = 0;

		nlbwRows.forEach((r) => {
			const rx = Number(r[idxRx]) || 0;
			const tx = Number(r[idxTx]) || 0;
			const sum = rx + tx;
			totalNlbw += sum;

			const ip = r[idxIp] || '?';
			const mac = (r[idxMac] || '').toUpperCase();
			if (!byClient[ip]) byClient[ip] = { ip, mac, rx: 0, tx: 0, total: 0 };
			byClient[ip].rx += rx;
			byClient[ip].tx += tx;
			byClient[ip].total += sum;

			const proto = r[idxProto] || r[idxRawProto] || 'Other';
			byProto[proto] = (byProto[proto] || 0) + sum;
		});

		const topClients = Object.values(byClient).sort((a, b) => b.total - a.total).slice(0, 10);
		const topProtos = Object.entries(byProto).sort((a, b) => b[1] - a[1]).slice(0, 7);
		const protoColors = ['#0A84FF', '#30D158', '#BF5AF2', '#FF9F0A', '#64D2FF', '#FF453A', '#5E5CE6'];

		const protoCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['Traffic by Protocol']),
				E('span', { class: 'ios-list-sub' }, ['Total ' + charts.fmtBytes(totalNlbw)])
			]),
			topProtos.length
				? E('div', { class: 'ios-list' }, topProtos.map(([name, bytes], i) => {
					const pct = totalNlbw ? Math.max(2, (bytes / totalNlbw) * 100) : 0;
					return E('div', { class: 'ios-list-row', style: 'display:block;padding:10px 0' }, [
						E('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px' }, [
							E('span', { style: 'font-weight:600;font-size:13.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, [name]),
							E('span', { style: 'color:var(--ios-muted);font-size:12.5px;white-space:nowrap;flex-shrink:0' }, [`${charts.fmtBytes(bytes)} · ${pct.toFixed(1)}%`])
						]),
						E('div', { class: 'ios-bar-track' }, [
							E('div', { class: 'ios-bar-fill', style: `width:${pct.toFixed(1)}%;background:${protoColors[i % protoColors.length]}` })
						])
					]);
				}))
				: E('div', { class: 'ios-list-sub' }, ['No nlbwmon protocol records yet.'])
		]);

		const talkersCard = E('div', { class: 'ios-card' }, [
			E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['Per-Device Data Used']),
				E('span', { class: 'ios-list-sub' }, ['Down / Up / Total'])
			]),
			topClients.length
				? E('div', { class: 'ios-list' }, topClients.map((c, idx) => {
					const host = hosthints?.getHostnameByMACAddr?.(c.mac) || hosthints?.getHostnameByIPAddr?.(c.ip) || c.ip;
					const pct = totalNlbw ? Math.max(2, (c.total / totalNlbw) * 100) : 0;
					return E('div', { class: 'ios-list-row', style: 'display:block;padding:10px 0' }, [
						E('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px' }, [
							E('div', { class: 'ios-list-left' }, [
								E('span', { class: 'ios-rank-badge' }, [String(idx + 1)]),
								E('div', {}, [
									E('div', { class: 'ios-list-title' }, [host]),
									E('div', { class: 'ios-list-sub' }, [`${c.ip} · ↓ ${charts.fmtBytes(c.rx)} · ↑ ${charts.fmtBytes(c.tx)}`])
								])
							]),
							E('strong', { style: 'font-size:13.5px;white-space:nowrap;flex-shrink:0' }, [charts.fmtBytes(c.total)])
						]),
						E('div', { class: 'ios-bar-track' }, [
							E('div', { class: 'ios-bar-fill', style: `width:${pct.toFixed(1)}%;background:#0A84FF` })
						])
					]);
				}))
				: E('div', { class: 'ios-list-sub' }, ['No client bandwidth stats yet.'])
		]);

		const updateCharts = (latestTel, animateCharts = true) => {
			const rates = computeRatesFromRing(this.samples, this.selectedIface);
			const recentDl = rates.dl.slice(-30).map((b) => +((b * 8) / 1000000).toFixed(3));
			const recentUl = rates.ul.slice(-30).map((b) => +((b * 8) / 1000000).toFixed(3));
			const curDl = rates.dl[rates.dl.length - 1] || 0;
			const curUl = rates.ul[rates.ul.length - 1] || 0;

			dlBadge.textContent = '↓ ' + charts.fmtMbps(curDl);
			ulBadge.textContent = '↑ ' + charts.fmtMbps(curUl);

			dlChartWrap.innerHTML = '';
			dlChartWrap.appendChild(charts.buildMultiLine([
				{ label: 'Download', color: '#64D2FF', values: recentDl.length ? recentDl : [0, 0] }
			], {
				minMax: 0.1,
				animate: animateCharts,
				xLabels: ['History', 'Now'],
				formatY: (v) => v >= 10 ? Math.round(v) + 'M' : v.toFixed(1) + 'M'
			}));

			ulChartWrap.innerHTML = '';
			ulChartWrap.appendChild(charts.buildMultiLine([
				{ label: 'Upload', color: '#BF5AF2', values: recentUl.length ? recentUl : [0, 0] }
			], {
				minMax: 0.1,
				animate: animateCharts,
				xLabels: ['History', 'Now'],
				formatY: (v) => v >= 10 ? Math.round(v) + 'M' : v.toFixed(1) + 'M'
			}));

			const cpuSeries = computeCpuSeries(this.samples).slice(-30);
			const curCpu = cpuSeries[cpuSeries.length - 1] || 0;
			cpuChartWrap.innerHTML = '';
			cpuChartWrap.appendChild(charts.buildMultiLine([
				{ label: 'CPU %', color: '#30D158', values: cpuSeries.length ? cpuSeries : [0, 0] }
			], {
				minMax: 20,
				animate: animateCharts,
				xLabels: ['History', 'Now'],
				formatY: (v) => Math.round(v) + '%'
			}));

			cpuRingBox.innerHTML = '';
			cpuRingBox.appendChild(charts.buildRing(curCpu, { color: '#30D158' }));
			cpuRingBox.appendChild(E('div', {}, [
				E('div', { style: 'font-weight:600;font-size:15px' }, [`${curCpu.toFixed(1)}% Active`]),
				E('div', { class: 'ios-list-sub' }, ['Load: ' + (latestTel?.load?.join(' ') || '—')])
			]));

			const mem = latestTel?.memory || {};
			const memPct = mem.total ? (mem.used / mem.total) * 100 : 0;
			memRingBox.innerHTML = '';
			memRingBox.appendChild(charts.buildRing(memPct, { color: '#0A84FF' }));
			memRingBox.appendChild(E('div', {}, [
				E('div', { style: 'font-weight:600;font-size:15px' }, [charts.fmtBytes(mem.used)]),
				E('div', { class: 'ios-list-sub' }, ['of ' + charts.fmtBytes(mem.total)])
			]));

			if (latestTel?.monthly) {
				latestMonthly = latestTel.monthly;
				resetDayBtn.textContent = `Day ${latestMonthly.reset_day || 1} ✎`;
			}
			const wanIfaceName = latestTel?.default_wan_iface || tel?.default_wan_iface;
			if (this.selectedIface === wanIfaceName && latestTel?.monthly) {
				const m = latestTel.monthly;
				totalDataKpi.textContent = charts.fmtBytes(m.total_bytes || 0);
				totalDataSub.textContent = `${this.selectedIface} (${m.period || 'Month'}): ↓ ${charts.fmtBytes(m.rx_bytes || 0)} · ↑ ${charts.fmtBytes(m.tx_bytes || 0)}`;
			} else {
				const ifStats = latestTel?.net?.[this.selectedIface] || {};
				const swapDir = isLanFacing(this.selectedIface);
				const dlBytes = swapDir ? (ifStats.tx_bytes || 0) : (ifStats.rx_bytes || 0);
				const ulBytes = swapDir ? (ifStats.rx_bytes || 0) : (ifStats.tx_bytes || 0);
				totalDataKpi.textContent = charts.fmtBytes(dlBytes + ulBytes);
				totalDataSub.textContent = `${this.selectedIface}: ↓ ${charts.fmtBytes(dlBytes)} · ↑ ${charts.fmtBytes(ulBytes)}`;
			}

			const tempC = latestTel?.thermal?.[0]?.celsius;
			tempKpi.innerHTML = '';
			tempKpi.appendChild(document.createTextNode(tempC != null ? String(tempC) : '—'));
			tempKpi.appendChild(E('span', { class: 'ios-metric-unit' }, ['°C']));
		};

		pickIfs.forEach((ifName) => {
			const label = (ifName === tel?.default_wan_iface) ? `WAN (${ifName})` : ifName;
			const btn = E('button', {
				type: 'button',
				class: ifName === this.selectedIface ? 'active' : ''
			}, [label]);
			btn.addEventListener('click', () => {
				this.selectedIface = ifName;
				seg.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
				updateCharts(tel, false);
			});
			seg.appendChild(btn);
		});

		// Push initial telemetry sample cleanly so delta is ready at t+1s
		let localSeq = this.samples.length ? this.samples[this.samples.length - 1][0] : 0;
		const pushTelSample = (t) => {
			if (!t || !t.net) return;
			const netMapNew = {};
			for (const k in t.net)
				netMapNew[k] = [t.net[k].rx_bytes, t.net[k].tx_bytes];
			this.samples.push([++localSeq, t.ts || Date.now(), t.cpus || {}, t.memory?.available || 0, netMapNew]);
			if (this.samples.length > 90) this.samples.shift();
		};
		window.__iosPublishTelemetry?.(tel);
		pushTelSample(tel);
		updateCharts(tel, true);

		if (this.timerId) clearInterval(this.timerId);
		let inflight = false;
		this.timerId = window.setInterval(() => {
			if (!root.isConnected) {
				clearInterval(this.timerId);
				this.timerId = null;
				return;
			}
			if (document.hidden || inflight) return;
			inflight = true;
			callTelemetry().then((nextTel) => {
				inflight = false;
				if (!nextTel) return;
				window.__iosPublishTelemetry?.(nextTel);
				pushTelSample(nextTel);
				updateCharts(nextTel, false);
			}).catch(() => { inflight = false; });
		}, 1500);

		// Usage History Card (UnTangled Today / Month & Daily Breakdown)
		const histCard = E('div', { class: 'ios-card' });
		const mData = tel?.monthly || {};
		const wanRx = mData.rx_bytes ?? (netMap[this.selectedIface]?.rx_bytes || 0);
		const wanTx = mData.tx_bytes ?? (netMap[this.selectedIface]?.tx_bytes || 0);
		const histRows = (nlbw?.data || []).slice();
		const colFam = (nlbw?.columns || []).indexOf('family');
		const colRx = (nlbw?.columns || []).indexOf('rx_bytes');
		const colTx = (nlbw?.columns || []).indexOf('tx_bytes');
		let ipv4Tot = 0, ipv6Tot = 0;
		histRows.forEach((r) => {
			const b = (Number(r[colRx]) || 0) + (Number(r[colTx]) || 0);
			if (r[colFam] === 6 || r[colFam] === 'ipv6') ipv6Tot += b;
			else ipv4Tot += b;
		});
		const maxBar = Math.max(1, wanRx, wanTx, ipv4Tot + ipv6Tot);
		const mkMeter = (lbl, bytes, col) => E('div', { style: 'margin-bottom:10px' }, [
			E('div', { style: 'display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px' }, [
				E('span', { style: 'font-weight:600' }, [lbl]),
				E('strong', { style: 'font-variant-numeric:tabular-nums' }, [charts.fmtBytes(bytes)])
			]),
			E('div', { class: 'ios-progress-track' }, [
				E('div', { class: 'ios-progress-fill', style: `width:${Math.min(100, Math.round((bytes / maxBar) * 100))}%;background:${col}` })
			])
		]);
		histCard.appendChild(E('div', { class: 'ios-card-header' }, [
			E('div', {}, [
				E('div', { class: 'ios-card-title', style: 'margin:0' }, [`Usage History (${mData.period || 'Billing Cycle'})`]),
				E('div', { class: 'ios-list-sub' }, [`Persistent across reboots · Auto-resets on Day ${mData.reset_day || 1} each month`])
			]),
			E('span', { class: 'badge info' }, [`${charts.fmtBytes(wanRx + wanTx)} Total`])
		]));
		histCard.appendChild(E('div', { class: 'ios-grid-2' }, [
			E('div', {}, [
				mkMeter('Downloaded (↓ RX)', wanRx, 'var(--ios-blue)'),
				mkMeter('Uploaded (↑ TX)', wanTx, 'var(--ios-purple)')
			]),
			E('div', {}, [
				mkMeter('IPv4 Tracked (nlbwmon)', ipv4Tot, 'var(--ios-green)'),
				mkMeter('IPv6 Tracked (nlbwmon)', ipv6Tot, 'var(--ios-cyan)')
			])
		]));

		root.appendChild(head);
		root.appendChild(kpiRow);
		root.appendChild(chartsRow);
		root.appendChild(E('div', { class: 'ios-grid-2' }, [protoCard, talkersCard]));
		root.appendChild(histCard);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
