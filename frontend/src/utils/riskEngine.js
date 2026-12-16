export const RISK_META = {
  Low: {
    score: 1,
    color: "#22c55e",
    bg: "#dcfce7",
    text: "#166534",
    border: "#86efac",
  },
  Moderate: {
    score: 2,
    color: "#eab308",
    bg: "#fef9c3",
    text: "#854d0e",
    border: "#fde047",
  },
  High: {
    score: 3,
    color: "#f97316",
    bg: "#ffedd5",
    text: "#9a3412",
    border: "#fdba74",
  },
  Severe: {
    score: 4,
    color: "#ef4444",
    bg: "#fee2e2",
    text: "#991b1b",
    border: "#fca5a5",
  },
  "No Travel": {
    score: 5,
    color: "#7f1d1d",
    bg: "#fecaca",
    text: "#450a0a",
    border: "#b91c1c",
  },
  Unavailable: {
    score: null,
    color: "#64748b",
    bg: "#f1f5f9",
    text: "#475569",
    border: "#cbd5e1",
  },
};

const SCORE_TO_RISK = {
  1: "Low",
  2: "Moderate",
  3: "High",
  4: "Severe",
  5: "No Travel",
};

export function formatDurationSeconds(seconds) {
  const totalMins = Math.max(0, Math.round((seconds || 0) / 60));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours <= 0) return `${mins}m`;
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}

