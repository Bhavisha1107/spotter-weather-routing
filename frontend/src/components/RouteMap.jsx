import { useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Polyline,
  CircleMarker,
  Marker,
  Popup,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import { Layers, Flame, Map as MapIcon } from "lucide-react";
import CorridorHeatmapLayer from "./CorridorHeatmapLayer";
import {
  RISK_META,
  buildCorridorHeatPoints,
  formatDurationSeconds,
  formatUtcTimestamp,
} from "../utils/riskEngine";

// Distinct high-contrast weather-corridor colors visible on both Dark & Light basemaps
const ROUTE_COLORS = ["#38bdf8", "#a78bfa", "#22d3ee"];

const BASEMAPS = {
  dark: {
    label: "Storm Radar Dark",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
  light: {
    label: "Daylight Sky",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
};

function createPinIcon(label, bgColor, ringColor) {
  return L.divIcon({
    className: "spotter-pin-wrapper",
    html: `<div class="spotter-pin" style="background:${bgColor};box-shadow:0 0 0 3px ${ringColor}, 0 6px 14px rgba(0,0,0,0.45);">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
  });
}

const ORIGIN_ICON = createPinIcon("A", "#070e1a", "#38bdf8");
const DEST_ICON = createPinIcon("B", "#f43f5e", "#ffffff");

function FitBoundsController({ route }) {
  const map = useMap();

  useEffect(() => {
    const coords = route?.geometry?.coordinates;
    if (!coords || coords.length === 0) return;
    const latLngs = coords.map(([lng, lat]) => [lat, lng]);
    const bounds = L.latLngBounds(latLngs);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [52, 52], maxZoom: 12 });
    }
  }, [map, route?.id, route?.geometry?.coordinates]);

  return null;
}

export default function RouteMap({
  routes,
  selectedRouteId,
  onSelectRoute,
  originLabel,
  destinationLabel,
  originCoords,
  destinationCoords,
  sliderMode,
  selectedForecastIso,
}) {
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showAllRoutes, setShowAllRoutes] = useState(true);
  const [basemapKey, setBasemapKey] = useState("dark");

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) || routes[0] || null,
    [routes, selectedRouteId]
  );

  const heatPoints = useMemo(
    () => (selectedRoute ? buildCorridorHeatPoints(selectedRoute) : []),
    [selectedRoute]
  );

  const originLatLng = useMemo(() => {
    if (originCoords) return [originCoords.lat, originCoords.lng];
    const first = selectedRoute?.geometry?.coordinates?.[0];
    return first ? [first[1], first[0]] : null;
  }, [originCoords, selectedRoute]);

  const destLatLng = useMemo(() => {
    if (destinationCoords) return [destinationCoords.lat, destinationCoords.lng];
    const coords = selectedRoute?.geometry?.coordinates;
    const last = coords?.[coords.length - 1];
    return last ? [last[1], last[0]] : null;
  }, [destinationCoords, selectedRoute]);

  const activeBasemap = BASEMAPS[basemapKey] || BASEMAPS.dark;

  return (
    <section className="map-stage-card">
      {/* Floating Top Telemetry HUD */}
      <div className="map-hud-top">
        <div className="hud-corridor-info">
          <span className="hud-eyebrow">LIVE CORRIDOR RADAR</span>
          <div className="hud-title-line">
            {selectedRoute ? (
              <>
                <strong>{selectedRoute.name}</strong>
                <span className="hud-stat-chip">
                  {selectedRoute.distance_miles} mi
                </span>
                <span className="hud-stat-chip">
                  {formatDurationSeconds(selectedRoute.duration_seconds)}
                </span>
                <span className="hud-stat-chip muted">
                  {sliderMode === "eta"
                    ? "Arrival ETA Mode"
                    : formatUtcTimestamp(selectedForecastIso)}
                </span>
              </>
            ) : (
              <strong>
                Enter origin & destination to render HGV routes & weather
                heatmap
              </strong>
            )}
          </div>
        </div>

        <div className="map-hud-controls">
          {routes.length > 0 && (
            <div className="route-selector-pills">
              {routes.map((route, idx) => (
                <button
                  key={route.id}
                  type="button"
                  className={`route-pill ${
                    route.id === selectedRoute?.id ? "active" : ""
                  }`}
                  onClick={() => onSelectRoute(route.id)}
                >
                  <span
                    className="route-color-dot"
                    style={{
                      backgroundColor: ROUTE_COLORS[idx % ROUTE_COLORS.length],
                    }}
                  />
                  R{route.id}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className={`hud-toggle-btn ${showHeatmap ? "active" : ""}`}
            onClick={() => setShowHeatmap((v) => !v)}
            title="Toggle weather corridor heatmap"
          >
            <Flame size={14} /> Heatmap
          </button>

          {routes.length > 1 && (
            <button
              type="button"
              className={`hud-toggle-btn ${showAllRoutes ? "active" : ""}`}
              onClick={() => setShowAllRoutes((v) => !v)}
              title="Show or isolate alternative routes"
            >
              <Layers size={14} /> All
            </button>
          )}

          <button
            type="button"
            className="hud-toggle-btn"
            onClick={() =>
              setBasemapKey((k) => (k === "dark" ? "light" : "dark"))
            }
            title="Switch map theme"
          >
            <MapIcon size={14} /> {activeBasemap.label}
          </button>
        </div>
      </div>

      <div className="map-canvas-wrap">
        <MapContainer
          center={[39.5, -98.35]}
          zoom={4}
          className={`map ${basemapKey === "dark" ? "spotter-dark-tiles" : ""}`}
          scrollWheelZoom={true}
        >
          <TileLayer
            attribution={activeBasemap.attribution}
            url={activeBasemap.url}
          />

          <FitBoundsController route={selectedRoute} />

          <CorridorHeatmapLayer
            points={heatPoints}
            visible={showHeatmap && Boolean(selectedRoute)}
          />

          {routes.map((route, index) => {
            const isSelected = route.id === selectedRoute?.id;
            if (!showAllRoutes && !isSelected) return null;

            const positions = (route.geometry?.coordinates || []).map(
              ([lng, lat]) => [lat, lng]
            );
            const routeColor = ROUTE_COLORS[index % ROUTE_COLORS.length];

            return (
              <Polyline
                key={route.id}
                positions={positions}
                pathOptions={{
                  color: routeColor,
                  weight: isSelected ? 5.5 : 3.5,
                  opacity: isSelected ? 0.95 : 0.45,
                  dashArray: isSelected ? undefined : "7 7",
                }}
                eventHandlers={{
                  click: () => onSelectRoute(route.id),
                }}
              >
                <Popup>
                  <div className="popup-body">
                    <strong>{route.name}</strong>
                    <div>Distance: {route.distance_miles} mi</div>
                    <div>
                      Duration: {formatDurationSeconds(route.duration_seconds)}
                    </div>
                    <div>Status: {route.recommendation_status}</div>
                  </div>
                </Popup>
              </Polyline>
            );
          })}

          {originLatLng && (
            <Marker position={originLatLng} icon={ORIGIN_ICON}>
              <Popup>
                <strong>Origin (A)</strong>
                <br />
                {originLabel}
              </Popup>
            </Marker>
          )}
          {destLatLng && (
            <Marker position={destLatLng} icon={DEST_ICON}>
              <Popup>
                <strong>Destination (B)</strong>
                <br />
                {destinationLabel}
              </Popup>
            </Marker>
          )}

          {(selectedRoute?.checkpoints || []).map((cp) => {
            const level = cp.risk?.risk_level || "Unavailable";
            const meta = RISK_META[level] || RISK_META.Unavailable;
            const weather = cp.weather || {};
            const timeStr =
              sliderMode === "eta"
                ? formatUtcTimestamp(cp.eta_utc)
                : formatUtcTimestamp(selectedForecastIso);

            return (
              <CircleMarker
                key={`${selectedRoute.id}-${cp.checkpoint_number}`}
                center={[cp.lat, cp.lng]}
                radius={level === "No Travel" || level === "Severe" ? 8.5 : 6.5}
                pathOptions={{
                  color: "#070e1a",
                  weight: 2,
                  fillColor: meta.color,
                  fillOpacity: 0.96,
                }}
              >
                <Popup>
                  <div className="cp-popup">
                    <div className="cp-popup-header">
                      <strong>
                        CP #{cp.checkpoint_number} • {cp.mile_marker} mi
                      </strong>
                      <span
                        className="risk-pill-sm"
                        style={{
                          backgroundColor: meta.bg,
                          color: meta.text,
                          borderColor: meta.border,
                        }}
                      >
                        {level}
                      </span>
                    </div>

                    <div className="cp-popup-grid">
                      <span>Coords:</span>
                      <span>
                        {cp.lat.toFixed(4)}, {cp.lng.toFixed(4)}
                      </span>
                      <span>
                        {sliderMode === "eta" ? "Est. Arrival:" : "Forecast:"}
                      </span>
                      <span>{timeStr}</span>

                      {weather.available ? (
                        <>
                          <span>Wind Speed:</span>
                          <span>{weather.wind_mph} mph</span>
                          <span>Rain Rate:</span>
                          <span>{weather.rain_in_hr} in/hr</span>
                          <span>Snow Rate:</span>
                          <span>{weather.snow_in_hr} in/hr</span>
                        </>
                      ) : (
                        <>
                          <span>Weather:</span>
                          <span>Unavailable</span>
                        </>
                      )}
                    </div>

                    <p className="cp-popup-explain">
                      {cp.risk?.risk_explanation}
                    </p>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
        </MapContainer>

        {/* Floating Risk Legend */}
        <div className="map-legend-floating">
          {["Low", "Moderate", "High", "Severe", "No Travel", "Unavailable"].map(
            (lvl) => (
              <span key={lvl} className="legend-item">
                <span
                  className="legend-dot"
                  style={{ backgroundColor: RISK_META[lvl].color }}
                />
                {lvl}
              </span>
            )
          )}
        </div>
      </div>
    </section>
  );
}
