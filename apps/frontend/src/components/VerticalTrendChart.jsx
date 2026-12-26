import React, { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { prepareHistorySeries, valueAxisDomain } from '../charts/historyData';
import { formatDateTime, formatValue } from '../lib/format';

echarts.use([LineChart, AriaComponent, GridComponent, TooltipComponent, SVGRenderer]);


function formatTimeAxisLabel(value, spanMs) {
  const date = new Date(value);
  if (spanMs <= 2 * 60 * 60 * 1000) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
  }
  if (spanMs <= 24 * 60 * 60 * 1000) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const FALLBACK_COLORS = ['#F2C45B', '#65C7EB', '#F48993'];

function booleanStateLabel(value) {
  return Number(value) >= 0.5 ? 'On' : 'Off';
}
const TREND_AXIS_BOTTOM = 82;
const TREND_AXIS_OFFSET = 22;


function escapeTooltipText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

export function TrendTimeAxis({ rangeStart, rangeEnd, height = 600 }) {
  const start = Number(rangeStart);
  const end = Number(rangeEnd);
  const hasRange = Number.isFinite(start) && Number.isFinite(end) && end > start;
  const spanMs = hasRange ? end - start : 0;
  const option = useMemo(() => ({
    animation: false,
    grid: { left: 45, right: 0, top: 12, bottom: TREND_AXIS_BOTTOM, containLabel: false },
    xAxis: { type: 'value', show: false, min: 0, max: 1 },
    yAxis: {
      type: 'time',
      inverse: true,
      min: hasRange ? start : undefined,
      max: hasRange ? end : undefined,
      position: 'left',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        show: true,
        color: '#D6DFEB',
        fontFamily: 'Geist Mono, monospace',
        fontSize: 10,
        fontWeight: 600,
        margin: 10,
        align: 'center',
        hideOverlap: true,
        formatter: (value) => formatTimeAxisLabel(value, spanMs),
      },
      splitLine: { show: false },
      splitNumber: 7,
    },
    series: [{
      type: 'line',
      data: [[0, hasRange ? start : 0], [1, hasRange ? end : 1]],
      showSymbol: false,
      silent: true,
      lineStyle: { opacity: 0 },
      itemStyle: { opacity: 0 },
      emphasis: { disabled: true },
      tooltip: { show: false },
    }],
  }), [hasRange, start, end, spanMs]);

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      opts={{ renderer: 'svg' }}
      style={{ height, width: '100%' }}
      notMerge
      lazyUpdate
    />
  );
}

