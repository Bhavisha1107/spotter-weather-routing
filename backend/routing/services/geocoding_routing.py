"""Geocoding and Heavy-Goods-Vehicle (HGV) route generation via OpenRouteService."""

from concurrent.futures import ThreadPoolExecutor, as_completed
import math
import os
from typing import Any

import requests

ORS_GEOCODE_URL = "https://api.heigit.org/pelias/v1/search"
ORS_DIRECTIONS_URL = (
    "https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson"
)

METERS_TO_MILES = 0.0006213711922373339


class RoutingServiceError(Exception):
    """Raised when geocoding or route generation fails."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def _get_ors_api_key() -> str:
    key = os.getenv("ORS_API_KEY", "").strip()
    if not key:
        raise RoutingServiceError(
            "ORS_API_KEY is missing from backend environment configuration.",
            status_code=500,
        )
    return key


def _haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_miles = 3958.7613
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2) ** 2
    )
    return 2 * radius_miles * math.asin(min(1.0, math.sqrt(a)))


def geocode_location(location_text: str) -> dict[str, Any]:
    """Resolve a place name or address to geographic coordinates using ORS Pelias."""
    api_key = _get_ors_api_key()
    query = (location_text or "").strip()
    if not query:
        raise RoutingServiceError("Location text cannot be empty.", status_code=400)

    try:
        response = requests.get(
            ORS_GEOCODE_URL,
            params={"api_key": api_key, "text": query, "size": 1},
            timeout=20,
        )
        response.raise_for_status()
    except requests.exceptions.Timeout as exc:
        raise RoutingServiceError(
            f"Geocoding timed out for '{query}'. Please retry.", status_code=504
        ) from exc
    except requests.exceptions.RequestException as exc:
        raise RoutingServiceError(
            f"Geocoding request failed for '{query}': {exc}", status_code=502
        ) from exc

    features = response.json().get("features", [])
    if not features:
        raise RoutingServiceError(
            f"Location not found: '{query}'. Try adding city and state.",
            status_code=400,
        )

    feature = features[0]
    coords = feature["geometry"]["coordinates"]
    label = feature.get("properties", {}).get("label") or query
    return {
        "lng": float(coords[0]),
        "lat": float(coords[1]),
        "label": label,
    }


def _call_ors_directions(
    payload: dict[str, Any], api_key: str, timeout: int = 45
) -> dict[str, Any]:
    response = requests.post(
        ORS_DIRECTIONS_URL,
        json=payload,
        headers={
            "Authorization": api_key,
            "Content-Type": "application/json",
        },
        timeout=timeout,
    )
    if response.status_code >= 400:
        try:
            err_body = response.json()
            err_msg = err_body.get("error", {}).get("message", response.text)
            err_code = err_body.get("error", {}).get("code")
        except ValueError:
            err_msg = response.text
            err_code = None
        raise RoutingServiceError(
            f"ORS directions error ({err_code or response.status_code}): {err_msg}",
            status_code=400 if response.status_code == 400 else 502,
        )
    return response.json()


def _parse_feature(feature: dict[str, Any], label: str) -> dict[str, Any]:
    props = feature.get("properties", {})
    summary = props.get("summary", {})
    distance_m = float(summary.get("distance", 0.0))
    duration_s = float(summary.get("duration", 0.0))
    geometry = feature.get("geometry", {})
    coordinates = geometry.get("coordinates", [])

    return {
        "label_hint": label,
        "distance_meters": round(distance_m, 1),
        "distance_miles": round(distance_m * METERS_TO_MILES, 2),
        "distance_km": round(distance_m / 1000.0, 2),
        "duration_seconds": round(duration_s, 1),
        "duration_hours": round(duration_s / 3600.0, 2),
        "geometry": {
            "type": "LineString",
            "coordinates": coordinates,
        },
    }


def _sample_points(coords: list[list[float]], count: int = 7) -> list[list[float]]:
    if not coords:
        return []
    if len(coords) <= count:
        return coords
    step = (len(coords) - 1) / (count - 1)
    return [coords[round(i * step)] for i in range(count)]


def _is_duplicate_route(candidate: dict[str, Any], existing: list[dict[str, Any]]) -> bool:
    c_dist = candidate["distance_miles"]
    c_samples = _sample_points(candidate["geometry"]["coordinates"])
    for route in existing:
        r_dist = route["distance_miles"]
        if max(c_dist, r_dist) > 0:
            diff_ratio = abs(c_dist - r_dist) / max(c_dist, r_dist)
        else:
            diff_ratio = 0.0
        r_samples = _sample_points(route["geometry"]["coordinates"])
        if len(c_samples) == len(r_samples) and c_samples:
            avg_sep_miles = sum(
                _haversine_miles(a[1], a[0], b[1], b[0])
                for a, b in zip(c_samples, r_samples)
            ) / len(c_samples)
            if diff_ratio < 0.015 and avg_sep_miles < 2.0:
                return True
    return False


def _build_corridor_waypoint(
    origin: dict[str, Any], dest: dict[str, Any], lateral_factor: float
) -> list[float]:
    """Compute a perpendicular offset waypoint near route midpoint, clamped safely."""
    mid_lng = (origin["lng"] + dest["lng"]) / 2.0
    mid_lat = (origin["lat"] + dest["lat"]) / 2.0
    dx = dest["lng"] - origin["lng"]
    dy = dest["lat"] - origin["lat"]
    norm = math.hypot(dx, dy)
    if norm == 0:
        return [mid_lng, mid_lat]

    # Perpendicular unit vector scaled by lateral_factor * span
    offset = norm * lateral_factor
    wp_lng = mid_lng - (dy / norm) * offset
    wp_lat = max(-84.0, min(84.0, mid_lat + (dx / norm) * offset))
    return [round(wp_lng, 5), round(wp_lat, 5)]


def generate_hgv_routes(
    origin: dict[str, Any], dest: dict[str, Any]
) -> dict[str, Any]:
    """
    Generate up to 3 real Heavy-Goods-Vehicle (driving-hgv) routes via OpenRouteService.

    Note: ORS's native `alternative_routes` parameter enforces a 100 km approximated
    route limit. For routes exceeding 90 km straight-line distance (or when ORS rejects
    `alternative_routes`), this service automatically generates distinct real HGV
    alternatives using ORS `recommended`, `shortest`, and perpendicular corridor
    via-points with wide road-snapping radiuses.
    """
    api_key = _get_ors_api_key()
    origin_pt = [origin["lng"], origin["lat"]]
    dest_pt = [dest["lng"], dest["lat"]]
    straight_km = _haversine_miles(
        origin["lat"], origin["lng"], dest["lat"], dest["lng"]
    ) / METERS_TO_MILES / 1000.0

    limitations: list[str] = []
    candidates: list[dict[str, Any]] = []

    if straight_km <= 90.0:
        try:
            data = _call_ors_directions(
                {
                    "coordinates": [origin_pt, dest_pt],
                    "alternative_routes": {
                        "target_count": 3,
                        "weight_factor": 1.6,
                        "share_factor": 0.6,
                    },
                    "instructions": False,
                },
                api_key,
            )
            for idx, feat in enumerate(data.get("features", [])):
                label = "Primary HGV" if idx == 0 else f"Alternative {idx}"
                candidates.append(_parse_feature(feat, label))
        except RoutingServiceError:
            # Fall through cleanly to multi-query strategy
            candidates = []

    if len(candidates) < 3:
        if straight_km > 90.0:
            limitations.append(
                "OpenRouteService native alternative_routes supports routes up to 100 km; "
                "long-haul alternatives are generated using real HGV corridor waypoints and routing preferences."
            )

        wp_north = _build_corridor_waypoint(origin, dest, 0.12)
        wp_south = _build_corridor_waypoint(origin, dest, -0.12)

        queries = [
            (
                0,
                "Primary HGV",
                {
                    "coordinates": [origin_pt, dest_pt],
                    "preference": "recommended",
                    "radiuses": [10000, 10000],
                    "instructions": False,
                },
            ),
            (
                1,
                "Corridor A",
                {
                    "coordinates": [origin_pt, wp_north, dest_pt],
                    "preference": "recommended",
                    "radiuses": [10000, 150000, 10000],
                    "instructions": False,
                },
            ),
            (
                2,
                "Corridor B",
                {
                    "coordinates": [origin_pt, wp_south, dest_pt],
                    "preference": "recommended",
                    "radiuses": [10000, 150000, 10000],
                    "instructions": False,
                },
            ),
            (
                3,
                "Shortest HGV",
                {
                    "coordinates": [origin_pt, dest_pt],
                    "preference": "shortest",
                    "radiuses": [10000, 10000],
                    "instructions": False,
                },
            ),
            (
                4,
                "Toll-Free Corridor",
                {
                    "coordinates": [origin_pt, dest_pt],
                    "preference": "recommended",
                    "options": {"avoid_features": ["tollways"]},
                    "radiuses": [10000, 10000],
                    "instructions": False,
                },
            ),
        ]

        results_by_order: dict[int, dict[str, Any]] = {}
        primary_error: RoutingServiceError | None = None

        with ThreadPoolExecutor(max_workers=5) as executor:
            future_map = {
                executor.submit(_call_ors_directions, payload, api_key): (order, label)
                for order, label, payload in queries
            }
            for future in as_completed(future_map):
                order, label = future_map[future]
                try:
                    data = future.result()
                    feats = data.get("features", [])
                    if feats:
                        results_by_order[order] = _parse_feature(feats[0], label)
                except RoutingServiceError as exc:
                    if order == 0:
                        primary_error = exc

        if not candidates and 0 not in results_by_order and not results_by_order:
            if primary_error:
                raise primary_error
            raise RoutingServiceError(
                "No drivable HGV routes were returned between these locations.",
                status_code=404,
            )

        for order in sorted(results_by_order.keys()):
            candidates.append(results_by_order[order])

    unique_routes: list[dict[str, Any]] = []
    for cand in candidates:
        if not cand["geometry"]["coordinates"]:
            continue
        if not _is_duplicate_route(cand, unique_routes):
            unique_routes.append(cand)
        if len(unique_routes) == 3:
            break

    if not unique_routes:
        raise RoutingServiceError(
            "No valid routes could be generated for the given origin and destination.",
            status_code=404,
        )

    final_routes = []
    for idx, route in enumerate(unique_routes, start=1):
        hint = route.pop("label_hint", f"Option {idx}")
        final_routes.append(
            {
                "id": idx,
                "name": f"Route {idx} ({hint})",
                **route,
            }
        )

    return {
        "routes": final_routes,
        "limitations": limitations,
    }
