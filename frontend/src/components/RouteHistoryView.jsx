import { History, Trash2, ArrowUpRight } from "lucide-react";
import { RISK_META } from "../utils/riskEngine";

export default function RouteHistoryView({
  history,
  onLoadHistoryItem,
  onClearHistory,
}) {
  return (
    <section className="hud-card">
      <div className="card-header-row">
        <div>
          <span className="hud-eyebrow">DISPATCH ARCHIVE</span>
          <h2>Route History</h2>
          <p className="card-subtitle">
            Recent weather-aware trip analyses saved locally in your browser.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            className="danger-outline-btn"
            onClick={onClearHistory}
          >
            <Trash2 size={14} /> Clear History
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="empty-history">
          <History size={32} />
          <p>No trips logged yet. Generate routes to populate your dispatch log.</p>
        </div>
      ) : (
        <div className="history-list">
          {history.map((item) => {
            const topRisk = item.highestRisk || "Low";
            const meta = RISK_META[topRisk] || RISK_META.Low;
            return (
              <div key={item.id} className="history-item">
                <div>
                  <div className="history-route-title">
                    {item.origin} → {item.destination}
                  </div>
                  <div className="history-meta">
                    <span>
                      {item.departureDate} {item.departureTime}
                    </span>
                    <span>•</span>
                    <span className="mono-cell">
                      {Number(item.loadWeight).toLocaleString()} lb
                    </span>
                    <span>•</span>
                    <span className="mono-cell">{item.intervalMiles} mi</span>
                    <span>•</span>
                    <span>
                      Safest: {item.recommendedRouteName || "None (Unsafe)"}
                    </span>
                  </div>
                </div>

                <div className="history-actions">
                  <span
                    className="risk-pill-sm"
                    style={{
                      backgroundColor: `${meta.color}24`,
                      color: meta.color,
                      borderColor: `${meta.color}66`,
                    }}
                  >
                    Peak: {topRisk}
                  </span>
                  <button
                    type="button"
                    className="plan-button compact-btn"
                    onClick={() => onLoadHistoryItem(item)}
                  >
                    Reload <ArrowUpRight size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
