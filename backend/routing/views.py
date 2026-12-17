"""DRF API views for Spotter Weather-Aware Truck Routing System."""

import os

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .services.checkpoints import generate_route_checkpoints, parse_departure_datetime
from .services.geocoding_routing import (
    RoutingServiceError,
    geocode_location,
    generate_hgv_routes,
)
from .services.recommender import recommend_safest_route
from .services.risk_engine import analyze_route_risk
from .services.weather_client import enrich_routes_with_weather


@api_view(["GET"])
def api_status(request):
    """Health check endpoint verifying backend and API key configuration."""
    ors_configured = bool(os.getenv("ORS_API_KEY", "").strip())
    return Response(
        {
            "status": "online",
            "service": "Spotter Weather-Aware Truck Routing API",
            "ors_configured": ors_configured,
            "weather_provider": "Open-Meteo + MET Norway Hourly Forecast API",
        }
    )


@api_view(["POST"])
def generate_routes_view(request):
    """Geocode origin & destination and generate up to 3 HGV truck routes."""
    data = request.data if isinstance(request.data, dict) else {}
    origin_text = str(data.get("origin", "")).strip()
    destination_text = str(data.get("destination", "")).strip()

    if not origin_text or not destination_text:
        return Response(
            {"error": "Both origin and destination are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if origin_text.lower() == destination_text.lower():
        return Response(
            {"error": "Origin and destination must be different locations."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        origin_coords = geocode_location(origin_text)
        destination_coords = geocode_location(destination_text)
        route_result = generate_hgv_routes(origin_coords, destination_coords)
    except RoutingServiceError as exc:
        return Response({"error": str(exc)}, status=exc.status_code)

    return Response(
        {
            "origin": origin_coords["label"],
            "destination": destination_coords["label"],
            "origin_coords": origin_coords,
            "destination_coords": destination_coords,
            "routes": route_result["routes"],
            "limitations": route_result["limitations"],
        }
    )


@api_view(["POST"])
def route_weather_view(request):
    """Sample checkpoints along routes and fetch Open-Meteo hourly weather forecasts."""
    data = request.data if isinstance(request.data, dict) else {}
    routes = data.get("routes")
    departure_iso = data.get("departure_datetime")
    raw_interval = data.get("interval_miles", 25)

    if not isinstance(routes, list) or not routes:
        return Response(
            {"error": "A non-empty list of routes is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        interval_miles = int(raw_interval)
        if interval_miles not in (10, 25, 50):
            raise ValueError("Sampling interval must be 10, 25, or 50 miles.")
    except (TypeError, ValueError) as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    try:
        departure_dt = parse_departure_datetime(str(departure_iso or ""))
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    routes_with_checkpoints = []
    for route in routes:
        coords = route.get("geometry", {}).get("coordinates", [])
        if not coords:
            return Response(
                {"error": f"Route {route.get('id', '?')} has empty geometry."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        checkpoints = generate_route_checkpoints(
            coordinates=coords,
            total_distance_miles=float(route.get("distance_miles", 0.0)),
            total_duration_seconds=float(route.get("duration_seconds", 0.0)),
            departure_dt=departure_dt,
            interval_miles=interval_miles,
        )
        routes_with_checkpoints.append({**route, "checkpoints": checkpoints})

    weather_result = enrich_routes_with_weather(routes_with_checkpoints)
    return Response(
        {
            "departure_utc": departure_dt.isoformat(),
            "interval_miles": interval_miles,
            **weather_result,
        }
    )


@api_view(["POST"])
def analyze_risks_view(request):
    """Classify weather & cargo load risk at each checkpoint and summarize per route."""
    data = request.data if isinstance(request.data, dict) else {}
    routes = data.get("routes")
    raw_weight = data.get("load_weight")

    if not isinstance(routes, list) or not routes:
        return Response(
            {"error": "A non-empty list of routes with checkpoints is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        load_weight_lb = float(raw_weight)
        if load_weight_lb < 0 or load_weight_lb > 200000:
            raise ValueError("Load weight must be between 0 and 200,000 lb.")
    except (TypeError, ValueError):
        return Response(
            {"error": "Valid numeric load_weight (0 - 200,000 lb) is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    analyzed = [analyze_route_risk(route, load_weight_lb) for route in routes]
    return Response(
        {
            "load_weight_lb": load_weight_lb,
            "routes": analyzed,
        }
    )


@api_view(["POST"])
def recommend_route_view(request):
    """Rank analyzed routes lexicographically and return the safest recommendation."""
    data = request.data if isinstance(request.data, dict) else {}
    routes = data.get("routes")

    if not isinstance(routes, list) or not routes:
        return Response(
            {"error": "A non-empty list of analyzed routes is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    for route in routes:
        if "risk_summary" not in route:
            return Response(
                {
                    "error": (
                        f"Route {route.get('id', '?')} is missing 'risk_summary'. "
                        "Call /api/analyze/ first."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

    recommendation = recommend_safest_route(routes)
    return Response(recommendation)
