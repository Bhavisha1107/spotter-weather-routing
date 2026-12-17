import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  Route,
  CloudSun,
  History,
  Settings,
  Menu,
  X,
  ChevronDown,
} from "lucide-react";
import SpotterLogo from "./SpotterLogo";

const NAV_ITEMS = [
  {
    id: "dashboard",
    label: "Dashboard",
    desc: "Full overview, route map & risk cards",
    icon: LayoutDashboard,
  },
  {
    id: "planner",
    label: "Route Planner",
    desc: "Plan HGV routes & inspect 48h radar",
    icon: Route,
  },
  {
    id: "weather",
    label: "Weather Analysis",
    desc: "Wind chart & checkpoint forecast log",
    icon: CloudSun,
  },
  {
    id: "history",
    label: "Route History",
    desc: "Reload saved route planning runs",
    icon: History,
  },
  {
    id: "settings",
    label: "Settings",
    desc: "API status, defaults & risk rules",
    icon: Settings,
  },
];

export default function NavbarMenu({
  activeTab,
  onSelectTab,
  historyCount,
  backendOnline,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapperRef = useRef(null);

  const activeItem =
    NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        menuWrapperRef.current &&
        !menuWrapperRef.current.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <header className="top-menubar-shell">
      <div className="top-menubar-inner" ref={menuWrapperRef}>
        {/* Left: App Logo & Brand */}
        <div className="menubar-left">
          <button
            type="button"
            className="menubar-brand-btn"
            onClick={() => {
              onSelectTab("dashboard");
              setMenuOpen(false);
            }}
          >
            <SpotterLogo size={42} />
            <div className="menubar-brand-text">
              <span className="brand-wordmark">Spotter</span>
              <span className="brand-tagline">
                Weather-Aware Truck Routing
              </span>
            </div>
          </button>
        </div>

        {/* Center: API Status */}
        <div className="menubar-center">
          <div
            className={`system-status ${backendOnline ? "online" : "offline"}`}
          >
            <span className="status-dot" />
            <span>{backendOnline ? "API Online" : "API Offline"}</span>
          </div>
        </div>

        {/* Right: Active View + Clickable Menu Button */}
        <div className="menubar-right">
          <span className="active-view-pill">{activeItem.label}</span>
          <button
            type="button"
            className={`menu-trigger-btn ${menuOpen ? "open" : ""}`}
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="spotter-nav-dropdown"
            aria-label="Toggle navigation menu"
          >
            {menuOpen ? <X size={19} /> : <Menu size={19} />}
            <span>Menu</span>
            <ChevronDown
              size={15}
              className={`menu-chevron ${menuOpen ? "rotated" : ""}`}
            />
          </button>
        </div>

        {/* Dropdown listing the 5 menus */}
        {menuOpen && (
          <nav
            id="spotter-nav-dropdown"
            className="menu-dropdown-panel"
            aria-label="Main navigation"
          >
            <div className="menu-dropdown-header">
              <span>Navigation Menu</span>
              <span className="menu-count-tag">5 Views</span>
            </div>

            <div className="menu-dropdown-list">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`menu-dropdown-item ${isActive ? "active" : ""}`}
                    onClick={() => {
                      onSelectTab(item.id);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="menu-item-icon">
                      <Icon size={18} />
                    </span>
                    <span className="menu-item-text">
                      <strong>{item.label}</strong>
                      <small>{item.desc}</small>
                    </span>
                    {item.id === "history" && historyCount > 0 && (
                      <span className="nav-badge">{historyCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
