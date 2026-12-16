from django.urls import path
from . import views

urlpatterns = [
    path("", views.api_status, name="api_status"),
    path("routes/", views.generate_routes_view, name="generate_routes"),
    path("weather/", views.route_weather_view, name="route_weather"),
    path("analyze/", views.analyze_risks_view, name="analyze_risks"),
    path("recommend/", views.recommend_route_view, name="recommend_route"),
]
