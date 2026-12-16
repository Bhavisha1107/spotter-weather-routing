# Spotter — Weather-Aware Truck Routing System

A full-stack **React + Django** logistics application that helps truck drivers and dispatchers choose the safest, most efficient Heavy Goods Vehicle (HGV) route by evaluating hourly weather forecasts, cargo load weight, and travel duration along every route corridor.

---

## Key Features

- **Up to 3 Real HGV Routes:** Geocodes origin and destination via OpenRouteService Pelias and generates up to 3 Heavy-Goods-Vehicle (`driving-hgv`) route alternatives.
- **Interval Weather Checkpoints & ETA Matching:** Samples checkpoints every **10, 25, or 50 miles**, calculates each checkpoint's exact Estimated Time of Arrival (ETA) from departure date/time and route duration, and fetches hourly forecasts from **Open-Meteo** (`wind_speed_10m` in mph, `rain` in in/hr, `snowfall` in in/hr).
- **Exact Risk & Cargo Load Rules:** Classifies Wind, Rain, and Snow into 5 risk tiers (`Low`, `Moderate`, `High`, `Severe`, `No Travel`) and applies cargo load escalations (`> 30,000 lb` and `> 40,000 lb`). The highest applicable risk governs each checkpoint.
- **Lexicographic Safest Route Recommendation:** Ranks routes strictly by:
  1. Fewest Severe-risk miles
  2. Fewest High-risk miles
  3. Lowest average weather risk score
  4. Shortest estimated travel duration
  Routes containing `No Travel` conditions are flagged unsafe and never recommended as safe.
- **Interactive Map & Canvas Weather Heatmap:** Built with React Leaflet + a custom HTML5 Canvas corridor heatmap layer, risk-colored checkpoint markers, detailed popups, and automatic map `fitBounds` on route selection.
- **0–48 Hour Forecast Time Slider:** Scrub or play through the next 0–48 hours of real hourly forecast data to inspect how weather hazards evolve across the corridor—updating checkpoint markers, heatmap, summaries, and route recommendations in real time.

---

## Technology Stack

- **Frontend:** React 19, Vite, JavaScript, HTML5/CSS3, Axios, React Leaflet, Leaflet, Lucide React
- **Backend:** Python 3.11+, Django 5, Django REST Framework, django-cors-headers, Requests, python-dotenv
- **External APIs:**
  - OpenRouteService (`https://api.heigit.org/pelias/v1/search` & `https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson`)
  - Open-Meteo Hourly Forecast API (`https://api.open-meteo.com/v1/forecast`)

---

## Weather & Load Risk Rules

| Condition | Low (1) | Moderate (2) | High (3) | Severe (4) | No Travel (5) |
|---|---|---|---|---|---|
| **Wind Speed** | `< 25 mph` | `25–34 mph` | `35–44 mph` | `45–54 mph` | `≥ 55 mph` |
| **Rainfall Intensity** | `< 0.10 in/hr` | `0.10 to < 0.25 in/hr` | `0.25 to < 0.50 in/hr` | `0.50–1.00 in/hr` | `> 1.00 in/hr` |
| **Snowfall Intensity** | `< 0.5 in/hr` | `0.5 to < 1.0 in/hr` | `1.0 to < 2.0 in/hr` | `2.0–3.0 in/hr` | `> 3.0 in/hr` |

### Load Weight Rules
- Wind `≥ 55 mph` → **No Travel** for any load.
- Wind `45–54 mph` with load `> 30,000 lb` → **No Travel**.
- Wind `35–44 mph` with load `> 40,000 lb` → **Severe**.

---

## Project Structure

```text
Spotter-Weather-Routing/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── manage.py
│   ├── requirements.txt
│   ├── config/
│   │   ├── settings.py
│   │   └── urls.py
│   └── routing/
│       ├── urls.py
│       ├── views.py
│       ├── tests.py
│       └── services/
│           ├── geocoding_routing.py
│           ├── checkpoints.py
│           ├── weather_client.py
│           ├── risk_engine.py
│           └── recommender.py
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    └── src/
        ├── App.jsx
        ├── App.css
        ├── api/client.js
        ├── utils/riskEngine.js
        └── components/
            ├── Sidebar.jsx
            ├── RouteForm.jsx
            ├── RecommendationBanner.jsx
            ├── RouteMap.jsx
            ├── CorridorHeatmapLayer.jsx
            ├── TimeSliderBar.jsx
            ├── RouteComparisonCards.jsx
            ├── WeatherAnalysisView.jsx
            ├── RouteHistoryView.jsx
            └── SettingsView.jsx
```

---

## Setup & Installation

### 1. Backend Setup (Django)

```bash
# From project root
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
# source venv/bin/activate

pip install -r backend/requirements.txt
```

Create `backend/.env` based on `backend/.env.example`:

```env
ORS_API_KEY=your_openrouteservice_api_key_here
DJANGO_DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Run migrations, unit tests, and start the backend server:

```bash
cd backend
python manage.py migrate
python manage.py test routing -v 2
python manage.py runserver 8000
```

### 2. Frontend Setup (React + Vite)

```bash
cd frontend
npm install
```

Optionally copy `frontend/.env.example` to `frontend/.env` if your backend runs on a non-default URL:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000/api
```

Start the development server:

```bash
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## Backend API Documentation

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/` | Health check (`status`, `ors_configured`, `weather_provider`). |
| `POST` | `/api/routes/` | Geocodes `origin` & `destination` and generates up to 3 HGV routes. |
| `POST` | `/api/weather/` | Samples checkpoints (`interval_miles`: `10`, `25`, `50`) at `departure_datetime` and fetches Open-Meteo hourly weather (ETA + 0–48h `slider_series`). |
| `POST` | `/api/analyze/` | Classifies checkpoint risks using wind/rain/snow + `load_weight` (lbs) and calculates per-route metrics. |
| `POST` | `/api/recommend/` | Ranks analyzed routes lexicographically and selects the safest route (excluding `No Travel` routes). |

### External API Limitation Note
OpenRouteService's `alternative_routes` parameter enforces a `100 km` approximated route distance limit (`error code 2004`). For long-haul trucking corridors exceeding `90 km`, Spotter automatically generates up to 3 real `driving-hgv` corridor routes using ORS `recommended`, `shortest`, toll-avoidance, and perpendicular corridor via-points with road-snapping radiuses, without fabricating geometry.

---

## Production Deployment

### Backend (Render)
1. Push this repository to GitHub (verify `.env` is ignored).
2. On [Render](https://render.com), create a **New Web Service** (or import via `render.yaml`) with Root Directory `backend`.
3. Build Command: `pip install -r requirements.txt && python manage.py migrate`
4. Start Command: `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT --workers 2 --timeout 90`
5. Set environment variables:
   - `ORS_API_KEY`: Your OpenRouteService API key
   - `DJANGO_SECRET_KEY`: Strong random secret
   - `DJANGO_DEBUG`: `False`
   - `ALLOWED_HOSTS`: `<your-render-service>.onrender.com`
   - `CORS_ALLOWED_ORIGINS`: `https://<your-vercel-app>.vercel.app`

### Frontend (Vercel)
1. On [Vercel](https://vercel.com), import the GitHub repo and set Root Directory to `frontend`.
2. Add environment variable `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api`.
3. Deploy — `frontend/vercel.json` handles SPA routing automatically.

