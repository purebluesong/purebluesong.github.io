import * as echarts from 'echarts/core';
import { BarChart } from 'echarts/charts';
import {
	GridComponent,
	TooltipComponent,
	LegendComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

type Bucket = {
	id: string;
	label: string;
	definition?: string;
	source?: string;
	definitionFull?: string;
};

type DimSourceMeta = {
	id?: string;
	sourceShort: string;
	nature?: string;
	estimate?: boolean;
	note?: string;
	sourceNote?: string;
};

type Dim = {
	id: string;
	label: string;
	short?: string;
	note?: string;
	sourceShort?: string;
	nature?: string;
	estimate?: boolean;
	sourceNote?: string;
	buckets: Bucket[];
};

type Profile = {
	id: string;
	title: string;
	label?: string;
	summary: string;
	tone: string;
	archetypeWeight?: number;
	needs?: string;
	politicalFrame?: string;
	traits: Record<string, string>;
};

type Payload = {
	meta: {
		estimateNote?: string;
		disclaimer?: string;
		dataVersion?: string;
		version?: string;
		vizNote?: string;
		matrixDimIds?: string[];
		primaryDimensionIds?: string[];
		region?: string;
		regionId?: string;
		jointSource?: DimSourceMeta;
		dimensionSources?: DimSourceMeta[];
		sourcesPrimary?: string[];
	};
	dimensions: Dim[];
	bucket_definitions?: Record<
		string,
		{ dim: string; label: string; definition: string; source?: string; definitionFull?: string }
	>;
	profiles: Profile[];
};

type FlatBucket = {
	id: string;
	label: string;
	dim: string;
	dimLabel: string;
	short: string;
	def: string;
	index: number;
};

type View =
	| { kind: 'full' }
	| { kind: 'bucket'; bucketId: string }
	| { kind: 'cell'; bi: string; bj: string };

type CondSeg = {
	bucket: FlatBucket;
	cond: number;
	global: number;
	lift: number;
};

const DIM_COLORS = [
	'#1f6b76',
	'#4a7ea8',
	'#2f8f9d',
	'#6b8cae',
	'#3d6f8c',
	'#247a86',
	'#5a708a',
	'#1c2d45',
	'#0a7a6e',
	'#486581',
	'#2a5f7a',
	'#3a6a58',
];

const SEG_PALETTE = [
	'#1f6b76',
	'#4a7ea8',
	'#2f8f9d',
	'#6b8cae',
	'#3d6f8c',
	'#247a86',
	'#5a708a',
	'#0a7a6e',
];

function pct(v: number) {
	return `${(v * 100).toFixed(1)}%`;
}

function hexToRgba(hex: string, alpha: number) {
	const h = hex.replace('#', '').slice(0, 6);
	if (h.length < 6) return `rgba(47,143,157,${alpha})`;
	const r = parseInt(h.slice(0, 2), 16);
	const g = parseInt(h.slice(2, 4), 16);
	const b = parseInt(h.slice(4, 6), 16);
	return `rgba(${r},${g},${b},${alpha})`;
}

function profileWeight(p: Profile) {
	return p.archetypeWeight ?? 1;
}

function profileTitle(p: Profile) {
	return p.title || p.label || p.id;
}

function bucketDef(payload: Payload, bucket: FlatBucket) {
	const fromMap = payload.bucket_definitions?.[bucket.id];
	if (fromMap?.definitionFull) return fromMap.definitionFull;
	if (fromMap) {
		return fromMap.source ? `${fromMap.definition}（${fromMap.source}）` : fromMap.definition;
	}
	return bucket.def;
}

function natureTag(estimate?: boolean, nature?: string) {
	if (estimate === false || nature === 'hard') return '硬锚';
	return '估算';
}

function dimSourceLookup(payload: Payload, dim: Dim): DimSourceMeta {
	const fromMeta = payload.meta.dimensionSources?.find((s) => s.id === dim.id);
	return {
		sourceShort: dim.sourceShort || fromMeta?.sourceShort || '骨架',
		nature: dim.nature || fromMeta?.nature,
		estimate: dim.estimate ?? fromMeta?.estimate ?? true,
		note: dim.sourceNote || fromMeta?.note || fromMeta?.sourceNote,
	};
}

function escapeHtml(s: string) {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

export function mountPopulationsExplorer(root: HTMLElement, payload: Payload) {
	const dimIds =
		payload.meta.matrixDimIds ??
		payload.meta.primaryDimensionIds ??
		payload.dimensions.map((d) => d.id);
	const dimMap = Object.fromEntries(payload.dimensions.map((d) => [d.id, d]));
	const dimensions = dimIds.map((id) => dimMap[id]).filter(Boolean) as Dim[];
	const profiles = payload.profiles.filter((p) =>
		dimensions.every((d) => Boolean(p.traits[d.id])),
	);
	const regionLabel = payload.meta.region || '中国大陆';
	const jointSource = payload.meta.jointSource ?? {
		sourceShort: 'IPF加权骨架',
		nature: 'estimate',
		estimate: true,
	};

	const host = root.querySelector<HTMLElement>('#cooc-host');
	if (!host) return;

	const buckets: FlatBucket[] = [];
	dimensions.forEach((d) => {
		const short = d.short || d.label.slice(0, 2);
		d.buckets.forEach((b) => {
			const full =
				b.definitionFull ||
				(b.source && b.definition ? `${b.definition}（${b.source}）` : b.definition) ||
				'';
			buckets.push({
				id: b.id,
				label: b.label,
				dim: d.id,
				dimLabel: d.label,
				short: `${short}·${b.label}`,
				def: full,
				index: buckets.length,
			});
		});
	});

	const bucketById = new Map(buckets.map((b) => [b.id, b]));
	const totalW = profiles.reduce((s, p) => s + profileWeight(p), 0) || 1;

	const marginal = new Map<string, number>();
	for (const b of buckets) {
		let w = 0;
		for (const p of profiles) {
			if (p.traits[b.dim] === b.id) w += profileWeight(p);
		}
		marginal.set(b.id, w / totalW);
	}

	const n = buckets.length;
	const joint: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
	for (let i = 0; i < n; i++) {
		for (let j = 0; j < n; j++) {
			if (buckets[i].dim === buckets[j].dim && i !== j) {
				joint[i][j] = 0;
				continue;
			}
			let w = 0;
			for (const p of profiles) {
				if (
					p.traits[buckets[i].dim] === buckets[i].id &&
					p.traits[buckets[j].dim] === buckets[j].id
				) {
					w += profileWeight(p);
				}
			}
			joint[i][j] = w / totalW;
		}
	}
	let maxJ = 0;
	for (const row of joint) for (const v of row) if (v > maxJ) maxJ = v;
	if (!maxJ) maxJ = 1;

	let view: View = { kind: 'full' };
	let hover: { i: number; j: number } | null = null;
	let chart: echarts.ECharts | null = null;

	function matchesFor(bi: string, bj: string) {
		const A = bucketById.get(bi);
		const B = bucketById.get(bj);
		if (!A || !B) return [] as { p: Profile; share: number }[];
		if (A.dim === B.dim && A.id !== B.id) return [];
		return profiles
			.filter((p) => p.traits[A.dim] === A.id && p.traits[B.dim] === B.id)
			.map((p) => ({ p, share: profileWeight(p) / totalW }))
			.sort((a, b) => b.share - a.share);
	}

	function setView(next: View) {
		view = next;
		hover = null;
		render();
	}

	function renderHoverBlock(title: string, detail: string) {
		return `
			<div class="hover-block" aria-live="polite">
				<p class="hover-title">${title}</p>
				<p class="hover-detail">${detail}</p>
			</div>
		`;
	}

	function renderSourceStrip(opts?: { focusDimId?: string }) {
		const jointTag = natureTag(jointSource.estimate, jointSource.nature);
		const chips = dimensions
			.map((d) => {
				const src = dimSourceLookup(payload, d);
				const tag = natureTag(src.estimate, src.nature);
				const short = d.short || d.label.slice(0, 2);
				const title = escapeHtml(src.note || src.sourceShort);
				const focus = opts?.focusDimId === d.id ? ' is-focus' : '';
				const estClass = tag === '估算' ? ' is-est' : ' is-hard';
				return `<span class="src-chip${estClass}${focus}" title="${title}"><em>${escapeHtml(short)}</em> ${escapeHtml(src.sourceShort)}<b>${tag}</b></span>`;
			})
			.join('');
		return `
			<aside class="source-strip" aria-label="数据来源">
				<p class="source-region">区域 <strong>${escapeHtml(regionLabel)}</strong> · 联合 <strong>${escapeHtml(jointSource.sourceShort)}</strong><b class="src-tag is-est">${jointTag}</b></p>
				<div class="source-chips">${chips}</div>
			</aside>
		`;
	}

	function renderStats() {
		return `
			<div class="stat-row">
				<div class="stat"><strong>${n}</strong><span>档位数</span></div>
				<div class="stat"><strong>${profiles.length}</strong><span>加权骨架数</span></div>
				<div class="stat"><strong>${pct(maxJ)}</strong><span>最大联合占比</span></div>
				<div class="stat"><strong>${totalW.toFixed(1)}</strong><span>权重合计</span></div>
			</div>
		`;
	}

	function renderFull() {
		const labelFont = 8;
		const maxTopChars = buckets.reduce((m, b) => Math.max(m, b.short.length), 0);
		const topGutter = 10;
		const topPad = 24;
		const labelH = topPad + maxTopChars * (labelFont - 0.5) + 6 + topGutter;
		const labelW = 108;
		const cell = 12;
		const matrixW = n * cell;
		const matrixH = n * cell;
		const width = labelW + matrixW + 14;
		const height = labelH + matrixH + 14;
		const topPivotY = labelH - topGutter;
		const accent = '#1f6b76';

		const hovered =
			hover == null
				? null
				: {
						a: buckets[hover.i],
						b: buckets[hover.j],
						share: joint[hover.i][hover.j],
						impossible: buckets[hover.i].dim === buckets[hover.j].dim && hover.i !== hover.j,
						m1: marginal.get(buckets[hover.i].id) ?? 0,
						m2: marginal.get(buckets[hover.j].id) ?? 0,
					};
		const lift =
			hovered && !hovered.impossible && hovered.m1 > 0 && hovered.m2 > 0
				? hovered.share / (hovered.m1 * hovered.m2)
				: null;
		const hoverTitle = hovered ? `${hovered.a.short} × ${hovered.b.short}` : '悬停格子查看交叉';
		const hoverDetail = hovered
			? hovered.impossible
				? '结构不可能（同维互斥）'
				: `联合 ${pct(hovered.share)} · 边际 ${pct(hovered.m1)} × ${pct(hovered.m2)}${
						lift != null ? ` · lift ${lift.toFixed(2)}` : ''
					}${hovered.share === 0 ? ' · 当前骨架未覆盖' : ''}`
			: '移动鼠标到任意格子可查看该交叉的联合占比与边际关系';

		const stakeDim = dimensions.find((d) => d.id === 'policy_stake');
		const version = payload.meta.dataVersion || payload.meta.version || 'hard-margins-v1.7';

		// dim band ranges
		const dimRanges: { dim: string; start: number; end: number; color: string }[] = [];
		dimensions.forEach((d, di) => {
			const idxs = buckets.map((b, i) => (b.dim === d.id ? i : -1)).filter((i) => i >= 0);
			if (!idxs.length) return;
			dimRanges.push({
				dim: d.id,
				start: Math.min(...idxs),
				end: Math.max(...idxs),
				color: DIM_COLORS[di % DIM_COLORS.length],
			});
		});

		host.innerHTML = `
			<div class="cooc-toolbar">
				<p class="cooc-lede">数据版本 <code>${version}</code> · 色深=加权联合占比（开方标度）· 同维非对角为结构不可能</p>
				${
					stakeDim
						? `<div class="preset-row" role="group" aria-label="利害专题">
					<span class="preset-label">利害专题</span>
					${stakeDim.buckets
						.map(
							(b) =>
								`<button type="button" class="chip" data-goto-bucket="${b.id}">${b.label}</button>`,
						)
						.join('')}
				</div>`
						: ''
				}
			</div>
			${renderSourceStrip()}
			${renderStats()}
			${renderHoverBlock(hoverTitle, hoverDetail)}
			<div class="matrix-scroll">
				<svg id="cooc-svg" width="${width}" height="${height}" role="img" aria-label="档位共现方阵">
					<defs>
						<pattern id="impossible-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
							<line x1="0" y1="0" x2="0" y2="5" stroke="#8a9bb0" stroke-width="1.35" opacity="0.85" />
						</pattern>
						<clipPath id="top-labels-clip"><rect x="0" y="0" width="${width}" height="${labelH - 1}" /></clipPath>
						<clipPath id="matrix-clip"><rect x="${labelW}" y="${labelH}" width="${matrixW}" height="${matrixH}" /></clipPath>
					</defs>
					${dimRanges
						.map((r) => {
							const x = labelW + r.start * cell;
							const y = labelH + r.start * cell;
							const s = (r.end - r.start + 1) * cell;
							return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="none" stroke="${r.color}" stroke-width="1.8" opacity="0.55" pointer-events="none" />`;
						})
						.join('')}
					${dimRanges
						.map((r) => {
							const y0 = labelH + r.start * cell;
							const h = (r.end - r.start + 1) * cell;
							const x0 = labelW + r.start * cell;
							const w = (r.end - r.start + 1) * cell;
							return `
								<rect x="${labelW - 4}" y="${y0}" width="3" height="${h}" fill="${r.color}" opacity="0.85" />
								<rect x="${x0}" y="${labelH - 4}" width="${w}" height="3" fill="${r.color}" opacity="0.85" />
							`;
						})
						.join('')}
					<g clip-path="url(#top-labels-clip)">
						${buckets
							.map((b, i) => {
								const x = labelW + i * cell + cell / 2;
								return `<text data-axis-bucket="${b.id}" x="${x}" y="${topPivotY}" fill="#5a708a" font-size="${labelFont}" text-anchor="start" dominant-baseline="middle" transform="rotate(-90 ${x} ${topPivotY})" style="cursor:pointer">${b.short}</text>`;
							})
							.join('')}
					</g>
					<line x1="${labelW}" y1="${labelH - 0.5}" x2="${labelW + matrixW}" y2="${labelH - 0.5}" stroke="#f4f8fb" stroke-width="${topGutter}" />
					<line x1="${labelW}" y1="${labelH}" x2="${labelW + matrixW}" y2="${labelH}" stroke="rgba(28,45,69,0.35)" stroke-width="1" />
					${buckets
						.map((b, i) => {
							const y = labelH + i * cell + cell / 2 + 3;
							return `<text data-axis-bucket="${b.id}" x="${labelW - 6}" y="${y}" fill="#5a708a" font-size="${labelFont}" text-anchor="end" style="cursor:pointer">${b.short}</text>`;
						})
						.join('')}
					<g clip-path="url(#matrix-clip)">
						${buckets
							.map((_, i) =>
								buckets
									.map((__, j) => {
										const v = joint[i][j];
										const t = Math.sqrt(v / maxJ);
										const impossible = buckets[i].dim === buckets[j].dim && i !== j;
										const isHover = hover?.i === i && hover?.j === j;
										const x = labelW + j * cell + 0.5;
										const y = labelH + i * cell + 0.5;
										const s = cell - 1;
										const fill = impossible
											? 'rgba(90,112,138,0.12)'
											: v > 0
												? hexToRgba(accent, 0.12 + t * 0.86)
												: 'rgba(244,248,251,0.9)';
										const stroke = isHover
											? accent
											: impossible
												? 'rgba(28,45,69,0.35)'
												: 'rgba(90,112,138,0.18)';
										const sw = isHover ? 1.6 : impossible ? 0.7 : 0.35;
										const mark = impossible
											? `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="url(#impossible-hatch)" pointer-events="none" />
											   <text x="${x + s / 2}" y="${y + s / 2 + 2.2}" text-anchor="middle" fill="#6b7c90" font-size="7" font-weight="700" pointer-events="none">×</text>`
											: v === 0
												? ''
												: '';
										return `<g data-cell-i="${i}" data-cell-j="${j}" style="cursor:${impossible ? 'not-allowed' : 'pointer'}">
											<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />
											${mark}
										</g>`;
									})
									.join(''),
							)
							.join('')}
					</g>
				</svg>
			</div>
			<p class="foot-hint">点击轴上的「维·档」标签 → 条件总图（含档位操作性定义）；点击格子 → 交叉画像。跨维空格「未覆盖」≠ 人口为零。映射/估档/IPF 骨架均标「估算」，与硬锚区分。</p>
		`;

		host.querySelectorAll<SVGElement>('[data-axis-bucket]').forEach((el) => {
			el.addEventListener('click', () => {
				const id = el.getAttribute('data-axis-bucket');
				if (id) setView({ kind: 'bucket', bucketId: id });
			});
		});
		host.querySelectorAll<HTMLButtonElement>('[data-goto-bucket]').forEach((btn) => {
			btn.addEventListener('click', () => {
				const id = btn.dataset.gotoBucket;
				if (id) setView({ kind: 'bucket', bucketId: id });
			});
		});
		host.querySelectorAll<SVGGElement>('[data-cell-i]').forEach((g) => {
			const i = Number(g.dataset.cellI);
			const j = Number(g.dataset.cellJ);
			g.addEventListener('mouseenter', () => {
				hover = { i, j };
				const titleEl = host.querySelector('.hover-title');
				const detailEl = host.querySelector('.hover-detail');
				if (!titleEl || !detailEl) return;
				const a = buckets[i];
				const b = buckets[j];
				const share = joint[i][j];
				const impossible = a.dim === b.dim && i !== j;
				const m1 = marginal.get(a.id) ?? 0;
				const m2 = marginal.get(b.id) ?? 0;
				const lf = !impossible && m1 > 0 && m2 > 0 ? share / (m1 * m2) : null;
				titleEl.textContent = `${a.short} × ${b.short}`;
				detailEl.textContent = impossible
					? '结构不可能（同维互斥）'
					: `联合 ${pct(share)} · 边际 ${pct(m1)} × ${pct(m2)}${
							lf != null ? ` · lift ${lf.toFixed(2)}` : ''
						}${share === 0 ? ' · 当前骨架未覆盖' : ''}`;
				// highlight stroke without full rerender
				g.querySelector('rect')?.setAttribute('stroke', accent);
				g.querySelector('rect')?.setAttribute('stroke-width', '1.6');
			});
			g.addEventListener('mouseleave', () => {
				hover = null;
				const titleEl = host.querySelector('.hover-title');
				const detailEl = host.querySelector('.hover-detail');
				if (titleEl) titleEl.textContent = '悬停格子查看交叉';
				if (detailEl) detailEl.textContent = '移动鼠标到任意格子可查看该交叉的联合占比与边际关系';
				const impossible = buckets[i].dim === buckets[j].dim && i !== j;
				const rect = g.querySelector('rect');
				rect?.setAttribute('stroke', impossible ? 'rgba(28,45,69,0.35)' : 'rgba(90,112,138,0.18)');
				rect?.setAttribute('stroke-width', impossible ? '0.7' : '0.35');
			});
			g.addEventListener('click', () => {
				const impossible = buckets[i].dim === buckets[j].dim && i !== j;
				if (impossible) return;
				setView({ kind: 'cell', bi: buckets[i].id, bj: buckets[j].id });
			});
		});
	}

	function renderBucket() {
		if (view.kind !== 'bucket') return;
		const A = bucketById.get(view.bucketId);
		if (!A) {
			setView({ kind: 'full' });
			return;
		}
		const subset = profiles.filter((p) => p.traits[A.dim] === A.id);
		const denom = subset.reduce((s, p) => s + profileWeight(p), 0);
		const subsetShare = denom / totalW;
		const rowDims = dimensions.filter((d) => d.id !== A.dim);
		const rows = rowDims.map((rd) => {
			const segs: CondSeg[] = rd.buckets.map((bb) => {
				const b = bucketById.get(bb.id)!;
				let w = 0;
				for (const p of subset) if (p.traits[rd.id] === b.id) w += profileWeight(p);
				const cond = denom > 0 ? w / denom : 0;
				const global = marginal.get(b.id) ?? 0;
				const lift = global > 0 ? cond / global : 0;
				return { bucket: b, cond, global, lift };
			});
			const sum = segs.reduce((s, x) => s + x.cond, 0) || 1;
			return { dim: rd, segs: segs.map((s) => ({ ...s, cond: s.cond / sum })) };
		});

		const focusDim = dimMap[A.dim];
		const focusSrc = focusDim ? dimSourceLookup(payload, focusDim) : null;
		const focusTag = focusSrc ? natureTag(focusSrc.estimate, focusSrc.nature) : '估算';
		host.innerHTML = `
			<div class="cooc-toolbar">
				<button type="button" class="chip" data-back-full>返回全方阵</button>
				<h2 class="view-title">条件总图：已知 ${A.short}</h2>
			</div>
			${renderSourceStrip({ focusDimId: A.dim })}
			<aside class="def-panel" aria-label="档位细节">
				<p class="def-kicker">档位细节</p>
				<p class="def-head"><strong>${A.dimLabel}</strong> · ${A.label} <code>${A.id}</code></p>
				<p class="def-body">${bucketDef(payload, A)}</p>
				${
					focusSrc
						? `<p class="def-source">来源 <strong>${escapeHtml(focusSrc.sourceShort)}</strong><b class="src-tag ${focusTag === '估算' ? 'is-est' : 'is-hard'}">${focusTag}</b> · 区域 ${escapeHtml(regionLabel)}</p>`
						: ''
				}
			</aside>
			<p class="cooc-lede">100% 堆叠条形：色段宽 = P(档位 | ${A.short})。全国硬边际 v1.7；条件分布来自 IPF 加权骨架（估算）。</p>
			<div class="stat-row">
				<div class="stat"><strong>${pct(subsetShare)}</strong><span>${A.short} 全体份额</span></div>
				<div class="stat"><strong>${subset.length}</strong><span>命中骨架数</span></div>
				<div class="stat"><strong>${denom.toFixed(1)}</strong><span>条件分母权重</span></div>
			</div>
			${renderHoverBlock('悬停色段查看细分占比', '每行是一个维度，行内色段合计 100%；点击色段进入画像')}
			<div id="cond-chart" class="cond-chart" role="img" aria-label="100%堆叠条件条形图"></div>
			<p class="foot-hint">一行=一个维度；稀有高资源交叉在全国口径下可能很淡，不等于专题人群为零。行维来源见上方来源条。</p>
		`;

		host.querySelector('[data-back-full]')?.addEventListener('click', () => setView({ kind: 'full' }));

		const chartEl = host.querySelector<HTMLElement>('#cond-chart');
		if (!chartEl) return;
		chartEl.style.height = `${Math.max(320, rows.length * 42 + 48)}px`;
		if (chart) {
			chart.dispose();
			chart = null;
		}
		chart = echarts.init(chartEl, undefined, { renderer: 'canvas' });

		const categories = rows.map((r) => r.dim.short || r.dim.label);
		const maxSegs = Math.max(...rows.map((r) => r.segs.length));
		const series = Array.from({ length: maxSegs }, (_, si) => ({
			type: 'bar' as const,
			stack: 'total',
			barWidth: 22,
			emphasis: { focus: 'series' as const },
			data: rows.map((row) => {
				const seg = row.segs[si];
				if (!seg) return { value: 0 };
				return {
					value: +(seg.cond * 100).toFixed(2),
					seg,
					itemStyle: {
						color: hexToRgba(SEG_PALETTE[si % SEG_PALETTE.length], seg.cond > 0 ? 0.92 : 0.15),
					},
				};
			}),
		}));

		chart.setOption({
			animationDuration: 280,
			tooltip: {
				trigger: 'item',
				confine: true,
				formatter: (params: { data?: { seg?: CondSeg; value?: number } }) => {
					const seg = params.data?.seg;
					if (!seg) return '';
					return `${seg.bucket.short}<br/>条件 ${pct(seg.cond)} · 边际 ${pct(seg.global)} · lift ${
						seg.global > 0 ? seg.lift.toFixed(2) : '—'
					}`;
				},
			},
			grid: { left: 72, right: 36, top: 12, bottom: 16 },
			xAxis: {
				type: 'value',
				max: 100,
				axisLabel: { formatter: '{value}%', color: '#5a708a', fontSize: 10 },
				splitLine: { lineStyle: { color: 'rgba(90,112,138,0.12)' } },
			},
			yAxis: {
				type: 'category',
				data: categories,
				inverse: true,
				axisLabel: { color: '#1c2d45', fontSize: 11, fontWeight: 600 },
				axisTick: { show: false },
				axisLine: { show: false },
			},
			series,
		});

		chart.on('mouseover', (params) => {
			const seg = (params.data as { seg?: CondSeg } | undefined)?.seg;
			const titleEl = host.querySelector('.hover-title');
			const detailEl = host.querySelector('.hover-detail');
			if (!seg || !titleEl || !detailEl) return;
			titleEl.textContent = seg.bucket.short;
			detailEl.textContent = `条件占比 ${pct(seg.cond)} · 全体边际 ${pct(seg.global)} · lift ${
				seg.global > 0 ? seg.lift.toFixed(2) : '—'
			}`;
		});
		chart.on('mouseout', () => {
			const titleEl = host.querySelector('.hover-title');
			const detailEl = host.querySelector('.hover-detail');
			if (titleEl) titleEl.textContent = '悬停色段查看细分占比';
			if (detailEl)
				detailEl.textContent = '每行是一个维度，行内色段合计 100%；点击色段进入画像';
		});
		chart.on('click', (params) => {
			const seg = (params.data as { seg?: CondSeg } | undefined)?.seg;
			if (!seg) return;
			setView({ kind: 'cell', bi: A.id, bj: seg.bucket.id });
		});
	}

	function renderCell() {
		if (view.kind !== 'cell') return;
		const A = bucketById.get(view.bi);
		const B = bucketById.get(view.bj);
		if (!A || !B) {
			setView({ kind: 'full' });
			return;
		}
		const impossible = A.dim === B.dim && A.id !== B.id;
		const list = matchesFor(A.id, B.id);
		const share = list.reduce((s, x) => s + x.share, 0);
		const m1 = marginal.get(A.id) ?? 0;
		const m2 = marginal.get(B.id) ?? 0;
		const condAB = m1 > 0 ? share / m1 : 0;
		const condBA = m2 > 0 ? share / m2 : 0;
		const lift = m1 * m2 > 0 ? share / (m1 * m2) : null;

		host.innerHTML = `
			<div class="cooc-toolbar">
				<button type="button" class="chip" data-back-full>返回全方阵</button>
				<button type="button" class="chip" data-goto-bucket="${A.id}">看 ${A.short} 条件总图</button>
				<button type="button" class="chip" data-goto-bucket="${B.id}">看 ${B.short} 条件总图</button>
				<h2 class="view-title">交叉画像：${A.short} × ${B.short}</h2>
			</div>
			<aside class="def-panel" aria-label="交叉双方档位定义">
				<p class="def-kicker">交叉双方档位定义</p>
				<p class="def-body"><strong>${A.short}</strong>：${bucketDef(payload, A)}</p>
				<p class="def-body"><strong>${B.short}</strong>：${bucketDef(payload, B)}</p>
			</aside>
			${
				impossible
					? `<p class="warn">结构不可能：同维互斥，不存在联合人群。</p>`
					: `<div class="stat-row">
					<div class="stat"><strong>${pct(share)}</strong><span>联合占比 P(A∩B)</span></div>
					<div class="stat"><strong>${pct(condAB)}</strong><span>P(${B.short}|${A.short})</span></div>
					<div class="stat"><strong>${pct(condBA)}</strong><span>P(${A.short}|${B.short})</span></div>
					<div class="stat"><strong>${lift == null ? '—' : lift.toFixed(2)}</strong><span>示意 lift</span></div>
				</div>`
			}
			${
				!impossible && list.length === 0
					? `<p class="warn">当前骨架未覆盖：当前 0% 代表示例库未覆盖，不等于现实人口为 0。</p>`
					: ''
			}
			<div class="profile-list">
				${list
					.map(({ p, share: s }) => {
						const pills = dimensions
							.map((d) => {
								const bid = p.traits[d.id];
								const lab = bucketById.get(bid)?.short ?? bid;
								const hot = bid === A.id || bid === B.id;
								return `<span class="pill${hot ? ' is-hot' : ''}">${lab}</span>`;
							})
							.join('');
						return `
							<article class="profile-card">
								<header>
									<strong>${p.id} · ${profileTitle(p)}</strong>
									<span class="share">${pct(s)}</span>
								</header>
								<p class="meta">权重份额 ${pct(s)} · weight=${profileWeight(p)}</p>
								<div class="pills">${pills}</div>
								<p>需求：${p.needs || p.summary || '—'}</p>
								<p class="meta">政治目的（框架）：${p.politicalFrame || '—'}</p>
							</article>
						`;
					})
					.join('')}
			</div>
		`;

		host.querySelector('[data-back-full]')?.addEventListener('click', () => setView({ kind: 'full' }));
		host.querySelectorAll<HTMLButtonElement>('[data-goto-bucket]').forEach((btn) => {
			btn.addEventListener('click', () => {
				const id = btn.dataset.gotoBucket;
				if (id) setView({ kind: 'bucket', bucketId: id });
			});
		});
	}

	function render() {
		if (chart) {
			chart.dispose();
			chart = null;
		}
		if (view.kind === 'full') renderFull();
		else if (view.kind === 'bucket') renderBucket();
		else renderCell();
	}

	const onResize = () => chart?.resize();
	window.addEventListener('resize', onResize);
	render();

	return () => {
		window.removeEventListener('resize', onResize);
		chart?.dispose();
	};
}
