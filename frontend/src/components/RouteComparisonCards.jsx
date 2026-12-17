import {
  CheckCircle2,
  AlertTriangle,
  OctagonAlert,
  Clock,
  Navigation,
} from "lucide-react";
import { RISK_META, formatDurationSeconds } from "../utils/riskEngine";

const ROUTE_COLORS = ["#38bdf8", "#a78bfa", "#22d3ee"];

export default function RouteComparisonCards({
  routes,
  selectedRouteId,
  onSelectRoute,
  compact = false,
}) {
  if (!routes || routes.length === 0) return null;

  return (
    <section className="comparison-section">
      <div className="section-heading">
        <div>
          <span className="hud-eyebrow">LEXICOGRAPHIC ROUTE COMPARISON</span>
          <h2>Alternative Corridors ({routes.length})</h2>
        </div>
        <p className="card-subtitle">
          Select a route to isolate its polyline, checkpoints, and corridor
          heatmap.
        </p>
      </div>

      <div
        className={`route-cards-grid ${compact ? "compact-stack" : ""}`}
      >
        {routes.map((route, idx) => {
          const sum = route.risk_summary || {};
          const isSelected = route.id === selectedRouteId;
          const isRec = route.is_recommended;
          const hasNoTravel = sum.has_no_travel;

          const statusClass = hasNoTravel
            ? "badge-danger"
            : isRec
              ? "badge-safe"
              : "badge-neutral";

          const highestMeta =
            RISK_META[sum.highest_risk_level] || RISK_META.Unavailable;

          return (
            <article
              key={route.id}
              onClick={() => onSelectRoute(route.id)}
              className={`hud-card route-card ${isSelected ? "selected" : ""} ${
                isRec ? "recommended" : ""
              } ${hasNoTravel ? "unsafe" : ""}`}
            >
              <div className="route-card-top">
                <div className="route-title-wrap">
                  <span
                    className="route-swatch"
                    style={{
                      backgroundColor: ROUTE_COLORS[idx % ROUTE_COLORS.length],
                    }}
                  />
                  <div>
                    <span className="route-rank">RANK #{route.rank}</span>
                    <h3>{route.name}</h3>
                  </div>
                </div>

                <span className={`status-badge ${statusClass}`}>
                  {hasNoTravel ? (
                    <OctagonAlert size={12} />
                  ) : isRec ? (
                    <CheckCircle2 size={12} />
                  ) : (
                    <AlertTriangle size={12} />
                  )}
                  {route.recommendation_status}
                </span>
              </div>

              {/* Inline Mile-by-Mile Risk Sparkbar */}
              <div
                className="mini-corridor-strip"
                title="Mile-by-mile weather risk profile along corridor"
              >
                {(route.checkpoints || []).map((cp) => {
                  const level = cp.risk?.risk_level || "Unavailable";
                  const meta = RISK_META[level] || RISK_META.Unavailable;
                  return (
                    <span
                      key={cp.checkpoint_number}
                      className="mini-corridor-seg"
                      style={{
                        flexGrow: Math.max(1, cp.segment_miles || 1),
                        backgroundColor: meta.color,
                      }}
                    />
                  );
                })}
              </div>

              <div className="route-metrics-grid">
                <div className="metric-box">
                  <span className="metric-label">
                    <Navigation size={12} /> Distance
                  </span>
                  <strong className="mono-num">
                    {route.distance_miles} mi
                  </strong>
                </div>

                <div className="metric-box">
                  <span className="metric-label">
                    <Clock size={12} /> Travel Time
                  </span>
                  <strong className="mono-num">
                    {formatDurationSeconds(route.duration_seconds)}
                  </strong>
                </div>

                <div className="metric-box">
                  <span className="metric-label">Avg Risk Score</span>
                  <strong
                    className="mono-num"
                    style={{ color: highestMeta.color }}
                  >
                    {sum.average_risk_score !== null &&
                    sum.average_risk_score !== undefined
                      ? `${sum.average_risk_score.toFixed(2)} / 5`
                      : "N/A"}
                  </strong>
                </div>

                <div className="metric-box">
                  <span className="metric-label">Severe Miles</span>
                  <strong
                    className="mono-num"
                    style={{
                      color:
                        sum.severe_risk_miles > 0 ? "#f87171" : "#e2e8f0",
                    }}
                  >
                    {sum.severe_risk_miles ?? 0} mi
                  </strong>
                </div>

                <div className="metric-box">
                  <span className="metric-label">High Miles</span>
                  <strong
                    className="mono-num"
                    style={{
                      color: sum.high_risk_miles > 0 ? "#fb923c" : "#e2e8f0",
                    }}
                  >
                    {sum.high_risk_miles ?? 0} mi
                  </strong>
                </div>

                <div className="metric-box">
                  <span className="metric-label">No-Travel Pts</span>
                  <strong
                    className="mono-num"
                    style={{
                      color:
                        sum.no_travel_checkpoints > 0 ? "#f43f5e" : "#4ade80",
                    }}
                  >
                    {sum.no_travel_checkpoints ?? 0} /{" "}
                    {sum.total_checkpoints ?? 0}
                  </strong>
                </div>
              </div>

              <div className="cp-breakdown">
                {[
                  ["Low", sum.low_checkpoints],
                  ["Moderate", sum.moderate_checkpoints],
                  ["High", sum.high_checkpoints],
                  ["Severe", sum.severe_checkpoints],
                  ["No Travel", sum.no_travel_checkpoints],
                ].map(([label, count]) => {
                  const meta = RISK_META[label];
                  return (
                    <span
                      key={label}
                      className="cp-pill"
                      style={{
                        backgroundColor: `${meta.color}1e`,
                        color: meta.color,
                        borderColor: `${meta.color}44`,
                      }}
                    >
                      {label}: {count ?? 0}
                    </span>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
