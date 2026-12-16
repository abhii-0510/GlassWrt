'use strict';
'require baseclass';

function fmtBytes(b) {
	const n = Number(b) || 0;
	if (n >= 1099511627776) return (n / 1099511627776).toFixed(2) + ' TB';
	if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
	if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
	if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
	return Math.round(n) + ' B';
}

function fmtMbps(bytesPerSec) {
	const bits = (Number(bytesPerSec) || 0) * 8;
	if (bits >= 1000000) return (bits / 1000000).toFixed(2) + ' Mbps';
	if (bits >= 1000) return (bits / 1000).toFixed(0) + ' Kbps';
	return Math.round(bits) + ' bps';
}

function fmtUptime(sec) {
	const s = Math.max(0, Math.floor(Number(sec) || 0));
	const d = Math.floor(s / 86400);
	const h = Math.floor((s % 86400) / 3600);
	const m = Math.floor((s % 3600) / 60);
	if (d > 0) return `${d}d ${h}h ${m}m`;
	if (h > 0) return `${h}h ${m}m`;
	return `${m}m ${s % 60}s`;
}

function svgEl(tag, attrs, children) {
	const ns = 'http://www.w3.org/2000/svg';
	const el = document.createElementNS(ns, tag);
	if (attrs) {
		for (const k in attrs)
			el.setAttribute(k, String(attrs[k]));
	}
	if (Array.isArray(children))
		children.forEach((c) => { if (c) el.appendChild(c); });
	return el;
}

function attachHover(wrap, svg, coordsList, labels, seriesMeta, w, padL, plotW, fmtTip) {
	const xhair = svgEl('line', {
		x1: 0, y1: 4, x2: 0, y2: svg.viewBox.baseVal.height - 6,
		stroke: 'rgba(255,255,255,0.28)', 'stroke-width': '1', 'stroke-dasharray': '3 3',
		style: 'display:none;pointer-events:none'
	});
	svg.appendChild(xhair);

	const dots = seriesMeta.map((s) => {
		const d = svgEl('circle', {
			cx: 0, cy: 0, r: 4,
			fill: s.color, stroke: '#000', 'stroke-width': '1.5',
			style: 'display:none;pointer-events:none'
		});
		svg.appendChild(d);
		return d;
	});

	const tip = E('div', { class: 'ios-chart-tip', style: 'display:none' });
	wrap.appendChild(tip);

	const count = coordsList[0]?.length || 0;
	if (!count) return;

	const showAt = (clientX) => {
		const rect = svg.getBoundingClientRect();
		if (!rect.width) return;
		const relX = ((clientX - rect.left) / rect.width) * w;
		const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
		const idx = Math.round(frac * (count - 1));
		const pt0 = coordsList[0][idx];
		if (!pt0) return;

		xhair.setAttribute('x1', pt0[0]);
		xhair.setAttribute('x2', pt0[0]);
		xhair.style.display = '';

		const lines = [];
		seriesMeta.forEach((s, si) => {
			const pt = coordsList[si]?.[idx];
			if (!pt) return;
			dots[si].setAttribute('cx', pt[0]);
			dots[si].setAttribute('cy', pt[1]);
			dots[si].style.display = '';
			const val = s.values[idx];
			const valTxt = fmtTip ? fmtTip(val) : (Number(val) >= 100 ? Math.round(val) : Number(val).toFixed(1));
			lines.push(`${s.label ? s.label + ': ' : ''}${valTxt}`);
		});

		tip.textContent = lines.join(' · ');
		tip.style.display = '';
		const pct = (pt0[0] / w) * 100;
		tip.style.left = Math.max(10, Math.min(86, pct)) + '%';
	};

	const hide = () => {
		xhair.style.display = 'none';
		dots.forEach((d) => { d.style.display = 'none'; });
		tip.style.display = 'none';
	};

	svg.addEventListener('pointermove', (ev) => showAt(ev.clientX));
	svg.addEventListener('pointerleave', hide);
}

