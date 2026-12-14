'use strict';
'require view';
'require rpc';
'require network';
'require ui';
'require iosCharts as charts';

const callSpeedHistory = rpc.declare({ object: 'luci.ios', method: 'speedtest_history', expect: {} });
const callRunSpeedtest = rpc.declare({ object: 'luci.ios', method: 'speedtest', params: ['mode'], expect: {} });
const callPingProbe = rpc.declare({ object: 'luci.ios', method: 'ping_probe', params: ['targets'], expect: {} });

function fmtTime(ms) {
	const d = new Date(ms || Date.now());
	return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

return view.extend({
	mode: 'both',
	running: false,

	load() {
		return Promise.all([
			callSpeedHistory(),
			callPingProbe(['1.1.1.1', '8.8.8.8']),
			network.getWANNetworks()
		]);
	},

	render([histRes, pingRes, wans]) {
		let history = Array.isArray(histRes?.history) ? histRes.history : [];
		const activeWan = (wans || []).find((w) => w.isUp()) || (wans || [])[0];
		const wanDev = activeWan ? (activeWan.getL3Device()?.getName() || activeWan.getDevice()?.getName() || 'WAN') : 'WAN';

		const root = E('div', { class: 'ios-page' });
		const seg = E('div', { class: 'ios-seg' });
		const runBtn = E('button', { type: 'button', class: 'btn primary', style: 'border-radius:999px;padding:9px 20px' }, ['Test Speed']);

		const modes = [
			['both', 'IPv4 + IPv6'],
			['4', 'IPv4'],
			['6', 'IPv6']
		];
		modes.forEach(([m, label]) => {
			const b = E('button', { type: 'button', class: m === this.mode ? 'active' : '' }, [label]);
			b.addEventListener('click', () => {
				this.mode = m;
				seg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
			});
			seg.appendChild(b);
		});

		const pingGrid = E('div', { class: 'ios-grid-2' });
		const renderPings = (results) => {
			pingGrid.innerHTML = '';
			(results || []).forEach((r) => {
				pingGrid.appendChild(E('div', { class: 'ios-card' }, [
					E('div', { class: 'ios-card-head' }, [
						E('span', { class: 'ios-card-kicker' }, [`Ping · ${r.host}`]),
						E('span', { class: 'badge ' + (r.ok ? 'success' : 'danger') }, [r.ok ? 'Reachable' : 'Timeout'])
					]),
					E('div', { style: 'display:flex;align-items:baseline;justify-content:space-between;gap:12px' }, [
						E('div', { class: 'ios-metric' }, [
							r.avg_ms != null ? Number(r.avg_ms).toFixed(1) : '—',
							E('span', { class: 'ios-metric-unit' }, ['ms'])
						]),
						E('div', { class: 'ios-list-sub', style: 'text-align:right' }, [
							`Jitter ${r.jitter_ms != null ? Number(r.jitter_ms).toFixed(1) + ' ms' : '—'} · Loss ${r.loss ?? 100}%`
						])
					])
				]));
			});
		};
		renderPings(pingRes?.results || []);

		const summaryCard = E('div', { class: 'ios-card' });
		const chartCard = E('div', { class: 'ios-card' });
		const historyCard = E('div', { class: 'ios-card' });

		const renderResults = () => {
			const latest = history[0] || null;
			const v4 = latest?.ipv4;
			const v6 = latest?.ipv6;

			summaryCard.innerHTML = '';
			let headline = 'Run a router-level line test';
			let desc = 'Measures directly from BlackBox to Cloudflare (12 MB probe per protocol), unaffected by device Wi-Fi speed.';
			if (v4?.ok && v6?.ok) {
				if (v6.mbps > v4.mbps) {
					const pct = Math.round(((v6.mbps - v4.mbps) / Math.max(0.1, v4.mbps)) * 100);
					headline = `IPv6 is faster, by ${pct}%.`;
				} else {
					const pct = Math.round(((v4.mbps - v6.mbps) / Math.max(0.1, v6.mbps)) * 100);
					headline = `IPv4 is faster, by ${pct}%.`;
				}
				desc = `${v4.mbps} Mbps IPv4 vs ${v6.mbps} Mbps IPv6 download.`;
			} else if (v4?.ok) {
				headline = `IPv4 Download: ${v4.mbps} Mbps`;
				desc = v6 && !v6.ok ? 'IPv6 probe unreachable on current uplink.' : 'Measured via IPv4 WAN.';
			} else if (v6?.ok) {
				headline = `IPv6 Download: ${v6.mbps} Mbps`;
				desc = 'Measured via IPv6 WAN.';
			}

			summaryCard.appendChild(E('div', {}, [
				E('h3', { style: 'margin:0 0 6px;font-size:20px' }, [headline]),
				E('p', { class: 'ios-list-sub', style: 'margin:0 0 14px' }, [desc]),
				E('div', { class: 'ios-cmp-grid', style: 'font-size:12px;color:var(--ios-muted)' }, [
					E('span', {}, ['METRIC']),
					E('span', { style: 'text-align:right;color:#5E5CE6;font-weight:700' }, ['IPv4']),
					E('span', { style: 'text-align:right;color:#30D158;font-weight:700' }, ['IPv6'])
				]),
				E('div', { class: 'ios-cmp-grid' }, [
					E('span', {}, ['Download']),
					E('span', { style: 'text-align:right;font-weight:700' }, [v4?.ok ? `${Number(v4.mbps).toFixed(1)} Mbps` : '—']),
					E('span', { style: 'text-align:right;font-weight:700' }, [v6?.ok ? `${Number(v6.mbps).toFixed(1)} Mbps` : '—'])
				]),
				E('div', { class: 'ios-cmp-grid' }, [
					E('span', {}, ['Upload']),
					E('span', { style: 'text-align:right;font-weight:700' }, [v4?.up_ok ? `${Number(v4.up_mbps).toFixed(1)} Mbps` : '—']),
					E('span', { style: 'text-align:right;font-weight:700' }, [v6?.up_ok ? `${Number(v6.up_mbps).toFixed(1)} Mbps` : '—'])
				]),
				E('div', { class: 'ios-cmp-grid' }, [
					E('span', {}, ['Ping']),
					E('span', { style: 'text-align:right' }, [v4?.ping_ms != null ? `${Number(v4.ping_ms).toFixed(1)} ms` : '—']),
					E('span', { style: 'text-align:right' }, [v6?.ping_ms != null ? `${Number(v6.ping_ms).toFixed(1)} ms` : '—'])
				]),
				E('div', { class: 'ios-cmp-grid' }, [
					E('span', {}, ['Jitter']),
					E('span', { style: 'text-align:right' }, [v4?.jitter_ms != null ? `${Number(v4.jitter_ms).toFixed(1)} ms` : '—']),
					E('span', { style: 'text-align:right' }, [v6?.jitter_ms != null ? `${Number(v6.jitter_ms).toFixed(1)} ms` : '—'])
				]),
				E('div', { class: 'ios-cmp-grid' }, [
					E('span', {}, ['Data probed']),
					E('span', { style: 'text-align:right' }, [v4?.ok ? charts.fmtBytes(v4.bytes) : '—']),
					E('span', { style: 'text-align:right' }, [v6?.ok ? charts.fmtBytes(v6.bytes) : '—'])
				])
			]));

			// History Trend Curve Chart (Download | Upload segmented toggle)
			chartCard.innerHTML = '';
			const rev = history.slice().reverse();
			const v4Dl = rev.map((e) => e.ipv4?.ok ? e.ipv4.mbps : 0);
			const v6Dl = rev.map((e) => e.ipv6?.ok ? e.ipv6.mbps : 0);
			const v4Ul = rev.map((e) => e.ipv4?.up_ok ? e.ipv4.up_mbps : 0);
			const v6Ul = rev.map((e) => e.ipv6?.up_ok ? e.ipv6.up_mbps : 0);

			let chartMetric = 'dl';
			const metricSeg = E('div', { class: 'ios-seg' });
			const chartPlot = E('div', { class: 'ios-chart-box' });

			const drawMetricChart = () => {
				chartPlot.innerHTML = '';
				const s1 = chartMetric === 'dl' ? v4Dl : v4Ul;
				const s2 = chartMetric === 'dl' ? v6Dl : v6Ul;
				const fallback1 = chartMetric === 'dl' ? (v4?.mbps || 0) : (v4?.up_mbps || 0);
				const fallback2 = chartMetric === 'dl' ? (v6?.mbps || 0) : (v6?.up_mbps || 0);
				chartPlot.appendChild(charts.buildMultiLine([
					{ label: 'IPv4', color: '#5E5CE6', values: s1.length >= 2 ? s1 : [fallback1, fallback1] },
					{ label: 'IPv6', color: '#30D158', values: s2.length >= 2 ? s2 : [fallback2, fallback2] }
				], {
					minMax: 10,
					xLabels: ['Older', 'Latest'],
					formatY: (v) => Math.round(v) + 'M'
				}));
			};

			[['dl', 'Download'], ['ul', 'Upload']].forEach(([k, lbl]) => {
				const b = E('button', { type: 'button', class: k === chartMetric ? 'active' : '' }, [lbl]);
				b.addEventListener('click', () => {
					chartMetric = k;
					metricSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
					drawMetricChart();
				});
				metricSeg.appendChild(b);
			});

			drawMetricChart();
			chartCard.appendChild(E('div', { class: 'ios-card-head' }, [
				metricSeg,
				E('span', { class: 'ios-list-sub' }, [`${history.length} tests · Mbps`])
			]));
			chartCard.appendChild(chartPlot);

			// Recent list (Screenshot 4 bottom card)
			historyCard.innerHTML = '';
			historyCard.appendChild(E('div', { class: 'ios-card-head' }, [
				E('span', { class: 'ios-card-kicker' }, ['RECENT · DOWNLOAD / UPLOAD (Mbps)'])
			]));
			if (!history.length) {
				historyCard.appendChild(E('div', { class: 'ios-list-sub' }, ['No tests run in this boot session yet. Click "Test Speed" above.']));
			} else {
				historyCard.appendChild(E('div', { class: 'ios-list' }, history.slice(0, 8).map((h) => E('div', { class: 'ios-list-row' }, [
					E('div', {}, [
						E('div', { style: 'font-weight:600' }, ['Today']),
						E('div', { class: 'ios-list-sub' }, [fmtTime(h.ts)])
					]),
					E('div', { style: 'display:flex;gap:18px;font-variant-numeric:tabular-nums' }, [
						E('div', { style: 'text-align:right' }, [
							E('div', { style: 'font-size:11px;color:#5E5CE6;font-weight:700' }, ['IPv4 ↓/↑']),
							E('div', { style: 'font-weight:700' }, [
								(h.ipv4?.ok ? Number(h.ipv4.mbps).toFixed(1) : '—') + ' / ' + (h.ipv4?.up_ok ? Number(h.ipv4.up_mbps).toFixed(1) : '—')
							])
						]),
						E('div', { style: 'text-align:right' }, [
							E('div', { style: 'font-size:11px;color:#30D158;font-weight:700' }, ['IPv6 ↓/↑']),
							E('div', { style: 'font-weight:700' }, [
								(h.ipv6?.ok ? Number(h.ipv6.mbps).toFixed(1) : '—') + ' / ' + (h.ipv6?.up_ok ? Number(h.ipv6.up_mbps).toFixed(1) : '—')
							])
						])
					])
				]))));
			}
		};

		runBtn.addEventListener('click', () => {
			if (this.running) return;
			this.running = true;
			runBtn.disabled = true;
			runBtn.textContent = 'Testing…';

			Promise.all([
				callRunSpeedtest(this.mode),
				callPingProbe(['1.1.1.1', '8.8.8.8'])
			]).then(([res, pRes]) => {
				this.running = false;
				runBtn.disabled = false;
				runBtn.textContent = 'Test Again';
				if (Array.isArray(res?.history)) history = res.history;
				renderPings(pRes?.results || []);
				renderResults();
			}).catch((e) => {
				this.running = false;
				runBtn.disabled = false;
				runBtn.textContent = 'Test Again';
				ui.addNotification(null, E('p', {}, [e.message || 'Speed test failed']), 'error');
			});
		});

		renderResults();

		root.appendChild(E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['Speed Test']),
				E('p', { class: 'ios-page-sub' }, [`Router → ${wanDev} → Cloudflare`])
			]),
			E('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' }, [seg, runBtn])
		]));
		root.appendChild(pingGrid);
		root.appendChild(E('div', { class: 'ios-grid-2' }, [summaryCard, chartCard]));
		root.appendChild(historyCard);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
