import * as echarts from 'echarts/core';
import { HeatmapChart, ParallelChart } from 'echarts/charts';
import {
	BrushComponent,
	GridComponent,
	LegendComponent,
	ParallelComponent,
	TooltipComponent,
	VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
	HeatmapChart,
	ParallelChart,
	GridComponent,
	TooltipComponent,
	VisualMapComponent,
	LegendComponent,
	BrushComponent,
	ParallelComponent,
	CanvasRenderer,
]);

type Bucket = { id: string; label: string };
type Dim = {
	id: string;
	label: string;
	primaryScreen?: boolean;
	buckets: Bucket[];
};
type Profile = {
	id: string;
	title: string;
	label?: string;
	summary: string;
	tone: string;
	archetypeWeight?: number;
	estimateM?: number;
	needs?: string;
	politicalFrame?: string;
	traits: Record<string, string>;
};
type ContingencyTable = {
	id: string;
	dimRow: string;
	dimCol: string;
	narrative?: string;
	rowOrder: string[];
	colOrder: string[];
	values: { row: string; col: string; w: number; uncertain?: boolean }[];
};
type Payload = {
	meta: {
		estimateNote?: string;
		primaryDimensionIds?: string[];
		disclaimer?: string;
	};
	dimensions: Dim[];
	profiles: Profile[];
	contingencyTables?: ContingencyTable[];
};

type MatrixRow = {
	key: string;
	dimId: string;
	bucketId: string;
	label: string;
	dimLabel: string;
};

type ViewMode = 'membership' | 'contingency' | 'parallel';

const HEAT_COLORS = [
	'rgba(244, 248, 251, 0.15)',
	'rgba(47, 143, 157, 0.18)',
	'rgba(47, 143, 157, 0.38)',
	'rgba(31, 107, 118, 0.62)',
	'rgba(10, 22, 40, 0.88)',
];
const LINE_COLORS = ['#1f6b76', '#4a7ea8', '#0a1628', '#2f8f9d', '#6b8cae', '#1c2d45', '#3d6f8c', '#247a86'];

function bucketLabel(dim: Dim, bucketId: string) {
	return dim.buckets.find((b) => b.id === bucketId)?.label ?? bucketId;
}

function profileWeight(profile: Profile) {
	return profile.archetypeWeight ?? profile.estimateM ?? 1;
}

function profileTitle(profile: Profile) {
	return profile.title || profile.label || profile.id;
}

