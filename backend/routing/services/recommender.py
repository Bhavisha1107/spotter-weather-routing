"""Lexicographic route safety ranking and recommendation engine."""

from typing import Any


def _format_duration(seconds: float) -> str:
    total_mins = int(round(seconds / 60.0))
    hours, mins = divmod(total_mins, 60)
    if hours <= 0:
        return f"{mins}m"
    return f"{hours}h {mins:02d}m"


def _route_sort_key(route: dict[str, Any]) -> tuple[Any, ...]:
    """
    Lexicographic comparison priority:
      0. Forecast availability & No-Travel exclusion (safe routes ahead of No-Travel)
      1. Fewest Severe-risk miles
      2. Fewest High-risk miles
      3. Lowest average weather risk score
      4. Shortest estimated travel duration
    """
    summary = route.get("risk_summary", {})
    has_forecast = summary.get("has_sufficient_forecast", False)
    has_no_travel = summary.get("has_no_travel", False)
    avg_score = summary.get("average_risk_score")

    return (
        0 if has_forecast else 1,
        1 if has_no_travel else 0,
        float(summary.get("no_travel_miles", 0.0)),
        float(summary.get("severe_risk_miles", 0.0)),
        float(summary.get("high_risk_miles", 0.0)),
        float(avg_score) if avg_score is not None else 999.0,
        float(route.get("duration_seconds", 0.0)),
    )


def recommend_safest_route(analyzed_routes: list[dict[str, Any]]) -> dict[str, Any]:
    """Rank analyzed routes lexicographically and explain the recommendation."""
    if not analyzed_routes:
        return {
            "routes": [],
            "recommended_route_id": None,
            "all_routes_unsafe": False,
            "recommendation_reason": "No routes available to evaluate.",
        }

    ranked = sorted(analyzed_routes, key=_route_sort_key)

    any_safe = any(
        r["risk_summary"].get("has_sufficient_forecast")
        and not r["risk_summary"].get("has_no_travel")
        for r in ranked
    )
    all_unsafe = all(r["risk_summary"].get("has_no_travel") for r in ranked)

    recommended_id = None
    final_routes: list[dict[str, Any]] = []

    for rank_idx, route in enumerate(ranked, start=1):
        summary = route["risk_summary"]
        has_no_travel = summary.get("has_no_travel", False)
        has_forecast = summary.get("has_sufficient_forecast", False)

        if has_no_travel:
            status = "Unsafe - No Travel"
            is_rec = False
        elif not has_forecast:
            status = "Forecast Unavailable"
            is_rec = False
        elif rank_idx == 1 and any_safe:
            status = "Recommended (Safest)"
            is_rec = True
            recommended_id = route["id"]
        else:
            status = "Alternative"
            is_rec = False

        final_routes.append(
            {
                **route,
                "rank": rank_idx,
                "is_recommended": is_rec,
                "recommendation_status": status,
            }
        )

    top = final_routes[0]
    top_sum = top["risk_summary"]
    top_dur = _format_duration(float(top.get("duration_seconds", 0.0)))

    if all_unsafe:
        reason = (
            "WARNING: All available routes encounter No-Travel weather conditions. "
            "No route can be recommended as safe; consider delaying departure or rerouting. "
            f"Lowest-exposure option is {top['name']} with "
            f"{top_sum['no_travel_checkpoints']} No-Travel checkpoint(s) and "
            f"{top_sum['severe_risk_miles']} Severe-risk miles."
        )
    elif recommended_id is not None:
        avg_str = (
            f"{top_sum['average_risk_score']:.2f}"
            if top_sum["average_risk_score"] is not None
            else "N/A"
        )
        reason = (
            f"{top['name']} is recommended as the safest route based on priority rules: "
            f"{top_sum['severe_risk_miles']} Severe-risk miles, "
            f"{top_sum['high_risk_miles']} High-risk miles, "
            f"average risk score {avg_str}/5.00, and travel time {top_dur}."
        )
        no_travel_alts = [
            r["name"]
            for r in final_routes[1:]
            if r["risk_summary"].get("has_no_travel")
        ]
        if no_travel_alts:
            reason += (
                f" Excluded unsafe route(s) with No-Travel conditions: "
                f"{', '.join(no_travel_alts)}."
            )
    else:
        reason = (
            "Hourly forecast data is unavailable for the requested departure window, "
            "so a weather-based safety recommendation could not be confirmed."
        )

    return {
        "routes": final_routes,
        "recommended_route_id": recommended_id,
        "all_routes_unsafe": all_unsafe,
        "recommendation_reason": reason,
    }
