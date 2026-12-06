import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';

export interface D3LineSeriesPoint {
  date: string; // YYYY-MM-DD
  value: number | null;
}

export interface D3LineSeries {
  id: string;
  label: string;
  color: string;
  data: D3LineSeriesPoint[];
  area?: boolean;
  dashed?: boolean;
}

export interface D3ReferenceLine {
  value: number;
  label: string;
  color?: string;
}

interface D3LineChartProps {
  series: D3LineSeries[];
  height?: number;
  yDomain?: [number, number];
  yIntegerOnly?: boolean;
  formatValue?: (value: number) => string;
  formatYAxis?: (value: number) => string;
  referenceLine?: D3ReferenceLine;
  emptyLabel?: string;
  ariaLabel?: string;
}

interface HoverState {
  date: string;
  xPx: number;
  values: Array<{ id: string; label: string; color: string; value: number | null }>;
}

function parseUtcDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map((n) => Number(n));
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
}

export const D3LineChart: React.FC<D3LineChartProps> = ({
  series,
  height = 236,
  yDomain,
  yIntegerOnly = false,
  formatValue = (v) => String(v),
  formatYAxis,
  referenceLine,
  emptyLabel = 'Brak danych w wybranym okresie',
  ariaLabel = 'Wykres liniowy D3',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(560);
  const [hover, setHover] = useState<HoverState | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.max(260, Math.floor(el.getBoundingClientRect().width));
      setWidth(next);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hasAnyPoints = series.some((s) => s.data.some((d) => d.value !== null && Number.isFinite(d.value)));

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const dates = series[0]?.data.map((d) => d.date) ?? [];
    if (dates.length === 0) return;

    const margin = { top: 14, right: 16, bottom: 28, left: 46 };
    const innerWidth = Math.max(120, width - margin.left - margin.right);
    const innerHeight = Math.max(80, height - margin.top - margin.bottom);

    const parsedDates = dates.map((d) => parseUtcDate(d));
    const xExtent = d3.extent(parsedDates) as [Date, Date];

    const xScale = d3.scaleUtc().domain(xExtent).range([0, innerWidth]);

    let yMin = 0;
    let yMax = 10;
    if (yDomain) {
      [yMin, yMax] = yDomain;
    } else {
      const allVals: number[] = [];
      for (const s of series) {
        for (const p of s.data) {
          if (p.value !== null && Number.isFinite(p.value)) allVals.push(p.value);
        }
      }
      if (referenceLine) allVals.push(referenceLine.value);
      const maxVal = allVals.length > 0 ? Math.max(...allVals) : 0;
      yMin = 0;
      if (yIntegerOnly) {
        yMax = Math.max(4, Math.ceil(maxVal * 1.2));
      } else {
        yMax = maxVal <= 0 ? 10 : maxVal * 1.15;
      }
    }

    const yScale = d3.scaleLinear().domain([yMin, yMax]).nice(4).range([innerHeight, 0]);

    const defs = svg.append('defs');
    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    // Subtle horizontal gridlines
    const yTickCount = yIntegerOnly ? Math.min(5, Math.max(2, Math.round(yScale.domain()[1]))) : 4;
    const yAxisGrid = d3
      .axisLeft(yScale)
      .ticks(yTickCount)
      .tickSize(-innerWidth)
      .tickFormat(() => '');

    const gridGroup = g
      .append('g')
      .attr('class', 'd3-grid text-slate-200 dark:text-slate-800')
      .call(yAxisGrid);
    gridGroup.select('.domain').remove();
    gridGroup.selectAll('line').attr('stroke', 'currentColor').attr('stroke-dasharray', '2,3');

    // Y Axis
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(yTickCount)
      .tickSize(0)
      .tickPadding(8)
      .tickFormat((d) => {
        const num = Number(d);
        if (yIntegerOnly && !Number.isInteger(num)) return '';
        return formatYAxis ? formatYAxis(num) : formatValue(num);
      });

    const yAxisGroup = g
      .append('g')
      .attr('class', 'text-slate-400 dark:text-slate-500')
      .call(yAxis);
    yAxisGroup.select('.domain').remove();
    yAxisGroup
      .selectAll('text')
      .attr('fill', 'currentColor')
      .style('font-family', 'var(--font-mono, ui-monospace, monospace)')
      .style('font-size', '10px');

    // X Axis
    const tickCount = Math.min(dates.length, width < 380 ? 4 : 6);
    const formatDateTick = d3.utcFormat('%d %b');
    const xAxis = d3
      .axisBottom(xScale)
      .ticks(tickCount)
      .tickSize(0)
      .tickPadding(10)
      .tickFormat((d) => formatDateTick(d as Date));

    const xAxisGroup = g
      .append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .attr('class', 'text-slate-400 dark:text-slate-500')
      .call(xAxis);
    xAxisGroup.select('.domain').attr('stroke', 'currentColor').attr('stroke-opacity', 0.25);
    xAxisGroup
      .selectAll('text')
      .attr('fill', 'currentColor')
      .style('font-family', 'var(--font-mono, ui-monospace, monospace)')
      .style('font-size', '10px');

    // Reference line (e.g. 95% SLO)
    if (referenceLine && referenceLine.value >= yScale.domain()[0] && referenceLine.value <= yScale.domain()[1]) {
      const refY = yScale(referenceLine.value);
      const refColor = referenceLine.color ?? '#94a3b8';
      g.append('line')
        .attr('x1', 0)
        .attr('x2', innerWidth)
        .attr('y1', refY)
        .attr('y2', refY)
        .attr('stroke', refColor)
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', '4,4')
        .attr('stroke-opacity', 0.8);

      g.append('text')
        .attr('x', innerWidth - 4)
        .attr('y', Math.max(10, refY - 5))
        .attr('text-anchor', 'end')
        .attr('fill', refColor)
        .style('font-family', 'var(--font-mono, ui-monospace, monospace)')
        .style('font-size', '10px')
        .text(referenceLine.label);
    }

    // Draw each series
    series.forEach((s, idx) => {
      const points = s.data.map((pt, i) => ({
        date: pt.date,
        dateObj: parsedDates[i] ?? parseUtcDate(pt.date),
        value: pt.value,
      }));

      if (s.area) {
        const gradId = `d3-area-grad-${idx}-${s.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const gradient = defs
          .append('linearGradient')
          .attr('id', gradId)
          .attr('x1', '0%')
          .attr('y1', '0%')
          .attr('x2', '0%')
          .attr('y2', '100%');
        gradient.append('stop').attr('offset', '0%').attr('stop-color', s.color).attr('stop-opacity', 0.22);
        gradient.append('stop').attr('offset', '100%').attr('stop-color', s.color).attr('stop-opacity', 0.01);

        const areaGen = d3
          .area<(typeof points)[number]>()
          .defined((d) => d.value !== null && Number.isFinite(d.value))
          .x((d) => xScale(d.dateObj))
          .y0(innerHeight)
          .y1((d) => yScale(d.value as number))
          .curve(d3.curveMonotoneX);

        g.append('path')
          .datum(points)
          .attr('fill', `url(#${gradId})`)
          .attr('d', areaGen);
      }

      const lineGen = d3
        .line<(typeof points)[number]>()
        .defined((d) => d.value !== null && Number.isFinite(d.value))
        .x((d) => xScale(d.dateObj))
        .y((d) => yScale(d.value as number))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(points)
        .attr('fill', 'none')
        .attr('stroke', s.color)
        .attr('stroke-width', idx === 0 ? 2 : 1.6)
        .attr('stroke-dasharray', s.dashed ? '4,3' : null)
        .attr('stroke-linejoin', 'round')
        .attr('stroke-linecap', 'round')
        .attr('d', lineGen);

      // Explicit markers for defined non-null points (and active > 0 or sparse points) so single-day activity stands out clearly
      const definedPoints = points.filter((d) => d.value !== null && Number.isFinite(d.value));
      const nonZeroCount = definedPoints.filter((d) => (d.value ?? 0) > 0).length;
      const markerPoints =
        definedPoints.length <= 10 || nonZeroCount <= 10
          ? definedPoints.filter((d) => (d.value ?? 0) > 0 || definedPoints.length <= 8)
          : [];

      if (markerPoints.length > 0) {
        g.selectAll(`.pt-${idx}`)
          .data(markerPoints)
          .enter()
          .append('circle')
          .attr('cx', (d) => xScale(d.dateObj))
          .attr('cy', (d) => yScale(d.value as number))
          .attr('r', idx === 0 ? 3.2 : 2.6)
          .attr('fill', s.color)
          .attr('stroke', '#ffffff')
          .attr('stroke-width', 1.2)
          .attr('class', 'dark:stroke-slate-950');
      }
    });

    // Crosshair + focus circles
    const focusGroup = g.append('g').style('display', 'none');
    const crosshair = focusGroup
      .append('line')
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', '#94a3b8')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3,3');

    const focusDots = series.map((s) =>
      focusGroup
        .append('circle')
        .attr('r', 4)
        .attr('fill', s.color)
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 1.5)
        .attr('class', 'dark:stroke-slate-950'),
    );

    const bisectDate = d3.bisector<Date, Date>((d) => d).left;

    g.append('rect')
      .attr('width', innerWidth)
      .attr('height', innerHeight)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mouseenter', () => {
        focusGroup.style('display', null);
      })
      .on('mouseleave', () => {
        focusGroup.style('display', 'none');
        setHover(null);
      })
      .on('mousemove', (event: MouseEvent) => {
        const [mx] = d3.pointer(event);
        const hoveredDate = xScale.invert(mx);
        const idxRaw = bisectDate(parsedDates, hoveredDate, 1);
        const prevIdx = Math.max(0, idxRaw - 1);
        const nextIdx = Math.min(parsedDates.length - 1, idxRaw);
        const d0 = parsedDates[prevIdx];
        const d1 = parsedDates[nextIdx];
        const chosenIdx =
          d1 && hoveredDate.getTime() - d0.getTime() > d1.getTime() - hoveredDate.getTime() ? nextIdx : prevIdx;

        const cx = xScale(parsedDates[chosenIdx]);
        crosshair.attr('x1', cx).attr('x2', cx);

        const values = series.map((s, i) => {
          const val = s.data[chosenIdx]?.value ?? null;
          if (val !== null && Number.isFinite(val)) {
            focusDots[i].style('display', null).attr('cx', cx).attr('cy', yScale(val));
          } else {
            focusDots[i].style('display', 'none');
          }
          return { id: s.id, label: s.label, color: s.color, value: val };
        });

        setHover({
          date: dates[chosenIdx],
          xPx: margin.left + cx,
          values,
        });
      });
  }, [series, width, height, yDomain, yIntegerOnly, formatValue, formatYAxis, referenceLine]);

  return (
    <div ref={containerRef} className="relative w-full select-none">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="img"
        aria-label={ariaLabel}
        className="block w-full overflow-visible"
      />

      {!hasAnyPoints && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-xs text-slate-400 dark:text-slate-500">{emptyLabel}</span>
        </div>
      )}

      {hover && (
        <div
          className="pointer-events-none absolute top-2 z-20 min-w-[164px] rounded-md border border-slate-200 bg-white/95 px-2.5 py-2 shadow-sm backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95"
          style={{
            left: hover.xPx > width * 0.62 ? Math.max(8, hover.xPx - 180) : Math.min(width - 176, hover.xPx + 12),
          }}
        >
          <div className="mb-1 border-b border-slate-100 pb-1 font-mono text-[11px] font-medium tabular-nums text-slate-600 dark:border-slate-800 dark:text-slate-300">
            {hover.date}
          </div>
          <div className="space-y-1">
            {hover.values.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 text-[11px]">
                <span className="flex items-center gap-1.5 truncate text-slate-600 dark:text-slate-300">
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {item.value === null ? '—' : formatValue(item.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
