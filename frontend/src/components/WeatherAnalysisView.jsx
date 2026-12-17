import { Wind, CloudRain, Snowflake, AlertTriangle } from "lucide-react";
import { RISK_META, formatUtcTimestamp } from "../utils/riskEngine";

function CorridorWindChart({ checkpoints, totalMiles }) {
  const valid = (checkpoints || []).filter((cp) => cp.weather?.available);
  if (valid.length < 2) return null;

  const width = 760;
  const height = 190;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxWind = Math.max(
    60,
    ...valid.map((cp) => Number(cp.weather.wind_mph || 0) + 6)
  );
  const maxMile = Math.max(1, totalMiles || valid[valid.length - 1].mile_marker);

  const xFor = (mile) => padL + (mile / maxMile) * plotW;
  const yFor = (wind) => padT + plotH - (wind / maxWind) * plotH;

  const linePath = valid
    .map((cp, idx) => {
      const x = xFor(cp.mile_marker).toFixed(1);
      const y = yFor(cp.weather.wind_mph).toFixed(1);
      return `${idx === 0 ? "M" : "L"}${x},${y}`;
    })
    .join(" ");

  const areaPath = `${linePath} L${xFor(valid[valid.length - 1].mile_marker).toFixed(1)},${(padT + plotH).toFixed(1)} L${xFor(valid[0].mile_marker).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const thresholds = [
    { val: 25, label: "25 mph (Mod)", color: "#eab308" },
    { val: 35, label: "35 mph (High)", color: "#f97316" },
    { val: 45, label: "45 mph (Sev)", color: "#ef4444" },
    { val: 55, label: "55 mph (No Travel)", color: "#f43f5e" },
  ];

  return (
    <div className="telemetry-chart-wrap">
      <div className="corridor-strip-label">
        Wind Speed Profile Along Corridor (mph vs Mile Marker)
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="telemetry-svg"
        role="img"
        aria-label="Wind speed profile along route miles"
      >
        <defs>
          <linearGradient id="windLineGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ec4899" />
            <stop offset="50%" stopColor="#a855f7" />
            <stop offset="100%" stopColor="#22d3ee" />
          </linearGradient>
          <linearGradient id="windAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ec4899" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        {thresholds.map((t) => {
          if (t.val > maxWind) return null;
          const y = yFor(t.val);
          return (
            <g key={t.val}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={t.color}
                strokeOpacity="0.4"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
              <text
                x={width - padR - 4}
                y={y - 3}
                textAnchor="end"
                fill={t.color}
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {t.label}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#windAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="url(#windLineGrad)"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />

        {valid.map((cp) => {
          const cx = xFor(cp.mile_marker);
          const cy = yFor(cp.weather.wind_mph);
          const meta = RISK_META[cp.risk?.risk_level] || RISK_META.Low;
          return (
            <circle
              key={cp.checkpoint_number}
              cx={cx}
              cy={cy}
              r="4.5"
              fill={meta.color}
              stroke="#140c28"
              strokeWidth="1.5"
            >
              <title>
                {`CP #${cp.checkpoint_number} (${cp.mile_marker} mi): Wind ${cp.weather.wind_mph} mph, Rain ${cp.weather.rain_in_hr} in/hr, Snow ${cp.weather.snow_in_hr} in/hr — ${cp.risk?.risk_level}`}
              </title>
            </circle>
          );
        })}

        <text
          x={padL}
          y={height - 6}
          fill="#64748b"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          0 mi
        </text>
        <text
          x={width - padR}
          y={height - 6}
          textAnchor="end"
          fill="#64748b"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          {Math.round(maxMile)} mi
        </text>
      </svg>
    </div>
  );
}

