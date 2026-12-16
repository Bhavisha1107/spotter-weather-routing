"""Weather and truck-load risk classification engine."""

from typing import Any

RISK_SCORES: dict[str, int] = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
}

SCORE_TO_RISK: dict[int, str] = {score: level for level, score in RISK_SCORES.items()}


def classify_wind_risk(wind_mph: float) -> tuple[str, int]:
    """Classify base wind speed (mph) into 5 risk categories."""
    if wind_mph >= 55.0:
        return ("No Travel", 5)
    if wind_mph >= 45.0:
        return ("Severe", 4)
    if wind_mph >= 35.0:
        return ("High", 3)
    if wind_mph >= 25.0:
        return ("Moderate", 2)
    return ("Low", 1)


def classify_rain_risk(rain_in_hr: float) -> tuple[str, int]:
    """Classify rainfall intensity (inches/hour) into 5 risk categories."""
    if rain_in_hr > 1.00:
        return ("No Travel", 5)
    if rain_in_hr >= 0.50:
        return ("Severe", 4)
    if rain_in_hr >= 0.25:
        return ("High", 3)
    if rain_in_hr >= 0.10:
        return ("Moderate", 2)
    return ("Low", 1)


def classify_snow_risk(snow_in_hr: float) -> tuple[str, int]:
    """Classify snowfall intensity (inches/hour) into 5 risk categories."""
    if snow_in_hr > 3.0:
        return ("No Travel", 5)
    if snow_in_hr >= 2.0:
        return ("Severe", 4)
    if snow_in_hr >= 1.0:
        return ("High", 3)
    if snow_in_hr >= 0.5:
        return ("Moderate", 2)
    return ("Low", 1)


def apply_load_weight_rules(
    wind_mph: float, base_wind_score: int, load_weight_lb: float
) -> tuple[str, int, str | None]:
    """
    Apply truck cargo load weight rules to wind risk:
      - >= 55 mph: No Travel for any load
      - 45-54 mph (45 <= w < 55) + load > 30,000 lb -> No Travel
      - 35-44 mph (35 <= w < 45) + load > 40,000 lb -> Severe
    """
    if wind_mph >= 55.0:
        return (
            "No Travel",
            5,
            f"Extreme wind ({wind_mph:.1f} mph >= 55 mph) forces No Travel for all loads.",
        )

    if 45.0 <= wind_mph < 55.0 and load_weight_lb > 30000.0:
        return (
            "No Travel",
            5,
            (
                f"Load escalation: Wind {wind_mph:.1f} mph (45-54 mph) with "
                f"{load_weight_lb:,.0f} lb load (>30,000 lb) escalates risk to No Travel."
            ),
        )

    if 35.0 <= wind_mph < 45.0 and load_weight_lb > 40000.0:
        return (
            "Severe",
            4,
            (
                f"Load escalation: Wind {wind_mph:.1f} mph (35-44 mph) with "
                f"{load_weight_lb:,.0f} lb load (>40,000 lb) escalates risk to Severe."
            ),
        )

    return (SCORE_TO_RISK[base_wind_score], base_wind_score, None)


