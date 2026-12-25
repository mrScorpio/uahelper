"use client";

import { useEffect, useRef } from "react";
import { formatFloat } from "./formatFloat";

type TrendPoint = { time: number; value: number };
type Threshold = { label: "H" | "HH" | "L" | "LL"; value: number | null | undefined };

export default function TrendChart({ points, unit, thresholds }: { points: TrendPoint[]; unit: string; thresholds: Threshold[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<import("echarts").ECharts | undefined>(undefined);
  const pointsRef = useRef(points);
  const unitRef = useRef(unit);
  const thresholdsRef = useRef(thresholds);
  pointsRef.current = points;
  unitRef.current = unit;
  thresholdsRef.current = thresholds;

  const chartSeries = () => {
    const markers = thresholdsRef.current.filter((threshold): threshold is { label: Threshold["label"]; value: number } => threshold.value !== null && threshold.value !== undefined && threshold.value !== 0 && Number.isFinite(threshold.value));
    const yBounds = chartYBounds();
    const markerValue = (label: Threshold["label"]) => markers.find((marker) => marker.label === label)?.value;
    const yellow = "rgba(255, 193, 7, 0.16)";
    const red = "rgba(220, 53, 69, 0.16)";
    const areaData: Array<[{ yAxis: number; itemStyle: { color: string }; z2: number }, { yAxis: number }]> = [];
    const h = markerValue("H");
    const hh = markerValue("HH");
    const l = markerValue("L");
    const ll = markerValue("LL");
    if (h !== undefined) areaData.push([{ yAxis: h, itemStyle: { color: yellow }, z2: 1 }, { yAxis: yBounds.max ?? h }]);
    if (l !== undefined) areaData.push([{ yAxis: yBounds.min ?? l, itemStyle: { color: yellow }, z2: 1 }, { yAxis: l }]);
    if (hh !== undefined) areaData.push([{ yAxis: hh, itemStyle: { color: red }, z2: 2 }, { yAxis: yBounds.max ?? hh }]);
    if (ll !== undefined) areaData.push([{ yAxis: yBounds.min ?? ll, itemStyle: { color: red }, z2: 2 }, { yAxis: ll }]);
    return {
      type: "line" as const,
      showSymbol: false,
      smooth: true,
      data: pointsRef.current.map((point) => [point.time, point.value]),
      markLine: {
        silent: true,
        symbol: "none" as const,
        lineStyle: { type: "dashed" as const, width: 1 },
        data: markers.map((marker) => {
          const color = marker.label === "HH" || marker.label === "LL" ? "#c62828" : "#a87500";
          return {
            name: `${marker.label} ${formatFloat(marker.value, unitRef.current)}`,
            yAxis: marker.value,
            lineStyle: { color, type: "dashed" as const, width: 1 },
            label: {
              show: true,
              color,
              formatter: `${marker.label} ${formatFloat(marker.value, unitRef.current)}`,
              position: marker.label === "H" || marker.label === "L" ? "insideStartTop" as const : "insideEndTop" as const,
            },
          };
        }),
      },
      markArea: { silent: true, data: areaData },
    };
  };

  const chartYBounds = (): { min?: number; max?: number } => {
    const values = [
      ...pointsRef.current.map((point) => point.value),
      ...thresholdsRef.current.flatMap((threshold) => threshold.value !== null && threshold.value !== undefined && threshold.value !== 0 && Number.isFinite(threshold.value) ? [threshold.value] : []),
    ];
    if (values.length === 0) return {};
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = (high - low) * 0.05 || Math.abs(high) * 0.05 || 1;
    return { min: low - padding, max: high + padding };
  };

  useEffect(() => {
    let disposed = false;
    let chart: import("echarts").ECharts | undefined;
    let resizeObserver: ResizeObserver | undefined;

    void import("echarts").then(({ init }) => {
      if (disposed || !containerRef.current) return;
      chart = init(containerRef.current);
      chartRef.current = chart;
      const update = () => {
        chart?.setOption({
          animation: false,
          grid: { top: 12, right: 12, bottom: 24, left: 42 },
          tooltip: {
            trigger: "axis",
            valueFormatter: (value: unknown) => {
              const numericValue = typeof value === "number" ? value : Number(value);
              return Number.isFinite(numericValue) ? formatFloat(numericValue, unitRef.current) : String(value);
            },
          },
          xAxis: { type: "time", axisLabel: { hideOverlap: true } },
          yAxis: {
            type: "value",
            scale: true,
            name: unitRef.current || undefined,
            axisLabel: { formatter: (value: number) => formatFloat(value, unitRef.current) },
            ...chartYBounds(),
          },
          series: [chartSeries()],
        });
      };
      update();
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
    chartRef.current?.setOption({
      series: [chartSeries()],
      yAxis: { name: unit || undefined, axisLabel: { formatter: (value: number) => formatFloat(value, unit) }, ...chartYBounds() },
      tooltip: { valueFormatter: (value: unknown) => {
        const numericValue = typeof value === "number" ? value : Number(value);
        return Number.isFinite(numericValue) ? formatFloat(numericValue, unit) : String(value);
      } },
    });
  }, [points, unit, thresholds]);

  return <div ref={containerRef} className="trend-chart" aria-label="Онлайн-тренд значения" />;
}
