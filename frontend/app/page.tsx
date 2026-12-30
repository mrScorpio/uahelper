"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import TrendChart, { type TrendTimelineState } from "./TrendChart";
import { formatFloat } from "./formatFloat";

type Tag = { index: number; name: string; description: string; unit: string };
type Reading = { index: number; name: string; value: number | null; unit: string; max: number | null; min: number | null; hh: number | null; ll: number | null; h: number | null; l: number | null };
type Position = { x: number; y: number };
type TagDialog = { id: number; field: number; kind?: "sensor" | "gauge" | "progress"; description: string; position: Position; size?: { width: number; height: number }; choice: string };
type TrendPoint = { time: number; value: number };
type DialogResize = { x: number; y: number; left: number; top: number; width: number; height: number; handle: string };
type ScreenSwipe = { pointerId: number; x: number; y: number };

const fieldCount = 10;
const defaultPositions = Array.from({ length: fieldCount }, (_, i) => ({ x: 0.025, y: 0.025 + i * 0.09 }));
const flamePositions = [270, 390, 510, 840, 960];
const formatGaugeValue = (value: number, unit: string) => unit.trim() === "об/мин" ? (value / 1000).toFixed(0) : formatFloat(value, unit);

export default function Home() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const dialogRefs = useRef(new Map<number, HTMLElement>());
  const scaleRefs = useRef(new Map<number, HTMLDivElement>());
  const dragOffsets = useRef<Array<Position | null>>(Array(fieldCount).fill(null));
  const dragged = useRef(Array(fieldCount).fill(false));
  const dialogDragOffsets = useRef(new Map<number, Position>());
  const dialogResizeStarts = useRef(new Map<number, DialogResize>());
  const screenSwipeStart = useRef<ScreenSwipe | null>(null);
  const sensorClickTimer = useRef<number | null>(null);
  const gaugeClickTimer = useRef<number | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [indices, setIndices] = useState(Array.from({ length: fieldCount }, (_, i) => i));
  const [gaugeIndices, setGaugeIndices] = useState<number[]>([]);
  const [progressIndices, setProgressIndices] = useState<number[]>([]);
  const [positions, setPositions] = useState(defaultPositions);
  const [readings, setReadings] = useState<Array<Reading | null>>(Array(fieldCount).fill(null));
  const [gaugeReadings, setGaugeReadings] = useState<Record<number, Reading>>({});
  const [trendHistory, setTrendHistory] = useState<Record<number, TrendPoint[]>>({});
  const [tagNames, setTagNames] = useState<Record<number, string>>({});
  const [dialogs, setDialogs] = useState<TagDialog[]>([]);
  const [scaleHeights, setScaleHeights] = useState<Record<number, number>>({});
  const [confirmDeleteDialog, setConfirmDeleteDialog] = useState<number | null>(null);
  const [confirmDeleteGaugeField, setConfirmDeleteGaugeField] = useState<number | null>(null);
  const [confirmDeleteProgressField, setConfirmDeleteProgressField] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [screen, setScreen] = useState<"main" | "trend">("main");
  const [trendTagIndex, setTrendTagIndex] = useState<number | null>(null);
  const [trendTagIndices, setTrendTagIndices] = useState<number[] | null>(null);
  const [trendTimelineState, setTrendTimelineState] = useState<TrendTimelineState>({ pausedRange: null, liveDuration: null, yRanges: {} });
  const [animationEnabled, setAnimationEnabled] = useState(true);
  const [choice, setChoice] = useState("0");
  const [error, setError] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const serverSettings = useRef("");
  const localSettingsChanged = useRef(false);
  const settingsSaveQueue = useRef(Promise.resolve());
  const nextDialogID = useRef(0);

  useLayoutEffect(() => {
    setDialogs((current) => current.map((dialog) => {
      const element = dialogRefs.current.get(dialog.id);
      if (!element) return dialog;
      const bounds = element.getBoundingClientRect();
      const position = {
        x: Math.max(0, Math.min(dialog.position.x, window.innerWidth - bounds.width)),
        y: Math.max(0, Math.min(dialog.position.y, window.innerHeight - bounds.height)),
      };
      return position.x === dialog.position.x && position.y === dialog.position.y ? dialog : { ...dialog, position };
    }));
  }, [dialogs.length]);

  useLayoutEffect(() => {
    const observers = dialogs.flatMap((dialog) => {
      const scale = scaleRefs.current.get(dialog.id);
      if (!scale) return [];
      const observer = new ResizeObserver(([entry]) => {
        const height = entry.contentRect.height;
        setScaleHeights((current) => current[dialog.id] === height ? current : { ...current, [dialog.id]: height });
      });
      observer.observe(scale);
      return [observer];
    });
    return () => observers.forEach((observer) => observer.disconnect());
  }, [dialogs, screen]);

  useEffect(() => {
    setAnimationEnabled(window.localStorage.getItem("animation-enabled") !== "false");
  }, []);

  useEffect(() => () => {
    if (sensorClickTimer.current !== null) window.clearTimeout(sensorClickTimer.current);
    if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("animation-enabled", String(animationEnabled));
  }, [animationEnabled]);

  useEffect(() => {
    let cancelled = false;
    const loadSettings = async () => {
      try {
        const response = await fetch("/api/display-settings", { cache: "no-store" });
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        const settings = await response.json() as { indices: number[]; positions: Position[]; gaugeIndices?: number[]; progressIndices?: number[] };
        if (!Array.isArray(settings.indices) || !Array.isArray(settings.positions) || settings.indices.length === 0 || settings.indices.length !== settings.positions.length) throw new Error("Invalid display settings");
        const serialized = JSON.stringify(settings);
        if (!cancelled && !localSettingsChanged.current && serialized !== serverSettings.current) {
          serverSettings.current = serialized;
          setIndices(settings.indices);
          setPositions(settings.positions);
          setGaugeIndices(settings.gaugeIndices ?? []);
          setProgressIndices(settings.progressIndices ?? []);
        }
        if (!cancelled) setSettingsLoaded(true);
      } catch (reason: unknown) {
        if (!cancelled) setError(String(reason));
      }
    };
    void loadSettings();
    const timer = window.setInterval(loadSettings, 10000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    const settings = { indices, positions, gaugeIndices, progressIndices };
    const serialized = JSON.stringify(settings);
    if (serialized === serverSettings.current) return;
    localSettingsChanged.current = true;
    const timer = window.setTimeout(() => {
      settingsSaveQueue.current = settingsSaveQueue.current.then(async () => {
        try {
          const response = await fetch("/api/display-settings", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: serialized,
          });
          if (!response.ok) throw new Error(`API returned ${response.status}`);
          serverSettings.current = serialized;
          if (JSON.stringify({ indices, positions, gaugeIndices, progressIndices }) === serialized) localSettingsChanged.current = false;
          setError("");
        } catch (reason: unknown) {
          setError(String(reason));
        }
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [indices, positions, gaugeIndices, progressIndices, settingsLoaded]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/tags").then(async (response) => {
      if (!response.ok) throw new Error(`API returned ${response.status}`);
      return response.json() as Promise<Tag[]>;
    }).then((items) => { if (!cancelled) setTags(items); })
      .catch((reason: unknown) => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([...new Set(indices)].map((index) =>
      fetch(`/api/tags/${index}/name`, { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        return response.json() as Promise<{ name: string }>;
      }).then((item) => [index, item.name] as const)
    )).then((entries) => {
      if (!cancelled) setTagNames((current) => ({ ...current, ...Object.fromEntries(entries) }));
    }).catch((reason: unknown) => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; };
  }, [indices]);

  useEffect(() => {
    let cancelled = false;
    const instrumentIndices = [...new Set([...gaugeIndices, ...progressIndices])];
    const update = () => Promise.all(instrumentIndices.map((index) =>
      fetch(`/api/tags/${index}`, { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        return response.json() as Promise<Reading>;
      })
    )).then((items) => {
      if (!cancelled) {
        const time = Date.now();
        setGaugeReadings(Object.fromEntries(items.map((item) => [item.index, item])));
        setTrendHistory((current) => {
          const next = { ...current };
          items.forEach((reading) => {
            if (reading.value === null || reading.value === undefined || !Number.isFinite(reading.value)) return;
            next[reading.index] = [...(next[reading.index] ?? []), { time, value: reading.value }].slice(-3600);
          });
          return next;
        });
      }
    }).catch((reason: unknown) => { if (!cancelled) setError(String(reason)); });
    if (instrumentIndices.length) void update();
    else setGaugeReadings({});
    const timer = window.setInterval(() => { if (instrumentIndices.length) void update(); }, 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [gaugeIndices, progressIndices]);

  useEffect(() => {
    let cancelled = false;
    const update = () => Promise.all(indices.map((index) =>
      fetch(`/api/tags/${index}`, { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        return response.json() as Promise<Reading>;
      })
    )).then((items) => {
      if (!cancelled) {
        const time = Date.now();
        setReadings(items);
        setTrendHistory((current) => {
          const next = { ...current };
          items.forEach((reading, field) => {
            if (reading.value === null || reading.value === undefined || !Number.isFinite(reading.value)) return;
            const index = indices[field];
            next[index] = [...(next[index] ?? []), { time, value: reading.value }].slice(-3600);
          });
          return next;
        });
        setError("");
      }
    }).catch((reason: unknown) => { if (!cancelled) setError(String(reason)); });
    void update();
    const timer = window.setInterval(update, 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [indices]);

  const beginDrag = useCallback((field: number, event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragged.current[field] = false;
    dragOffsets.current[field] = {
      x: event.clientX - bounds.left - positions[field].x * bounds.width,
      y: event.clientY - bounds.top - positions[field].y * bounds.height,
    };
  }, [positions]);

  const moveField = useCallback((field: number, event: React.PointerEvent<HTMLDivElement>) => {
    const offset = dragOffsets.current[field];
    if (!offset) return;
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 2) dragged.current[field] = true;
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const fieldWidth = event.currentTarget.offsetWidth;
    const fieldHeight = event.currentTarget.offsetHeight;
    const x = Math.min(1 - fieldWidth / bounds.width, Math.max(0, (event.clientX - bounds.left - offset.x) / bounds.width));
    const y = Math.min(1 - fieldHeight / bounds.height, Math.max(0, (event.clientY - bounds.top - offset.y) / bounds.height));
    setPositions((current) => current.map((position, i) => i !== field ? position : ({
      x,
      y,
    })));
  }, []);

  const changeTag = (dialog: TagDialog) => {
    const next = Number(dialog.choice);
    if (Number.isInteger(next) && tags.some((tag) => tag.index === next)) {
      if (dialog.kind === "gauge") setGaugeIndices((current) => current.map((value, i) => i === dialog.field ? next : value));
      else if (dialog.kind === "progress") setProgressIndices((current) => current.map((value, i) => i === dialog.field ? next : value));
      else setIndices((current) => current.map((value, i) => i === dialog.field ? next : value));
      closeDialog(dialog.id);
    }
  };

  const closeDialog = (id: number) => setDialogs((current) => current.filter((dialog) => dialog.id !== id));

  const removeField = (dialog: TagDialog) => {
    if (indices.length <= 1) return;
    setIndices((current) => current.filter((_, index) => index !== dialog.field));
    setPositions((current) => current.filter((_, index) => index !== dialog.field));
    setDialogs((current) => current
      .filter((item) => item.id !== dialog.id && item.field !== dialog.field)
      .map((item) => item.field > dialog.field ? { ...item, field: item.field - 1 } : item));
  };

  const openSensorDialog = (field: number, x: number, y: number) => {
    const trendIndex = indices[field];
    setTrendTagIndex(trendIndex);
    const id = nextDialogID.current++;
    setDialogs((current) => [...current, {
      id,
      field,
      kind: "sensor",
      description: tags.find((tag) => tag.index === trendIndex)?.description ?? "",
      position: { x: x + 12, y: y + 12 },
      choice: String(trendIndex),
    }]);
  };

  const openGaugeDialog = (field: number, x: number, y: number) => {
    const index = gaugeIndices[field];
    const tag = tags.find((item) => item.index === index);
    const id = nextDialogID.current++;
    setDialogs((current) => [...current, { id, field, kind: "gauge", description: tag?.description ?? "", position: { x: x + 12, y: y + 12 }, choice: String(index) }]);
  };

  const openProgressDialog = (field: number, x: number, y: number) => {
    const index = progressIndices[field];
    const tag = tags.find((item) => item.index === index);
    const id = nextDialogID.current++;
    setDialogs((current) => [...current, { id, field, kind: "progress", description: tag?.description ?? "", position: { x: x + 12, y: y + 12 }, choice: String(index) }]);
  };

  const removeGaugeField = (field: number) => {
    setGaugeIndices((current) => current.filter((_, index) => index !== field));
    setDialogs((current) => current
      .filter((dialog) => dialog.kind !== "gauge" || dialog.field !== field)
      .map((dialog) => dialog.kind === "gauge" && dialog.field > field ? { ...dialog, field: dialog.field - 1 } : dialog));
  };

  const removeProgressField = (field: number) => {
    setProgressIndices((current) => current.filter((_, index) => index !== field));
    setDialogs((current) => current
      .filter((dialog) => dialog.kind !== "progress" || dialog.field !== field)
      .map((dialog) => dialog.kind === "progress" && dialog.field > field ? { ...dialog, field: dialog.field - 1 } : dialog));
  };

  const addTrendTag = (trendIndex: number) => {
    const initialIndex = trendTagIndex !== null && indices.includes(trendTagIndex) ? trendTagIndex : indices[0];
    setTrendTagIndex(trendIndex);
    setTrendTagIndices((current) => [...new Set([...(current ?? [initialIndex]), trendIndex])]);
  };

  const toggleTrendTag = (tagIndex: number, enabled: boolean) => {
    setTrendTagIndices((current) => {
      const selected = current ?? [visibleTrendTagIndex];
      return enabled ? [...new Set([...selected, tagIndex])] : selected.filter((index) => index !== tagIndex);
    });
  };

  const addField = () => {
    setIndices((current) => [...current, 0]);
    setPositions((current) => [...current, { x: 0.025, y: 0.025 + (current.length % 10) * 0.09 }]);
    setMenuOpen(false);
  };

  const addGauge = () => {
    const initialIndex = tags[0]?.index ?? 0;
    setGaugeIndices((current) => [...current, initialIndex]);
    setMenuOpen(false);
  };

  const addProgress = () => {
    const initialIndex = tags[0]?.index ?? 0;
    setProgressIndices((current) => [...current, initialIndex]);
    setMenuOpen(false);
  };

  const enterFullscreen = () => {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
    setMenuOpen(false);
  };

  const beginDialogDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const id = Number(event.currentTarget.dataset.dialogId);
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dialogDragOffsets.current.set(id, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  };

  const moveDialog = (event: React.PointerEvent<HTMLDivElement>) => {
    const id = Number(event.currentTarget.dataset.dialogId);
    const offset = dialogDragOffsets.current.get(id);
    if (!offset) return;
    setDialogs((current) => current.map((dialog) => dialog.id === id ? { ...dialog, position: { x: event.clientX - offset.x, y: event.clientY - offset.y } } : dialog));
  };

  const beginDialogResize = (event: React.PointerEvent<HTMLSpanElement>) => {
    event.stopPropagation();
    const id = Number(event.currentTarget.dataset.dialogId);
    const handle = event.currentTarget.dataset.handle;
    const element = dialogRefs.current.get(id);
    if (!handle || !element) return;
    const bounds = element.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    dialogResizeStarts.current.set(id, { x: event.clientX, y: event.clientY, left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height, handle });
  };

  const resizeDialog = (event: React.PointerEvent<HTMLSpanElement>) => {
    const id = Number(event.currentTarget.dataset.dialogId);
    const start = dialogResizeStarts.current.get(id);
    if (!start) return;
    const west = start.handle.includes("w");
    const north = start.handle.includes("n");
    const resizeWidth = west || start.handle.includes("e");
    const resizeHeight = north || start.handle.includes("s");
    const maxWidth = west ? start.left + start.width : window.innerWidth - start.left;
    const maxHeight = north ? start.top + start.height : window.innerHeight - start.top;
    const minWidth = Math.min(280, maxWidth);
    const minHeight = Math.min(340, maxHeight);
    const width = resizeWidth ? Math.max(minWidth, Math.min(maxWidth, start.width + (west ? start.x - event.clientX : event.clientX - start.x))) : start.width;
    const height = resizeHeight ? Math.max(minHeight, Math.min(maxHeight, start.height + (north ? start.y - event.clientY : event.clientY - start.y))) : start.height;
    const left = west ? start.left + start.width - width : start.left;
    const top = north ? start.top + start.height - height : start.top;
    setDialogs((current) => current.map((dialog) => dialog.id === id ? { ...dialog, position: { x: left, y: top }, size: { width, height } } : dialog));
  };

  const visibleTrendTagIndex = trendTagIndex !== null && indices.includes(trendTagIndex) ? trendTagIndex : indices[0] ?? 0;
  const visibleTrendTagIndices = trendTagIndices ?? [visibleTrendTagIndex];
  const visibleTrendLines = visibleTrendTagIndices.map((tagIndex) => {
    const field = indices.indexOf(tagIndex);
    const reading = field >= 0 ? readings[field] : null;
    const tag = tags.find((item) => item.index === tagIndex);
    return {
      id: tagIndex,
      name: [tag?.name || tagNames[tagIndex] || `Датчик ${tagIndex}`, reading?.unit || tag?.unit].filter(Boolean).join(", "),
      unit: reading?.unit || tag?.unit || "",
      points: trendHistory[tagIndex] ?? [],
      thresholds: [],
    };
  });

  const beginScreenSwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch" || !(event.target instanceof Element) || event.target.closest(".canvas-menu, .value-field, .trend-time-axis, .trend-y-axis, .sensor-list-backdrop")) return;
    screenSwipeStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const finishScreenSwipe = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = screenSwipeStart.current;
    screenSwipeStart.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
    setScreen((current) => current === "main" ? "trend" : "main");
    setMenuOpen(false);
  };

  return <main className="viewport">
    <div className="canvas" onPointerDown={beginScreenSwipe} onPointerUp={finishScreenSwipe} onPointerCancel={() => { screenSwipeStart.current = null; }}>
      <div className="canvas-menu">
        <button className={`menu-trigger ${screen === "main" ? "menu-trigger-light" : "menu-trigger-dark"}`} type="button" aria-label="Открыть меню" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>☰</button>
        {menuOpen && <div className="menu-items" role="menu">
          {screen === "main" ? <>
            <button type="button" role="menuitem" onClick={addField}>Добавить датчик</button>
            <button type="button" role="menuitem" onClick={addGauge}>Добавить прибор</button>
            <button type="button" role="menuitem" onClick={addProgress}>Добавить бар</button>
            <button type="button" role="switch" aria-checked={animationEnabled} onClick={() => setAnimationEnabled((enabled) => !enabled)}>Анимация: {animationEnabled ? "вкл" : "выкл"}</button>
            <button type="button" role="menuitem" onClick={() => { setScreen("trend"); setMenuOpen(false); }}>Тренд</button>
          </> : <button type="button" role="menuitem" onClick={() => { setScreen("main"); setMenuOpen(false); }}>Основная форма</button>}
          <a href="https://ingcgt.ru/trends" role="menuitem" target="_blank" rel="noopener noreferrer">Тренды</a>
          <a href="https://ingc.ru" role="menuitem" target="_blank" rel="noopener noreferrer">О нас</a>
          <button type="button" role="menuitem" onClick={() => { setListOpen(true); setMenuOpen(false); }}>Список</button>
          <button type="button" role="menuitem" onClick={enterFullscreen}>Фуллскрин</button>
        </div>}
      </div>
      {screen === "main" ? <div className="main-layout">
      <div className={`base-area${animationEnabled ? "" : " animation-disabled"}`} ref={canvasRef}>
      <div className="flame-layer" aria-hidden="true">
        {flamePositions.map((y) => <div key={y} className="flame" style={{ top: `${y / 1040 * 100}%` }} />)}
      </div>
      {indices.map((_, field) => <div key={field} className="value-field" style={{ left: `${positions[field].x * 100}%`, top: `${positions[field].y * 100}%` }}
        onPointerDown={(event) => beginDrag(field, event)} onPointerMove={(event) => moveField(field, event)}
        onPointerUp={() => { dragOffsets.current[field] = null; }}
        onPointerCancel={() => { dragOffsets.current[field] = null; }}
        onClick={(event) => {
          if (dragged.current[field]) {
            dragged.current[field] = false;
            return;
          }
          if (event.detail > 1) {
            if (sensorClickTimer.current !== null) window.clearTimeout(sensorClickTimer.current);
            sensorClickTimer.current = null;
            return;
          }
          if (sensorClickTimer.current !== null) window.clearTimeout(sensorClickTimer.current);
          const x = event.clientX;
          const y = event.clientY;
          sensorClickTimer.current = window.setTimeout(() => {
            openSensorDialog(field, x, y);
            sensorClickTimer.current = null;
          }, 350);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          if (sensorClickTimer.current !== null) window.clearTimeout(sensorClickTimer.current);
          sensorClickTimer.current = null;
          addTrendTag(indices[field]);
        }}>
        <span className="value-field-name">{tagNames[indices[field]] ?? ""}</span>
        {(trendTagIndices ?? [visibleTrendTagIndex]).includes(indices[field]) && <span className="value-field-trend-indicator" aria-label="Отображается на общем тренде">+</span>}
        <span>{readings[field]?.value === null || readings[field]?.value === undefined ? "—" : formatFloat(readings[field].value, readings[field].unit)}</span>
        {readings[field]?.unit && <small>{readings[field]?.unit}</small>}
      </div>)}
      </div>
      {progressIndices.length > 0 && <section className="progress-panel" aria-label="Панель прогресс-баров">
        {progressIndices.map((index, field) => {
          const reading = gaugeReadings[index];
          const tag = tags.find((item) => item.index === index);
          const progressName = tag?.name || tag?.description || `Датчик ${index}`;
          const minimum = Number.isFinite(reading?.min) ? reading.min as number : 0;
          const upperLimit = reading?.hh && Number.isFinite(reading.hh)
            ? reading.hh
            : reading?.h && Number.isFinite(reading.h)
              ? reading.h
              : reading?.max;
          const calculatedMaximum = upperLimit !== null && upperLimit !== undefined && Number.isFinite(upperLimit)
            ? upperLimit + upperLimit / 5
            : reading?.max;
          const maximum = Number.isFinite(calculatedMaximum) && (calculatedMaximum as number) > minimum ? calculatedMaximum as number : minimum + 100;
          const value = reading?.value;
          const ratio = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)));
          const hasHH = reading?.hh !== null && reading?.hh !== undefined && reading.hh !== 0 && Number.isFinite(reading.hh);
          const hasH = reading?.h !== null && reading?.h !== undefined && reading.h !== 0 && Number.isFinite(reading.h);
          const hasLL = reading?.ll !== null && reading?.ll !== undefined && reading.ll !== 0 && Number.isFinite(reading.ll);
          const hasL = reading?.l !== null && reading?.l !== undefined && reading.l !== 0 && Number.isFinite(reading.l);
          const fillColor = value !== null && value !== undefined && hasHH && value > reading.hh!
            ? "#c62828"
            : value !== null && value !== undefined && hasLL && value < reading.ll!
              ? "#c62828"
              : value !== null && value !== undefined && ((hasH && value > reading.h!) || (hasL && value < reading.l!))
                ? "#fbc02d"
                : "#43a047";
          const limitPosition = (limit: number) => `${Math.max(1, Math.min(99, 100 - (limit - minimum) / (maximum - minimum) * 100))}%`;
          return <button className="progress-card" type="button" key={`${field}-${index}`} aria-label={`${progressName}: ${value ?? "нет данных"} ${reading?.unit ?? ""}`}
            onClick={(event) => {
              if (event.detail > 1) {
                if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
                gaugeClickTimer.current = null;
                return;
              }
              if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
              const x = event.clientX; const y = event.clientY;
              gaugeClickTimer.current = window.setTimeout(() => {
                openProgressDialog(field, x, y);
                gaugeClickTimer.current = null;
              }, 350);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
              gaugeClickTimer.current = null;
              addTrendTag(index);
            }}>
            {(trendTagIndices ?? [visibleTrendTagIndex]).includes(index) && <span className="value-field-trend-indicator" aria-label="Отображается на общем тренде">+</span>}
            <span className="progress-track" aria-hidden="true">
              <span className="progress-fill" style={{ height: `${ratio * 100}%`, background: fillColor }} />
              {reading && reading.hh !== null && reading.hh !== undefined && reading.hh !== 0 && Number.isFinite(reading.hh) && <span className="progress-limit" style={{ top: limitPosition(reading.hh) }}><span className="progress-limit-label">{formatFloat(reading.hh, reading.unit)}</span></span>}
              {reading && reading.ll !== null && reading.ll !== undefined && reading.ll !== 0 && Number.isFinite(reading.ll) && <span className="progress-limit" style={{ top: limitPosition(reading.ll) }}><span className="progress-limit-label">{formatFloat(reading.ll, reading.unit)}</span></span>}
              {reading && reading.h !== null && reading.h !== undefined && reading.h !== 0 && Number.isFinite(reading.h) && <span className="progress-limit progress-limit-warning" style={{ top: limitPosition(reading.h) }}><span className="progress-limit-label">{formatFloat(reading.h, reading.unit)}</span></span>}
              {reading && reading.l !== null && reading.l !== undefined && reading.l !== 0 && Number.isFinite(reading.l) && <span className="progress-limit progress-limit-warning" style={{ top: limitPosition(reading.l) }}><span className="progress-limit-label">{formatFloat(reading.l, reading.unit)}</span></span>}
              <span className="progress-reading">
                <span className="progress-value">{value === null || value === undefined ? "—" : formatFloat(value, reading?.unit ?? "")}</span>
                {reading?.unit && <span className="progress-unit">{reading.unit}</span>}
              </span>
              <span className="progress-name" title={progressName}>{progressName}</span>
            </span>
          </button>;
        })}
      </section>}
      {gaugeIndices.length > 0 && <section className="gauge-panel" aria-label="Панель приборов">
        {gaugeIndices.map((index, field) => {
          const reading = gaugeReadings[index];
          const tag = tags.find((item) => item.index === index);
          const gaugeName = tag?.name || tag?.description || `Датчик ${index}`;
          const shortGaugeName = gaugeName.length > 24 ? `${gaugeName.slice(0, 23)}…` : gaugeName;
          const minimum = Number.isFinite(reading?.min) ? reading.min as number : 0;
          const maximum = Number.isFinite(reading?.max) && (reading?.max as number) > minimum ? reading?.max as number : minimum + 100;
          const current = reading?.value ?? minimum;
          const ratio = Math.max(0, Math.min(1, (current - minimum) / (maximum - minimum)));
          const angle = 135 + ratio * 270;
          const point = (radius: number, degrees: number) => ({ x: 80 + radius * Math.cos(degrees * Math.PI / 180), y: 55 + radius * Math.sin(degrees * Math.PI / 180) });
          const minLabel = point(53, 135);
          const maxLabel = point(53, 405);
          return <button className="gauge" type="button" key={`${field}-${index}`} aria-label={`${gaugeName}: ${reading?.value ?? "нет данных"} ${reading?.unit ?? ""}`}
            onClick={(event) => {
              if (event.detail > 1) {
                if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
                gaugeClickTimer.current = null;
                return;
              }
              if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
              const x = event.clientX; const y = event.clientY;
              gaugeClickTimer.current = window.setTimeout(() => {
                openGaugeDialog(field, x, y);
                gaugeClickTimer.current = null;
              }, 350);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              if (gaugeClickTimer.current !== null) window.clearTimeout(gaugeClickTimer.current);
              gaugeClickTimer.current = null;
              addTrendTag(index);
            }}>
            {(trendTagIndices ?? [visibleTrendTagIndex]).includes(index) && <span className="value-field-trend-indicator" aria-label="Отображается на общем тренде">+</span>}
            <svg viewBox="0 0 160 100" role="img" aria-hidden="true">
              <path className="gauge-arc" d="M 50.3 84.7 A 42 42 0 1 1 109.7 84.7" />
              {Array.from({ length: 11 }, (_, tick) => {
                const degrees = 135 + tick * 27;
                const start = point(34, degrees); const end = point(42, degrees);
                return <line key={tick} className="gauge-tick" x1={start.x} y1={start.y} x2={end.x} y2={end.y} />;
              })}
              {Array.from({ length: 4 }, (_, index) => (index + 1) / 5).map((step) => {
                const position = point(53, 135 + step * 270);
                return <text key={step} className="gauge-intermediate" x={position.x} y={position.y + 3}>
                  {formatGaugeValue(minimum + (maximum - minimum) * step, reading?.unit ?? "")}
                </text>;
              })}
              <line className="gauge-needle" x1="80" y1="55" x2={point(30, angle).x} y2={point(30, angle).y} />
              <circle className="gauge-hub" cx="80" cy="55" r="4" />
              <text className="gauge-current" x="80" y="43">{reading?.value === null || reading?.value === undefined ? "—" : formatGaugeValue(reading.value, reading.unit)}</text>
              <text className="gauge-dial-name" x="80" y="75"><title>{gaugeName}</title>{shortGaugeName}</text>
              {reading?.unit && <text className="gauge-dial-unit" x="80" y="87">{reading.unit}{reading.unit.trim() === "об/мин" ? " x1000" : ""}</text>}
              <text className="gauge-min" x={minLabel.x} y={minLabel.y + 3}>{formatGaugeValue(minimum, reading?.unit ?? "")}</text>
              <text className="gauge-max" x={maxLabel.x} y={maxLabel.y + 3}>{formatGaugeValue(maximum, reading?.unit ?? "")}</text>
            </svg>
          </button>;
        })}
      </section>}
      </div> : <div className="trend-screen">
        <TrendChart lines={visibleTrendLines} interactiveTimeline timelineState={trendTimelineState} onTimelineStateChange={setTrendTimelineState} />
      </div>}
    </div>
    {error && <div className="status" role="status">Нет связи с API: {error}</div>}
    {listOpen && <div className="sensor-list-backdrop" onClick={() => setListOpen(false)}>
      <section className="sensor-list-dialog" role="dialog" aria-modal="true" aria-labelledby="sensor-list-title" onClick={(event) => event.stopPropagation()}>
        <header className="sensor-list-header">
          <h2 id="sensor-list-title">Список датчиков</h2>
          <button className="dialog-close" type="button" aria-label="Закрыть список" onClick={() => setListOpen(false)}>×</button>
        </header>
        <div className="sensor-list-items">
          {tags.map((tag) => {
            const selected = trendTagIndices ?? [visibleTrendTagIndex];
            return <label className="sensor-list-item" key={tag.index}>
              <input type="checkbox" checked={selected.includes(tag.index)} onChange={(event) => toggleTrendTag(tag.index, event.target.checked)} />
              <span>{[tag.name || tagNames[tag.index] || `Датчик ${tag.index}`, tag.description, tag.unit].filter(Boolean).join(", ")}</span>
            </label>;
          })}
          {tags.length === 0 && <p className="sensor-list-empty">Датчики не найдены</p>}
        </div>
      </section>
    </div>}
    {screen === "main" && dialogs.map((dialog) => <section key={dialog.id}
      ref={(element) => { if (element) dialogRefs.current.set(dialog.id, element); else dialogRefs.current.delete(dialog.id); }}
      className={`dialog${dialog.size ? " dialog-resized" : ""}`} role="dialog" aria-modal="false" aria-labelledby={`dialog-title-${dialog.id}`}
      style={{ left: dialog.position.x, top: dialog.position.y, width: dialog.size?.width, height: dialog.size?.height }}>
      {(["n", "e", "s", "w", "ne", "se", "sw", "nw"] as const).map((handle) => <span key={handle} className={`dialog-resize dialog-resize-${handle}`} data-dialog-id={dialog.id} data-handle={handle}
        aria-hidden="true" onPointerDown={beginDialogResize} onPointerMove={resizeDialog}
        onPointerUp={() => dialogResizeStarts.current.delete(dialog.id)} onPointerCancel={() => dialogResizeStarts.current.delete(dialog.id)} />)}
      <div className="dialog-header" data-dialog-id={dialog.id} onPointerDown={beginDialogDrag} onPointerMove={moveDialog}
        onPointerUp={() => dialogDragOffsets.current.delete(dialog.id)} onPointerCancel={() => dialogDragOffsets.current.delete(dialog.id)}>
        <h1 id={`dialog-title-${dialog.id}`}>{dialog.description || `Выбор тега для поля ${dialog.field + 1}`}</h1>
        <button className="dialog-close" type="button" aria-label="Закрыть" onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => { event.stopPropagation(); closeDialog(dialog.id); }}>×</button>
      </div>
      {(() => {
        const reading = dialog.kind === "gauge" ? gaugeReadings[gaugeIndices[dialog.field]] : dialog.kind === "progress" ? gaugeReadings[progressIndices[dialog.field]] : readings[dialog.field];
        const unit = reading?.unit ?? "";
        const min = reading?.min;
        const max = reading?.max;
        const value = reading?.value;
        const hh = reading?.hh;
        const ll = reading?.ll;
        const h = reading?.h;
        const l = reading?.l;
        const hasScale = min !== null && min !== undefined && max !== null && max !== undefined && Number.isFinite(min) && Number.isFinite(max) && max > min;
        const scaleMin = hasScale ? Math.min(min, 0) : 0;
        const scaleMax = hasScale ? Math.max(max, 0) : 0;
        const scaleRange = scaleMax - scaleMin;
        const scalePosition = (number: number) => (scaleMax - number) / scaleRange * 100;
        const showZero = min !== 0;
        const valuePosition = hasScale && value !== null && value !== undefined && Number.isFinite(value)
          ? Math.max(0, Math.min(100, scalePosition(value)))
          : null;
        const markerLabels = ([
          { key: "hh", label: "HH", value: hh, className: "tag-scale-hh-label" },
          { key: "ll", label: "LL", value: ll, className: "tag-scale-ll-label" },
          { key: "h", label: "H", value: h, className: "tag-scale-h-label" },
          { key: "l", label: "L", value: l, className: "tag-scale-l-label" },
        ] as Array<{ key: string; label: string; value: number | null | undefined; className: string }>).filter((marker): marker is { key: string; label: string; value: number; className: string } => marker.value !== null && marker.value !== undefined && marker.value !== 0 && Number.isFinite(marker.value))
          .map((marker) => ({ ...marker, label: `${marker.label} ${formatFloat(marker.value, unit)}`, position: Math.max(0, Math.min(100, scalePosition(marker.value))) }))
          .sort((a, b) => a.position - b.position);
        const scaleHeight = scaleHeights[dialog.id] ?? 180;
        const markerLabelGap = Math.min(18, scaleHeight / Math.max(markerLabels.length, 1));
        const markerLabelPositions = markerLabels.map((marker) => Math.max(9, Math.min(scaleHeight - 9, 4 + marker.position * (scaleHeight - 8) / 100)));
        for (let i = 1; i < markerLabelPositions.length; i++) {
          markerLabelPositions[i] = Math.max(markerLabelPositions[i], markerLabelPositions[i - 1] + markerLabelGap);
        }
        if (markerLabelPositions.length > 0 && markerLabelPositions[markerLabelPositions.length - 1] > scaleHeight - 9) {
          const shift = markerLabelPositions[markerLabelPositions.length - 1] - (scaleHeight - 9);
          for (let i = 0; i < markerLabelPositions.length; i++) markerLabelPositions[i] -= shift;
        }
        return <div className="dialog-visuals">
        {hasScale ? <div className="tag-scale" ref={(element) => { if (element) scaleRefs.current.set(dialog.id, element); else scaleRefs.current.delete(dialog.id); }} aria-label={`Шкала от ${formatFloat(min as number, unit)} до ${formatFloat(max as number, unit)}, ноль отмечен`}>
          <svg className="tag-scale-connectors" aria-hidden="true">
            {markerLabels.map((marker, i) => <line key={marker.key} x1="10" y1={4 + marker.position * (scaleHeight - 8) / 100} x2="22" y2={markerLabelPositions[i]} className={marker.className} />)}
          </svg>
          <div className="tag-scale-track">
            {showZero && <span className="tag-scale-zero" style={{ top: `${scalePosition(0)}%` }} />}
            {hh !== null && hh !== undefined && hh !== 0 && Number.isFinite(hh) && <span className="tag-scale-limit tag-scale-hh" style={{ top: `${Math.max(0, Math.min(100, scalePosition(hh)))}%` }} />}
            {ll !== null && ll !== undefined && ll !== 0 && Number.isFinite(ll) && <span className="tag-scale-limit tag-scale-ll" style={{ top: `${Math.max(0, Math.min(100, scalePosition(ll)))}%` }} />}
            {h !== null && h !== undefined && h !== 0 && Number.isFinite(h) && <span className="tag-scale-limit tag-scale-h" style={{ top: `${Math.max(0, Math.min(100, scalePosition(h)))}%` }} />}
            {l !== null && l !== undefined && l !== 0 && Number.isFinite(l) && <span className="tag-scale-limit tag-scale-l" style={{ top: `${Math.max(0, Math.min(100, scalePosition(l)))}%` }} />}
            {valuePosition !== null && <span className="tag-scale-marker" style={{ top: `${valuePosition}%` }} />}
          </div>
          <div className="tag-scale-labels">
            <span className="tag-scale-max">{formatFloat(max as number, unit)}</span>
            {showZero && <span className="tag-scale-zero-label" style={{ top: `${scalePosition(0)}%` }}>{formatFloat(0, unit)}</span>}
            <span className="tag-scale-min">{formatFloat(min as number, unit)}</span>
            {markerLabels.map((marker, i) => <span key={marker.key} className={`tag-scale-limit-label ${marker.className}`} style={{ top: `${markerLabelPositions[i]}px` }}>{marker.label}</span>)}
            {valuePosition !== null && value !== null && value !== undefined && Number.isFinite(value) && <span className="tag-scale-value" style={{ top: `${valuePosition}%` }}>{formatFloat(value, unit)}</span>}
          </div>
        </div> : null}
        <TrendChart points={dialog.kind === "gauge" ? trendHistory[gaugeIndices[dialog.field]] ?? [] : dialog.kind === "progress" ? trendHistory[progressIndices[dialog.field]] ?? [] : trendHistory[indices[dialog.field]] ?? []} unit={reading?.unit ?? ""}
          thresholds={[{ label: "HH", value: hh }, { label: "H", value: h }, { label: "L", value: l }, { label: "LL", value: ll }]} />
        </div>;
      })()}
      <div className="actions">
        <input aria-label="Индекс тега" id={`tag-index-${dialog.id}`} type="number" min="0" step="1" value={dialog.choice}
          onChange={(event) => setDialogs((current) => current.map((item) => item.id === dialog.id ? { ...item, choice: event.target.value } : item))}
          onKeyDown={(event) => { if (event.key === "Enter") changeTag(dialog); }} />
        <button className="primary" onClick={() => changeTag(dialog)}>Выбрать</button>
        {dialog.kind !== "gauge" && dialog.kind !== "progress" && <button className="delete-sensor" onClick={() => setConfirmDeleteDialog(dialog.id)}>Удалить датчик</button>}
        {dialog.kind === "gauge" && <button className="delete-sensor" onClick={() => setConfirmDeleteGaugeField(dialog.field)}>Удалить прибор</button>}
        {dialog.kind === "progress" && <button className="delete-sensor" onClick={() => setConfirmDeleteProgressField(dialog.field)}>Удалить бар</button>}
      </div>
    </section>)}
    {screen === "main" && (confirmDeleteDialog !== null || confirmDeleteGaugeField !== null || confirmDeleteProgressField !== null) && <div className="confirm-backdrop">
      <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-title">
        <h2 id="confirm-delete-title">{confirmDeleteGaugeField !== null ? "Удалить прибор?" : confirmDeleteProgressField !== null ? "Удалить бар?" : "А ты подумал?"}</h2>
        <div className="actions">
          <button onClick={() => { setConfirmDeleteDialog(null); setConfirmDeleteGaugeField(null); setConfirmDeleteProgressField(null); }}>Отмена</button>
          <button className="delete-sensor" onClick={() => {
            if (confirmDeleteGaugeField !== null) removeGaugeField(confirmDeleteGaugeField);
            else if (confirmDeleteProgressField !== null) removeProgressField(confirmDeleteProgressField);
            else {
              const dialog = dialogs.find((item) => item.id === confirmDeleteDialog);
              if (dialog) removeField(dialog);
            }
            setConfirmDeleteDialog(null);
            setConfirmDeleteGaugeField(null);
            setConfirmDeleteProgressField(null);
          }}>Удалить</button>
        </div>
      </section>
    </div>}
  </main>;
}
