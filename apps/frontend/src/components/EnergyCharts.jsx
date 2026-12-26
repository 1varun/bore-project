import React, { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, LineChart, PieChart } from 'echarts/charts';
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import {
  formatClock,
  formatDateTime,
  formatNumber,
  formatValue,
} from '../lib/format';

import { OPERATION_COLORS } from '../lib/operationPalette';

echarts.use([BarChart, GaugeChart, LineChart, PieChart, AriaComponent, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

export const GENERATOR_COLORS = {
  GS1: '#F2C45B',
  GS2: '#65C7EB',
  GS3: '#F48993',
  GS4: '#89D4A8',
};

export const CONSUMER_COLORS = {
  drawworks: '#C75B45',
  etd: '#3A78B5',
  mud_pumps: '#2B8969',
  others: '#7560B0',
};

function mixHexColor(start, end, amount) {
  const a = start.replace('#', '');
  const b = end.replace('#', '');
  const channel = (index) => Math.round(
    Number.parseInt(a.slice(index, index + 2), 16) * (1 - amount)
      + Number.parseInt(b.slice(index, index + 2), 16) * amount,
  ).toString(16).padStart(2, '0');
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

function activePowerGaugeColor(ratio) {
  const yellow = '#F2C45B';
  const green = '#55D187';
  const red = '#EF5350';
  if (ratio <= 0.5) return mixHexColor(yellow, green, ratio / 0.5);
  if (ratio <= 0.9) return mixHexColor(green, red, (ratio - 0.5) / 0.4);
  return red;
}

// Colored stops only up to the pointer value; the rest of the arc uses the dark track color.
function activePowerGaugeStops(percent) {
  const ratio = Math.max(0, Math.min(1, Number(percent) / 100 || 0));
  const dark = '#182332';
  if (ratio <= 0) return [[0, dark], [1, dark]];
  const stops = [];
  for (let index = 0; index <= 40; index += 1) {
    const stop = index / 40;
    if (stop >= ratio) break;
    stops.push([stop, activePowerGaugeColor(stop)]);
  }
  stops.push([ratio, activePowerGaugeColor(ratio)]);
  if (ratio < 1) {
    stops.push([Math.min(1, ratio + 0.0001), dark]);
    stops.push([1, dark]);
  }
  return stops;
}

const axisText = { color: '#aeb9c9', fontFamily: 'Geist Mono, monospace', fontSize: 10 };
const tooltip = {
  backgroundColor: '#0b1018',
  borderColor: '#334154',
  borderWidth: 1,
  textStyle: { color: '#e8eef7', fontFamily: 'Geist Mono, monospace', fontSize: 11 },
  confine: true,
};

export function ActivePowerGauge({ valueKw, percent }) {
  const option = useMemo(() => {
    const gaugePercent = Number.isFinite(Number(percent)) ? Math.max(0, Math.min(100, Number(percent))) : 0;
    const detailText = valueKw === null || valueKw === undefined ? '—' : `${formatNumber(valueKw, 0)} kW`;
    const percentText = percent === null || percent === undefined || !Number.isFinite(Number(percent))
      ? '—'
      : `${formatNumber(Number(percent), 1)}%`;
    return {
      animation: false,
      series: [{
        type: 'gauge',
        min: 0,
        max: 100,
        startAngle: 210,
        endAngle: -30,
        center: ['50%', '56%'],
        radius: '94%',
        splitNumber: 5,
        axisLine: { roundCap: true, lineStyle: { width: 14, color: activePowerGaugeStops(gaugePercent) } },
        progress: { show: false },
        pointer: { show: true, length: '55%', width: 4, itemStyle: { color: '#E8EEF7' } },
        anchor: { show: true, showAbove: true, size: 9, itemStyle: { color: '#E8EEF7', borderColor: '#0d141e', borderWidth: 2 } },
        axisTick: { distance: -17, length: 4, lineStyle: { color: '#607086' } },
        splitLine: { distance: -19, length: 8, lineStyle: { color: '#8595a9', width: 1 } },
        axisLabel: {
          distance: -10,
          color: '#91a0b4',
          fontSize: 9,
          fontFamily: 'Geist Mono, monospace',
          formatter: (value) => String(Math.round(value)),
        },
        detail: {
          valueAnimation: false,
          offsetCenter: [0, '43%'],
          formatter: () => `{kw|${detailText}}\n{pct|${percentText}}`,
          rich: {
            kw: { color: '#ffffff', fontFamily: 'Saira, sans-serif', fontSize: 28, fontWeight: 600, lineHeight: 31 },
            pct: { color: '#f2c45b', fontFamily: 'Geist Mono, monospace', fontSize: 15, fontWeight: 600, lineHeight: 22 },
          },
        },
        title: {
          show: true,
          offsetCenter: [0, '84%'],
          color: '#9ba9bc',
          fontSize: 9,
          fontFamily: 'Geist Mono, monospace',
          fontWeight: 500,
        },
        data: [{ value: gaugePercent, name: 'ACTIVE POWER UTILISATION' }],
      }],
    };
  }, [valueKw, percent]);

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 255, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}

export function ServiceCountdownGauge({ remainingHours, serviceDue = false }) {
  const hasReading = remainingHours !== null && remainingHours !== undefined && Number.isFinite(Number(remainingHours));
  const remaining = hasReading ? Math.max(0, Math.min(600, Number(remainingHours))) : 0;
  const elapsed = 600 - remaining;
  const option = useMemo(() => ({
    animation: false,
    series: [{
      type: 'gauge',
      min: 0,
      max: 600,
      startAngle: 210,
      endAngle: -30,
      center: ['50%', '56%'],
      radius: '94%',
      splitNumber: 6,
      axisLine: {
        roundCap: true,
        lineStyle: {
          width: 20,
          color: [[300 / 600, '#45C88B'], [500 / 600, '#E1A84F'], [1, '#EF6A5B']],
        },
      },
      pointer: {
        show: hasReading,
        length: '48%',
        width: 3,
        itemStyle: { color: '#F4F8FD' },
      },
      anchor: {
        show: hasReading,
        showAbove: true,
        size: 7,
        itemStyle: { color: '#F4F8FD', borderColor: '#0d141e', borderWidth: 2 },
      },
      axisTick: { show: true, distance: -20, length: 4, lineStyle: { color: '#607086' } },
      splitLine: { show: true, distance: -23, length: 8, lineStyle: { color: '#8595a9', width: 1 } },
      axisLabel: {
        show: true,
        distance: 16,
        color: '#9ba9bc',
        fontSize: 9,
        fontFamily: 'Geist Mono, monospace',
        formatter: (value) => {
          const tick = Math.round(Number(value));
          if (![0, 300, 500, 600].includes(tick)) return '';
          return `${600 - tick}`;
        },
      },
      detail: { show: false },
      data: [{ value: elapsed }],
    }],
  }), [elapsed, hasReading, serviceDue]);

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 215, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}

export function GeneratorRunChart({ generators }) {
  const option = useMemo(() => ({
    animation: false,
    grid: { left: 110, right: 66, top: 8, bottom: 30 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,0.04)' } },
      formatter: (params) => {
        const item = params?.[0];
        if (!item) return '';
        const generator = generators[item.dataIndex];
        return `<strong>${generator.label}</strong><br/>${generator.model} (${generator.id})<br/>`
          + `<span style="color:#9ba9bc">Running:</span> ${formatNumber(generator.running_hours, 2)} h<br/>`
          + `<span style="color:#9ba9bc">Generated:</span> ${formatNumber(generator.generated_kwh, 0)} kWh<br/>`
          + `<span style="color:#9ba9bc">Fuel:</span> ${formatNumber(generator.fuel_litres, 1)} L`;
      },
    },
    xAxis: {
      type: 'value',
      name: 'Running hours',
      nameGap: 8,
      nameTextStyle: { ...axisText, color: '#93a0b4' },
      min: 0,
      axisLabel: { ...axisText, formatter: (value) => `${formatNumber(value, 1)}h` },
      axisLine: { lineStyle: { color: '#333e4d' } },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: '#26313f', type: 'dashed' } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: generators.map((generator) => generator.label),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#e8eef7', fontFamily: 'Geist, sans-serif', fontSize: 12 },
    },
    series: [{
      type: 'bar',
      barWidth: 17,
      data: generators.map((generator) => ({
        value: generator.running_hours,
        itemStyle: { color: GENERATOR_COLORS[generator.id] || '#d2a35c', borderRadius: [0, 4, 4, 0] },
      })),
      label: {
        show: true,
        position: 'right',
        formatter: (item) => `${formatNumber(item.value, 2)} h`,
        color: '#e8eef7',
        fontFamily: 'Geist Mono, monospace',
        fontSize: 10,
      },
    }],
  }), [generators]);

  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 255, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}

export function PowerConsumptionTrendChart({ series, averageKw, onlineSeries = [], onlineMax = 4 }) {
  const points = series || [];
  const online = onlineSeries || [];
  const option = useMemo(() => {
    const times = points.map((point) => Date.parse(point.time)).filter(Number.isFinite);
    const span = times.length ? Math.max(...times) - Math.min(...times) : 0;
    const legendData = ['Total Demand'];
    const chartSeries = [{
      name: 'Total Demand',
      type: 'line',
      data: points.map((point) => [point.time, point.value]),
      showSymbol: points.length === 1,
      symbolSize: 5,
      smooth: 0.16,
      connectNulls: false,
      lineStyle: { width: 2, color: '#65C7EB' },
      itemStyle: { color: '#65C7EB' },
      areaStyle: { color: '#65C7EB', opacity: 0.1 },
      markLine: averageKw !== null && averageKw !== undefined ? {
        silent: true,
        symbol: 'none',
        lineStyle: { color: '#d2a35c', type: 'dashed', opacity: 0.45 },
        label: { show: true, color: '#d2a35c', formatter: 'avg', fontFamily: 'Geist Mono, monospace', fontSize: 9 },
        data: [{ yAxis: averageKw }],
      } : undefined,
    }];
    if (online.length) {
      legendData.push('Power Packs Online');
      chartSeries.push({
        name: 'Power Packs Online',
        type: 'line',
        yAxisIndex: 1,
        data: online.map((point) => [point.time, point.value]),
        step: 'end',
        showSymbol: false,
        symbolSize: 4,
        connectNulls: false,
        lineStyle: { width: 2, color: '#F2C45B' },
        itemStyle: { color: '#F2C45B' },
        z: 4,
      });
    }
    return {
      animation: false,
      grid: { left: 54, right: 52, top: 38, bottom: 28 },
      legend: {
        top: 0,
        right: 8,
        itemWidth: 14,
        itemHeight: 8,
        itemGap: 16,
        data: legendData,
        textStyle: { color: '#aeb9c9', fontFamily: 'Geist Mono, monospace', fontSize: 10 },
      },
      tooltip: {
        ...tooltip,
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: '#6d7b8f', type: 'dashed' } },
        formatter: (items) => {
          if (!items?.length) return '';
          const time = items[0]?.value?.[0];
          const lines = [formatDateTime(time)];
          const demand = items.find((entry) => entry.seriesName === 'Total Demand');
          if (demand) lines.push(`<strong>${formatNumber(demand.value[1], 1)} kW</strong> total active power demand`);
          const packs = items.find((entry) => entry.seriesName === 'Power Packs Online');
          if (packs) lines.push(`<strong>${formatNumber(packs.value[1], 0)}</strong> power packs online`);
          return lines.join('<br/>');
        },
      },
      xAxis: {
        type: 'time',
        axisLabel: { ...axisText, hideOverlap: true, formatter: (value) => axisTimeLabel(value, span) },
        axisLine: { lineStyle: { color: '#333e4d' } },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      yAxis: [
        {
          type: 'value',
          name: 'kW',
          nameGap: 8,
          nameTextStyle: { ...axisText, color: '#93a0b4' },
          scale: true,
          splitNumber: 4,
          axisLabel: { ...axisText, formatter: (value) => formatValue(value, 0) },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: '#26313f', type: 'dashed' } },
        },
        {
          type: 'value',
          name: 'Online',
          nameGap: 8,
          nameTextStyle: { ...axisText, color: '#d2a35c' },
          position: 'right',
          min: 0,
          max: Math.max(1, Number(onlineMax) || 4),
          interval: 1,
          axisLabel: { ...axisText, color: '#d2a35c', formatter: (value) => String(Math.round(value)) },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
        },
      ],
      series: chartSeries,
    };
  }, [points, averageKw, online, onlineMax]);

  if (!points.length) return <div className="energy-chart-empty">No demand samples in this time range.</div>;
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 260, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}

