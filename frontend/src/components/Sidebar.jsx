import {
  LayoutDashboard,
  Route,
  CloudSun,
  History,
  Settings,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "planner", label: "Route Planner", icon: Route },
  { id: "weather", label: "Weather Analysis", icon: CloudSun },
  { id: "history", label: "Route History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

export default function Sidebar({
  activeTab,
  onSelectTab,
  mobileOpen,
  onCloseMobile,
  historyCount,
}) {
  return (
    <>
      {mobileOpen && (
        <div className="sidebar-backdrop" onClick={onCloseMobile} />
      )}
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="brand-row">
          <div className="brand">
            <div className="spotter-dots" aria-hidden="true">
              <span className="dot-coral" />
              <span className="dot-steel" />
              <span className="dot-ice" />
            </div>
            <div>
              <h2 className="brand-wordmark">Spotter</h2>
              <p>Weather-Aware Routing</p>
            </div>
          </div>
          <button
            type="button"
            className="mobile-close-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>

        <nav className="nav-list" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? "active" : ""}`}
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {item.id === "history" && historyCount > 0 && (
                  <span className="nav-badge">{historyCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-live-tag">
            <span className="pulse-teal" />
            <span>LIVE HGV + METEO</span>
          </div>
          <p>
            OpenRouteService Heavy-Goods routing paired with Open-Meteo 48h
            corridor forecasting.
          </p>
        </div>
      </aside>
    </>
  );
}
