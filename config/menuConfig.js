// src/config/menuConfig.js
//
// `:client` is the site's stock_code, filled in from the [client] route param by
// NavSection's routed mode. These two lists are the client-facing tab sets and
// mirror the deployed dashboard one-for-one — every entry here must have a
// matching route under app/tools/[client]/.
export const radarMenuItems = [
  { label: "LIVE RADAR", path: "/tools/:client/RadarStatusHub", icon: "CgMediaLive" },
  { label: "ALARM SUMMARY", path: "/tools/:client/AlarmSummaryPage", icon: "BsAlarm" },
  { label: "AVAILABILITY SUMMARY", path: "/tools/:client/AvailabilitySummaryPage", icon: "SlSpeedometer" },
  { label: "DATA QUALITY SUMMARY", path: "/tools/:client/DataQualitySummaryPage", icon: "PiPresentationChart" },
  { label: "REPORTS", path: "/tools/:client/Reports", icon: "HiOutlineDocumentChartBar" },
];

export const insarMenuItems = [
  // Water body is inside Perigee (a tailings folder's Pond); /WB_insar redirects there.
  { label: "PERIGEE", path: "/tools/:client/Perigee", icon: "FaMapMarkedAlt" },
  { label: "REPORTS", path: "/tools/:client/Report_insar", icon: "HiOutlineDocumentChartBar" },
];

export const homeMenuItems = [
  { label: 'LIVE VIEW', icon: "FaHome", path: `/client/Live/LiveView` },
  { label: 'SUMMARY VIEW', icon: "LuNetwork", path: `/client/Summary/Radar` },
  { label: 'REPORT COLLECTION', icon: "HiOutlineDocumentChartBar", path: `/client/Reports/Reports`},
];

export const adminMenuItems = [
  { label: "RADAR MONITORING", path: "/admin/Radar/RadarMonitoring", icon: "LuClock4" },
  { label: "NOTIFICATIONS", path: "/admin/Radar/Notifications", icon: "FaRegBell" },
  //{ label: "ALARM SUMMARY", path: "/admin/Radar/AlarmSummary", icon: "PiWarning" },
  //{ label: "DATA QUALITY", path: "/admin/Radar/DataQuality", icon: "PiPulse" },
  //{ label: "AVAILABILITY", path: "/admin/Radar/Availability", icon: "FiTrendingUp" },
  { label: "REPORTS", path: "/admin/Radar/Reports", icon: "HiOutlineDocumentChartBar" },
  // Path is only read for its last segment, which keys the component map in
  // components/admin/Radar/Radar.jsx. Icon must come from a pack registered in
  // IconMapper — "wi" is not one of them, so this uses the "lu" pack.
  //{ label: "FOG MONITOR", path: "/admin/Radar/FogMonitor", icon: "LuCloudFog" }
  { label: "PASSWORD VAULT", path: "/admin/Radar/PasswordVault", icon: "LuKeyRound" },
];

export const weatherIcons = [
  { label: "Not available", icon: "WiNa" },
  { label: "Sunny", icon: "MdSunny" },
  { label: "Clear", icon: "MdSunny" },
  { label: "Mostly sunny", icon: "MdWbSunny" },
  { label: "Partly sunny", icon: "WiDaySunnyOvercast" },
  { label: "Mostly cloudy", icon: "WiCloudy" },
  { label: "Cloudy", icon: "WiCloud" },
  { label: "Overcast", icon: "WiCloudyGusts" },
  { label: "Overcast with low clouds", icon: "WiCloudyWindy" },
  { label: "Fog", icon: "WiFog" },
  { label: "Light rain", icon: "WiSprinkle" },
  { label: "Rain", icon: "WiRain" },
  { label: "Possible rain", icon: "WiRaindrops" },
  { label: "Rain shower", icon: "WiShowers" },
  { label: "Thunderstorm", icon: "WiThunderstorm" },
  { label: "Local thunderstorms", icon: "WiStormShowers" },
  { label: "Light snow", icon: "WiSnow" },
  { label: "Snow", icon: "WiSnowflakeCold" },
  { label: "Possible snow", icon: "WiSnowWind" },
  { label: "Snow shower", icon: "WiSnow" },
  { label: "Rain and snow", icon: "WiRainMix" },
  { label: "Possible rain and snow", icon: "WiRaindrops" },
  { label: "Rain and snow", icon: "WiRainMix" },
  { label: "Freezing rain", icon: "WiRainMix" },
  { label: "Possible freezing rain", icon: "WiRaindrops" },
  { label: "Hail", icon: "WiHail" },
  { label: "Clear (night)", icon: "WiNightClear" },
  { label: "Mostly clear (night)", icon: "WiNightAltClear" },
  { label: "Partly clear (night)", icon: "WiNightAltPartlyCloudy" },
  { label: "Mostly cloudy (night)", icon: "WiNightAltCloudy" },
  { label: "Cloudy (night)", icon: "WiNightAltCloudyHigh" },
  { label: "Overcast with low clouds (night)", icon: "WiNightAltCloudyWindy" },
  { label: "Rain shower (night)", icon: "WiNightAltShowers" },
  { label: "Local thunderstorms (night)", icon: "WiNightAltThunderstorm" },
  { label: "Snow shower (night)", icon: "WiNightAltSnow" },
  { label: "Rain and snow (night)", icon: "WiNightAltRainMix" },
  { label: "Possible freezing rain (night)", icon: "WiNightAltSleet" },
];