def assess_checkpoint_risk(
    weather: dict[str, Any] | None, load_weight_lb: float
) -> dict[str, Any]:
    """Evaluate overall checkpoint risk from wind, rain, snow, and truck load weight."""
    if not weather or not weather.get("available"):
        reason = (
            weather.get("unavailable_reason")
            if isinstance(weather, dict) and weather.get("unavailable_reason")
            else "Hourly weather forecast unavailable for this checkpoint."
        )
        return {
            "available": False,
            "risk_level": "Unavailable",
            "risk_score": None,
            "wind_risk": "Unavailable",
            "rain_risk": "Unavailable",
            "snow_risk": "Unavailable",
            "load_escalated": False,
            "risk_explanation": reason,
        }

    wind_mph = float(weather["wind_mph"])
    rain_in_hr = float(weather["rain_in_hr"])
    snow_in_hr = float(weather["snow_in_hr"])

    base_wind_level, base_wind_score = classify_wind_risk(wind_mph)
    adj_wind_level, adj_wind_score, load_note = apply_load_weight_rules(
        wind_mph, base_wind_score, float(load_weight_lb)
    )
    rain_level, rain_score = classify_rain_risk(rain_in_hr)
    snow_level, snow_score = classify_snow_risk(snow_in_hr)

    # Highest applicable risk governs; lower measurements never override higher ones
    overall_score = max(adj_wind_score, rain_score, snow_score)
    overall_level = SCORE_TO_RISK[overall_score]

    reasons: list[str] = []
    if load_note:
        reasons.append(load_note)
    elif adj_wind_score == overall_score and adj_wind_score > 1:
        reasons.append(f"Wind {wind_mph:.1f} mph ({adj_wind_level} risk)")

    if rain_score == overall_score and rain_score > 1:
        reasons.append(f"Rainfall {rain_in_hr:.2f} in/hr ({rain_level} risk)")

    if snow_score == overall_score and snow_score > 1:
        reasons.append(f"Snowfall {snow_in_hr:.2f} in/hr ({snow_level} risk)")

    if not reasons:
        reasons.append(
            f"Favorable conditions: Wind {wind_mph:.1f} mph, "
            f"Rain {rain_in_hr:.2f} in/hr, Snow {snow_in_hr:.2f} in/hr."
        )

    return {
        "available": True,
        "risk_level": overall_level,
        "risk_score": overall_score,
        "wind_risk": adj_wind_level,
        "base_wind_risk": base_wind_level,
        "rain_risk": rain_level,
        "snow_risk": snow_level,
        "load_escalated": load_note is not None,
        "risk_explanation": " ".join(reasons),
    }


def analyze_route_risk(
    route: dict[str, Any], load_weight_lb: float
) -> dict[str, Any]:
    """Classify all checkpoints on a route and compute route-level risk summary."""
    analyzed_checkpoints: list[dict[str, Any]] = []

    counts = {
        "Low": 0,
        "Moderate": 0,
        "High": 0,
        "Severe": 0,
        "No Travel": 0,
        "Unavailable": 0,
    }
    miles_by_risk = {
        "Low": 0.0,
        "Moderate": 0.0,
        "High": 0.0,
        "Severe": 0.0,
        "No Travel": 0.0,
        "Unavailable": 0.0,
    }
    score_sum = 0
    available_count = 0
    highest_score = 0

    for cp in route.get("checkpoints", []):
        assessment = assess_checkpoint_risk(cp.get("weather"), load_weight_lb)
        level = assessment["risk_level"]
        seg_miles = float(cp.get("segment_miles", 0.0))

        counts[level] = counts.get(level, 0) + 1
        miles_by_risk[level] = miles_by_risk.get(level, 0.0) + seg_miles

        if assessment["risk_score"] is not None:
            score_sum += assessment["risk_score"]
            available_count += 1
            if assessment["risk_score"] > highest_score:
                highest_score = assessment["risk_score"]

        analyzed_checkpoints.append({**cp, "risk": assessment})

    avg_score = (
        round(score_sum / available_count, 2) if available_count > 0 else None
    )
    highest_level = (
        SCORE_TO_RISK[highest_score] if highest_score > 0 else "Unavailable"
    )

    summary = {
        "total_checkpoints": len(analyzed_checkpoints),
        "available_checkpoints": available_count,
        "unavailable_checkpoints": counts["Unavailable"],
        "low_checkpoints": counts["Low"],
        "moderate_checkpoints": counts["Moderate"],
        "high_checkpoints": counts["High"],
        "severe_checkpoints": counts["Severe"],
        "no_travel_checkpoints": counts["No Travel"],
        "low_risk_miles": round(miles_by_risk["Low"], 2),
        "moderate_risk_miles": round(miles_by_risk["Moderate"], 2),
        "high_risk_miles": round(miles_by_risk["High"], 2),
        "severe_risk_miles": round(miles_by_risk["Severe"], 2),
        "no_travel_miles": round(miles_by_risk["No Travel"], 2),
        "average_risk_score": avg_score,
        "highest_risk_level": highest_level,
        "has_no_travel": counts["No Travel"] > 0,
        "has_sufficient_forecast": available_count > 0,
    }

    return {
        **route,
        "checkpoints": analyzed_checkpoints,
        "risk_summary": summary,
    }
