import { useEffect, useMemo, useState } from "react";
import "leaflet/dist/leaflet.css";
import "./App.css";

import {
  analyzeRouteRisks,
  checkBackendHealth,
  extractApiError,
  fetchGeneratedRoutes,
  fetchRouteWeather,
  recommendRoutes,
} from "./api/client";
import { evaluateRoutesAtForecastHour } from "./utils/riskEngine";

import NavbarMenu from "./components/NavbarMenu";
import SpotterLogo from "./components/SpotterLogo";
import LaunchSplash from "./components/LaunchSplash";
import RouteForm from "./components/RouteForm";
import RecommendationBanner from "./components/RecommendationBanner";
import RouteMap from "./components/RouteMap";
import TimeSliderBar from "./components/TimeSliderBar";
import RouteComparisonCards from "./components/RouteComparisonCards";
import WeatherAnalysisView from "./components/WeatherAnalysisView";
import RouteHistoryView from "./components/RouteHistoryView";
import SettingsView from "./components/SettingsView";

const HISTORY_STORAGE_KEY = "spotter_route_history_v1";
const SETTINGS_STORAGE_KEY = "spotter_dispatcher_defaults_v1";

function getDefaultDeparture() {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:00` };
}

function loadSavedDefaults() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        loadWeight: String(parsed.loadWeight ?? "35000"),
        intervalMiles: String(parsed.intervalMiles ?? "25"),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { loadWeight: "35000", intervalMiles: "25" };
}

function loadSavedHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export default function App() {
  const initialDep = useMemo(() => getDefaultDeparture(), []);
  const [defaults, setDefaults] = useState(() => loadSavedDefaults());
  const [history, setHistory] = useState(() => loadSavedHistory());

  const [activeTab, setActiveTab] = useState("dashboard");

  const [formState, setFormState] = useState(() => ({
    origin: "",
    destination: "",
    departureDate: initialDep.date,
    departureTime: initialDep.time,
    loadWeight: defaults.loadWeight,
    intervalMiles: defaults.intervalMiles,
  }));

  const [loadingStep, setLoadingStep] = useState("");
  const [error, setError] = useState("");
  const [backendHealth, setBackendHealth] = useState({
    online: false,
    ors_configured: false,
    weather_provider: "Open-Meteo Hourly Forecast API",
  });

  const [tripData, setTripData] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState(null);

  const [sliderMode, setSliderMode] = useState("eta");
  const [sliderHour, setSliderHour] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Brief branded logo splash bridging initial app load -> dashboard
  const [splashState, setSplashState] = useState("visible"); // "visible" | "fading" | "hidden"

  useEffect(() => {
    const fadeTimer = setTimeout(() => setSplashState("fading"), 950);
    const hideTimer = setTimeout(() => setSplashState("hidden"), 1350);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  const refreshHealth = async () => {
    try {
      const data = await checkBackendHealth();
      setBackendHealth({
        online: data.status === "online",
        ors_configured: Boolean(data.ors_configured),
        weather_provider: data.weather_provider,
      });
    } catch {
      setBackendHealth((prev) => ({ ...prev, online: false }));
    }
  };

  useEffect(() => {
    let active = true;
    checkBackendHealth()
      .then((data) => {
        if (!active) return;
        setBackendHealth({
          online: data.status === "online",
          ors_configured: Boolean(data.ors_configured),
          weather_provider: data.weather_provider,
        });
      })
      .catch(() => {
        if (!active) return;
        setBackendHealth((prev) => ({ ...prev, online: false }));
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveDefaults = (nextDefaults) => {
    setDefaults(nextDefaults);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextDefaults));
    } catch {
      // ignore storage errors
    }
  };

  const handleFieldChange = (field, value) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
    if (error) setError("");
  };

  const handleApplyPreset = (origin, destination) => {
    setFormState((prev) => ({ ...prev, origin, destination }));
    setError("");
  };

  const validateInputs = () => {
    const origin = formState.origin.trim();
    const destination = formState.destination.trim();
    if (!origin || !destination) {
      return "Please enter both an origin and a destination.";
    }
    if (origin.toLowerCase() === destination.toLowerCase()) {
      return "Origin and destination must be different locations.";
    }
    if (!formState.departureDate || !formState.departureTime) {
      return "Please select both departure date and departure time.";
    }
    const depLocal = new Date(
      `${formState.departureDate}T${formState.departureTime}:00`
    );
    if (Number.isNaN(depLocal.getTime())) {
      return "Invalid departure date or time.";
    }

    const weight = Number(formState.loadWeight);
    if (
      formState.loadWeight === "" ||
      Number.isNaN(weight) ||
      weight < 0 ||
      weight > 200000
    ) {
      return "Please enter a valid truck load weight between 0 and 200,000 lbs.";
    }

    const interval = Number(formState.intervalMiles);
    if (![10, 25, 50].includes(interval)) {
      return "Weather sampling interval must be 10, 25, or 50 miles.";
    }
    return null;
  };

  const handleGenerateRoutes = async () => {
    const validationError = validateInputs();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");
    setIsPlaying(false);
    setSliderMode("eta");
    setSliderHour(0);

    try {
      const departureLocal = new Date(
        `${formState.departureDate}T${formState.departureTime}:00`
      );
      const departureIso = departureLocal.toISOString();
      const loadWeightNum = Number(formState.loadWeight);
      const intervalNum = Number(formState.intervalMiles);

      setLoadingStep("1/4 Geocoding & HGV routing...");
      const routeRes = await fetchGeneratedRoutes(
        formState.origin.trim(),
        formState.destination.trim()
      );

      setLoadingStep("2/4 Sampling corridor weather...");
      const weatherRes = await fetchRouteWeather(
        routeRes.routes,
        departureIso,
        intervalNum
      );

      setLoadingStep("3/4 Classifying load & weather risks...");
      const analyzeRes = await analyzeRouteRisks(
        weatherRes.routes,
        loadWeightNum
      );

      setLoadingStep("4/4 Selecting safest corridor...");
      const recRes = await recommendRoutes(analyzeRes.routes);

      const fullTrip = {
        origin: routeRes.origin,
        destination: routeRes.destination,
        originCoords: routeRes.origin_coords,
        destinationCoords: routeRes.destination_coords,
        limitations: routeRes.limitations || [],
        forecastTimeline: weatherRes.forecast_timeline || [],
        loadWeight: loadWeightNum,
        intervalMiles: intervalNum,
        departureDate: formState.departureDate,
        departureTime: formState.departureTime,
        etaRecommendation: recRes,
      };

      setTripData(fullTrip);
      const firstRecId =
        recRes.recommended_route_id || recRes.routes?.[0]?.id || null;
      setSelectedRouteId(firstRecId);

      const topRoute = recRes.routes?.[0];
      const historyEntry = {
        id: `${Date.now()}`,
        origin: routeRes.origin,
        destination: routeRes.destination,
        departureDate: formState.departureDate,
        departureTime: formState.departureTime,
        loadWeight: loadWeightNum,
        intervalMiles: intervalNum,
        recommendedRouteName:
          recRes.routes?.find((r) => r.id === recRes.recommended_route_id)
            ?.name || null,
        highestRisk: topRoute?.risk_summary?.highest_risk_level || "Low",
        createdAt: new Date().toISOString(),
      };
      setHistory((prev) => {
        const next = [historyEntry, ...prev].slice(0, 15);
        try {
          localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    } catch (err) {
      setError(
        extractApiError(
          err,
          "Failed to generate weather-aware routes. Please try again."
        )
      );
    } finally {
      setLoadingStep("");
    }
  };

  const activeRecommendation = useMemo(() => {
    if (!tripData) return null;
    if (sliderMode === "eta") {
      return tripData.etaRecommendation;
    }
    return evaluateRoutesAtForecastHour(
      tripData.etaRecommendation.routes,
      tripData.forecastTimeline,
      sliderHour,
      tripData.loadWeight
    );
  }, [tripData, sliderMode, sliderHour]);

  const activeRoutes = activeRecommendation?.routes || [];
  const selectedForecastIso = tripData?.forecastTimeline?.[sliderHour] || null;

  const handleLoadHistoryItem = (item) => {
    setFormState({
      origin: item.origin,
      destination: item.destination,
      departureDate: item.departureDate,
      departureTime: item.departureTime,
      loadWeight: String(item.loadWeight),
      intervalMiles: String(item.intervalMiles),
    });
    setActiveTab("dashboard");
  };

  const handleClearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const pageTitleMap = {
    dashboard: {
      title: "Spotter – Weather-Aware Truck Routing",
      subtitle:
        "Identify the safest Heavy-Goods-Vehicle route using hourly weather forecasts and cargo load weight.",
    },
    planner: {
      title: "Route Planner",
      subtitle:
        "Compare up to 3 HGV routes with checkpoint ETAs and an interactive weather heatmap.",
    },
    weather: {
      title: "Weather Analysis",
      subtitle:
        "Mile-by-mile wind telemetry profile and checkpoint weather forecast log.",
    },
    history: {
      title: "Route History",
      subtitle: "Reload previous route planning runs in one click.",
    },
    settings: {
      title: "Settings",
      subtitle:
        "API status, default cargo parameters, and weather/load risk thresholds.",
    },
  };

  const currentHeading = pageTitleMap[activeTab] || pageTitleMap.dashboard;

  return (
    <div className="app-shell">
      {splashState !== "hidden" && (
        <LaunchSplash fadingOut={splashState === "fading"} />
      )}

      <NavbarMenu
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        historyCount={history.length}
        backendOnline={backendHealth.online}
      />

      <main className="main-content">
        {/* Branded Application Hero Banner: Logo followed directly by Application View */}
        <section className="app-hero-banner">
          <div className="app-hero-logo">
            <SpotterLogo size={54} />
          </div>
          <div className="app-hero-copy">
            <h1>{currentHeading.title}</h1>
            <p>{currentHeading.subtitle}</p>
          </div>
        </section>

        {(activeTab === "dashboard" || activeTab === "planner") && (
          <div className="stacked-workspace">
            <RouteForm
              formState={formState}
              onChangeField={handleFieldChange}
              onApplyPreset={handleApplyPreset}
              onSubmit={handleGenerateRoutes}
              loadingStep={loadingStep}
              error={error}
            />

            {activeRecommendation && (
              <RecommendationBanner
                recommendation={activeRecommendation}
                limitations={tripData?.limitations}
                onSelectRoute={setSelectedRouteId}
              />
            )}

            <RouteMap
              routes={activeRoutes}
              selectedRouteId={selectedRouteId}
              onSelectRoute={setSelectedRouteId}
              originLabel={tripData?.origin || formState.origin}
              destinationLabel={
                tripData?.destination || formState.destination
              }
              originCoords={tripData?.originCoords}
              destinationCoords={tripData?.destinationCoords}
              sliderMode={sliderMode}
              selectedForecastIso={selectedForecastIso}
            />

            {tripData && (
              <TimeSliderBar
                sliderMode={sliderMode}
                onChangeMode={setSliderMode}
                sliderHour={sliderHour}
                onChangeHour={setSliderHour}
                isPlaying={isPlaying}
                onTogglePlay={setIsPlaying}
                forecastTimeline={tripData.forecastTimeline}
              />
            )}

            {activeRoutes.length > 0 && (
              <RouteComparisonCards
                routes={activeRoutes}
                selectedRouteId={selectedRouteId}
                onSelectRoute={setSelectedRouteId}
              />
            )}
          </div>
        )}

        {activeTab === "weather" && (
          <WeatherAnalysisView
            routes={activeRoutes}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
            sliderMode={sliderMode}
            selectedForecastIso={selectedForecastIso}
            loadWeight={tripData?.loadWeight ?? formState.loadWeight}
          />
        )}

        {activeTab === "history" && (
          <RouteHistoryView
            history={history}
            onLoadHistoryItem={handleLoadHistoryItem}
            onClearHistory={handleClearHistory}
          />
        )}

        {activeTab === "settings" && (
          <SettingsView
            backendHealth={backendHealth}
            onRefreshHealth={refreshHealth}
            defaults={defaults}
            onSaveDefaults={handleSaveDefaults}
          />
        )}
      </main>
    </div>
  );
}
