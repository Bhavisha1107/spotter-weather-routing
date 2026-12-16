import { useEffect } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";

/**
 * Interpolates RGBA heatmap color from continuous risk score [1.0 .. 5.0]:
 *   1 = Low (Green), 2 = Moderate (Yellow), 3 = High (Orange),
 *   4 = Severe (Red), 5 = No Travel (Dark Red)
 */
function scoreToRgba(score, alpha) {
  const stops = [
    [1.0, [34, 197, 94]],
    [2.0, [234, 179, 8]],
    [3.0, [249, 115, 22]],
    [4.0, [239, 68, 68]],
    [5.0, [127, 29, 29]],
  ];

  const clamped = Math.max(1.0, Math.min(5.0, score));
  for (let i = 0; i < stops.length - 1; i++) {
    const [s0, c0] = stops[i];
    const [s1, c1] = stops[i + 1];
    if (clamped >= s0 && clamped <= s1) {
      const t = (clamped - s0) / (s1 - s0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * t);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * t);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * t);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(34, 197, 94, ${alpha})`;
}

/**
 * Custom high-performance HTML5 Canvas Leaflet Layer that draws a smooth
 * weather-risk corridor heatmap along the selected route.
 */
export default function CorridorHeatmapLayer({ points, visible }) {
  const map = useMap();

  useEffect(() => {
    if (!visible || !points || points.length === 0) return;

    const HeatmapOverlay = L.Layer.extend({
      onAdd(leafletMap) {
        this._map = leafletMap;
        const canvas = L.DomUtil.create(
          "canvas",
          "spotter-heatmap-canvas leaflet-zoom-animated"
        );
        canvas.style.pointerEvents = "none";
        canvas.style.position = "absolute";
        this._canvas = canvas;

        leafletMap.getPanes().overlayPane.appendChild(canvas);
        leafletMap.on("moveend zoomend viewreset resize", this._draw, this);
        this._draw();
      },

      onRemove(leafletMap) {
        leafletMap.off("moveend zoomend viewreset resize", this._draw, this);
        if (this._canvas && this._canvas.parentNode) {
          this._canvas.parentNode.removeChild(this._canvas);
        }
        this._canvas = null;
      },

      _draw() {
        if (!this._map || !this._canvas) return;
        const size = this._map.getSize();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        this._canvas.width = size.x * dpr;
        this._canvas.height = size.y * dpr;
        this._canvas.style.width = `${size.x}px`;
        this._canvas.style.height = `${size.y}px`;

        const topLeft = this._map.containerPointToLayerPoint([0, 0]);
        L.DomUtil.setPosition(this._canvas, topLeft);

        const ctx = this._canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.x, size.y);

        const zoom = this._map.getZoom();
        const radius = Math.max(16, Math.min(42, zoom * 3.4));

        for (let i = 0; i < points.length; i++) {
          const pt = points[i];
          const projected = this._map.latLngToContainerPoint([pt.lat, pt.lng]);

          // Viewport culling for fast panning/zooming
          if (
            projected.x < -radius ||
            projected.x > size.x + radius ||
            projected.y < -radius ||
            projected.y > size.y + radius
          ) {
            continue;
          }

          // Higher risk scores get stronger opacity so severe zones stand out clearly
          const baseAlpha = 0.24 + ((pt.score - 1) / 4) * 0.26;
          const grad = ctx.createRadialGradient(
            projected.x,
            projected.y,
            0,
            projected.x,
            projected.y,
            radius
          );
          grad.addColorStop(0, scoreToRgba(pt.score, baseAlpha));
          grad.addColorStop(0.55, scoreToRgba(pt.score, baseAlpha * 0.45));
          grad.addColorStop(1, scoreToRgba(pt.score, 0));

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(projected.x, projected.y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      },
    });

    const layer = new HeatmapOverlay();
    layer.addTo(map);

    return () => {
      map.removeLayer(layer);
    };
  }, [map, points, visible]);

  return null;
}
