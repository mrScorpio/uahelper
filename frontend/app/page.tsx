"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Tag = { index: number; name: string; description: string; unit: string };
type Reading = { index: number; name: string; value: number | null; unit: string };
type Position = { x: number; y: number };

const fieldCount = 10;
const defaultPositions = Array.from({ length: fieldCount }, (_, i) => ({ x: 0.025, y: 0.025 + i * 0.09 }));

export default function Home() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragOffsets = useRef<Array<Position | null>>(Array(fieldCount).fill(null));
  const dragged = useRef(Array(fieldCount).fill(false));
  const [tags, setTags] = useState<Tag[]>([]);
  const [indices, setIndices] = useState(Array.from({ length: fieldCount }, (_, i) => i));
  const [positions, setPositions] = useState(defaultPositions);
  const [readings, setReadings] = useState<Array<Reading | null>>(Array(fieldCount).fill(null));
  const [tagNames, setTagNames] = useState<Record<number, string>>({});
  const [dialogField, setDialogField] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [choice, setChoice] = useState("0");
  const [error, setError] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const serverSettings = useRef("");
  const localSettingsChanged = useRef(false);
  const settingsSaveQueue = useRef(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    const loadSettings = async () => {
      try {
        const response = await fetch("/api/display-settings", { cache: "no-store" });
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        const settings = await response.json() as { indices: number[]; positions: Position[] };
        if (!Array.isArray(settings.indices) || !Array.isArray(settings.positions) || settings.indices.length === 0 || settings.indices.length !== settings.positions.length) throw new Error("Invalid display settings");
        const serialized = JSON.stringify(settings);
        if (!cancelled && !localSettingsChanged.current && serialized !== serverSettings.current) {
          serverSettings.current = serialized;
          setIndices(settings.indices);
          setPositions(settings.positions);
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
    const settings = { indices, positions };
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
          if (JSON.stringify({ indices, positions }) === serialized) localSettingsChanged.current = false;
          setError("");
        } catch (reason: unknown) {
          setError(String(reason));
        }
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [indices, positions, settingsLoaded]);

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
    const update = () => Promise.all(indices.map((index) =>
      fetch(`/api/tags/${index}`, { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error(`API returned ${response.status}`);
        return response.json() as Promise<Reading>;
      })
    )).then((items) => {
      if (!cancelled) { setReadings(items); setError(""); }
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

  const changeTag = () => {
    const next = Number(choice);
    if (dialogField !== null && Number.isInteger(next) && tags.some((tag) => tag.index === next)) {
      setIndices((current) => current.map((value, i) => i === dialogField ? next : value));
      setDialogField(null);
    }
  };

  const addField = () => {
    setIndices((current) => [...current, 0]);
    setPositions((current) => [...current, { x: 0.025, y: 0.025 + (current.length % 10) * 0.09 }]);
    setMenuOpen(false);
  };

  const enterFullscreen = () => {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
    setMenuOpen(false);
  };

  return <main className="viewport">
    <div className="canvas" ref={canvasRef}>
      <div className="canvas-menu">
        <button className="menu-trigger" type="button" aria-label="Открыть меню" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>☰</button>
        {menuOpen && <div className="menu-items" role="menu">
          <button type="button" role="menuitem" onClick={addField}>Добавить датчик</button>
          <button type="button" role="menuitem" onClick={enterFullscreen}>Фуллскрин</button>
        </div>}
      </div>
      {indices.map((_, field) => <div key={field} className="value-field" style={{ left: `${positions[field].x * 100}%`, top: `${positions[field].y * 100}%` }}
        onPointerDown={(event) => beginDrag(field, event)} onPointerMove={(event) => moveField(field, event)}
        onPointerUp={() => { dragOffsets.current[field] = null; }}
        onPointerCancel={() => { dragOffsets.current[field] = null; }}
        onClick={() => {
          if (!dragged.current[field]) {
            setChoice(String(indices[field]));
            setDialogField(field);
          }
          dragged.current[field] = false;
        }}>
        <span className="value-field-name">{tagNames[indices[field]] ?? ""}</span>
        <span>{readings[field]?.value === null || readings[field]?.value === undefined ? "—" : readings[field].value}</span>
        {readings[field]?.unit && <small>{readings[field]?.unit}</small>}
      </div>)}
    </div>
    {error && <div className="status" role="status">Нет связи с API: {error}</div>}
    {dialogField !== null && <div className="backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialogField(null); }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <h1 id="dialog-title">Выбор тега для поля {dialogField + 1}</h1>
        <label htmlFor="tag-index">Индекс тега</label>
        <input id="tag-index" type="number" min="0" step="1" value={choice}
          onChange={(event) => setChoice(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") changeTag(); }} />
        <div className="actions">
          <button onClick={() => setDialogField(null)}>Отмена</button>
          <button className="primary" onClick={changeTag}>Выбрать</button>
        </div>
      </section>
    </div>}
  </main>;
}
