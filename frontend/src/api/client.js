import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api";

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  headers: {
    "Content-Type": "application/json",
  },
});

export function extractApiError(err, fallbackMessage) {
  if (err?.response?.data?.error) {
    return err.response.data.error;
  }
  if (err?.code === "ECONNABORTED") {
    return "Request timed out while contacting the routing/weather services.";
  }
  if (err?.message === "Network Error") {
    return `Cannot reach backend server at ${API_BASE_URL}. Make sure Django is running.`;
  }
  return fallbackMessage;
}

export async function checkBackendHealth() {
  const { data } = await api.get("/");
  return data;
}

export async function fetchGeneratedRoutes(origin, destination) {
  const { data } = await api.post("/routes/", {
    origin,
    destination,
  });
  return data;
}

export async function fetchRouteWeather(
  routes,
  departureDatetimeIso,
  intervalMiles
) {
  const { data } = await api.post("/weather/", {
    routes,
    departure_datetime: departureDatetimeIso,
    interval_miles: Number(intervalMiles),
  });
  return data;
}

export async function analyzeRouteRisks(routes, loadWeightLb) {
  const { data } = await api.post("/analyze/", {
    routes,
    load_weight: Number(loadWeightLb),
  });
  return data;
}

export async function recommendRoutes(routes) {
  const { data } = await api.post("/recommend/", {
    routes,
  });
  return data;
}