export function EnergyPieChart({ consumers, totalKwh }) {
  const option = useMemo(() => ({
    animation: false,
    tooltip: {
      ...tooltip,
      trigger: 'item',
      formatter: (item) => `<strong>${item.name}</strong><br/>${formatNumber(item.value, 1)} kWh · ${formatNumber(item.percent, 1)}%`,
    },
    series: [{
      type: 'pie',
      radius: ['52%', '78%'],
      center: ['50%', '50%'],
      startAngle: 90,
      avoidLabelOverlap: true,
      itemStyle: { borderColor: '#0a0f17', borderWidth: 2, borderRadius: 3 },
      label: { show: false },
      labelLine: { show: false },
      emphasis: { scale: true, scaleSize: 5, itemStyle: { shadowBlur: 14, shadowColor: 'rgba(0,0,0,0.4)' } },
      data: consumers.filter((item) => item.kwh > 0).map((item) => ({
        name: item.label,
        value: item.kwh,
        itemStyle: { color: CONSUMER_COLORS[item.key] || '#6d7b8f' },
      })),
    }],
  }), [consumers]);

  if (!totalKwh || !consumers.some((item) => item.kwh > 0)) {
    return <div className="energy-chart-empty">No energy records in this range yet.</div>;
  }
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 255, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}

