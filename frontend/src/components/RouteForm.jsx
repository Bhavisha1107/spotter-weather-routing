import {
  MapPin,
  Calendar,
  Clock,
  Weight,
  Route,
  AlertCircle,
  ArrowLeftRight,
  Sparkles,
  Gauge,
} from "lucide-react";

const SAMPLE_CORRIDORS = [
  {
    label: "Chicago → Detroit",
    origin: "Chicago, IL",
    destination: "Detroit, MI",
  },
  {
    label: "Denver → Salt Lake City",
    origin: "Denver, CO",
    destination: "Salt Lake City, UT",
  },
  {
    label: "Seattle → Portland",
    origin: "Seattle, WA",
    destination: "Portland, OR",
  },
];

const INTERVAL_OPTIONS = [
  { value: "10", label: "Every 10 miles" },
  { value: "25", label: "Every 25 miles" },
  { value: "50", label: "Every 50 miles" },
];

export default function RouteForm({
  formState,
  onChangeField,
  onApplyPreset,
  onSubmit,
  loadingStep,
  error,
}) {
  const loadNum = Math.max(0, Number(formState.loadWeight) || 0);
  const isBusy = Boolean(loadingStep);

  const loadTier =
    loadNum > 40000
      ? {
          tag: "Heavy Load (> 40,000 lb)",
          color: "#c2410c",
          hint: "Wind 35–44 mph escalates to Severe; 45–54 mph escalates to No Travel.",
        }
      : loadNum > 30000
        ? {
            tag: "Mid-Heavy Load (> 30,000 lb)",
            color: "#b45309",
            hint: "Wind 45–54 mph escalates to No Travel.",
          }
        : {
            tag: "Standard Load (≤ 30,000 lb)",
            color: "#6d28d9",
            hint: "Standard wind, rain, and snow thresholds apply.",
          };

  const handleSwap = () => {
    const prevOrigin = formState.origin;
    onChangeField("origin", formState.destination);
    onChangeField("destination", prevOrigin);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <section className="hud-card form-section-card">
      <div className="card-header-row">
        <div>
          <h2>Plan Your Truck Route</h2>
          <p className="card-subtitle">
            Enter origin, destination, departure schedule, cargo weight, and
            weather sampling interval.
          </p>
        </div>

        <div className="preset-chips">
          <span className="preset-label">
            <Sparkles size={14} /> Sample Routes:
          </span>
          {SAMPLE_CORRIDORS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="preset-chip"
              onClick={() => onApplyPreset(preset.origin, preset.destination)}
              disabled={isBusy}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="spacious-form">
        {/* Row 1: Origin + Swap + Destination */}
        <div className="endpoints-grid-row">
          <div className="field">
            <label htmlFor="origin-input">
              <MapPin size={15} className="label-icon-teal" /> Origin Location
            </label>
            <input
              id="origin-input"
              type="text"
              placeholder="e.g. Chicago, IL"
              value={formState.origin}
              onChange={(e) => onChangeField("origin", e.target.value)}
              disabled={isBusy}
              required
            />
          </div>

          <button
            type="button"
            className="swap-btn"
            onClick={handleSwap}
            disabled={isBusy}
            title="Swap origin and destination"
            aria-label="Swap origin and destination"
          >
            <ArrowLeftRight size={16} />
          </button>

          <div className="field">
            <label htmlFor="destination-input">
              <MapPin size={15} className="label-icon-coral" /> Destination
              Location
            </label>
            <input
              id="destination-input"
              type="text"
              placeholder="e.g. Detroit, MI"
              value={formState.destination}
              onChange={(e) => onChangeField("destination", e.target.value)}
              disabled={isBusy}
              required
            />
          </div>
        </div>

        {/* Row 2: Departure Date, Departure Time, Load Weight, Sampling Interval */}
        <div className="details-grid-row">
          <div className="field">
            <label htmlFor="date-input">
              <Calendar size={15} /> Departure Date
            </label>
            <input
              id="date-input"
              type="date"
              value={formState.departureDate}
              onChange={(e) => onChangeField("departureDate", e.target.value)}
              disabled={isBusy}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="time-input">
              <Clock size={15} /> Departure Time
            </label>
            <input
              id="time-input"
              type="time"
              value={formState.departureTime}
              onChange={(e) => onChangeField("departureTime", e.target.value)}
              disabled={isBusy}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="weight-input">
              <Weight size={15} /> Load Weight (lbs)
            </label>
            <input
              id="weight-input"
              type="number"
              min="0"
              max="200000"
              step="500"
              placeholder="e.g. 35000"
              value={formState.loadWeight}
              onChange={(e) => onChangeField("loadWeight", e.target.value)}
              disabled={isBusy}
              required
            />
            <span className="field-hint" style={{ color: loadTier.color }}>
              {loadTier.tag} — {loadTier.hint}
            </span>
          </div>

          <div className="field">
            <label>
              <Gauge size={15} /> Weather Sampling Interval
            </label>
            <div className="segmented-control" role="group">
              {INTERVAL_OPTIONS.map((opt) => {
                const active = String(formState.intervalMiles) === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`seg-btn ${active ? "active" : ""}`}
                    onClick={() => onChangeField("intervalMiles", opt.value)}
                    disabled={isBusy}
                  >
                    {opt.value} mi
                  </button>
                );
              })}
            </div>
            <span className="field-hint">
              Checkpoints sampled along every route with ETA weather lookup.
            </span>
          </div>
        </div>

        {/* Submit Row */}
        <div className="form-actions">
          <button type="submit" className="plan-button" disabled={isBusy}>
            <Route size={18} />
            <span>{isBusy ? loadingStep : "Generate Routes"}</span>
          </button>

          {error && (
            <div className="error-banner" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}
