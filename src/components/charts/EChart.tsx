import { memo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, ScatterChart, TreemapChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';

echarts.use([
  LineChart,
  BarChart,
  ScatterChart,
  HeatmapChart,
  TreemapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  VisualMapComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  MarkPointComponent,
  CanvasRenderer,
]);

export type ChartEvents = Record<string, (params: unknown) => void>;

interface Props {
  option: EChartsOption;
  height: number | string;
  onEvents?: ChartEvents;
  className?: string;
  ariaLabel: string;
  notMerge?: boolean;
}

export const EChart = memo(function EChart({ option, height, onEvents, className, ariaLabel, notMerge = true }: Props) {
  return (
    <div role="img" aria-label={ariaLabel} className={className}>
      <ReactEChartsCore echarts={echarts} option={option} notMerge={notMerge} lazyUpdate style={{ height, width: '100%' }} onEvents={onEvents} opts={{ renderer: 'canvas' }} />
    </div>
  );
});
