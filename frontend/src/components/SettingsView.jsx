import { RefreshCw, Server, Shield } from "lucide-react";

export default function SettingsView({
  backendHealth,
  onRefreshHealth,
  defaults,
  onSaveDefaults,
}) {
  return (
    <div className="analysis-stack">
      <section className="hud-card">
        <div className="card-header-row">
          <div>
            <span className="hud-eyebrow">SYSTEM TELEMETRY</span>
            <h2>API & Engine Status</h2>
            <p className="card-subtitle">
              Backend connection and live external provider health.
            </p>
          </div>
          <button
            type="button"
            className="hud-toggle-btn"
            onClick={onRefreshHealth}
          >
            <RefreshCw size={14} /> Check Connection
          </button>
        </div>

        <div className="settings-status-grid">
          <div className="metric-box">
            <span className="metric-label">
              <Server size={12} /> Django API
            </span>
            <strong
              style={{
                color: backendHealth?.online ? "#34d399" : "#fb7185",
              }}
            >
              {backendHealth?.online ? "Online" : "Offline"}
            </strong>
          </div>

          <div className="metric-box">
            <span className="metric-label">OpenRouteService Key</span>
            <strong>
              {backendHealth?.ors_configured ? "Configured" : "Not Verified"}
            </strong>
          </div>

          <div className="metric-box">
            <span className="metric-label">Weather Provider</span>
            <strong>
              {backendHealth?.weather_provider || "Open-Meteo Hourly API"}
            </strong>
          </div>
        </div>
      </section>

      <section className="hud-card">
        <span className="hud-eyebrow">DISPATCH DEFAULTS</span>
        <h2>Default Cargo & Sampling</h2>
        <p className="card-subtitle">
          Pre-fill default cargo load weight and weather sampling interval for
          new route runs.
        </p>

        <div className="two-col-row" style={{ marginTop: "16px" }}>
          <div className="field">
            <label htmlFor="default-weight">Default Load Weight (lbs)</label>
            <input
              id="default-weight"
              type="number"
              min="0"
              max="200000"
              value={defaults.loadWeight}
              onChange={(e) =>
                onSaveDefaults({ ...defaults, loadWeight: e.target.value })
              }
            />
          </div>

          <div className="field">
            <label htmlFor="default-interval">Default Sampling Interval</label>
            <select
              id="default-interval"
              value={defaults.intervalMiles}
              onChange={(e) =>
                onSaveDefaults({ ...defaults, intervalMiles: e.target.value })
              }
            >
              <option value="10">Every 10 miles</option>
              <option value="25">Every 25 miles</option>
              <option value="50">Every 50 miles</option>
            </select>
          </div>
        </div>
      </section>

      <section className="hud-card">
        <div className="card-header-row">
          <div>
            <span className="hud-eyebrow">COMPLIANCE MATRIX</span>
            <h2>
              <Shield size={17} style={{ verticalAlign: "text-bottom" }} /> Risk
              Classification & Load Rules
            </h2>
            <p className="card-subtitle">
              Exact weather and load-weight thresholds enforced by the Spotter
              risk engine.
            </p>
          </div>
        </div>

        <div className="table-scroll" style={{ marginTop: "10px" }}>
          <table className="weather-table">
            <thead>
              <tr>
                <th>Condition</th>
                <th>Low (1)</th>
                <th>Moderate (2)</th>
                <th>High (3)</th>
                <th>Severe (4)</th>
                <th>No Travel (5)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>Wind Speed</strong>
                </td>
                <td>&lt; 25 mph</td>
                <td>25–34 mph</td>
                <td>35–44 mph</td>
                <td>45–54 mph</td>
                <td>&ge; 55 mph</td>
              </tr>
              <tr>
                <td>
                  <strong>Rainfall Intensity</strong>
                </td>
                <td>&lt; 0.10 in/hr</td>
                <td>0.10 to &lt; 0.25 in/hr</td>
                <td>0.25 to &lt; 0.50 in/hr</td>
                <td>0.50–1.00 in/hr</td>
                <td>&gt; 1.00 in/hr</td>
              </tr>
              <tr>
                <td>
                  <strong>Snowfall Intensity</strong>
                </td>
                <td>&lt; 0.5 in/hr</td>
                <td>0.5 to &lt; 1.0 in/hr</td>
                <td>1.0 to &lt; 2.0 in/hr</td>
                <td>2.0–3.0 in/hr</td>
                <td>&gt; 3.0 in/hr</td>
              </tr>
            </tbody>
          </table>
        </div>

        <ul className="rules-list">
          <li>
            <strong>Wind &ge; 55 mph:</strong> No Travel for any load weight.
          </li>
          <li>
            <strong>Wind 45–54 mph + Load &gt; 30,000 lb:</strong> Escalated to
            No Travel.
          </li>
          <li>
            <strong>Wind 35–44 mph + Load &gt; 40,000 lb:</strong> Escalated to
            Severe.
          </li>
          <li>
            <strong>Combined Risk:</strong> Highest applicable risk level
            governs each checkpoint.
          </li>
        </ul>
      </section>
    </div>
  );
}
