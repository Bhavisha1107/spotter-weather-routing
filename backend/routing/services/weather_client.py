"""Hourly weather forecast retrieval via Open-Meteo Forecast API."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from typing import Any

import requests

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
BATCH_SIZE = 40
MAX_MATCH_DELTA_SECONDS = 3600  # 60 minutes


def _parse_iso_utc(ts: str) -> datetime:
    cleaned = ts.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _coord_key(lat: float, lng: float) -> tuple[float, float]:
    """Round coordinates to ~1.1 km grid to deduplicate shared route points."""
    return (round(float(lat), 2), round(float(lng), 2))


def _fetch_open_meteo_batch(
    coords: list[tuple[float, float]],
) -> dict[tuple[float, float], dict[str, Any]]:
    """Fetch 16-day hourly forecast for up to 40 (lat, lng) pairs in one request."""
    if not coords:
        return {}

    params = {
        "latitude": ",".join(f"{lat:.4f}" for lat, _ in coords),
        "longitude": ",".join(f"{lng:.4f}" for _, lng in coords),
        "hourly": "wind_speed_10m,rain,snowfall,temperature_2m,weather_code",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "forecast_days": 16,
        "timezone": "UTC",
    }

    result_map: dict[tuple[float, float], dict[str, Any]] = {}
    try:
        response = requests.get(OPEN_METEO_URL, params=params, timeout=25)
        response.raise_for_status()
        payload = response.json()
    except requests.exceptions.RequestException as exc:
        err_msg = f"Weather service unavailable: {exc}"
        for key in coords:
            result_map[key] = {"error": err_msg}
        return result_map

    # Open-Meteo returns a dict for a single location and a list for multiple locations
    records = payload if isinstance(payload, list) else [payload]

    for idx, key in enumerate(coords):
        if idx >= len(records) or not isinstance(records[idx], dict):
            result_map[key] = {"error": "Missing location record in weather response."}
            continue

        hourly = records[idx].get("hourly")
        if not hourly or not hourly.get("time"):
            result_map[key] = {"error": "Hourly weather data not provided for location."}
            continue

        times_str = hourly.get("time", [])
        winds = hourly.get("wind_speed_10m", [])
        rains = hourly.get("rain", [])
        snows = hourly.get("snowfall", [])
        temps = hourly.get("temperature_2m", [])
        codes = hourly.get("weather_code", [])

        by_iso: dict[str, dict[str, Any]] = {}
        parsed_times: list[tuple[datetime, str]] = []

        for i, t_str in enumerate(times_str):
            dt = _parse_iso_utc(t_str)
            iso_key = dt.isoformat()
            w = winds[i] if i < len(winds) else None
            r = rains[i] if i < len(rains) else None
            s = snows[i] if i < len(snows) else None
            temp = temps[i] if i < len(temps) else None
            code = codes[i] if i < len(codes) else None

            by_iso[iso_key] = {
                "forecast_time_utc": iso_key,
                "wind_mph": round(float(w), 2) if w is not None else None,
                "rain_in_hr": round(float(r), 3) if r is not None else None,
                "snow_in_hr": round(float(s), 3) if s is not None else None,
                "temperature_c": round(float(temp), 1) if temp is not None else None,
                "weather_code": int(code) if code is not None else None,
            }
            parsed_times.append((dt, iso_key))

        result_map[key] = {
            "by_iso": by_iso,
            "parsed_times": parsed_times,
        }

    return result_map


def _match_nearest_hour(
    location_data: dict[str, Any], target_dt: datetime
) -> dict[str, Any]:
    """Match target_dt to nearest hourly slot within MAX_MATCH_DELTA_SECONDS."""
    if "error" in location_data:
        return {
            "available": False,
            "unavailable_reason": location_data["error"],
        }

    parsed_times = location_data.get("parsed_times", [])
    by_iso = location_data.get("by_iso", {})
    if not parsed_times:
        return {
            "available": False,
            "unavailable_reason": "No hourly forecast timestamps returned.",
        }

    best_iso = None
    best_delta = None
    for dt, iso_key in parsed_times:
        delta = abs((dt - target_dt).total_seconds())
        if best_delta is None or delta < best_delta:
            best_delta = delta
            best_iso = iso_key

    if best_iso is None or best_delta is None or best_delta > MAX_MATCH_DELTA_SECONDS:
        return {
            "available": False,
            "unavailable_reason": (
                "Estimated arrival time is outside the available Open-Meteo forecast window."
            ),
        }

    entry = by_iso[best_iso]
    if (
        entry["wind_mph"] is None
        or entry["rain_in_hr"] is None
        or entry["snow_in_hr"] is None
    ):
        return {
            "available": False,
            "unavailable_reason": "Incomplete hourly weather fields at this timestamp.",
        }

    return {
        "available": True,
        **entry,
    }


def enrich_routes_with_weather(
    routes: list[dict[str, Any]],
    slider_base_utc: datetime | None = None,
) -> dict[str, Any]:
    """
    Fetch real Open-Meteo hourly weather for every checkpoint across all routes.

    Populates each checkpoint with:
      - `weather`: forecast at the checkpoint's estimated arrival time (`eta_utc`).
      - `slider_series`: 49 hourly values `[wind_mph, rain_in_hr, snow_in_hr, temp_c, weather_code]`
        (or `None` when unavailable) aligned with `forecast_timeline` (0..48 hours).
    """
    base_dt = (slider_base_utc or datetime.now(timezone.utc)).replace(
        minute=0, second=0, microsecond=0
    )
    forecast_timeline = [
        (base_dt + timedelta(hours=h)).isoformat() for h in range(49)
    ]

    unique_keys: list[tuple[float, float]] = []
    seen_keys: set[tuple[float, float]] = set()
    for route in routes:
        for cp in route.get("checkpoints", []):
            key = _coord_key(cp["lat"], cp["lng"])
            if key not in seen_keys:
                seen_keys.add(key)
                unique_keys.append(key)

    batches = [
        unique_keys[i : i + BATCH_SIZE]
        for i in range(0, len(unique_keys), BATCH_SIZE)
    ]

    weather_cache: dict[tuple[float, float], dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = [executor.submit(_fetch_open_meteo_batch, batch) for batch in batches]
        for future in as_completed(futures):
            weather_cache.update(future.result())

    enriched_routes: list[dict[str, Any]] = []
    for route in routes:
        enriched_cps = []
        for cp in route.get("checkpoints", []):
            key = _coord_key(cp["lat"], cp["lng"])
            loc_data = weather_cache.get(
                key, {"error": "Weather data missing from cache."}
            )
            eta_dt = _parse_iso_utc(cp["eta_utc"])
            eta_weather = _match_nearest_hour(loc_data, eta_dt)

            # Build compact 0-48h slider series aligned with forecast_timeline
            by_iso = loc_data.get("by_iso", {}) if "error" not in loc_data else {}
            slider_series: list[list[Any] | None] = []
            for ts_iso in forecast_timeline:
                slot = by_iso.get(ts_iso)
                if (
                    slot
                    and slot["wind_mph"] is not None
                    and slot["rain_in_hr"] is not None
                    and slot["snow_in_hr"] is not None
                ):
                    slider_series.append(
                        [
                            slot["wind_mph"],
                            slot["rain_in_hr"],
                            slot["snow_in_hr"],
                            slot["temperature_c"],
                            slot["weather_code"],
                        ]
                    )
                else:
                    slider_series.append(None)

            enriched_cps.append(
                {
                    **cp,
                    "weather": eta_weather,
                    "slider_series": slider_series,
                }
            )

        enriched_routes.append({**route, "checkpoints": enriched_cps})

    return {
        "routes": enriched_routes,
        "slider_base_utc": base_dt.isoformat(),
        "forecast_timeline": forecast_timeline,
        "weather_provider": "Open-Meteo Hourly Forecast (api.open-meteo.com)",
    }
