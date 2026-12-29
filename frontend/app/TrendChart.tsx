"use client";

import { useEffect, useRef, useState } from "react";
import { formatFloat } from "./formatFloat";

type TrendPoint = { time: number; value: number };
type Threshold = { label: "H" | "HH" | "L" | "LL"; value: number | null | undefined };
type TimeRange = { start: number; end: number };
type ValueRange = { min: number; max: number };
type TrendLine = { id: number | string; name: string; unit: string; points: TrendPoint[]; thresholds: Threshold[] };
export type TrendTimelineState = { pausedRange: TimeRange | null; liveDuration: number | null; yRanges: Record<string, ValueRange> };

type TrendChartProps = {
  points?: TrendPoint[];
  unit?: string;
  thresholds?: Threshold[];
  lines?: TrendLine[];
  interactiveTimeline?: boolean;
  timelineState?: TrendTimelineState;
  onTimelineStateChange?: (state: TrendTimelineState) => void;
};

export default function TrendChart({ points = [], unit = "", thresholds = [], lines, interactiveTimeline = false, timelineState, onTimelineStateChange }: TrendChartProps) {
  const chartLines = lines ?? [{ id: "single", name: "", unit, points, thresholds }];
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<import("echarts").ECharts | undefined>(undefined);
  const linesRef = useRef(chartLines);
  const [internalTimelineState, setInternalTimelineState] = useState<TrendTimelineState>({ pausedRange: null, liveDuration: null, yRanges: {} });
  const currentTimelineState = timelineState ?? internalTimelineState;
  const { pausedRange, liveDuration } = currentTimelineState;
  const timelineStateRef = useRef(currentTimelineState);
  const pausedRangeRef = useRef(currentTimelineState.pausedRange);
  const liveDurationRef = useRef(currentTimelineState.liveDuration);
  const yRangesRef = useRef(currentTimelineState.yRanges);
  const timelineDrag = useRef<{ x: number; range: TimeRange } | null>(null);
  const timelineMoved = useRef(false);
  const yAxisDrag = useRef<{ y: number; unit: string; range: ValueRange } | null>(null);
  linesRef.current = chartLines;
  timelineStateRef.current = currentTimelineState;
  pausedRangeRef.current = currentTimelineState.pausedRange;
  liveDurationRef.current = currentTimelineState.liveDuration;
  yRangesRef.current = currentTimelineState.yRanges;

  const updateTimelineState = (update: Partial<TrendTimelineState>) => {
    const next = { ...timelineStateRef.current, ...update };
    timelineStateRef.current = next;
    pausedRangeRef.current = next.pausedRange;
    liveDurationRef.current = next.liveDuration;
    yRangesRef.current = next.yRanges;
    if (onTimelineStateChange) onTimelineStateChange(next);
    else setInternalTimelineState(next);
  };

  const currentLiveRange = (): TimeRange | null => {
    const firstSeries = linesRef.current.find((line) => line.points.length > 0);
    const allPoints = firstSeries?.points ?? [];
    if (allPoints.length === 0) return null;
    if (liveDurationRef.current !== null) {
      const latest = allPoints[allPoints.length - 1].time;
      return { start: latest - liveDurationRef.current, end: latest };
    }
    const visiblePoints = allPoints.slice(-60);
    if (visiblePoints.length === 1) return { start: visiblePoints[0].time - 30_000, end: visiblePoints[0].time + 30_000 };
    return { start: visiblePoints[0].time, end: visiblePoints[visiblePoints.length - 1].time };
  };

  const chartTimeRange = (): { min?: number; max?: number } => {
    if (!interactiveTimeline) return {};
    const range = pausedRangeRef.current ?? currentLiveRange();
    return range ? { min: range.start, max: range.end } : {};
  };

  const visiblePoints = (line: TrendLine): TrendPoint[] => {
    if (!interactiveTimeline) return line.points.slice(-60);
    if (pausedRangeRef.current) return line.points;
    const range = currentLiveRange();
    if (liveDurationRef.current !== null && range) return line.points.filter((point) => point.time >= range.start && point.time <= range.end);
    return line.points.slice(-60);
  };

  const units = (): string[] => [...new Set(linesRef.current.map((line) => line.unit))];

  const chartYBounds = (axisUnit: string): ValueRange | null => {
    const manualRange = interactiveTimeline ? yRangesRef.current[axisUnit] : undefined;
    if (manualRange) return manualRange;
    const timeRange = chartTimeRange();
    const axisLines = linesRef.current.filter((line) => line.unit === axisUnit);
    const values = axisLines.flatMap((line) => [
      ...visiblePoints(line).filter((point) => (timeRange.min === undefined || point.time >= timeRange.min) && (timeRange.max === undefined || point.time <= timeRange.max)).map((point) => point.value),
      ...line.thresholds.flatMap((threshold) => threshold.value !== null && threshold.value !== undefined && threshold.value !== 0 && Number.isFinite(threshold.value) ? [threshold.value] : []),
    ]);
    if (values.length === 0) return null;
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = (high - low) * 0.05 || Math.abs(high) * 0.05 || 1;
    return { min: low - padding, max: high + padding };
  };

  const chartYAxis = () => units().map((axisUnit, axisIndex) => {
    const range = chartYBounds(axisUnit);
    return {
      type: "value" as const,
      scale: true,
      name: axisUnit || undefined,
      position: "left" as const,
      offset: axisOffset(axisIndex),
      axisLabel: { formatter: (value: number) => formatFloat(value, axisUnit) },
      splitLine: { show: false },
      ...(range ?? {}),
    };
  });

  const axisOffset = (axisIndex: number) => -axisIndex * 52;

  const chartSeries = () => {
    const axisUnits = units();
    return linesRef.current.map((line) => {
      const range = chartYBounds(line.unit);
      const markers = line.thresholds.filter((threshold): threshold is { label: Threshold["label"]; value: number } => threshold.value !== null && threshold.value !== undefined && threshold.value !== 0 && Number.isFinite(threshold.value));
      const markerValue = (label: Threshold["label"]) => markers.find((marker) => marker.label === label)?.value;
      const yellow = "rgba(255, 193, 7, 0.16)";
      const red = "rgba(220, 53, 69, 0.16)";
      const areaData: Array<[{ yAxis: number; itemStyle: { color: string }; z2: number }, { yAxis: number }]> = [];
      const h = markerValue("H");
      const hh = markerValue("HH");
      const l = markerValue("L");
      const ll = markerValue("LL");
      if (h !== undefined) areaData.push([{ yAxis: h, itemStyle: { color: yellow }, z2: 1 }, { yAxis: range?.max ?? h }]);
      if (l !== undefined) areaData.push([{ yAxis: range?.min ?? l, itemStyle: { color: yellow }, z2: 1 }, { yAxis: l }]);
      if (hh !== undefined) areaData.push([{ yAxis: hh, itemStyle: { color: red }, z2: 2 }, { yAxis: range?.max ?? hh }]);
      if (ll !== undefined) areaData.push([{ yAxis: range?.min ?? ll, itemStyle: { color: red }, z2: 2 }, { yAxis: ll }]);
      return {
        id: String(line.id),
        name: line.name || `${line.unit || "Тренд"} ${line.id}`,
        type: "line" as const,
        yAxisIndex: Math.max(0, axisUnits.indexOf(line.unit)),
        showSymbol: false,
        smooth: true,
        data: visiblePoints(line).map((point) => [point.time, point.value]),
        markLine: {
          silent: true,
          symbol: "none" as const,
          lineStyle: { type: "dashed" as const, width: 1 },
          data: markers.map((marker) => {
            const color = marker.label === "HH" || marker.label === "LL" ? "#c62828" : "#a87500";
            const label = `${marker.label} ${formatFloat(marker.value, line.unit)}`;
            return {
              name: label,
              yAxis: marker.value,
              lineStyle: { color, type: "dashed" as const, width: 1 },
              label: { show: true, color, formatter: label, position: marker.label === "H" || marker.label === "L" ? "insideStartTop" as const : "insideEndTop" as const },
            };
          }),
        },
        markArea: { silent: true, data: areaData },
      };
    });
  };

  const formatTooltipValue = (value: unknown, seriesIndex?: number) => {
    const rawValue = Array.isArray(value) ? value[value.length - 1] : value;
    const numericValue = typeof rawValue === "number" ? rawValue : Number(rawValue);
    const axisUnit = linesRef.current[seriesIndex ?? 0]?.unit ?? "";
    return Number.isFinite(numericValue) ? formatFloat(numericValue, axisUnit) : String(rawValue);
  };

  const handleTimelineClick = () => {
    if (timelineMoved.current) {
      timelineMoved.current = false;
      return;
    }
    updateTimelineState({ pausedRange: pausedRangeRef.current ? null : currentLiveRange() });
  };

  const beginTimelineDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const range = pausedRangeRef.current;
    if (!range) return;
    timelineDrag.current = { x: event.clientX, range };
    timelineMoved.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveTimeline = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = timelineDrag.current;
    const allPoints = linesRef.current.find((line) => line.points.length > 0)?.points ?? [];
    if (!drag || allPoints.length === 0) return;
    const deltaX = event.clientX - drag.x;
    if (Math.abs(deltaX) > 3) timelineMoved.current = true;
    const duration = drag.range.end - drag.range.start;
    const plotWidth = Math.max(1, (containerRef.current?.clientWidth ?? 54) - 54);
    const earliest = allPoints[0].time;
    const latestStart = Math.max(earliest, allPoints[allPoints.length - 1].time - duration);
    const nextStart = Math.max(earliest, Math.min(latestStart, drag.range.start - deltaX / plotWidth * duration));
    updateTimelineState({ pausedRange: { start: nextStart, end: nextStart + duration } });
  };

  const zoomTimeline = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const range = pausedRangeRef.current ?? currentLiveRange();
    const allPoints = linesRef.current.find((line) => line.points.length > 0)?.points ?? [];
    if (!range || allPoints.length === 0 || event.deltaY === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const cursorRatio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const anchor = range.start + (range.end - range.start) * cursorRatio;
    const earliest = allPoints[0].time;
    const latest = allPoints[allPoints.length - 1].time;
    const maxDuration = Math.min(3_600_000, Math.max(60_000, latest - earliest, range.end - range.start));
    const minDuration = Math.min(1_000, maxDuration);
    const duration = Math.max(minDuration, Math.min(maxDuration, (range.end - range.start) * Math.exp(event.deltaY * 0.001)));
    if (!pausedRangeRef.current) {
      updateTimelineState({ liveDuration: duration });
      return;
    }
    const latestStart = Math.max(earliest, latest - duration);
    const start = Math.max(earliest, Math.min(latestStart, anchor - duration * cursorRatio));
    updateTimelineState({ pausedRange: { start, end: start + duration } });
  };

  const beginYAxisDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const axisUnit = event.currentTarget.dataset.unit ?? "";
    const range = yRangesRef.current[axisUnit] ?? chartYBounds(axisUnit) ?? { min: 0, max: 1 };
    yAxisDrag.current = { y: event.clientY, unit: axisUnit, range };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveYAxis = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = yAxisDrag.current;
    if (!drag) return;
    const plotHeight = Math.max(1, (containerRef.current?.clientHeight ?? 36) - 36);
    const shift = (event.clientY - drag.y) / plotHeight * (drag.range.max - drag.range.min);
    updateTimelineState({ yRanges: { ...yRangesRef.current, [drag.unit]: { min: drag.range.min + shift, max: drag.range.max + shift } } });
  };

  const zoomYAxis = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const axisUnit = event.currentTarget.dataset.unit ?? "";
    const range = yRangesRef.current[axisUnit] ?? chartYBounds(axisUnit) ?? { min: 0, max: 1 };
    if (event.deltaY === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const cursorRatio = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    const span = range.max - range.min;
    const anchor = range.max - span * cursorRatio;
    const factor = Math.exp(event.deltaY * 0.001);
    const reference = Math.max(Math.abs(anchor), Math.abs(range.min), Math.abs(range.max), 1);
    const minimumSpan = reference * 1e-9;
    const maximumSpan = reference * 1e6;
    const nextSpan = Math.max(minimumSpan, Math.min(maximumSpan, span * factor));
    updateTimelineState({ yRanges: { ...yRangesRef.current, [axisUnit]: { min: anchor - nextSpan * (1 - cursorRatio), max: anchor + nextSpan * cursorRatio } } });
  };

  const resetYAxis = (event: React.MouseEvent<HTMLDivElement>) => {
    const axisUnit = event.currentTarget.dataset.unit ?? "";
    const { [axisUnit]: _removed, ...yRanges } = yRangesRef.current;
    updateTimelineState({ yRanges });
  };

  const endTimelineDrag = () => { timelineDrag.current = null; };
  const cancelTimelineDrag = () => { timelineDrag.current = null; timelineMoved.current = false; };
  const endYAxisDrag = () => { yAxisDrag.current = null; };

  const buildOption = () => {
    const axisUnits = units();
    return {
      animation: false,
      grid: { top: linesRef.current.length > 1 ? 32 : 12, right: 12, bottom: 24, left: 42 },
      legend: { show: false },
      tooltip: { trigger: "axis", valueFormatter: (value: unknown, _dataIndex?: number, seriesIndex?: number) => formatTooltipValue(value, seriesIndex) },
      xAxis: { type: "time" as const, axisLabel: { hideOverlap: true }, splitLine: { show: false }, ...chartTimeRange() },
      yAxis: chartYAxis(),
      series: chartSeries(),
    };
  };

  useEffect(() => {
    let disposed = false;
    let chart: import("echarts").ECharts | undefined;
    let resizeObserver: ResizeObserver | undefined;

    void import("echarts").then(({ init }) => {
      if (disposed || !containerRef.current) return;
      chart = init(containerRef.current);
      chartRef.current = chart;
      chart.setOption(buildOption(), { replaceMerge: ["yAxis", "series"] });
      resizeObserver = new ResizeObserver(() => chart?.resize());
      resizeObserver.observe(containerRef.current);
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      chart?.dispose();
      chartRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(buildOption(), { replaceMerge: ["yAxis", "series"] });
  }, [chartLines, pausedRange, liveDuration, currentTimelineState.yRanges]);

  if (!interactiveTimeline) return <div ref={containerRef} className="trend-chart" aria-label="Онлайн-тренд значения" />;
  const axisUnits = units();
  return <div className={`trend-chart-shell${pausedRange ? " timeline-paused" : ""}`}>
    <div ref={containerRef} className="trend-chart" aria-label="Онлайн-тренд значения" />
    <div className="trend-time-axis" role="button" tabIndex={0} aria-label={pausedRange ? "Возобновить движение временной шкалы" : "Остановить временную шкалу"}
      title={pausedRange ? "Перетащите ось, чтобы переместить временной диапазон; нажмите, чтобы возобновить" : "Нажмите, чтобы остановить временную шкалу"}
      onClick={handleTimelineClick} onPointerDown={beginTimelineDrag} onPointerMove={moveTimeline}
      onPointerUp={endTimelineDrag} onPointerCancel={cancelTimelineDrag} onWheel={zoomTimeline}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); handleTimelineClick(); } }} />
    {axisUnits.map((axisUnit, axisIndex) => <div key={axisUnit} className="trend-y-axis"
      style={{ top: chartLines.length > 1 ? 32 : 12, left: `${42 - axisOffset(axisIndex) - 26}px` }}
      data-unit={axisUnit} aria-hidden="true" title="Перетащите для сдвига, колесо для масштаба, двойной клик для автомасштаба"
      onPointerDown={beginYAxisDrag} onPointerMove={moveYAxis} onPointerUp={endYAxisDrag}
      onPointerCancel={endYAxisDrag} onWheel={zoomYAxis} onDoubleClick={resetYAxis} />)}
  </div>;
}