function axisTimeLabel(value, spanMs) {
  if (spanMs <= 24 * 60 * 60 * 1000) return formatClock(value);
  const date = new Date(value);
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${formatClock(value).slice(0, 5)}`;
}

export const ENGINE_MODE_COLORS = {
  drilling: OPERATION_COLORS.DRILLING,
  circulating: OPERATION_COLORS.CIRCULATING,
  reaming: OPERATION_COLORS.REAMING,
  backreaming: OPERATION_COLORS.BACKREAMING,
  tripping_in: OPERATION_COLORS.TRIPPING_IN,
  tripping_out: OPERATION_COLORS.TRIPPING_OUT,
  casing: OPERATION_COLORS.CASING,
  idle: OPERATION_COLORS.IDLE,
  transition: OPERATION_COLORS.TRANSITION,
  unknown: OPERATION_COLORS.UNKNOWN,
  trip_in: OPERATION_COLORS.TRIPPING_IN,
  trip_out: OPERATION_COLORS.TRIPPING_OUT,
  other: OPERATION_COLORS.UNKNOWN,
};

export function PowerPackTrendChart({ trend, generator }) {
  const active = trend?.active || [];
  const reactive = trend?.reactive || [];
  const current = trend?.current || [];
  const hasData = active.length || reactive.length || current.length;
  const option = useMemo(() => {
    const allSeries = [active, reactive, current].flat();
    const times = allSeries.map((point) => Date.parse(point.time)).filter(Number.isFinite);
    const span = times.length ? Math.max(...times) - Math.min(...times) : 0;
    const seriesDefs = [
      { name: 'Active power', data: active, color: '#F2C45B', yAxisIndex: 0 },
      { name: 'Reactive power', data: reactive, color: '#C7A7F2', yAxisIndex: 0 },
      { name: 'Current', data: current, color: '#65C7EB', yAxisIndex: 1 },
    ];
    return {
      animation: false,
      color: seriesDefs.map((item) => item.color),
      legend: {
        top: 0,
        right: 8,
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: '#c5d0df', fontFamily: 'Geist Mono, monospace', fontSize: 10 },
        data: seriesDefs.map((item) => item.name),
      },
      grid: { left: 56, right: 60, top: 34, bottom: 28 },
      tooltip: {
        ...tooltip,
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: '#6d7b8f', type: 'dashed' } },
        formatter: (items) => {
          const rows = (items || []).filter((item) => Array.isArray(item.value) && item.value[1] !== null && item.value[1] !== undefined);
          if (!rows.length) return '';
          const units = { 'Active power': 'kW', 'Reactive power': 'kVAr', Current: 'A' };
          return `<strong>${formatDateTime(rows[0].value[0])}</strong><br/>` + rows.map((item) => (
            `${item.marker} ${item.seriesName}: <strong>${formatValue(item.value[1], 2)}</strong> ${units[item.seriesName] || ''}`
          )).join('<br/>');
        },
      },
      xAxis: {
        type: 'time',
        axisLabel: { ...axisText, hideOverlap: true, formatter: (value) => axisTimeLabel(value, span) },
        axisLine: { lineStyle: { color: '#333e4d' } },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      yAxis: [
        {
          type: 'value',
          name: 'kW / kVAr',
          nameGap: 8,
          nameTextStyle: { ...axisText, color: '#93a0b4' },
          scale: true,
          splitNumber: 4,
          axisLabel: { ...axisText, formatter: (value) => formatValue(value, 0) },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: '#26313f', type: 'dashed' } },
        },
        {
          type: 'value',
          name: 'A',
          nameGap: 8,
          nameTextStyle: { ...axisText, color: '#93a0b4' },
          scale: true,
          splitNumber: 4,
          axisLabel: { ...axisText, formatter: (value) => formatValue(value, 0) },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
        },
      ],
      series: seriesDefs.map((definition) => ({
        name: definition.name,
        type: 'line',
        yAxisIndex: definition.yAxisIndex,
        data: definition.data.map((point) => [point.time, point.value]),
        showSymbol: definition.data.length === 1,
        symbolSize: 5,
        smooth: 0.16,
        connectNulls: false,
        lineStyle: { width: 2, color: definition.color },
        itemStyle: { color: definition.color },
      })),
    };
  }, [active, reactive, current]);

  if (!hasData) {
    return <div className="energy-chart-empty">No power, reactive power or current samples in this time range.</div>;
  }
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 310, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}

export function EngineModePieChart({ distribution, totalHours }) {
  const active = (distribution || []).filter((item) => item.minutes > 0);
  const option = useMemo(() => ({
    animation: false,
    tooltip: {
      ...tooltip,
      trigger: 'item',
      formatter: (item) => `<strong>${item.name}</strong><br/>${formatNumber(item.value, 1)} min · ${formatNumber(item.percent, 1)}%`,
    },
    series: [{
      type: 'pie',
      radius: ['43%', '70%'],
      center: ['50%', '51%'],
      startAngle: 90,
      avoidLabelOverlap: true,
      itemStyle: { borderColor: '#0a0f17', borderWidth: 2, borderRadius: 3 },
      label: { show: false },
      labelLine: { show: false },
      emphasis: { scale: true, scaleSize: 5, itemStyle: { shadowBlur: 14, shadowColor: 'rgba(0,0,0,0.4)' } },
      data: active.map((item) => ({
        name: item.label,
        value: item.minutes,
        percent: item.percent,
        itemStyle: { color: ENGINE_MODE_COLORS[item.key] || '#6d7b8f' },
      })),
    }],
  }), [active]);

  if (!totalHours || !active.length) {
    return <div className="energy-chart-empty">No engine-on time in this range.</div>;
  }
  return (
    <ReactEChartsCore
      echarts={echarts}
      option={option}
      style={{ height: 205, width: '100%' }}
      opts={{ renderer: 'svg' }}
      notMerge
      lazyUpdate
    />
  );
}