export default function WeatherAnalysisView({
  routes,
  selectedRouteId,
  onSelectRoute,
  sliderMode,
  selectedForecastIso,
  loadWeight,
}) {
  if (!routes || routes.length === 0) {
    return (
      <section className="hud-card empty-state-card">
        <span className="hud-eyebrow">TELEMETRY STANDBY</span>
        <h2>Weather Analysis</h2>
        <p className="card-subtitle">
          Generate routes on the Command Deck or Route Planner to inspect
          checkpoint-by-checkpoint wind, rainfall, snowfall, and load-adjusted
          risk telemetry.
        </p>
      </section>
    );
  }

  const selectedRoute =
    routes.find((r) => r.id === selectedRouteId) || routes[0];
  const checkpoints = selectedRoute?.checkpoints || [];
  const summary = selectedRoute?.risk_summary || {};

  return (
    <div className="analysis-stack">
      <section className="hud-card">
        <div className="card-header-row">
          <div>
            <span className="hud-eyebrow">CORRIDOR METEOROLOGY</span>
            <h2>{selectedRoute.name}</h2>
            <p className="card-subtitle">
              Cargo Load: {Number(loadWeight).toLocaleString()} lb • Mode:{" "}
              {sliderMode === "eta"
                ? "Truck Arrival ETA"
                : `Forecast Snapshot (${formatUtcTimestamp(selectedForecastIso)})`}
            </p>
          </div>

          <div className="route-selector-pills">
            {routes.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`route-pill ${
                  r.id === selectedRoute.id ? "active" : ""
                }`}
                onClick={() => onSelectRoute(r.id)}
              >
                {r.name}
              </button>
            ))}
          </div>
        </div>

        <div className="kpi-strip">
          <div className="kpi-item">
            <span>Checkpoints</span>
            <strong className="mono-num">
              {summary.total_checkpoints ?? 0}
            </strong>
          </div>
          <div className="kpi-item">
            <span>Avg Risk Score</span>
            <strong className="mono-num">
              {summary.average_risk_score !== null &&
              summary.average_risk_score !== undefined
                ? `${summary.average_risk_score.toFixed(2)} / 5.00`
                : "Unavailable"}
            </strong>
          </div>
          <div className="kpi-item">
            <span>High-Risk Miles</span>
            <strong className="mono-num">
              {summary.high_risk_miles ?? 0} mi
            </strong>
          </div>
          <div className="kpi-item">
            <span>Severe-Risk Miles</span>
            <strong className="mono-num">
              {summary.severe_risk_miles ?? 0} mi
            </strong>
          </div>
          <div className="kpi-item">
            <span>No-Travel Points</span>
            <strong className="mono-num">
              {summary.no_travel_checkpoints ?? 0}
            </strong>
          </div>
        </div>

        <CorridorWindChart
          checkpoints={checkpoints}
          totalMiles={selectedRoute.distance_miles}
        />

        <div className="corridor-strip-wrap">
          <div className="corridor-strip-label">
            Risk Progression Strip (Mile 0 → {selectedRoute.distance_miles} mi)
          </div>
          <div className="corridor-strip">
            {checkpoints.map((cp) => {
              const level = cp.risk?.risk_level || "Unavailable";
              const meta = RISK_META[level] || RISK_META.Unavailable;
              return (
                <div
                  key={cp.checkpoint_number}
                  className="corridor-segment"
                  style={{
                    flexGrow: Math.max(1, cp.segment_miles || 1),
                    backgroundColor: meta.color,
                  }}
                  title={`CP #${cp.checkpoint_number} (Mile ${cp.mile_marker}): ${level}`}
                />
              );
            })}
          </div>
        </div>
      </section>

      <section className="hud-card table-card">
        <h3>Checkpoint Weather Log</h3>
        <div className="table-scroll">
          <table className="weather-table">
            <thead>
              <tr>
                <th>CP #</th>
                <th>Mile</th>
                <th>Coordinates</th>
                <th>{sliderMode === "eta" ? "Arrival ETA" : "Forecast Time"}</th>
                <th>
                  <Wind size={13} /> Wind
                </th>
                <th>
                  <CloudRain size={13} /> Rain
                </th>
                <th>
                  <Snowflake size={13} /> Snow
                </th>
                <th>Overall Risk</th>
                <th>Explanation</th>
              </tr>
            </thead>
            <tbody>
              {checkpoints.map((cp) => {
                const level = cp.risk?.risk_level || "Unavailable";
                const meta = RISK_META[level] || RISK_META.Unavailable;
                const w = cp.weather || {};
                const timeStr =
                  sliderMode === "eta"
                    ? formatUtcTimestamp(cp.eta_utc)
                    : formatUtcTimestamp(selectedForecastIso);

                return (
                  <tr key={cp.checkpoint_number}>
                    <td className="mono-cell">#{cp.checkpoint_number}</td>
                    <td className="mono-cell">{cp.mile_marker} mi</td>
                    <td className="mono-cell">
                      {cp.lat.toFixed(3)}, {cp.lng.toFixed(3)}
                    </td>
                    <td>{timeStr}</td>
                    <td className="mono-cell">
                      {w.available ? `${w.wind_mph} mph` : "—"}
                    </td>
                    <td className="mono-cell">
                      {w.available ? `${w.rain_in_hr} in/hr` : "—"}
                    </td>
                    <td className="mono-cell">
                      {w.available ? `${w.snow_in_hr} in/hr` : "—"}
                    </td>
                    <td>
                      <span
                        className="risk-pill-sm"
                        style={{
                          backgroundColor: `${meta.color}24`,
                          color: meta.color,
                          borderColor: `${meta.color}66`,
                        }}
                      >
                        {cp.risk?.load_escalated && (
                          <AlertTriangle size={11} />
                        )}
                        {level}
                      </span>
                    </td>
                    <td className="explain-cell">{cp.risk?.risk_explanation}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
