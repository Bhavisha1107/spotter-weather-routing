"""Comprehensive tests for Spotter risk rules, checkpoints, recommender, and API views."""

from datetime import datetime, timezone
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from .services.checkpoints import generate_route_checkpoints
from .services.recommender import recommend_safest_route
from .services.risk_engine import (
    analyze_route_risk,
    assess_checkpoint_risk,
    classify_rain_risk,
    classify_snow_risk,
    classify_wind_risk,
)
from .services.weather_client import _parse_met_no_payload, enrich_routes_with_weather


class RiskThresholdsTests(TestCase):
    def test_wind_thresholds(self):
        self.assertEqual(classify_wind_risk(24.9), ("Low", 1))
        self.assertEqual(classify_wind_risk(25.0), ("Moderate", 2))
        self.assertEqual(classify_wind_risk(34.9), ("Moderate", 2))
        self.assertEqual(classify_wind_risk(35.0), ("High", 3))
        self.assertEqual(classify_wind_risk(44.9), ("High", 3))
        self.assertEqual(classify_wind_risk(45.0), ("Severe", 4))
        self.assertEqual(classify_wind_risk(54.9), ("Severe", 4))
        self.assertEqual(classify_wind_risk(55.0), ("No Travel", 5))

    def test_rain_thresholds(self):
        self.assertEqual(classify_rain_risk(0.09), ("Low", 1))
        self.assertEqual(classify_rain_risk(0.10), ("Moderate", 2))
        self.assertEqual(classify_rain_risk(0.24), ("Moderate", 2))
        self.assertEqual(classify_rain_risk(0.25), ("High", 3))
        self.assertEqual(classify_rain_risk(0.49), ("High", 3))
        self.assertEqual(classify_rain_risk(0.50), ("Severe", 4))
        self.assertEqual(classify_rain_risk(1.00), ("Severe", 4))
        self.assertEqual(classify_rain_risk(1.01), ("No Travel", 5))

    def test_snow_thresholds(self):
        self.assertEqual(classify_snow_risk(0.49), ("Low", 1))
        self.assertEqual(classify_snow_risk(0.50), ("Moderate", 2))
        self.assertEqual(classify_snow_risk(0.99), ("Moderate", 2))
        self.assertEqual(classify_snow_risk(1.00), ("High", 3))
        self.assertEqual(classify_snow_risk(1.99), ("High", 3))
        self.assertEqual(classify_snow_risk(2.00), ("Severe", 4))
        self.assertEqual(classify_snow_risk(3.00), ("Severe", 4))
        self.assertEqual(classify_snow_risk(3.01), ("No Travel", 5))

    def test_load_weight_escalations(self):
        # 45-54 mph + > 30,000 lb -> No Travel
        res_heavy = assess_checkpoint_risk(
            {"available": True, "wind_mph": 48.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=35000,
        )
        self.assertEqual(res_heavy["risk_level"], "No Travel")
        self.assertEqual(res_heavy["risk_score"], 5)
        self.assertTrue(res_heavy["load_escalated"])

        # 45-54 mph + <= 30,000 lb -> Severe (not escalated)
        res_light = assess_checkpoint_risk(
            {"available": True, "wind_mph": 48.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=30000,
        )
        self.assertEqual(res_light["risk_level"], "Severe")
        self.assertFalse(res_light["load_escalated"])

        # 35-44 mph + > 40,000 lb -> Severe
        res_42k = assess_checkpoint_risk(
            {"available": True, "wind_mph": 38.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=42000,
        )
        self.assertEqual(res_42k["risk_level"], "Severe")
        self.assertTrue(res_42k["load_escalated"])

        # >= 55 mph -> No Travel even at 0 lb
        res_55 = assess_checkpoint_risk(
            {"available": True, "wind_mph": 55.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
            load_weight_lb=0,
        )
        self.assertEqual(res_55["risk_level"], "No Travel")

    def test_highest_risk_governs_and_unavailable_not_fabricated(self):
        res = assess_checkpoint_risk(
            {"available": True, "wind_mph": 10.0, "rain_in_hr": 0.0, "snow_in_hr": 2.5},
            load_weight_lb=15000,
        )
        self.assertEqual(res["risk_level"], "Severe")

        unavail = assess_checkpoint_risk({"available": False}, load_weight_lb=20000)
        self.assertEqual(unavail["risk_level"], "Unavailable")
        self.assertIsNone(unavail["risk_score"])


class CheckpointGenerationTests(TestCase):
    def test_checkpoints_interval_and_eta_interpolation(self):
        # Straight line roughly ~100 miles along equator
        coords = [[0.0, 0.0], [1.45, 0.0]]
        dep = datetime(2026, 12, 17, 8, 0, tzinfo=timezone.utc)
        cps = generate_route_checkpoints(
            coordinates=coords,
            total_distance_miles=100.0,
            total_duration_seconds=7200.0,  # 2 hours
            departure_dt=dep,
            interval_miles=25,
        )
        # 0, 25, 50, 75, 100
        self.assertEqual([cp["mile_marker"] for cp in cps], [0.0, 25.0, 50.0, 75.0, 100.0])
        self.assertAlmostEqual(sum(cp["segment_miles"] for cp in cps), 100.0, places=2)
        self.assertEqual(cps[2]["travel_hours_from_start"], 1.0)
        self.assertEqual(cps[2]["eta_utc"], "2026-12-17T09:00:00+00:00")


class RecommendationTests(TestCase):
    def _make_route(self, rid, dur_s, cps):
        raw = {
            "id": rid,
            "name": f"Route {rid}",
            "distance_miles": sum(c["segment_miles"] for c in cps),
            "duration_seconds": dur_s,
            "duration_hours": round(dur_s / 3600.0, 2),
            "checkpoints": cps,
        }
        return analyze_route_risk(raw, load_weight_lb=20000)

    def test_lexicographic_priority_and_no_travel_exclusion(self):
        low_w = {"available": True, "wind_mph": 10, "rain_in_hr": 0, "snow_in_hr": 0}
        high_w = {"available": True, "wind_mph": 38, "rain_in_hr": 0, "snow_in_hr": 0}
        sev_w = {"available": True, "wind_mph": 48, "rain_in_hr": 0, "snow_in_hr": 0}
        no_w = {"available": True, "wind_mph": 60, "rain_in_hr": 0, "snow_in_hr": 0}

        # Route 1: fastest, but has Severe miles
        r1 = self._make_route(1, 3600, [
            {"segment_miles": 25.0, "weather": sev_w},
            {"segment_miles": 25.0, "weather": low_w},
        ])
        # Route 2: slower, 0 Severe miles, 25 High miles -> safer than R1
        r2 = self._make_route(2, 5400, [
            {"segment_miles": 25.0, "weather": high_w},
            {"segment_miles": 25.0, "weather": low_w},
        ])
        # Route 3: has No Travel -> must be unsafe
        r3 = self._make_route(3, 3000, [
            {"segment_miles": 25.0, "weather": no_w},
            {"segment_miles": 25.0, "weather": low_w},
        ])

        rec = recommend_safest_route([r1, r2, r3])
        self.assertEqual(rec["recommended_route_id"], 2)
        self.assertFalse(rec["all_routes_unsafe"])
        statuses = {r["id"]: r["recommendation_status"] for r in rec["routes"]}
        self.assertEqual(statuses[2], "Recommended (Safest)")
        self.assertEqual(statuses[1], "Alternative")
        self.assertEqual(statuses[3], "Unsafe - No Travel")

    def test_all_routes_no_travel_never_recommends_safe(self):
        no_w = {"available": True, "wind_mph": 60, "rain_in_hr": 0, "snow_in_hr": 0}
        r1 = self._make_route(1, 3600, [{"segment_miles": 25.0, "weather": no_w}])
        r2 = self._make_route(2, 4200, [{"segment_miles": 25.0, "weather": no_w}])

        rec = recommend_safest_route([r1, r2])
        self.assertIsNone(rec["recommended_route_id"])
        self.assertTrue(rec["all_routes_unsafe"])


class ApiEndpointsTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_status_endpoint(self):
        resp = self.client.get("/api/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "online")

    def test_routes_validation(self):
        resp = self.client.post("/api/routes/", {"origin": "", "destination": ""}, format="json")
        self.assertEqual(resp.status_code, 400)

    def test_analyze_and_recommend_pipeline(self):
        routes_payload = [
            {
                "id": 1,
                "name": "Route 1",
                "distance_miles": 50.0,
                "duration_seconds": 3600,
                "checkpoints": [
                    {
                        "checkpoint_number": 1,
                        "segment_miles": 25.0,
                        "weather": {
                            "available": True,
                            "wind_mph": 15.0,
                            "rain_in_hr": 0.0,
                            "snow_in_hr": 0.0,
                        },
                    },
                    {
                        "checkpoint_number": 2,
                        "segment_miles": 25.0,
                        "weather": {
                            "available": True,
                            "wind_mph": 40.0,
                            "rain_in_hr": 0.0,
                            "snow_in_hr": 0.0,
                        },
                    },
                ],
            }
        ]
        analyze_resp = self.client.post(
            "/api/analyze/",
            {"routes": routes_payload, "load_weight": 45000},
            format="json",
        )
        self.assertEqual(analyze_resp.status_code, 200)
        analyzed = analyze_resp.json()["routes"]
        # 40 mph + 45,000 lb -> Severe!
        self.assertEqual(analyzed[0]["risk_summary"]["severe_risk_miles"], 25.0)

        rec_resp = self.client.post(
            "/api/recommend/",
            {"routes": analyzed},
            format="json",
        )
        self.assertEqual(rec_resp.status_code, 200)
        self.assertEqual(rec_resp.json()["recommended_route_id"], 1)


class WeatherFallbackTests(TestCase):
    def test_met_no_parser_and_open_meteo_429_fallback(self):
        base = datetime(2026, 12, 17, 17, 0, tzinfo=timezone.utc)
        met_payload = {
            "properties": {
                "timeseries": [
                    {
                        "time": "2026-12-17T17:00:00Z",
                        "data": {
                            "instant": {
                                "details": {
                                    "air_temperature": 1.0,
                                    "wind_speed": 10.0,
                                }
                            },
                            "next_1_hours": {
                                "summary": {"symbol_code": "rain"},
                                "details": {"precipitation_amount": 2.54},
                            },
                        },
                    }
                ]
            }
        }
        parsed = _parse_met_no_payload(met_payload)
        slot = parsed["by_iso"]["2026-12-17T17:00:00+00:00"]
        self.assertAlmostEqual(slot["wind_mph"], 22.37, places=1)
        self.assertAlmostEqual(slot["rain_in_hr"], 0.1, places=2)
        self.assertEqual(slot["snow_in_hr"], 0.0)

        routes = [
            {
                "id": 1,
                "checkpoints": [
                    {
                        "checkpoint_number": 1,
                        "lat": 41.88,
                        "lng": -87.63,
                        "eta_utc": "2026-12-17T17:00:00+00:00",
                    }
                ],
            }
        ]
        with patch(
            "routing.services.weather_client._fetch_open_meteo_batch",
            return_value={(41.88, -87.63): {"error": "429 rate limit"}},
        ), patch(
            "routing.services.weather_client._fetch_met_no_single",
            return_value=parsed,
        ):
            res = enrich_routes_with_weather(routes, slider_base_utc=base)

        cp_weather = res["routes"][0]["checkpoints"][0]["weather"]
        self.assertTrue(cp_weather["available"])
        self.assertAlmostEqual(cp_weather["wind_mph"], 22.37, places=1)
        self.assertIsNotNone(res["routes"][0]["checkpoints"][0]["slider_series"][0])
