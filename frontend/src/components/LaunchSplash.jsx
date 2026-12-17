import SpotterLogo from "./SpotterLogo";

export default function LaunchSplash({ fadingOut }) {
  return (
    <div
      className={`launch-splash ${fadingOut ? "fade-out" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Loading Spotter Weather-Aware Truck Routing"
    >
      <div className="launch-splash-inner">
        <div className="splash-logo-ring">
          <SpotterLogo size={92} />
        </div>
        <h2 className="splash-brand-title">Spotter</h2>
        <p className="splash-brand-subtitle">Weather-Aware Truck Routing</p>
        <div className="splash-progress-track">
          <div className="splash-progress-bar" />
        </div>
      </div>
    </div>
  );
}