export function formatUtcTimestamp(isoStr) {
  if (!isoStr) return "Unavailable";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function classifyWindRisk(windMph) {
  if (windMph >= 55) return ["No Travel", 5];
  if (windMph >= 45) return ["Severe", 4];
  if (windMph >= 35) return ["High", 3];
  if (windMph >= 25) return ["Moderate", 2];
  return ["Low", 1];
}

function classifyRainRisk(rainInHr) {
  if (rainInHr > 1.0) return ["No Travel", 5];
  if (rainInHr >= 0.5) return ["Severe", 4];
  if (rainInHr >= 0.25) return ["High", 3];
  if (rainInHr >= 0.1) return ["Moderate", 2];
  return ["Low", 1];
}

function classifySnowRisk(snowInHr) {
  if (snowInHr > 3.0) return ["No Travel", 5];
  if (snowInHr >= 2.0) return ["Severe", 4];
  if (snowInHr >= 1.0) return ["High", 3];
  if (snowInHr >= 0.5) return ["Moderate", 2];
  return ["Low", 1];
}

function applyLoadWeightRules(windMph, baseWindScore, loadWeightLb) {
  if (windMph >= 55) {
    return [
      "No Travel",
      5,
      `Extreme wind (${windMph.toFixed(1)} mph >= 55 mph) forces No Travel for all loads.`,
    ];
  }
  if (windMph >= 45 && windMph < 55 && loadWeightLb > 30000) {
    return [
      "No Travel",
      5,
      `Load escalation: Wind ${windMph.toFixed(1)} mph (45-54 mph) with ${loadWeightLb.toLocaleString()} lb load (>30,000 lb) escalates risk to No Travel.`,
    ];
  }
  if (windMph >= 35 && windMph < 45 && loadWeightLb > 40000) {
    return [
      "Severe",
      4,
      `Load escalation: Wind ${windMph.toFixed(1)} mph (35-44 mph) with ${loadWeightLb.toLocaleString()} lb load (>40,000 lb) escalates risk to Severe.`,
    ];
  }
  return [SCORE_TO_RISK[baseWindScore], baseWindScore, null];
}

export function assessCheckpointRiskClient(weather, loadWeightLb) {
  if (!weather || !weather.available) {
    return {
      available: false,
      risk_level: "Unavailable",
      risk_score: null,
      wind_risk: "Unavailable",
      rain_risk: "Unavailable",
      snow_risk: "Unavailable",
      load_escalated: false,
      risk_explanation:
        weather?.unavailable_reason ||
        "Hourly forecast unavailable for this timestamp.",
    };
  }

  const windMph = Number(weather.wind_mph);
  const rainInHr = Number(weather.rain_in_hr);
  const snowInHr = Number(weather.snow_in_hr);

  const [baseWindLevel, baseWindScore] = classifyWindRisk(windMph);
  const [adjWindLevel, adjWindScore, loadNote] = applyLoadWeightRules(
    windMph,
    baseWindScore,
    Number(loadWeightLb)
  );
  const [rainLevel, rainScore] = classifyRainRisk(rainInHr);
  const [snowLevel, snowScore] = classifySnowRisk(snowInHr);

  const overallScore = Math.max(adjWindScore, rainScore, snowScore);
  const overallLevel = SCORE_TO_RISK[overallScore];

  const reasons = [];
  if (loadNote) {
    reasons.push(loadNote);
  } else if (adjWindScore === overallScore && adjWindScore > 1) {
    reasons.push(`Wind ${windMph.toFixed(1)} mph (${adjWindLevel} risk)`);
  }
  if (rainScore === overallScore && rainScore > 1) {
    reasons.push(`Rainfall ${rainInHr.toFixed(2)} in/hr (${rainLevel} risk)`);
  }
  if (snowScore === overallScore && snowScore > 1) {
    reasons.push(`Snowfall ${snowInHr.toFixed(2)} in/hr (${snowLevel} risk)`);
  }
  if (reasons.length === 0) {
    reasons.push(
      `Favorable conditions: Wind ${windMph.toFixed(1)} mph, Rain ${rainInHr.toFixed(2)} in/hr, Snow ${snowInHr.toFixed(2)} in/hr.`
    );
  }

  return {
    available: true,
    risk_level: overallLevel,
    risk_score: overallScore,
    wind_risk: adjWindLevel,
    base_wind_risk: baseWindLevel,
    rain_risk: rainLevel,
    snow_risk: snowLevel,
    load_escalated: loadNote !== null,
    risk_explanation: reasons.join(" "),
  };
}

function compareRoutesLexicographically(a, b) {
  const sa = a.risk_summary;
  const sb = b.risk_summary;

  const aAvail = sa.has_sufficient_forecast ? 0 : 1;
  const bAvail = sb.has_sufficient_forecast ? 0 : 1;
  if (aAvail !== bAvail) return aAvail - bAvail;

  const aNo = sa.has_no_travel ? 1 : 0;
  const bNo = sb.has_no_travel ? 1 : 0;
  if (aNo !== bNo) return aNo - bNo;

  if (sa.no_travel_miles !== sb.no_travel_miles) {
    return sa.no_travel_miles - sb.no_travel_miles;
  }
  if (sa.severe_risk_miles !== sb.severe_risk_miles) {
    return sa.severe_risk_miles - sb.severe_risk_miles;
  }
  if (sa.high_risk_miles !== sb.high_risk_miles) {
    return sa.high_risk_miles - sb.high_risk_miles;
  }

  const aAvg = sa.average_risk_score ?? 999;
  const bAvg = sb.average_risk_score ?? 999;
  if (aAvg !== bAvg) return aAvg - bAvg;

  return (a.duration_seconds || 0) - (b.duration_seconds || 0);
}

/**
 * Re-evaluate all routes at a specific 0-48h forecast slider offset without
 * making redundant API calls, keeping all summaries & rankings consistent.
 */
export function evaluateRoutesAtForecastHour(
  baseRoutes,
  forecastTimeline,
  hourOffset,
  loadWeightLb
) {
  if (!baseRoutes || baseRoutes.length === 0) {
    return {
      routes: [],
      recommended_route_id: null,
      all_routes_unsafe: false,
      recommendation_reason: "",
    };
  }

  const forecastIso = forecastTimeline?.[hourOffset] || null;

  const analyzed = baseRoutes.map((route) => {
    const counts = {
      Low: 0,
      Moderate: 0,
      High: 0,
      Severe: 0,
      "No Travel": 0,
      Unavailable: 0,
    };
    const milesByRisk = {
      Low: 0,
      Moderate: 0,
      High: 0,
      Severe: 0,
      "No Travel": 0,
      Unavailable: 0,
    };
    let scoreSum = 0;
    let availableCount = 0;
    let highestScore = 0;

    const checkpoints = (route.checkpoints || []).map((cp) => {
      const slot = cp.slider_series?.[hourOffset];
      const weather = slot
        ? {
            available: true,
            forecast_time_utc: forecastIso,
            wind_mph: slot[0],
            rain_in_hr: slot[1],
            snow_in_hr: slot[2],
            temperature_c: slot[3],
            weather_code: slot[4],
          }
        : {
            available: false,
            unavailable_reason:
              "Forecast unavailable for this checkpoint at the selected slider hour.",
          };

      const risk = assessCheckpointRiskClient(weather, loadWeightLb);
      const level = risk.risk_level;
      const segMiles = Number(cp.segment_miles || 0);

      counts[level] = (counts[level] || 0) + 1;
      milesByRisk[level] = (milesByRisk[level] || 0) + segMiles;

      if (risk.risk_score !== null) {
        scoreSum += risk.risk_score;
        availableCount += 1;
        if (risk.risk_score > highestScore) highestScore = risk.risk_score;
      }

      return {
        ...cp,
        weather,
        risk,
      };
    });

    const avgScore =
      availableCount > 0 ? Number((scoreSum / availableCount).toFixed(2)) : null;

    return {
      ...route,
      checkpoints,
      risk_summary: {
        total_checkpoints: checkpoints.length,
        available_checkpoints: availableCount,
        unavailable_checkpoints: counts.Unavailable,
        low_checkpoints: counts.Low,
        moderate_checkpoints: counts.Moderate,
        high_checkpoints: counts.High,
        severe_checkpoints: counts.Severe,
        no_travel_checkpoints: counts["No Travel"],
        low_risk_miles: Number(milesByRisk.Low.toFixed(2)),
        moderate_risk_miles: Number(milesByRisk.Moderate.toFixed(2)),
        high_risk_miles: Number(milesByRisk.High.toFixed(2)),
        severe_risk_miles: Number(milesByRisk.Severe.toFixed(2)),
        no_travel_miles: Number(milesByRisk["No Travel"].toFixed(2)),
        average_risk_score: avgScore,
        highest_risk_level:
          highestScore > 0 ? SCORE_TO_RISK[highestScore] : "Unavailable",
        has_no_travel: counts["No Travel"] > 0,
        has_sufficient_forecast: availableCount > 0,
      },
    };
  });

  const ranked = [...analyzed].sort(compareRoutesLexicographically);
  const anySafe = ranked.some(
    (r) =>
      r.risk_summary.has_sufficient_forecast && !r.risk_summary.has_no_travel
  );
  const allUnsafe = ranked.every((r) => r.risk_summary.has_no_travel);

  let recommendedId = null;
  const finalRoutes = ranked.map((route, idx) => {
    const rank = idx + 1;
    const { has_no_travel, has_sufficient_forecast } = route.risk_summary;
    let status = "Alternative";
    let isRec = false;

    if (has_no_travel) {
      status = "Unsafe - No Travel";
    } else if (!has_sufficient_forecast) {
      status = "Forecast Unavailable";
    } else if (rank === 1 && anySafe) {
      status = "Recommended (Safest)";
      isRec = true;
      recommendedId = route.id;
    }

    return {
      ...route,
      rank,
      is_recommended: isRec,
      recommendation_status: status,
    };
  });

  const top = finalRoutes[0];
  const topSum = top.risk_summary;
  let reason;
  if (allUnsafe) {
    reason = `WARNING: At +${hourOffset}h forecast, all routes encounter No-Travel conditions. Lowest exposure is ${top.name} (${topSum.no_travel_checkpoints} No-Travel checkpoint(s)).`;
  } else if (recommendedId !== null) {
    reason = `At +${hourOffset}h forecast, ${top.name} ranks safest (${topSum.severe_risk_miles} Severe mi, ${topSum.high_risk_miles} High mi, avg score ${topSum.average_risk_score?.toFixed(2) ?? "N/A"}/5.00, ${formatDurationSeconds(top.duration_seconds)}).`;
  } else {
    reason = `Forecast data is unavailable at +${hourOffset}h for the generated routes.`;
  }

  return {
    routes: finalRoutes,
    recommended_route_id: recommendedId,
    all_routes_unsafe: allUnsafe,
    recommendation_reason: reason,
  };
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.7613;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Sample dense corridor points (~every 3 miles) along the selected route polyline
 * and interpolate checkpoint risk scores for smooth canvas heatmap rendering.
 */
export function buildCorridorHeatPoints(route) {
  const coords = route?.geometry?.coordinates || [];
  const checkpoints = route?.checkpoints || [];
  if (coords.length === 0 || checkpoints.length === 0) return [];

  const availableCps = checkpoints.filter(
    (cp) => cp.risk?.risk_score !== null && cp.risk?.risk_score !== undefined
  );
  if (availableCps.length === 0) return [];

  // Build cumulative mile markers for polyline vertices
  const rawMiles = [0];
  for (let i = 1; i < coords.length; i++) {
    rawMiles.push(
      rawMiles[i - 1] +
        haversineMiles(
          coords[i - 1][1],
          coords[i - 1][0],
          coords[i][1],
          coords[i][0]
        )
    );
  }
  const polyTotal = rawMiles[rawMiles.length - 1] || 1;
  const routeMiles = route.distance_miles || polyTotal;
  const scale = routeMiles / polyTotal;

  // Pick vertices roughly every ~3 miles (max ~350 points for 60fps canvas speed)
  const minSpacingMiles = Math.max(2.5, routeMiles / 320);
  const samples = [];
  let lastAddedMile = -Infinity;

  for (let i = 0; i < coords.length; i++) {
    const mile = rawMiles[i] * scale;
    if (
      i === 0 ||
      i === coords.length - 1 ||
      mile - lastAddedMile >= minSpacingMiles
    ) {
      lastAddedMile = mile;

      // Find nearest bracketing checkpoints to interpolate risk score smoothly
      let prevCp = availableCps[0];
      let nextCp = availableCps[availableCps.length - 1];
      for (let c = 0; c < availableCps.length; c++) {
        if (availableCps[c].mile_marker <= mile) prevCp = availableCps[c];
        if (availableCps[c].mile_marker >= mile) {
          nextCp = availableCps[c];
          break;
        }
      }

      let score = prevCp.risk.risk_score;
      const span = nextCp.mile_marker - prevCp.mile_marker;
      if (span > 0.01) {
        const t = Math.max(0, Math.min(1, (mile - prevCp.mile_marker) / span));
        score = prevCp.risk.risk_score * (1 - t) + nextCp.risk.risk_score * t;
      }

      samples.push({
        lat: coords[i][1],
        lng: coords[i][0],
        score,
      });
    }
  }

  return samples;
}
