import React, { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import {
  formatClock,
  formatDateTime,
  formatNumber,
  formatValue,
  numericValue,
} from '../lib/format';

echarts.use([LineChart, GridComponent, TooltipComponent, SVGRenderer]);

export default function ModbusParameterChart({ points, color, unit, isBoolean }) {
  const option = useMemo(() => ({
    animation: false,
    grid: { left: 50, right: 14, top: 12, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: '#0b1018',
      borderColor: '#334154',
      borderWidth: 1,
      textStyle: { color: '#e8eef7', fontFamily: 'Geist Mono, monospace', fontSize: 11 },
      axisPointer: { type: 'line', lineStyle: { color: '#6d7b8f', type: 'dashed' } },
      formatter: (items) => {
        const item = items?.[0];
        if (!item || !Array.isArray(item.value)) return '';
        const value = item.value[1];
        const label = isBoolean
          ? (numericValue(value) ? 'On' : 'Off')
          : `${formatNumber(value, 3)}${unit ? ` ${unit}` : ''}`;
        return `${formatDateTime(item.value[0])}<br/><strong>${label}</strong>`;
      },
    },
    xAxis: {
      type: 'time',
      axisLabel: {
        color: '#aeb9c9',
        fontFamily: 'Geist Mono, monospace',
        fontSize: 10,
        hideOverlap: true,
        formatter: (value) => formatClock(value),
      },
      axisLine: { lineStyle: { color: '#333e4d' } },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitNumber: 3,
      axisLabel: {
        color: '#aeb9c9',
        fontFamily: 'Geist Mono, monospace',
        fontSize: 10,
        formatter: (value) => (isBoolean ? (value >= 0.5 ? 'On' : 'Off') : formatValue(value, 2)),
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: '#26313f', type: 'dashed' } },
    },
    series: [{
      name: 'Value',
      type: 'line',
      data: points.map((point) => [point[0], point[1]]),
      showSymbol: points.length === 1,
      symbolSize: 5,
      connectNulls: false,
      smooth: 0.18,
      lineStyle: { width: 2, color },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.09 },
      emphasis: { disabled: true },
    }],
  }), [points, color, unit, isBoolean]);

  if (!points.length) {
    return <div className="modbus-chart-empty">Waiting for recorded samples…</div>;
  }
  return (
    <div className="modbus-chart-wrap">
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        style={{ height: 170, width: '100%' }}
        opts={{ renderer: 'svg' }}
        notMerge
        lazyUpdate
      />
    </div>
  );
}
