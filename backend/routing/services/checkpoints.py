"""Route checkpoint sampling and ETA interpolation along HGV route polylines."""

from datetime import datetime, timedelta, timezone
import math
from typing import Any


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance between two lat/lon points in miles."""
    radius_miles = 3958.7613
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2) ** 2
    )
    return 2.0 * radius_miles * math.asin(min(1.0, math.sqrt(a)))


def parse_departure_datetime(departure_iso: str) -> datetime:
    """Parse ISO-8601 departure timestamp into a timezone-aware UTC datetime."""
    if not departure_iso or not isinstance(departure_iso, str):
        raise ValueError("Departure date and time are required.")

    cleaned = departure_iso.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"

    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError(
            "Invalid departure datetime format. Expected ISO-8601 format."
        ) from exc

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt


def _interpolate_point_at_distance(
    coordinates: list[list[float]],
    cumulative_miles: list[float],
    target_mile: float,
) -> tuple[float, float]:
    """Return (lat, lng) interpolated along polyline at target_mile."""
    if target_mile <= 0 or len(coordinates) == 1:
        return float(coordinates[0][1]), float(coordinates[0][0])

    if target_mile >= cumulative_miles[-1]:
        return float(coordinates[-1][1]), float(coordinates[-1][0])

    # Binary search for segment containing target_mile
    lo, hi = 0, len(cumulative_miles) - 1
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if cumulative_miles[mid] <= target_mile:
            lo = mid
        else:
            hi = mid

    seg_start_mile = cumulative_miles[lo]
    seg_end_mile = cumulative_miles[hi]
    seg_len = seg_end_mile - seg_start_mile
    ratio = (target_mile - seg_start_mile) / seg_len if seg_len > 0 else 0.0

    lng1, lat1 = coordinates[lo][0], coordinates[lo][1]
    lng2, lat2 = coordinates[hi][0], coordinates[hi][1]
    lat = lat1 + (lat2 - lat1) * ratio
    lng = lng1 + (lng2 - lng1) * ratio
    return round(float(lat), 5), round(float(lng), 5)


def generate_route_checkpoints(
    coordinates: list[list[float]],
    total_distance_miles: float,
    total_duration_seconds: float,
    departure_dt: datetime,
    interval_miles: int,
) -> list[dict[str, Any]]:
    """
    Sample checkpoints along a route polyline every `interval_miles` (10, 25, or 50).

    Includes origin (mile 0), each interval marker, and destination (if > 0.5 miles
    beyond the last interval marker). Assigns each checkpoint an ETA proportional to
    its distance fraction along the route and a corridor `segment_miles` span whose
    sum equals `total_distance_miles`.
    """
    if not coordinates:
        return []

    if interval_miles not in (10, 25, 50):
        raise ValueError("Sampling interval must be 10, 25, or 50 miles.")

    # Compute cumulative haversine mileage along raw polyline vertices
    cumulative_raw = [0.0]
    for i in range(1, len(coordinates)):
        prev_lng, prev_lat = coordinates[i - 1][0], coordinates[i - 1][1]
        curr_lng, curr_lat = coordinates[i][0], coordinates[i][1]
        cumulative_raw.append(
            cumulative_raw[-1]
            + haversine_miles(prev_lat, prev_lng, curr_lat, curr_lng)
        )

    raw_total = cumulative_raw[-1]
    effective_total = (
        float(total_distance_miles) if total_distance_miles > 0 else raw_total
    )

    # Scale cumulative distances so checkpoint mile markers align with ORS road distance
    if raw_total > 0 and effective_total > 0:
        scale = effective_total / raw_total
        cumulative_scaled = [d * scale for d in cumulative_raw]
    else:
        cumulative_scaled = cumulative_raw

    target_miles: list[float] = [0.0]
    current = float(interval_miles)
    while current < effective_total:
        target_miles.append(round(current, 2))
        current += interval_miles

    if effective_total - target_miles[-1] > 0.5:
        target_miles.append(round(effective_total, 2))
    elif len(target_miles) == 1 and effective_total > 0:
        target_miles.append(round(effective_total, 2))

    # Compute corridor segment span (midpoint-to-midpoint) so spans sum to total distance
    segment_spans: list[float] = []
    for idx, mile in enumerate(target_miles):
        left_bound = 0.0 if idx == 0 else (target_miles[idx - 1] + mile) / 2.0
        right_bound = (
            effective_total
            if idx == len(target_miles) - 1
            else (mile + target_miles[idx + 1]) / 2.0
        )
        segment_spans.append(round(max(0.0, right_bound - left_bound), 2))

    checkpoints: list[dict[str, Any]] = []
    for idx, mile in enumerate(target_miles):
        lat, lng = _interpolate_point_at_distance(
            coordinates, cumulative_scaled, mile
        )
        fraction = (mile / effective_total) if effective_total > 0 else 0.0
        eta_seconds = total_duration_seconds * fraction
        eta_dt = departure_dt + timedelta(seconds=eta_seconds)

        checkpoints.append(
            {
                "checkpoint_number": idx + 1,
                "mile_marker": round(mile, 2),
                "segment_miles": segment_spans[idx],
                "lat": lat,
                "lng": lng,
                "eta_utc": eta_dt.isoformat(),
                "travel_hours_from_start": round(eta_seconds / 3600.0, 2),
            }
        )

    return checkpoints
