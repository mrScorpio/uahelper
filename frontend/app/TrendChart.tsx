"use client";

import { useEffect, useRef } from "react";

type TrendPoint = { time: number; value: number };

export default function TrendChart({ points, unit }: { points: TrendPoint[]; unit: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<import("echarts").ECharts | undefined>(undefined);
  const pointsRef = useRef(points);
  const unitRef = useRef(unit);
  pointsRef.current = points;
  unitRef.current = unit;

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
          tooltip: { trigger: "axis" },
          xAxis: { type: "time", axisLabel: { hideOverlap: true } },
          yAxis: { type: "value", scale: true, name: unitRef.current || undefined },
          series: [{ type: "line", showSymbol: false, smooth: true, data: pointsRef.current.map((point) => [point.time, point.value]) }],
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
    chartRef.current?.setOption({ series: [{ data: points.map((point) => [point.time, point.value]) }], yAxis: { name: unit || undefined } });
  }, [points, unit]);

  return <div ref={containerRef} className="trend-chart" aria-label="Онлайн-тренд значения" />;
}
