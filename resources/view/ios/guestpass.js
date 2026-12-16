'use strict';
'require view';
'require rpc';
'require ui';
'require uqr';

const callWifiPasses = rpc.declare({ object: 'luci.ios', method: 'wifi_passes', expect: {} });
const callGuestSave = rpc.declare({ object: 'luci.ios', method: 'guest_save', params: ['enabled', 'ssid', 'key', 'isolate'], expect: {} });

function wifiQrString(ssid, key, encryption) {
	const esc = (s) => String(s || '').replace(/([\\;,:"])/g, '\\$1');
	const t = (!key || encryption === 'none') ? 'nopass' : 'WPA';
	return `WIFI:T:${t};S:${esc(ssid)};P:${esc(key)};;`;
}

function wifiSvg() {
	const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	s.setAttribute('viewBox', '0 0 24 24');
	s.setAttribute('width', '17');
	s.setAttribute('height', '17');
	s.setAttribute('fill', 'none');
	s.setAttribute('stroke', 'currentColor');
	s.setAttribute('stroke-width', '2.3');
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
	selectedIndex: 0,

	load() {
		return callWifiPasses();
	},

	render(data) {
		const root = E('div', { class: 'ios-page' });

		const guestCfg = data?.guest || {
			section: 'guest_ios',
			ssid: "Abhi's Guest",
			key: 'guest2026',
			disabled: true,
			isolate: true,
			encryption: 'psk2'
		};

		const allPasses = [
			{ isGuest: true, ...guestCfg },
			...(data?.passes || []).map((p) => ({ isGuest: false, ...p }))
		];

		const seg = E('div', { class: 'ios-seg' });
		const ticketMount = E('div', { class: 'ios-wallet-wrap' });

		const renderTicket = () => {
			const pass = allPasses[this.selectedIndex] || allPasses[0];
			const isActive = !pass.disabled;
			const qrPayload = wifiQrString(pass.ssid, pass.key, pass.encryption);
			const qrSvgHtml = uqr.renderSVG(qrPayload, { pixelSize: 6, border: 2 });
			const qrFrame = E('div', { class: 'ios-qr-frame' });
			qrFrame.innerHTML = qrSvgHtml;

			ticketMount.innerHTML = '';

			const ticket = E('div', { class: 'ios-pass-ticket' + (isActive ? ' is-active' : '') }, [
				E('div', { class: 'ios-pass-top' }, [
					E('div', { class: 'ios-pass-header' }, [
						E('div', { class: 'ios-pass-badge' }, [
							E('span', { class: 'ios-pass-wifi-ico' }, [wifiSvg()]),
							E('span', {}, [pass.isGuest ? 'Guest Wi-Fi' : `Home Wi-Fi · ${pass.band || pass.device}`])
						]),
						E('div', { style: 'text-align:right' }, [
							E('div', { class: 'ios-pass-kicker' }, ['STATUS']),
							E('div', { style: 'font-size:14px;font-weight:700' }, [isActive ? 'Live' : 'Off'])
						])
					]),
					E('div', { class: 'ios-pass-kicker' }, ['WI-FI NETWORK']),
					E('div', { class: 'ios-pass-ssid' }, [pass.ssid || 'BlackBox']),
					E('div', { class: 'ios-pass-stamp' }, [isActive ? 'ACTIVE' : 'NOT ACTIVE']),
					E('div', { class: 'ios-pass-meta' }, [
						E('div', {}, [
							E('div', { class: 'ios-pass-kicker' }, ['PASSWORD']),
							E('div', { class: 'ios-pass-val' }, [pass.key ? pass.key : 'Open'])
						]),
						E('div', {}, [
							E('div', { class: 'ios-pass-kicker' }, ['BAND']),
							E('div', { class: 'ios-pass-val' }, [pass.band || '2.4 GHz'])
						]),
						E('div', {}, [
							E('div', { class: 'ios-pass-kicker' }, ['ISOLATION']),
							E('div', { class: 'ios-pass-val' }, [pass.isolate ? 'Enabled' : 'LAN'])
						])
					])
				]),
				E('div', { class: 'ios-pass-perf' }, [E('div', { class: 'ios-pass-dash' })]),
				E('div', { class: 'ios-pass-bottom' }, [
					qrFrame,
					E('div', { style: 'font-size:13px;color:rgba(255,255,255,0.82);text-align:center' }, [
						isActive ? 'Scan with iPhone or Android camera to join instantly' : 'Turn the pass on so this code works'
					])
				])
			]);

			ticketMount.appendChild(ticket);

			if (pass.isGuest) {
				const ssidIn = E('input', { type: 'text', value: pass.ssid || "Abhi's Guest", placeholder: 'Guest Network Name' });
				const keyIn = E('input', { type: 'text', value: pass.key || 'guest2026', placeholder: 'At least 8 characters' });
				const durSel = E('select', {}, [
					E('option', { value: '0', selected: 'selected' }, ['Unlimited (until turned off)']),
					E('option', { value: '1' }, ['1 hour']),
					E('option', { value: '4' }, ['4 hours']),
					E('option', { value: '24' }, ['1 day (24 hours)'])
				]);
				const isoChk = E('input', { type: 'checkbox' });
				isoChk.checked = pass.isolate !== false;

				const btnMain = E('button', {
					type: 'button',
					class: 'btn primary',
					style: 'width:100%;padding:14px;border-radius:15px;font-size:15px'
				}, [isActive ? 'Turn Off Guest Pass' : 'Activate Guest Pass']);

				const btnSave = E('button', {
					type: 'button',
					class: 'btn',
					style: 'width:100%;padding:12px;border-radius:14px'
				}, ['Save Name & Password']);

				const doSave = (nextEnabled) => {
					btnMain.disabled = true;
					btnSave.disabled = true;
					callGuestSave(nextEnabled, ssidIn.value, keyIn.value, isoChk.checked).then((res) => {
						btnMain.disabled = false;
						btnSave.disabled = false;
						if (!res || !res.ok) {
							ui.addNotification(null, E('p', {}, [res?.error || 'Failed to save Guest Pass']), 'error');
							return;
						}
						pass.disabled = !nextEnabled;
						pass.ssid = res.ssid;
						pass.key = keyIn.value;
						pass.isolate = isoChk.checked;
						pass.encryption = keyIn.value.length >= 8 ? 'psk2' : 'none';
						renderTicket();
					}).catch((e) => {
						btnMain.disabled = false;
						btnSave.disabled = false;
						ui.addNotification(null, E('p', {}, [e.message || 'Error updating Guest Pass']), 'error');
					});
				};

				btnMain.addEventListener('click', () => doSave(!isActive));
				btnSave.addEventListener('click', () => doSave(isActive));

				ticketMount.appendChild(btnMain);
				ticketMount.appendChild(E('div', { class: 'ios-card' }, [
					E('div', { class: 'ios-list' }, [
						E('div', { class: 'ios-list-row' }, [
							E('span', { style: 'font-weight:500' }, ['Wi-Fi Name']),
							ssidIn
						]),
						E('div', { class: 'ios-list-row' }, [
							E('span', { style: 'font-weight:500' }, ['Password']),
							keyIn
						]),
						E('div', { class: 'ios-list-row' }, [
							E('span', { style: 'font-weight:500' }, ['Access Duration']),
							durSel
						]),
						E('div', { class: 'ios-list-row' }, [
							E('div', {}, [
								E('div', { style: 'font-weight:500' }, ['Client Isolation']),
								E('div', { class: 'ios-list-sub' }, ['Keep guests separated from other Wi-Fi devices'])
							]),
							isoChk
						])
					]),
					E('div', { style: 'margin-top:12px' }, [btnSave])
				]));
			} else {
				ticketMount.appendChild(E('div', { class: 'ios-list-sub', style: 'text-align:center' }, [
					'Home Wi-Fi pass generated directly from your router wireless configuration.'
				]));
			}
		};

		allPasses.forEach((p, i) => {
			const label = p.isGuest ? 'Guest Pass' : (p.ssid || p.section);
			const btn = E('button', { type: 'button', class: i === this.selectedIndex ? 'active' : '' }, [label]);
			btn.addEventListener('click', () => {
				this.selectedIndex = i;
				seg.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
				renderTicket();
			});
			seg.appendChild(btn);
		});

		renderTicket();

		root.appendChild(E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['Guest Pass']),
				E('p', { class: 'ios-page-sub' }, ['Apple Wallet-style Wi-Fi QR boarding pass & guest hotspot manager'])
			]),
			seg
		]));
		root.appendChild(ticketMount);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
