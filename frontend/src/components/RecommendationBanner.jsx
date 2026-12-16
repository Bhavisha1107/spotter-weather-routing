import { ShieldCheck, ShieldAlert, Info } from "lucide-react";
import { formatDurationSeconds } from "../utils/riskEngine";

export default function RecommendationBanner({
  recommendation,
  limitations,
  onSelectRoute,
}) {
  if (!recommendation || !recommendation.routes?.length) return null;

  const {
    routes,
    recommended_route_id: recId,
    all_routes_unsafe: allUnsafe,
    recommendation_reason: reason,
  } = recommendation;

  const recRoute = routes.find((r) => r.id === recId);

  return (
    <section
      className={`hud-card rec-banner ${
        allUnsafe ? "rec-danger" : recRoute ? "rec-safe" : "rec-warn"
      }`}
    >
      <div className="rec-main">
        <div className="rec-icon">
          {allUnsafe || !recRoute ? (
            <ShieldAlert size={22} />
          ) : (
            <ShieldCheck size={22} />
          )}
        </div>

        <div className="rec-content">
          <div className="rec-title-row">
            <span className="rec-eyebrow">
              {allUnsafe
                ? "NO SAFE ROUTE AVAILABLE"
                : recRoute
                  ? "SAFEST DISPATCH RECOMMENDATION"
                  : "FORECAST STATUS"}
            </span>
            {recRoute && (
              <button
                type="button"
                className="rec-focus-btn"
                onClick={() => onSelectRoute(recRoute.id)}
              >
                Focus R{recRoute.id}
              </button>
            )}
          </div>

          <h3>
            {allUnsafe
              ? "Travel Halted — No-Travel Conditions on All Routes"
              : recRoute
                ? `${recRoute.name} • ${recRoute.distance_miles} mi • ${formatDurationSeconds(recRoute.duration_seconds)}`
                : "Forecast Unavailable for Departure Window"}
          </h3>

          <p className="rec-reason">{reason}</p>
          <p className="rec-priority-note">
            Ranking Priority: Severe miles → High miles → Avg risk score →
            Travel time
          </p>
        </div>
      </div>

      {limitations && limitations.length > 0 && (
        <div className="limitation-note">
          <Info size={14} />
          <span>{limitations.join(" ")}</span>
        </div>
      )}
    </section>
  );
}
