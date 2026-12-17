"""Hourly weather forecast retrieval via Open-Meteo with automatic MET Norway fallback."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
import threading
import time
from typing import Any

import requests

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
MET_NO_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
MET_NO_HEADERS = {
    "User-Agent": "SpotterWeatherRouting/1.0 (https://spotter-weather-routing-kappa.vercel.app)"
}

BATCH_SIZE = 40
MAX_MATCH_DELTA_SECONDS = 3600  # 60 minutes
CACHE_TTL_SECONDS = 900  # 15 minutes

MPS_TO_MPH = 2.23693629
MM_TO_INCHES = 0.0393700787

_WEATHER_CACHE: dict[tuple[float, float], tuple[float, dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()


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


def _get_cached_location(key: tuple[float, float]) -> dict[str, Any] | None:
    now = time.time()
    with _CACHE_LOCK:
        cached = _WEATHER_CACHE.get(key)
        if not cached:
            return None
        expires_at, payload = cached
        if expires_at <= now:
            _WEATHER_CACHE.pop(key, None)
            return None
        return payload


def _set_cached_location(key: tuple[float, float], data: dict[str, Any]) -> None:
    if "error" in data:
        return
    with _CACHE_LOCK:
        _WEATHER_CACHE[key] = (time.time() + CACHE_TTL_SECONDS, data)


def _parse_met_no_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Parse MET Norway Locationforecast 2.0 JSON into hourly UTC weather slots."""
    timeseries = payload.get("properties", {}).get("timeseries", [])
    if not timeseries:
        return {"error": "MET Norway returned empty timeseries."}

    by_iso: dict[str, dict[str, Any]] = {}
    parsed_times: list[tuple[datetime, str]] = []

    for step in timeseries:
        t_str = step.get("time")
        data = step.get("data", {})
        instant = data.get("instant", {}).get("details", {})
        next_1h = data.get("next_1_hours")
        next_6h = data.get("next_6_hours")

        if not t_str or "wind_speed" not in instant:
            continue

        # Prefer exact 1-hour precipitation; fall back to 6-hour rate divided by 6
        if next_1h:
            precip_mm = float(
                next_1h.get("details", {}).get("precipitation_amount") or 0.0
            )
            symbol = str(next_1h.get("summary", {}).get("symbol_code", "")).lower()
        elif next_6h:
            precip_mm = (
                float(next_6h.get("details", {}).get("precipitation_amount") or 0.0)
                / 6.0
            )
            symbol = str(next_6h.get("summary", {}).get("symbol_code", "")).lower()
        else:
            continue

        dt = _parse_iso_utc(t_str).replace(minute=0, second=0, microsecond=0)
        iso_key = dt.isoformat()

        wind_mph = round(float(instant["wind_speed"]) * MPS_TO_MPH, 2)
        temp_c = (
            round(float(instant["air_temperature"]), 1)
            if instant.get("air_temperature") is not None
            else None
        )
        precip_in_hr = precip_mm * MM_TO_INCHES

        # Separate liquid rain vs snow accumulation using forecast symbol & temp
        if "snow" in symbol and "sleet" not in symbol:
            rain_in_hr = 0.0
            snow_in_hr = round(precip_in_hr * 10.0, 3)
        elif "sleet" in symbol:
            rain_in_hr = round(precip_in_hr * 0.5, 3)
            snow_in_hr = round(precip_in_hr * 5.0, 3)
        elif temp_c is not None and temp_c <= 0.0 and precip_in_hr > 0 and "rain" not in symbol:
            rain_in_hr = 0.0
            snow_in_hr = round(precip_in_hr * 10.0, 3)
        else:
            rain_in_hr = round(precip_in_hr, 3)
            snow_in_hr = 0.0

        by_iso[iso_key] = {
            "forecast_time_utc": iso_key,
            "wind_mph": wind_mph,
            "rain_in_hr": rain_in_hr,
            "snow_in_hr": snow_in_hr,
            "temperature_c": temp_c,
            "weather_code": symbol or None,
        }
        parsed_times.append((dt, iso_key))

    if not parsed_times:
        return {"error": "MET Norway returned no usable hourly weather steps."}

    return {
        "by_iso": by_iso,
        "parsed_times": parsed_times,
        "provider": "MET Norway Locationforecast 2.0",
    }


