export default function SpotterLogo({ size = 40 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="spotter-logo-svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="spotterLogoBg"
          x1="4"
          y1="4"
          x2="60"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ec4899" />
          <stop offset="52%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
        <linearGradient
          id="spotterRouteArc"
          x1="12"
          y1="48"
          x2="54"
          y2="16"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="100%" stopColor="#fde047" />
        </linearGradient>
      </defs>

      {/* Rounded Emblem Base */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill="url(#spotterLogoBg)"
      />
      <rect
        x="4.5"
        y="4.5"
        width="55"
        height="55"
        rx="14"
        fill="#150d29"
        fillOpacity="0.88"
      />

      {/* Radar / Weather Waves (top-right) */}
      <path
        d="M39 14C45.6274 14 51 19.3726 51 26"
        stroke="#22d3ee"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M39 20C42.3137 20 45 22.6863 45 26"
        stroke="#f472b6"
        strokeWidth="2.6"
        strokeLinecap="round"
      />

      {/* Weather Route Arc */}
      <path
        d="M12 46C18 35 30 33 49 27"
        stroke="url(#spotterRouteArc)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray="4 4"
      />

      {/* Stylized Freight Truck Cab + Trailer */}
      <rect x="13" y="31" width="21" height="12" rx="3" fill="#ffffff" />
      <path
        d="M35 34H42.5C44.2 34 45.7 35.1 46.2 36.7L47.5 40.5C47.8 41.8 46.8 43 45.5 43H35V34Z"
        fill="#e2d9f3"
      />
      <circle cx="20" cy="45" r="3.4" fill="#22d3ee" stroke="#150d29" strokeWidth="1.5" />
      <circle cx="41" cy="45" r="3.4" fill="#ec4899" stroke="#150d29" strokeWidth="1.5" />

      {/* Spotter 3-Dot Accent (top-left) */}
      <circle cx="15" cy="17" r="2.6" fill="#ec4899" />
      <circle cx="22.5" cy="17" r="2.6" fill="#a855f7" />
      <circle cx="30" cy="17" r="2.6" fill="#22d3ee" />
    </svg>
  );
}