export default function VerticalTrendChart({
  rows,
  tags,
  tagMetadata,
  colors = [],
  height = 600,
  showTimeAxis = false,
  rangeStart,
  rangeEnd,
}) {
  const prepared = useMemo(() => prepareHistorySeries(rows, tags, tagMetadata), [rows, tags, tagMetadata]);

  const spanMs = useMemo(() => {
    const start = Number(rangeStart);
    const end = Number(rangeEnd);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) return end - start;
    let min = Infinity;
    let max = -Infinity;
    for (const series of prepared.series) {
      for (const [time] of series.data) {
        if (!Number.isFinite(time)) continue;
        if (time < min) min = time;
        if (time > max) max = time;
      }
    }
    return max > min ? max - min : 0;
  }, [prepared, rangeStart, rangeEnd]);

  const metadataByName = useMemo(() => new Map((tagMetadata || []).map((tag) => [tag.tag_name, tag])), [tagMetadata]);

  const colorsByName = useMemo(() => {
    const map = new Map();
    tags.forEach((tag, index) => {
      if (colors[index]) map.set(tag, colors[index]);
    });
    return map;
  }, [tags, colors]);

  const seriesColors = useMemo(
    () => prepared.series.map((item, index) => colorsByName.get(item.name) || FALLBACK_COLORS[index % FALLBACK_COLORS.length]),
    [prepared.series, colorsByName],
  );

  const option = useMemo(() => {
    const hasRange = Number.isFinite(Number(rangeStart)) && Number.isFinite(Number(rangeEnd));
    return {
      animation: false,
      aria: {
        enabled: true,
        description: 'Historical numeric telemetry on a vertical time scale, oldest sample at the top. Each parameter has its own color-coded x-axis range.'
      },
      grid: {
        left: showTimeAxis ? 76 : 10,
        right: 10,
        top: 12,
        bottom: TREND_AXIS_BOTTOM,
        containLabel: false,
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'line',
          axis: 'y',
          snap: true,
          lineStyle: { color: '#D6B16A', width: 1, type: 'dashed', opacity: 0.6 },
        },
        confine: true,
        renderMode: 'html',
        backgroundColor: '#11151D',
        borderColor: '#394354',
        textStyle: { color: '#ffffff', fontFamily: 'Geist Mono', fontSize: 11 },
        extraCssText: 'border-radius:12px;box-shadow:0 16px 40px rgba(0,0,0,.42);padding:10px 12px;',
        formatter: (params) => {
          const received = Array.isArray(params) ? params : [params];
          const items = received
            .filter((item) => item && Array.isArray(item.value) && typeof item.value[0] === 'number' && Number.isFinite(item.value[0]));
          const first = items[0] || received[0];
          if (!first) return '';
          const time = first.axisValue ?? first.value?.[1];
          if (time === undefined) return '';
          const providedByName = new Map(items.map((item) => [item.seriesName, item]));
          const displayItems = prepared.series.map((series, index) => {
            const provided = providedByName.get(series.name);
            if (provided) return provided;
            let fallbackValue = null;
            for (const [pointTime, pointValue] of series.data) {
              if (pointTime > time) break;
              fallbackValue = typeof pointValue === 'number' && Number.isFinite(pointValue) ? pointValue : null;
            }
            if (fallbackValue === null) return null;
            return { seriesName: series.name, value: [fallbackValue, time], color: seriesColors[index] };
          }).filter(Boolean);
          if (!displayItems.length) return '';
          const rows = displayItems.map((item) => {
            const metadata = metadataByName.get(item.seriesName) || {};
            const isBoolean = metadata.value_kind === 'boolean';
            const unit = isBoolean ? '' : (metadata.unit || prepared.axes[prepared.series[item.seriesIndex]?.axisIndex]?.unit || '');
            const value = isBoolean ? booleanStateLabel(item.value[0]) : formatValue(item.value[0], 2);
            const description = metadata.description || 'No description';
            const equipment = metadata.equipment ? ` · ${escapeTooltipText(metadata.equipment)}` : '';
            const dot = item.color || colorsByName.get(item.seriesName) || '#D9B36B';
            return `<div style="margin-top:7px;min-width:220px;max-width:360px;white-space:normal;">`
              + `<div style="display:flex;align-items:center;gap:6px;font-weight:600;color:#ffffff;">`
              + `<span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${dot};"></span>`
              + `<span>${escapeTooltipText(item.seriesName)}</span></div>`
              + `<div style="margin-top:2px;color:#9FAABB;">${escapeTooltipText(description)}${equipment}</div>`
              + `<div style="margin-top:2px;color:#ffffff;"><strong>${escapeTooltipText(value)}</strong>${unit ? ` ${escapeTooltipText(unit)}` : ''}</div>`
              + `</div>`;
          }).join('');
          return `<div style="font-family:Geist Mono,monospace;">`
            + `<div style="color:#9FAABB;">${escapeTooltipText(formatDateTime(time))}</div>`
            + rows
            + `</div>`;
        },
      },
      xAxis: prepared.series.map((series, index) => {
        const color = seriesColors[index] || FALLBACK_COLORS[index % FALLBACK_COLORS.length];
        const metadata = metadataByName.get(series.name) || {};
        const isBoolean = metadata.value_kind === 'boolean';
        const valueDomain = isBoolean ? { min: 0, max: 1 } : valueAxisDomain(series.data);
        return {
          type: 'value',
          gridIndex: 0,
          min: valueDomain?.min,
          max: valueDomain?.max,
          scale: !isBoolean,
          show: true,
          position: 'bottom',
          offset: index * TREND_AXIS_OFFSET,
          axisLine: { show: true, lineStyle: { color, width: 1.2 } },
          axisTick: { show: true, lineStyle: { color }, length: 3 },
          axisLabel: {
            show: true,
            color,
            fontFamily: 'Geist Mono, monospace',
            fontSize: 10,
            fontWeight: 600,
            margin: 6,
            hideOverlap: true,
            formatter: isBoolean ? (value) => booleanStateLabel(value) : (value) => formatValue(value, 2),
          },
          splitNumber: isBoolean ? 1 : 4,
          ...(isBoolean ? { interval: 1 } : {}),
          splitLine: {
            show: true,
            lineStyle: { color, type: 'dotted', opacity: 0.18 },
          },
        };
      }),
      yAxis: {
        type: 'time',
        inverse: true,
        min: hasRange ? Number(rangeStart) : undefined,
        max: hasRange ? Number(rangeEnd) : undefined,
        position: 'left',
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          show: showTimeAxis,
          color: '#D6DFEB',
          fontFamily: 'Geist Mono, monospace',
          fontSize: 10,
          fontWeight: 600,
          margin: 10,
          hideOverlap: true,
          formatter: (value) => formatTimeAxisLabel(value, spanMs),
        },
        splitLine: {
          show: true,
          lineStyle: { color: '#333D4B', type: 'dashed', opacity: 0.45 },
        },
        splitNumber: 7,
      },
      series: prepared.series.map((item, index) => {
        const color = seriesColors[index] || FALLBACK_COLORS[index % FALLBACK_COLORS.length];
        return {
          name: item.name,
          type: 'line',
          xAxisIndex: index,
          yAxisIndex: 0,
          data: item.data.map(([time, value]) => [value, time]),
          // Only a single numeric point needs a marker. Dense series with a few
          // gap/null points must not turn every point into a symbol, which makes
          // long ranges look like a fat scribbled line.
          showSymbol: item.numericPointCount === 1,
          symbol: 'circle',
          symbolSize: 5,
          smooth: false,
          step: item.step ? 'end' : false,
          connectNulls: false,
          progressive: 5000,
          progressiveThreshold: 10000,
          lineStyle: { width: 1.25, color },
          itemStyle: { color },
          emphasis: { focus: 'series' },
        };
      }),
    };
  }, [prepared, showTimeAxis, spanMs, rangeStart, rangeEnd, colorsByName, seriesColors, metadataByName]);

  if (!prepared.series.length) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-1 rounded border border-dashed border-dark-outline-variant bg-dark-surface-container-lowest px-4 text-center"
        style={{ height }}
      >
        <span className="material-symbols-outlined text-[28px] text-dark-outline" aria-hidden="true">monitoring</span>
        <span className="font-body text-body-md text-dark-on-surface-variant">No numeric samples in this range.</span>
      </div>
    );
  }

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      opts={{ renderer: 'svg' }}
      style={{ height, width: '100%' }}
      notMerge
      lazyUpdate
    />
  );
}
