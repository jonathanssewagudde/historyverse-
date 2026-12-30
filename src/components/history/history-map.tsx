"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { GeoJSONSource, Map as MapLibreMap, Marker, StyleSpecification } from "maplibre-gl";
import { MapPin, Swords, Crown } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { CertaintyNote, EvidenceList } from "@/components/history/evidence-list";
import { formatHistoricalDate, fromAstronomicalYear, yearSpan } from "@/lib/history/dates";
import { worldEras } from "@/lib/history/eras";
import { cn } from "@/lib/utils";
import type { MapBorder, MapPlace } from "@/server/history/evidence";

const icons = { place: MapPin, state: Crown, event: Swords } as const;
const kindLabel = { place: "Place", state: "State", event: "Event" } as const;

const yearLabel = (astronomical: number) =>
  formatHistoricalDate(
    { year: fromAstronomicalYear(astronomical), precision: "year" },
    { showCommonEra: "auto" },
  );

/** Shown for a year when nothing dated rules it out. */
const inYear = (item: { from: number | null; to: number | null }, year: number | null) =>
  year === null || ((item.from ?? -Infinity) <= year && year <= (item.to ?? Infinity));

const palette = (dark: boolean) =>
  dark
    ? { water: "#0d0d1a", land: "#1d1b2e", line: "#4a4668", river: "#16213a", border: "#c6f24e" }
    : { water: "#dfeaf5", land: "#fbf8f2", line: "#b9b2a4", river: "#c3d8ea", border: "#6d28d9" };

function baseStyle(dark: boolean): StyleSpecification {
  const c = palette(dark);
  const file = (name: string) =>
    ({ type: "geojson", data: `${window.location.origin}/map/${name}.json` }) as const;
  return {
    version: 8,
    sources: {
      countries: { ...file("countries"), attribution: "Outlines: Natural Earth (public domain)" },
      lakes: file("lakes"),
      rivers: file("rivers"),
    },
    layers: [
      { id: "water", type: "background", paint: { "background-color": c.water } },
      { id: "land", type: "fill", source: "countries", paint: { "fill-color": c.land } },
      { id: "rivers", type: "line", source: "rivers", paint: { "line-color": c.river } },
      { id: "lakes", type: "fill", source: "lakes", paint: { "fill-color": c.water } },
      {
        id: "present-borders",
        type: "line",
        source: "countries",
        paint: { "line-color": c.line, "line-width": 0.8 },
      },
    ],
  };
}

const bordersData = (borders: MapBorder[]) => ({
  type: "FeatureCollection" as const,
  features: borders.map((b) => ({
    type: "Feature" as const,
    id: b.id,
    properties: { id: b.id, approximate: b.approximate },
    geometry: b.geometry,
  })),
});

