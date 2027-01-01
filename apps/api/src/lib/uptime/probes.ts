/** One small request per service, for `uptime:snapshot` and the live reading. */
export const PROBES: Readonly<Record<string, string>> = {
  web: 'https://weatherteam6.vercel.app/',
  api: 'https://weather-team6-api.vercel.app/health',
  ensemble: 'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=45&longitude=-93&hourly=temperature_2m&models=gfs_seamless&forecast_days=1',
  geocoding: 'https://geocoding-api.open-meteo.com/v1/search?name=Duluth&count=1',
  nws: 'https://api.weather.gov/alerts/active/count',
  iem: 'https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json',
  mrms: 'https://noaa-mrms-pds.s3.amazonaws.com/?list-type=2&max-keys=1',
  usgs: 'https://api.waterdata.usgs.gov/ogcapi/v0/collections?f=json',
  wisconet: 'https://api.wisconet.wisc.edu/api/v1/stations/',
  uscrn: 'https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/',
  nominatim: 'https://nominatim.openstreetmap.org/status?format=json',
  tiles: 'https://tiles.openfreemap.org/styles/liberty',
  terrain: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/0/0/0.png',
}

/** The ones whose body says how fresh the service itself is. */
export const READ_BODY = new Set(['api', 'iem', 'nws', 'nominatim'])