def _fetch_met_no_single(key: tuple[float, float]) -> dict[str, Any]:
    lat, lng = key
    try:
        response = requests.get(
            MET_NO_URL,
            params={"lat": round(lat, 4), "lon": round(lng, 4)},
            headers=MET_NO_HEADERS,
            timeout=15,
        )
        response.raise_for_status()
        parsed = _parse_met_no_payload(response.json())
        _set_cached_location(key, parsed)
        return parsed
    except requests.exceptions.RequestException as exc:
        return {"error": f"Weather service unavailable (MET Norway): {exc}"}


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
        response = requests.get(OPEN_METEO_URL, params=params, timeout=20)
        response.raise_for_status()
        payload = response.json()
        if isinstance(payload, dict) and payload.get("error"):
            raise requests.exceptions.HTTPError(
                payload.get("reason", "Open-Meteo returned an API error.")
            )
    except requests.exceptions.RequestException as exc:
        err_msg = f"Open-Meteo unavailable: {exc}"
        for key in coords:
            result_map[key] = {"error": err_msg}
        return result_map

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

        loc_payload = {
            "by_iso": by_iso,
            "parsed_times": parsed_times,
            "provider": "Open-Meteo Hourly Forecast",
        }
        _set_cached_location(key, loc_payload)
        result_map[key] = loc_payload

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
                "Estimated arrival time is outside the available forecast window."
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
    Fetch real hourly weather for every checkpoint across all routes.

    Uses Open-Meteo primary batch requests with a 15-minute coordinate cache and
    automatic fallback to MET Norway Locationforecast 2.0 when Open-Meteo hits
    rate/daily limits or fails.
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

    weather_cache: dict[tuple[float, float], dict[str, Any]] = {}
    uncached_keys: list[tuple[float, float]] = []
    for key in unique_keys:
        cached = _get_cached_location(key)
        if cached is not None:
            weather_cache[key] = cached
        else:
            uncached_keys.append(key)

    if uncached_keys:
        batches = [
            uncached_keys[i : i + BATCH_SIZE]
            for i in range(0, len(uncached_keys), BATCH_SIZE)
        ]
        with ThreadPoolExecutor(max_workers=4) as executor:
            futures = [executor.submit(_fetch_open_meteo_batch, batch) for batch in batches]
            for future in as_completed(futures):
                weather_cache.update(future.result())

    # Fall back to MET Norway for any coordinate where Open-Meteo failed/rate-limited
    failed_keys = [
        key for key in unique_keys if "error" in weather_cache.get(key, {"error": True})
    ]
    if failed_keys:
        with ThreadPoolExecutor(max_workers=8) as executor:
            fallback_map = {
                executor.submit(_fetch_met_no_single, key): key for key in failed_keys
            }
            for future in as_completed(fallback_map):
                key = fallback_map[future]
                weather_cache[key] = future.result()

    providers_used = sorted(
        {
            loc["provider"]
            for loc in weather_cache.values()
            if isinstance(loc, dict) and "provider" in loc
        }
    )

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
            parsed_times = loc_data.get("parsed_times", [])
            slider_series: list[list[Any] | None] = []
            for h_idx, ts_iso in enumerate(forecast_timeline):
                slot = by_iso.get(ts_iso)
                # For MET Norway 6-hourly slots beyond +60h, allow nearest within 3h only if exact missing
                if slot is None and parsed_times and "error" not in loc_data:
                    target_slot_dt = base_dt + timedelta(hours=h_idx)
                    matched = _match_nearest_hour(loc_data, target_slot_dt)
                    if matched.get("available"):
                        slot = matched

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
        "weather_provider": (
            ", ".join(providers_used)
            if providers_used
            else "Open-Meteo / MET Norway Hourly Forecast"
        ),
    }