export function HistoryMap({
  places,
  borders,
  focus,
  styleUrl,
}: {
  places: MapPlace[];
  borders: MapBorder[];
  focus: string | null;
  /** Optional richer base map (MAP_STYLE_URL). The bundled outlines are used otherwise. */
  styleUrl: string | null;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef<Map<string, Marker>>(new Map());
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(focus);
  const [allTime, setAllTime] = useState(true);

  const years = useMemo(() => {
    const known = [...places, ...borders].flatMap((i) =>
      [i.from, i.to].filter((y): y is number => y !== null),
    );
    const now = new Date().getUTCFullYear();
    return { min: known.length > 0 ? Math.min(...known) - 20 : 1000, max: now };
  }, [places, borders]);
  const [year, setYear] = useState(() => Math.round((years.min + years.max) / 2));
  const at = allTime ? null : year;
  const visiblePlaces = useMemo(() => places.filter((p) => inYear(p, at)), [places, at]);
  const visibleBorders = useMemo(() => borders.filter((b) => inYear(b, at)), [borders, at]);

  const show = useCallback(
    (item: string) => {
      setSelected(item);
      const place = places.find((p) => p.id === item);
      const border = borders.find((b) => b.id === item);
      if (place) map.current?.flyTo({ center: [place.lon, place.lat], zoom: 6 });
      else if (border) {
        const points = border.geometry.coordinates.flat(2);
        const [lons, lats] = [points.map((p) => p[0]), points.map((p) => p[1])];
        map.current?.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: 50 },
        );
      }
    },
    [places, borders],
  );
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  }, [show]);

  // One map for the life of the page.
  useEffect(() => {
    let gone = false;
    const markerStore = markers.current;
    let themes: MutationObserver | null = null;
    void (async () => {
      try {
        if (!document.createElement("canvas").getContext("webgl2")) throw new Error("no WebGL");
        const gl = await import("maplibre-gl");
        if (gone || !box.current) return;
        gl.setWorkerUrl(`${window.location.origin}/map/vendor/maplibre-gl-worker.mjs`);
        const isDark = () => document.documentElement.classList.contains("dark");
        const start = places.find((p) => p.id === focus) ?? places[0];
        const m = new gl.Map({
          container: box.current,
          style: styleUrl ?? baseStyle(isDark()),
          center: start ? [start.lon, start.lat] : [20, 5],
          zoom: start ? 5 : 1.5,
          minZoom: 1,
          maxZoom: styleUrl ? 14 : 8,
          attributionControl: { compact: false },
          cooperativeGestures: true,
        });
        map.current = m;
        m.addControl(new gl.NavigationControl({ showCompass: false }), "top-right");
        const addBorders = () => {
          if (m.getSource("borders")) return;
          const c = palette(isDark());
          m.addSource("borders", { type: "geojson", data: bordersData([]) });
          m.addLayer({
            id: "borders-fill",
            type: "fill",
            source: "borders",
            paint: { "fill-color": c.border, "fill-opacity": 0.18 },
          });
          for (const approximate of [true, false]) {
            m.addLayer({
              id: approximate ? "borders-approximate" : "borders-exact",
              type: "line",
              source: "borders",
              filter: ["==", ["get", "approximate"], approximate],
              paint: {
                "line-color": c.border,
                "line-width": 2,
                ...(approximate ? { "line-dasharray": [3, 2] } : {}),
              },
            });
          }
        };
        m.on("load", () => {
          addBorders();
          if (!gone) setReady(true);
        });
        m.on("click", "borders-fill", (e) => {
          const clicked = e.features?.[0]?.properties?.id as string | undefined;
          if (clicked) setSelected(clicked);
        });
        if (!styleUrl) {
          themes = new MutationObserver(() => {
            setReady(false);
            m.setStyle(baseStyle(isDark()));
            m.once("style.load", () => {
              addBorders();
              if (!gone) setReady(true);
            });
          });
          themes.observe(document.documentElement, { attributeFilter: ["class"] });
        }
        for (const p of places) {
          const el = document.createElement("button");
          el.type = "button";
          // The list beside the map offers the same choices to keyboards and screen readers.
          el.tabIndex = -1;
          el.setAttribute("aria-hidden", "true");
          el.title = p.name;
          el.className = "history-marker";
          el.dataset.kind = p.kind;
          el.textContent = p.name;
          el.addEventListener("click", () => showRef.current(p.id));
          const marker = new gl.Marker({
            element: el,
            // States below their point and places above it, so a capital does not hide its state.
            anchor: p.kind === "state" ? "top" : "bottom",
          })
            .setLngLat([p.lon, p.lat])
            .addTo(m);
          markerStore.set(p.id, marker);
        }
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      themes?.disconnect();
      markerStore.clear();
      map.current?.remove();
      map.current = null;
    };
    // The page passes a fixed set of places; a new set comes with a new page.
  }, [places, focus, styleUrl]);

  useEffect(() => {
    if (!ready) return;
    const visible = new Set(visiblePlaces.map((p) => p.id));
    for (const [key, marker] of markers.current) {
      const el = marker.getElement();
      el.toggleAttribute("hidden", !visible.has(key));
      el.setAttribute("data-selected", String(key === selected));
    }
    (map.current?.getSource("borders") as GeoJSONSource | undefined)?.setData(
      bordersData(visibleBorders),
    );
  }, [ready, visiblePlaces, visibleBorders, selected]);

  const detail =
    visiblePlaces.find((p) => p.id === selected) ?? visibleBorders.find((b) => b.id === selected);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-4">
        <div className="relative h-[60vh] min-h-96 overflow-hidden rounded-3xl border bg-muted">
          {failed ? (
            <p role="note" className="flex h-full items-center justify-center p-8 text-center">
              This browser cannot draw the map. Everything on it is in the list.
            </p>
          ) : (
            <div
              ref={box}
              className="size-full"
              data-testid="map"
              data-ready={ready}
              role="application"
              aria-label="Map. The same places are in the list."
            />
          )}
        </div>
        <fieldset className="space-y-3 rounded-3xl border bg-card p-5">
          <legend className="sr-only">Period</legend>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={allTime}
              onClick={() => setAllTime(true)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
                allTime ? "border-lime bg-lime text-lime-foreground" : "hover:border-primary",
              )}
            >
              All periods
            </button>
            {worldEras
              .filter(
                (e) =>
                  (!e.end || yearSpan(e.end).to >= years.min) &&
                  (!e.start || yearSpan(e.start).from <= years.max),
              )
              .map((e) => {
                const from = Math.max(years.min, e.start ? yearSpan(e.start).from : years.min);
                const to = Math.min(years.max, e.end ? yearSpan(e.end).to : years.max);
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => {
                      setAllTime(false);
                      setYear(Math.round((from + to) / 2));
                    }}
                    className="rounded-full border px-3 py-1.5 text-sm font-semibold outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {e.name}
                  </button>
                );
              })}
          </div>
          <label htmlFor={`${id}-year`} className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium">Year</span>
            <output htmlFor={`${id}-year`} className="font-display text-2xl font-extrabold">
              {allTime ? "All periods" : yearLabel(year)}
            </output>
          </label>
          <input
            id={`${id}-year`}
            type="range"
            min={years.min}
            max={years.max}
            value={year}
            aria-valuetext={yearLabel(year)}
            onChange={(e) => {
              setAllTime(false);
              setYear(Number(e.target.value));
            }}
            className="w-full accent-[var(--primary)]"
          />
          <p className="text-xs text-muted-foreground">
            Items without a verified date stay on the map for every year. Grey lines are present-day
            borders, for orientation only. Historical extents are drawn only from a named dataset;
            dashed ones are approximate.
          </p>
        </fieldset>
      </div>

      <div>
        <div role="status" className={detail ? "mb-4 rounded-3xl border bg-card p-5" : ""}>
          {detail && <Detail item={detail} />}
        </div>
        <section aria-labelledby={`${id}-list`} className="rounded-3xl border bg-card p-5">
          <h2 id={`${id}-list`} className="text-lg font-bold">
            On the map ({visiblePlaces.length + visibleBorders.length})
          </h2>
          <ul className="mt-3 max-h-[50vh] space-y-1 overflow-y-auto">
            {visibleBorders.map((b) => (
              <Row
                key={b.id}
                name={`${b.name}: ${b.label}`}
                when={b.when}
                kind="Extent"
                active={selected === b.id}
                onClick={() => show(b.id)}
                Icon={Crown}
              />
            ))}
            {visiblePlaces.map((p) => (
              <Row
                key={p.id}
                name={p.name}
                when={p.when}
                kind={kindLabel[p.kind]}
                active={selected === p.id}
                onClick={() => show(p.id)}
                Icon={icons[p.kind]}
              />
            ))}
          </ul>
          {visiblePlaces.length + visibleBorders.length === 0 && (
            <p className="mt-3 text-sm text-muted-foreground">Nothing verified for this year.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Row({
  name,
  when,
  kind,
  active,
  onClick,
  Icon,
}: {
  name: string;
  when: string | null;
  kind: string;
  active: boolean;
  onClick: () => void;
  Icon: typeof MapPin;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={cn(
          "flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
          active && "bg-muted",
        )}
      >
        <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="font-semibold">{name}</span>
          <span className="block text-xs text-muted-foreground">
            {kind}
            {when && ` · ${when}`}
          </span>
        </span>
      </button>
    </li>
  );
}

function Detail({ item }: { item: MapPlace | MapBorder }) {
  if ("geometry" in item) {
    return (
      <>
        <h2 className="text-xl font-bold">{item.name}</h2>
        <p className="text-sm">
          {item.label}
          {item.when && ` (${item.when})`}
        </p>
        <p className="mt-1 text-sm">
          {item.approximate
            ? "This outline is approximate. Power faded with distance; there was rarely a line on the ground."
            : "A surveyed or treaty border, according to the source."}
        </p>
        <EvidenceList sources={[item.source]} />
        <p className="text-xs text-muted-foreground">
          {item.attribution} · {item.license}
        </p>
      </>
    );
  }
  return (
    <>
      <h2 className="text-xl font-bold">{item.name}</h2>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        {kindLabel[item.kind]}
        {item.when && ` · ${item.when}`}
        <CertaintyNote certainty={item.certainty} />
      </p>
      {item.kind === "state" && (
        <p className="mt-1 text-sm text-muted-foreground">
          The marker is one representative point, not the extent of the state.
        </p>
      )}
      {item.positionUncertain && <p className="mt-1 text-sm">The exact position is uncertain.</p>}
      <EvidenceList sources={item.sources} />
      {item.href && (
        <Link
          href={item.href as Route}
          className="mt-2 inline-block text-sm font-semibold text-primary underline underline-offset-4"
        >
          Read the article
        </Link>
      )}
    </>
  );
}