function buildSparkline(values, opts = {}) {
	const w = opts.width || 280;
	const h = opts.height || 66;
	const color = opts.color || '#64D2FF';
	const pts = (Array.isArray(values) && values.length) ? values.map((v) => Number(v) || 0) : [0, 0];
	const pad = 4;
	const maxV = Math.max(1, ...pts);
	const minV = Math.min(0, ...pts);
	const span = Math.max(1e-6, maxV - minV);
	const stepX = (w - pad * 2) / Math.max(1, pts.length - 1);

	const coords = pts.map((v, i) => [
		+(pad + i * stepX).toFixed(1),
		+(h - pad - ((v - minV) / span) * (h - pad * 2)).toFixed(1)
	]);

	const lineD = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
	const areaD = `${lineD} L${coords[coords.length - 1][0]},${h} L${coords[0][0]},${h} Z`;
	const gradId = 'g_' + Math.random().toString(36).slice(2, 8);

	const defs = svgEl('defs', {}, [
		svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' }, [
			svgEl('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.32' }),
			svgEl('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.0' })
		])
	]);

	const lineClass = opts.animate === false ? '' : 'ios-anim-line';
	const svg = svgEl('svg', {
		class: 'ios-chart-svg',
		viewBox: `0 0 ${w} ${h}`,
		preserveAspectRatio: 'none',
		style: `height:${h}px`
	}, [
		defs,
		svgEl('path', { d: areaD, fill: `url(#${gradId})` }),
		svgEl('path', { class: lineClass, d: lineD, fill: 'none', stroke: color, 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
	]);

	const wrap = E('div', { class: 'ios-chart-rel' }, [svg]);
	attachHover(wrap, svg, [coords], [], [{ label: opts.label || '', color, values: pts }], w, pad, w - pad * 2, opts.formatTip || ((v) => `${Number(v).toFixed(1)} ms`));
	return wrap;
}

function buildBarChart(values, opts = {}) {
	const w = opts.width || 280;
	const h = opts.height || 66;
	const color = opts.color || '#5E5CE6';
	const pts = (Array.isArray(values) && values.length) ? values.map((v) => Number(v) || 0) : [0];
	const maxV = Math.max(1, ...pts);
	const gap = 4;
	const bw = Math.max(4, (w - gap * (pts.length - 1)) / pts.length);

	const bars = pts.map((v, i) => {
		const bh = Math.max(4, Math.round((v / maxV) * (h - 6)));
		const x = +(i * (bw + gap)).toFixed(1);
		const y = h - bh;
		return svgEl('rect', {
			class: 'ios-anim-bar',
			style: `--i:${i}`,
			x, y,
			width: +bw.toFixed(1),
			height: bh,
			rx: Math.min(4, bw / 2),
			fill: color,
			opacity: v > 0 ? '0.92' : '0.28'
		});
	});

	return svgEl('svg', {
		class: 'ios-chart-svg',
		viewBox: `0 0 ${w} ${h}`,
		preserveAspectRatio: 'none',
		style: `height:${h}px`
	}, bars);
}

function buildMultiLine(seriesList, opts = {}) {
	const w = opts.width || 560;
	const h = opts.height || 180;
	const padL = 42, padR = 12, padT = 12, padB = 24;
	const plotW = w - padL - padR;
	const plotH = h - padT - padB;

	let allVals = [];
	seriesList.forEach((s) => {
		if (Array.isArray(s.values))
			allVals = allVals.concat(s.values.map((v) => Number(v) || 0));
	});
	const maxV = Math.max(opts.minMax || 1, ...allVals) * 1.12;
	const children = [];

	for (let i = 0; i <= 3; i++) {
		const ratio = i / 3;
		const y = +(padT + plotH * (1 - ratio)).toFixed(1);
		const val = maxV * ratio;
		const labelTxt = opts.formatY ? opts.formatY(val) : (val >= 100 ? Math.round(val) : val.toFixed(1));
		children.push(svgEl('line', {
			x1: padL, y1: y, x2: w - padR, y2: y,
			stroke: 'rgba(142,142,147,0.18)', 'stroke-width': '1'
		}));
		const txt = svgEl('text', {
			x: padL - 6, y: y + 4,
			'text-anchor': 'end',
			fill: '#8E8E93',
			'font-size': '10',
			'font-family': 'inherit'
		});
		txt.textContent = labelTxt;
		children.push(txt);
	}

	const xLabels = opts.xLabels || [];
	xLabels.forEach((lbl, idx) => {
		const frac = xLabels.length > 1 ? idx / (xLabels.length - 1) : 0;
		const x = +(padL + plotW * frac).toFixed(1);
		const txt = svgEl('text', {
			x, y: h - 4,
			'text-anchor': idx === 0 ? 'start' : (idx === xLabels.length - 1 ? 'end' : 'middle'),
			fill: '#8E8E93',
			'font-size': '10'
		});
		txt.textContent = lbl;
		children.push(txt);
	});

	const defs = svgEl('defs', {}, []);
	children.unshift(defs);

	const coordsList = [];
	seriesList.forEach((s, si) => {
		const vals = (s.values && s.values.length) ? s.values : [0, 0];
		const stepX = plotW / Math.max(1, vals.length - 1);
		const coords = vals.map((v, i) => [
			+(padL + i * stepX).toFixed(1),
			+(padT + plotH - ((Number(v) || 0) / maxV) * plotH).toFixed(1)
		]);
		coordsList.push(coords);
		const d = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
		const gradId = 'mg_' + si + '_' + Math.random().toString(36).slice(2, 7);
		defs.appendChild(svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' }, [
			svgEl('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': '0.24' }),
			svgEl('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': '0.0' })
		]));

		if (s.area !== false) {
			const areaD = `${d} L${coords[coords.length - 1][0]},${padT + plotH} L${coords[0][0]},${padT + plotH} Z`;
			children.push(svgEl('path', { d: areaD, fill: `url(#${gradId})` }));
		}
		children.push(svgEl('path', {
			class: opts.animate === false ? '' : 'ios-anim-line',
			d, fill: 'none', stroke: s.color,
			'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
		}));
	});

	const svg = svgEl('svg', {
		class: 'ios-chart-svg',
		viewBox: `0 0 ${w} ${h}`,
		style: `height:${h}px`
	}, children);

	const wrap = E('div', { class: 'ios-chart-rel' }, [svg]);
	attachHover(wrap, svg, coordsList, xLabels, seriesList, w, padL, plotW, opts.formatTip || opts.formatY);
	return wrap;
}

