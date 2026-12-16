import { useEffect } from "react";
import { Play, Pause, Clock, Navigation, RotateCcw } from "lucide-react";
import { formatUtcTimestamp } from "../utils/riskEngine";

export default function TimeSliderBar({
  sliderMode,
  onChangeMode,
  sliderHour,
  onChangeHour,
  isPlaying,
  onTogglePlay,
  forecastTimeline,
}) {
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      onChangeHour((prev) => {
        if (prev >= 48) {
          onTogglePlay(false);
          return 48;
        }
        return prev + 1;
      });
    }, 650);
    return () => clearInterval(timer);
  }, [isPlaying, onChangeHour, onTogglePlay]);

  const activeIso = forecastTimeline?.[sliderHour] || null;

  return (
    <section className="hud-card slider-hud-card">
      <div className="slider-top">
        <div>
          <span className="hud-eyebrow">TEMPORAL WEATHER SCRUBBER (0–48H)</span>
          <p className="slider-status-line">
            {sliderMode === "eta"
              ? "Active: Truck Arrival ETA Mode — each checkpoint reflects weather at your estimated arrival time."
              : `Forecast Snapshot +${sliderHour}h • ${formatUtcTimestamp(activeIso)}`}
          </p>
        </div>

        <div className="mode-switch">
          <button
            type="button"
            className={`mode-btn ${sliderMode === "eta" ? "active" : ""}`}
            onClick={() => {
              onTogglePlay(false);
              onChangeMode("eta");
            }}
          >
            <Navigation size={13} /> Arrival ETA
          </button>
          <button
            type="button"
            className={`mode-btn ${sliderMode === "forecast" ? "active" : ""}`}
            onClick={() => onChangeMode("forecast")}
          >
            <Clock size={13} /> 0–48h Slider
          </button>
        </div>
      </div>

      <div className="slider-controls">
        <button
          type="button"
          className="play-btn"
          onClick={() => {
            if (sliderMode !== "forecast") onChangeMode("forecast");
            if (sliderHour >= 48 && !isPlaying) onChangeHour(0);
            onTogglePlay(!isPlaying);
          }}
          title={isPlaying ? "Pause 48h playback" : "Play 48h forecast"}
        >
          {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          <span>{isPlaying ? "Pause" : "Play 48h"}</span>
        </button>

        <div className="slider-track-wrap">
          <input
            type="range"
            min="0"
            max="48"
            step="1"
            value={sliderHour}
            onChange={(e) => {
              onTogglePlay(false);
              if (sliderMode !== "forecast") onChangeMode("forecast");
              onChangeHour(Number(e.target.value));
            }}
            className="forecast-range"
            aria-label="Forecast hour offset from 0 to 48 hours"
          />
          <div className="slider-ticks">
            <span>Now (+0h)</span>
            <span>+12h</span>
            <span>+24h</span>
            <span>+36h</span>
            <span>+48h</span>
          </div>
        </div>

        <div className="slider-readout">
          <span className="hour-chip">+{sliderHour}h</span>
          {sliderMode === "forecast" && (
            <button
              type="button"
              className="reset-eta-btn"
              onClick={() => {
                onTogglePlay(false);
                onChangeMode("eta");
              }}
              title="Reset to truck arrival ETA mode"
            >
              <RotateCcw size={12} /> ETA
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