export function mountPopulationsExplorer(root: HTMLElement, payload: Payload) {
	const dimensions = payload.dimensions;
	const profiles = payload.profiles;
	const contingencyTables = payload.contingencyTables ?? [];
	const dimMap = Object.fromEntries(dimensions.map((d) => [d.id, d]));
	const primaryIds =
		payload.meta.primaryDimensionIds ??
		dimensions.filter((d) => d.primaryScreen).map((d) => d.id).slice(0, 8);

	const chartEl = root.querySelector<HTMLElement>('#matrix-chart');
	const detailEl = root.querySelector<HTMLElement>('#crowd-detail');
	const countEl = root.querySelector<HTMLElement>('#result-count');
	const resetBtn = root.querySelector<HTMLButtonElement>('#reset-view');
	const hintEl = root.querySelector<HTMLElement>('#view-hint');
	const expandBtn = root.querySelector<HTMLButtonElement>('#toggle-secondary-dims');
	const modeBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-view-mode]')];
	const contingencyControls = root.querySelector<HTMLElement>('#contingency-controls');
	const tableSelect = root.querySelector<HTMLSelectElement>('#contingency-table');
	const weightToggle = root.querySelector<HTMLInputElement>('#weight-toggle');
	const brushBar = root.querySelector<HTMLElement>('#brush-bar');

	if (!chartEl || !detailEl || !countEl || !resetBtn) return;

	let mode: ViewMode = 'membership';
	let showSecondary = false;
	let selectedId: string | null = null;
	let brushedKeys = new Set<string>();
	let contingencyId = contingencyTables[0]?.id ?? '';
	let useWeight = true;

	const chart = echarts.init(chartEl, undefined, { renderer: 'canvas' });

	function visibleDimensions() {
		if (showSecondary) return dimensions;
		const primary = primaryIds.map((id) => dimMap[id]).filter(Boolean) as Dim[];
		return primary.length ? primary : dimensions.slice(0, 8);
	}

	function matrixRows(): MatrixRow[] {
		const rows: MatrixRow[] = [];
		for (const dim of visibleDimensions()) {
			for (const bucket of dim.buckets) {
				rows.push({
					key: `${dim.id}::${bucket.id}`,
					dimId: dim.id,
					bucketId: bucket.id,
					label: `${dim.label} · ${bucket.label}`,
					dimLabel: dim.label,
				});
			}
		}
		return rows;
	}

	function membershipValue(profile: Profile, row: MatrixRow) {
		const hit = profile.traits[row.dimId] === row.bucketId ? 1 : 0;
		if (!hit) return 0;
		return useWeight ? hit * profileWeight(profile) : hit;
	}

	function matchingProfileIds() {
		if (!brushedKeys.size) return new Set(profiles.map((p) => p.id));
		const rows = matrixRows().filter((r) => brushedKeys.has(r.key));
		return new Set(
			profiles
				.filter((profile) => rows.every((row) => profile.traits[row.dimId] === row.bucketId))
				.map((p) => p.id),
		);
	}

	function membershipOption() {
		const rows = matrixRows();
		const yLabels = rows.map((r) => r.label);
		const xLabels = profiles.map((p) => p.id);
		const matchIds = matchingProfileIds();
		const data: [number, number, number][] = [];
		let max = 1;

		profiles.forEach((profile, x) => {
			rows.forEach((row, y) => {
				const v = membershipValue(profile, row);
				if (v > max) max = v;
				const muted = !matchIds.has(profile.id);
				data.push([x, y, muted ? 0 : v]);
			});
		});

		return {
			animationDuration: 350,
			tooltip: {
				position: 'top' as const,
				confine: true,
				formatter: (params: { data?: [number, number, number] }) => {
					const cell = params.data;
					if (!cell) return '';
					const [x, y, v] = cell;
					const profile = profiles[x];
					const row = rows[y];
					if (!profile || !row) return '';
					const hit = profile.traits[row.dimId] === row.bucketId;
					return [
						`<strong>${profileTitle(profile)}</strong>`,
						row.label,
						hit ? (useWeight ? `权重 ${v}` : '命中') : '未命中',
						`框架代表性 ${profileWeight(profile)}`,
					].join('<br/>');
				},
			},
			grid: {
				left: 148,
				right: 28,
				top: 36,
				bottom: 48,
			},
			xAxis: {
				type: 'category' as const,
				data: xLabels,
				splitArea: { show: true },
				axisLabel: {
					color: '#1c2d45',
					fontSize: 11,
					fontWeight: 600,
					interval: 0,
				},
				axisTick: { show: false },
				axisLine: { lineStyle: { color: 'rgba(90, 112, 138, 0.25)' } },
			},
			yAxis: {
				type: 'category' as const,
				data: yLabels,
				inverse: true,
				axisLabel: {
					color: '#5a708a',
					fontSize: 10,
					width: 132,
					overflow: 'truncate' as const,
				},
				axisTick: { show: false },
				axisLine: { show: false },
				splitArea: { show: true },
			},
			visualMap: {
				min: 0,
				max,
				calculable: false,
				orient: 'horizontal' as const,
				left: 'center',
				bottom: 4,
				itemWidth: 12,
				itemHeight: 88,
				text: ['强', '无'],
				textStyle: { color: '#5a708a', fontSize: 10 },
				inRange: { color: HEAT_COLORS },
			},
			series: [
				{
					name: '成员矩阵',
					type: 'heatmap' as const,
					data,
					emphasis: {
						itemStyle: {
							shadowBlur: 8,
							shadowColor: 'rgba(31, 107, 118, 0.35)',
						},
					},
				},
			],
		};
	}

	function activeContingency() {
		return contingencyTables.find((t) => t.id === contingencyId) ?? contingencyTables[0];
	}

	function contingencyOption() {
		const table = activeContingency();
		if (!table) {
			return {
				title: {
					text: '暂无列联表示意数据',
					left: 'center',
					top: 'middle',
					textStyle: { color: '#5a708a', fontSize: 14 },
				},
			};
		}

		const rowDim = dimMap[table.dimRow];
		const colDim = dimMap[table.dimCol];
		const yLabels = table.rowOrder.map((id) => bucketLabel(rowDim ?? { id: '', label: '', buckets: [] }, id));
		const xLabels = table.colOrder.map((id) => bucketLabel(colDim ?? { id: '', label: '', buckets: [] }, id));
		const lookup = new Map(table.values.map((v) => [`${v.row}|${v.col}`, v]));
		const data: { value: [number, number, number]; uncertain?: boolean }[] = [];
		let max = 1;

		table.rowOrder.forEach((rowId, y) => {
			table.colOrder.forEach((colId, x) => {
				const cell = lookup.get(`${rowId}|${colId}`);
				const w = cell?.w ?? 0;
				if (w > max) max = w;
				data.push({ value: [x, y, w], uncertain: cell?.uncertain });
			});
		});

		return {
			animationDuration: 350,
			tooltip: {
				position: 'top' as const,
				confine: true,
				formatter: (params: { data?: { value: [number, number, number]; uncertain?: boolean } }) => {
					const cell = params.data;
					if (!cell) return '';
					const [x, y, w] = cell.value;
					const note = cell.uncertain ? '<br/><em>※ 待校准示意</em>' : '';
					return `${yLabels[y]} × ${xLabels[x]}<br/>示意权重 <strong>${w}</strong>${note}`;
				},
			},
			grid: { left: 108, right: 28, top: 40, bottom: 56 },
			xAxis: {
				type: 'category' as const,
				data: xLabels,
				splitArea: { show: true },
				axisLabel: {
					color: '#1c2d45',
					fontSize: 10,
					interval: 0,
					rotate: xLabels.some((l) => l.length > 5) ? 28 : 0,
				},
				name: colDim?.label ?? table.dimCol,
				nameLocation: 'middle' as const,
				nameGap: 36,
				nameTextStyle: { color: '#1f6b76', fontSize: 11, fontWeight: 600 },
			},
			yAxis: {
				type: 'category' as const,
				data: yLabels,
				inverse: true,
				axisLabel: { color: '#5a708a', fontSize: 10 },
				name: rowDim?.label ?? table.dimRow,
				nameLocation: 'middle' as const,
				nameGap: 72,
				nameTextStyle: { color: '#1f6b76', fontSize: 11, fontWeight: 600 },
				splitArea: { show: true },
			},
			visualMap: {
				min: 0,
				max,
				calculable: false,
				orient: 'horizontal' as const,
				left: 'center',
				bottom: 4,
				itemWidth: 12,
				itemHeight: 96,
				text: ['高', '低'],
				textStyle: { color: '#5a708a', fontSize: 10 },
				inRange: { color: HEAT_COLORS },
			},
			series: [
				{
					name: table.id,
					type: 'heatmap' as const,
					data: data.map((d) => ({
						value: d.value,
						uncertain: d.uncertain,
						itemStyle: d.uncertain
							? { borderColor: 'rgba(180, 120, 40, 0.75)', borderWidth: 1.5 }
							: undefined,
					})),
					label: {
						show: true,
						formatter: (p: { data?: { value: [number, number, number]; uncertain?: boolean } }) => {
							const v = p.data?.value?.[2] ?? 0;
							if (!v) return '';
							return p.data?.uncertain ? `${v}※` : String(v);
						},
						color: '#0a1628',
						fontSize: 11,
					},
					emphasis: {
						itemStyle: {
							shadowBlur: 8,
							shadowColor: 'rgba(31, 107, 118, 0.35)',
						},
					},
				},
			],
		};
	}

	function parallelOption() {
		const dims = visibleDimensions();
		return {
			animationDuration: 400,
			tooltip: {
				trigger: 'item' as const,
				confine: true,
				formatter: (params: { data?: { profileId?: string } }) => {
					const profile = profiles.find((p) => p.id === params.data?.profileId);
					if (!profile) return '';
					return `<strong>${profileTitle(profile)}</strong><br/>代表性 ${profileWeight(profile)}<br/>${profile.summary}`;
				},
			},
			parallel: {
				left: 28,
				right: 28,
				top: 48,
				bottom: 28,
				parallelAxisDefault: {
					nameLocation: 'end' as const,
					nameGap: 12,
					nameTextStyle: { color: '#1f6b76', fontSize: 10, fontWeight: 600 },
					axisLine: { lineStyle: { color: 'rgba(90, 112, 138, 0.35)' } },
					areaSelectStyle: {
						width: 16,
						borderWidth: 1,
						borderColor: 'rgba(47, 143, 157, 0.55)',
						color: 'rgba(47, 143, 157, 0.16)',
						opacity: 1,
					},
				},
			},
			parallelAxis: dims.map((dim, i) => ({
				dim: i,
				name: dim.label,
				type: 'category' as const,
				data: dim.buckets.map((b) => b.label),
				axisLabel: { color: '#5a708a', fontSize: 9, width: 64, overflow: 'truncate' as const },
			})),
			series: [
				{
					type: 'parallel' as const,
					smooth: 0.1,
					data: profiles.map((profile, idx) => {
						const focused = profile.id === selectedId;
						const color = LINE_COLORS[idx % LINE_COLORS.length];
						return {
							profileId: profile.id,
							name: profileTitle(profile),
							value: dims.map((dim) => bucketLabel(dim, profile.traits[dim.id])),
							lineStyle: {
								color,
								width: focused ? 3.2 : 1.6,
								opacity: focused ? 0.95 : 0.35,
							},
						};
					}),
				},
			],
		};
	}

	function chartHeight() {
		if (mode === 'membership') {
			const rows = matrixRows().length;
			return Math.max(360, Math.min(820, 56 + rows * 22));
		}
		if (mode === 'contingency') return 420;
		return 460;
	}

	function renderDetail() {
		if (mode === 'contingency') {
			const table = activeContingency();
			detailEl.innerHTML = `
				<p class="detail-empty">两维列联热力：格子为示意相对权重（表合计约 100），不是真实人口。</p>
				<p class="detail-tip">${table?.narrative ?? '从下拉选择交叉维对。带 ※ 的格子为待校准示意。'}</p>
			`;
			return;
		}

		const profile = profiles.find((p) => p.id === selectedId);
		if (!profile) {
			detailEl.innerHTML = `
				<p class="detail-empty">${
					mode === 'membership'
						? '点击某一列（档案）查看详情；点选左侧档位行可刷选「同时命中」的档案。'
						: '点击一条折线查看档案详情。平行坐标仅作高级辅视图。'
				}</p>
				<p class="detail-tip">默认展开首屏 8 维档位；其余维可一键展开。</p>
			`;
			return;
		}

		const facets = dimensions
			.map((dim) => {
				const label = bucketLabel(dim, profile.traits[dim.id]);
				return `<span class="facet"><em>${dim.label}</em>${label}</span>`;
			})
			.join('');

		detailEl.innerHTML = `
			<div class="detail-head">
				<span class="tone">${profile.tone}</span>
				<h2>${profileTitle(profile)}</h2>
				<span class="profile-id">${profile.id}</span>
			</div>
			<p class="summary">${profile.summary}</p>
			${profile.needs ? `<p class="estimate">需求框架：${profile.needs}</p>` : ''}
			${profile.politicalFrame ? `<p class="estimate">政治目的（框架）：${profile.politicalFrame}</p>` : ''}
			<p class="estimate">框架代表性 <strong>${profileWeight(profile)}</strong>${
				payload.meta.estimateNote ? ` · ${payload.meta.estimateNote}` : ''
			}</p>
			<div class="facets">${facets}</div>
			<div class="detail-actions">
				<button type="button" class="action ghost" id="clear-selection">取消选中</button>
			</div>
		`;

		detailEl.querySelector('#clear-selection')?.addEventListener('click', () => {
			selectedId = null;
			refresh();
		});
	}

	function syncChrome() {
		const secondaryCount = dimensions.length - primaryIds.length;
		if (expandBtn) {
			expandBtn.hidden = mode === 'contingency' || secondaryCount <= 0;
			expandBtn.textContent = showSecondary
				? `收起其余 ${secondaryCount} 维`
				: `展开其余 ${secondaryCount} 维`;
		}
		if (contingencyControls) {
			contingencyControls.hidden = mode !== 'contingency';
		}
		if (weightToggle) {
			weightToggle.closest('.weight-wrap')?.toggleAttribute('hidden', mode !== 'membership');
		}
		if (tableSelect && !tableSelect.dataset.ready) {
			tableSelect.innerHTML = contingencyTables
				.map((t) => {
					const rowLabel = dimMap[t.dimRow]?.label ?? t.dimRow;
					const colLabel = dimMap[t.dimCol]?.label ?? t.dimCol;
					return `<option value="${t.id}">${rowLabel} × ${colLabel}</option>`;
				})
				.join('');
			tableSelect.value = contingencyId;
			tableSelect.dataset.ready = '1';
		}

		modeBtns.forEach((btn) => {
			const active = btn.dataset.viewMode === mode;
			btn.setAttribute('aria-pressed', active ? 'true' : 'false');
			btn.classList.toggle('is-active', active);
		});

		if (hintEl) {
			if (mode === 'membership') {
				hintEl.textContent =
					'主视图：纵轴为「维度·档位」，横轴为人群档案；格子表示是否落在该档（可切换加权）。';
			} else if (mode === 'contingency') {
				hintEl.textContent =
					'列联热力：选两维看组合份额（示意相对权重，合计约 100）。至少含年龄×资产、年龄×政策利害。';
			} else {
				hintEl.textContent = '高级辅视图：平行坐标折线只表达换档，不表达距离或强度。';
			}
		}

		const matchCount = matchingProfileIds().size;
		if (mode === 'membership') {
			countEl.textContent = brushedKeys.size
				? `${matchCount}/${profiles.length} 档案同时命中所选档位`
				: `${profiles.length} 个人群框架 · ${matrixRows().length} 档位行`;
		} else if (mode === 'contingency') {
			const table = activeContingency();
			countEl.textContent = table
				? `列联示意 · ${dimMap[table.dimRow]?.label ?? table.dimRow} × ${dimMap[table.dimCol]?.label ?? table.dimCol}`
				: '列联示意';
		} else {
			countEl.textContent = `${profiles.length} 个人群框架 · 平行坐标（辅）`;
		}

		resetBtn.hidden = !(selectedId || brushedKeys.size);
		chartEl.style.height = `${chartHeight()}px`;
	}

	function renderBrushBar() {
		if (!brushBar) return;
		if (mode !== 'membership') {
			brushBar.hidden = true;
			brushBar.innerHTML = '';
			return;
		}
		brushBar.hidden = false;
		const rows = matrixRows();
		brushBar.innerHTML = `
			<p class="brush-label">档位刷选（多选后高亮同时命中的列）</p>
			<div class="brush-chips">
				${rows
					.map(
						(row) =>
							`<button type="button" class="brush-chip${brushedKeys.has(row.key) ? ' is-on' : ''}" data-row-key="${row.key}">${row.label}</button>`,
					)
					.join('')}
			</div>
		`;
		brushBar.querySelectorAll<HTMLButtonElement>('[data-row-key]').forEach((btn) => {
			btn.addEventListener('click', () => {
				const key = btn.dataset.rowKey;
				if (!key) return;
				if (brushedKeys.has(key)) brushedKeys.delete(key);
				else brushedKeys.add(key);
				refresh();
			});
		});
	}

	function refresh() {
		syncChrome();
		const option =
			mode === 'membership'
				? membershipOption()
				: mode === 'contingency'
					? contingencyOption()
					: parallelOption();
		chart.clear();
		chart.setOption(option, true);
		requestAnimationFrame(() => chart.resize());
		renderDetail();
		renderBrushBar();
	}

	function setMode(next: ViewMode) {
		mode = next;
		brushedKeys = new Set();
		if (mode !== 'membership') selectedId = null;
		refresh();
	}

	chart.on('click', (params) => {
		if (mode === 'membership') {
			const cell = params.data as [number, number, number] | undefined;
			if (!cell) return;
			const [x, y] = cell;
			const profile = profiles[x];
			const row = matrixRows()[y];
			if (!profile || !row) return;

			// Click near axis label area is hard; treat value>0 or column pick via x.
			if (params.componentType === 'series') {
				// Toggle row brush when clicking empty-ish? Prefer: click selects profile; Alt/meta toggles row.
				if ((params.event as { event?: MouseEvent } | undefined)?.event?.metaKey ||
					(params.event as { event?: MouseEvent } | undefined)?.event?.altKey) {
					if (brushedKeys.has(row.key)) brushedKeys.delete(row.key);
					else brushedKeys.add(row.key);
				} else {
					selectedId = profile.id;
				}
				refresh();
			}
			return;
		}

		if (mode === 'parallel') {
			const data = params.data as { profileId?: string } | undefined;
			if (!data?.profileId) return;
			selectedId = data.profileId;
			refresh();
		}
	});

	modeBtns.forEach((btn) => {
		btn.addEventListener('click', () => {
			const next = btn.dataset.viewMode as ViewMode | undefined;
			if (!next || next === mode) return;
			setMode(next);
		});
	});

	expandBtn?.addEventListener('click', () => {
		showSecondary = !showSecondary;
		brushedKeys = new Set();
		refresh();
	});

	tableSelect?.addEventListener('change', () => {
		contingencyId = tableSelect.value;
		refresh();
	});

	weightToggle?.addEventListener('change', () => {
		useWeight = weightToggle.checked;
		refresh();
	});

	resetBtn.addEventListener('click', () => {
		selectedId = null;
		brushedKeys = new Set();
		refresh();
	});

	const onResize = () => chart.resize();
	window.addEventListener('resize', onResize);

	refresh();

	return () => {
		window.removeEventListener('resize', onResize);
		chart.dispose();
	};
}