function buildRing(pct, opts = {}) {
	const size = opts.size || 74;
	const stroke = opts.stroke || 7;
	const r = (size - stroke) / 2;
	const c = 2 * Math.PI * r;
	const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
	const offset = c * (1 - clamped / 100);
	const color = opts.color || '#30D158';

	const svg = svgEl('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}` }, [
		svgEl('circle', {
			cx: size / 2, cy: size / 2, r,
			fill: 'none', stroke: 'rgba(142,142,147,0.20)', 'stroke-width': stroke
		}),
		svgEl('circle', {
			cx: size / 2, cy: size / 2, r,
			fill: 'none', stroke: color, 'stroke-width': stroke,
			'stroke-linecap': 'round',
			'stroke-dasharray': c.toFixed(2),
			'stroke-dashoffset': offset.toFixed(2),
			style: 'transition: stroke-dashoffset 0.85s cubic-bezier(0.22, 1, 0.36, 1)',
			transform: `rotate(-90 ${size / 2} ${size / 2})`
		})
	]);

	const wrap = E('div', {
		style: `position:relative;width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0`
	}, [
		svg,
		E('div', { style: 'position:absolute;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums' }, [
			Math.round(clamped) + '%'
		])
	]);
	return wrap;
}

function helpTip(title, explanation) {
	const btn = E('button', {
		type: 'button',
		class: 'ios-help-btn',
		title: title,
		'aria-label': 'Help: ' + title
	}, ['?']);
	btn.addEventListener('click', (ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		if (window.L && L.ui) {
			L.ui.showModal(title, [
				E('p', { style: 'font-size:14px;line-height:1.55;color:var(--ios-text-2);margin:0 0 16px' }, [explanation]),
				E('div', { class: 'right' }, [
					E('button', { class: 'btn primary', click: () => L.ui.hideModal() }, ['Got it'])
				])
			]);
		}
	});
	return btn;
}

function advancedDetails(summary, lines) {
	const det = E('details', { class: 'ios-adv-details' }, [
		E('summary', {}, [summary || 'Advanced technical details']),
		E('div', { class: 'ios-adv-body' },
			(Array.isArray(lines) ? lines : [lines]).map((t) => E('div', { style: 'margin-top:4px' }, [t]))
		)
	]);
	return det;
}

function toast(msg, kind = 'ok') {
	let root = document.getElementById('ios-toast-host');
	if (!root) {
		root = E('div', { id: 'ios-toast-host', class: 'ios-toast-host' });
		document.body.appendChild(root);
	}
	const item = E('div', { class: `ios-toast is-${kind}` }, [msg]);
	root.appendChild(item);
	requestAnimationFrame(() => item.classList.add('in'));
	setTimeout(() => {
		item.classList.remove('in');
		setTimeout(() => item.remove(), 260);
	}, 2800);
}

function iosSwitch(checked, onChange, disabled = false) {
	const inp = E('input', { type: 'checkbox', ...(checked ? { checked: 'checked' } : {}), ...(disabled ? { disabled: 'disabled' } : {}) });
	const lbl = E('label', { class: 'ios-switch' }, [
		inp,
		E('span', { class: 'ios-switch-slider' })
	]);
	inp.addEventListener('change', () => onChange && onChange(inp.checked, inp));
	return lbl;
}

return baseclass.extend({
	fmtBytes,
	fmtMbps,
	fmtUptime,
	buildSparkline,
	buildBarChart,
	buildMultiLine,
	buildRing,
	helpTip,
	advancedDetails,
	toast,
	iosSwitch
});
