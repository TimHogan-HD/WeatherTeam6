import { describe, expect, it } from 'vitest'
import { parseHourlyRain } from '../lib/weather/uscrn.js'
import { addEntry, daysBetween, recordingFetch, replayingFetch, shiftBody, tapeDay, tapeKey, type Tape } from './upstreamTape.js'

describe('tapeKey', () => {
  it('writes a near date as its offset and leaves a normals date literal', () => {
    const url = 'https://data.rcc-acis.org/StnData?sdate=1991-01-01&edate=2020-12-31&start_date=2026-10-14&end_date=2026-10-21'
    expect(tapeKey(url, '2026-10-21')).toBe(
      'https://data.rcc-acis.org/StnData?sdate=1991-01-01&edate=2020-12-31&start_date=@D-7&end_date=@D+0',
    )
  })

  it('gives the same key for the same relative request on a later day', () => {
    expect(tapeKey('https://x.test/?start_date=2026-11-02', '2026-11-09')).toBe(tapeKey('https://x.test/?start_date=2026-10-14', '2026-10-21'))
  })

  it('keys a place-naming call on ~1 km, and a forecast on its exact point', () => {
    const reverse = (lat: string) => `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=-92.6616&format=jsonv2`
    const elevation = (lat: string) => `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=-92.6616`
    expect(tapeKey(reverse('45.41032'), '2026-10-26')).toBe(tapeKey(reverse('45.41177'), '2026-10-26'))
    expect(tapeKey(elevation('45.41032'), '2026-10-26')).toBe(tapeKey(elevation('45.41177'), '2026-10-26'))
    expect(tapeKey(reverse('45.3955'), '2026-10-26')).not.toBe(tapeKey(reverse('45.41032'), '2026-10-26'))
    const forecast = 'https://api.open-meteo.com/v1/forecast?latitude=45.3955&longitude=-92.6616'
    expect(tapeKey(forecast, '2026-10-26')).toBe(forecast)
  })

  it('drops the clock time a "to now" window carries, so a replay at another second matches', () => {
    const usgs = (from: string, to: string) =>
      `https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&time=${from}%2F${to}&limit=2000`
    const recorded = tapeKey(usgs('2026-12-01T00%3A02%3A01.799Z', '2026-12-16T00%3A02%3A01.799Z'), '2026-12-16')
    expect(recorded).toBe('https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&time=@D-15T*%2F@D+0T*&limit=2000')
    expect(tapeKey(usgs('2026-12-05T14%3A40%3A59.003Z', '2026-12-20T14%3A40%3A59.003Z'), '2026-12-20')).toBe(recorded)
    // A different window is still a different request.
    expect(tapeKey(usgs('2026-12-12T14%3A40%3A59.003Z', '2026-12-20T14%3A40%3A59.003Z'), '2026-12-20')).not.toBe(recorded)
  })

  it('keys epoch seconds near the day on their day offset, and leaves other numbers alone', () => {
    const wisconet = (from: number, to: number) => `https://api.wisconet.wisc.edu/api/v1/stations/DFRC/measures?start_time=${from}&end_time=${to}`
    // 2026-12-16 00:02:18 UTC, and 30 days before.
    const recorded = tapeKey(wisconet(1794787337, 1797379338), '2026-12-16')
    expect(recorded).toBe('https://api.wisconet.wisc.edu/api/v1/stations/DFRC/measures?start_time=@E-30&end_time=@E+0')
    expect(tapeKey(wisconet(1794787337 + 3 * 86_400 + 5_000, 1797379338 + 3 * 86_400 + 5_000), '2026-12-19')).toBe(recorded)
    const station = 'https://x.test/?id=0123456789&lat=45.1234567890'
    expect(tapeKey(station, '2026-12-16')).toBe(station)
  })

  it("moves IEM's year/month/day gauge dates, and keys a month's reports on its month offset", () => {
    const asos = (a: string, b: string) => `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=DLL&data=p01i&${a}&${b}&tz=Etc/UTC`
    const recorded = tapeKey(asos('year1=2026&month1=12&day1=9', 'year2=2026&month2=12&day2=16'), '2026-12-16')
    expect(recorded).toBe('https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=DLL&data=p01i&ymd1=@D-7&ymd2=@D+0&tz=Etc/UTC')
    expect(tapeKey(asos('year1=2026&month1=12&day1=29', 'year2=2027&month2=1&day2=5'), '2027-01-05')).toBe(recorded)
    const daily = (y: number, m: number) => `https://mesonet.agron.iastate.edu/api/1/daily.json?station=WI-PC-38&network=WI_COCORAHS&year=${y}&month=${m}`
    expect(tapeKey(daily(2026, 11), '2026-12-16')).toBe('https://mesonet.agron.iastate.edu/api/1/daily.json?station=WI-PC-38&network=WI_COCORAHS&month=@M-1')
    expect(tapeKey(daily(2026, 12), '2027-01-03')).toBe(tapeKey(daily(2026, 11), '2026-12-16'))
  })

  it('records and replays the gauge archives, no longer asked live', async () => {
    const url = 'https://mesonet.agron.iastate.edu/api/1/daily.json?station=WI-PC-38&network=WI_COCORAHS&year=2026&month=12'
    const misses = new Set<string>()
    const res = await replayingFetch(fetch, { recordedOn: '2026-12-16', entries: [] }, '2026-12-16', misses)(url)
    expect(res.status).toBe(404)
    expect([...misses]).toEqual([url])
  })

  it("rebuilds the month a replay on the 1st asks for from a tape recorded mid-month", async () => {
    const daily = (y: number, m: number) => `https://mesonet.agron.iastate.edu/api/1/daily.json?station=WI-PC-38&network=WI_COCORAHS&year=${y}&month=${m}`
    const row = (date: string) => ({ station: 'WI-PC-38', date, precip: 0.1 })
    // Recorded on the 16th: the window stays in December, so only December was asked.
    const tape: Tape = {
      recordedOn: '2026-12-16',
      entries: [{ key: tapeKey(daily(2026, 12), '2026-12-16'), status: 200, contentType: 'application/json', body: JSON.stringify({ data: ['2026-12-01', '2026-12-10', '2026-12-16'].map(row) }) }],
    }
    // Replayed on 2027-01-01 (16 days on): the window reaches back into December.
    const misses = new Set<string>()
    const play = replayingFetch(fetch, tape, '2027-01-01', misses)
    const dec = (await (await play(daily(2026, 12))).json()) as { data: { date: string }[] }
    const jan = (await (await play(daily(2027, 1))).json()) as { data: { date: string }[] }
    expect(dec.data.map((r) => r.date)).toEqual(['2026-12-17', '2026-12-26'])
    expect(jan.data.map((r) => r.date)).toEqual(['2027-01-01'])
    expect(misses.size).toBe(0)
    // A station the tape never held is still a miss.
    const other = daily(2026, 12).replace('WI-PC-38', 'MN-CG-37')
    expect((await play(other)).status).toBe(404)
    expect([...misses]).toEqual([other])
  })

  it("rebuilds a station's yearly hourly file across New Year from a tape recorded in December", async () => {
    const file = (y: number, station = 'MN_Sandstone_6_W') => `https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/${y}/CRNH0203-${y}-${station}.txt`
    const row = (utc: string, local: string, mm: string) => `54932 ${utc} ${local}  2.622  -92.99   46.11    -0.9    -0.9    -0.9    -1.0     ${mm}`
    const tape: Tape = {
      recordedOn: '2026-12-16',
      entries: [{ key: tapeKey(file(2026), '2026-12-16'), status: 206, contentType: 'text/plain', body: ['6.11 cut', row('20261215 2300', '20261215 1700', '1.5'), row('20261216 0100', '20261215 1900', '2.5'), ''].join('\n') }],
    }
    const misses = new Set<string>()
    const read = async (today: string, year: number) => {
      const res = await replayingFetch(fetch, tape, today, misses)(file(year))
      // As the app reads a tail: its first line is dropped.
      return { status: res.status, hours: parseHourlyRain((await res.text()).split('\n').slice(1), '54932').map((h) => [new Date(h.endMs).toISOString(), h.mm]) }
    }
    // 16 days on, the two rows fall either side of New Year.
    expect(await read('2027-01-01', 2026)).toEqual({ status: 206, hours: [['2026-12-31T23:00:00.000Z', 1.5]] })
    expect(await read('2027-01-01', 2027)).toEqual({ status: 206, hours: [['2027-01-01T01:00:00.000Z', 2.5]] })
    // Before any row reaches the new year, its file does not exist, and that is not a miss.
    expect((await read('2026-12-31', 2027)).status).toBe(404)
    expect((await read('2026-12-16', 2026)).hours).toHaveLength(2)
    expect(misses.size).toBe(0)
    const other = file(2027, 'CO_Boulder_14_W')
    expect((await replayingFetch(fetch, tape, '2027-01-01', misses)(other)).status).toBe(404)
    expect([...misses]).toEqual([other])
  })

  it('replays a tape recorded with exact fixes under the rounded key', async () => {
    const tape: Tape = {
      recordedOn: '2026-10-26',
      entries: [{ key: 'https://api.open-meteo.com/v1/elevation?latitude=45.41177&longitude=-92.6616', status: 200, contentType: 'application/json', body: '{"elevation":[285]}' }],
    }
    const misses = new Set<string>()
    const res = await replayingFetch(fetch, tape, '2026-10-26', misses)('https://api.open-meteo.com/v1/elevation?latitude=45.41032&longitude=-92.6616')
    expect(res.status).toBe(200)
    expect(misses.size).toBe(0)
  })
})

describe('a click that settles beside a cell edge', () => {
  const elevation = (lat: string, lon = '-92.6616') => `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`
  const reverse = (lat: string) => `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=-92.6616&format=jsonv2`
  const tape: Tape = {
    recordedOn: '2026-10-26',
    entries: [
      { key: elevation('45.40', '-92.66'), status: 200, contentType: null, body: 'south' },
      { key: elevation('45.41', '-92.66'), status: 200, contentType: null, body: 'crag' },
      { key: reverse('45.41'), status: 200, contentType: null, body: 'place' },
    ],
  }
  const play = async (url: string) => {
    const misses = new Set<string>()
    const res = await replayingFetch(fetch, tape, '2026-10-26', misses)(url)
    return { body: await res.text(), status: res.status, misses: misses.size }
  }

  it('finds the same recording from either side of the edge', async () => {
    // The two sides round to 45.41 and 45.42; only 45.41 is on the tape.
    expect(await play(elevation('45.41499'))).toEqual({ body: 'crag', status: 200, misses: 0 })
    expect(await play(elevation('45.41506'))).toEqual({ body: 'crag', status: 200, misses: 0 })
    expect(await play(reverse('45.41506').replace('-92.6616', '-92.66506'))).toMatchObject({ body: 'place', misses: 0 })
  })

  it('still misses a place the tape does not hold, and another call at the same place', async () => {
    expect(await play(elevation('45.4350'))).toMatchObject({ status: 404, misses: 1 })
    expect(await play(elevation('45.41506', '-92.70'))).toMatchObject({ status: 404, misses: 1 })
    expect(await play(`${reverse('45.41506')}&zoom=5`)).toMatchObject({ status: 404, misses: 1 })
    // A forecast is asked for an exact point, so a near one is not its answer.
    expect(await play('https://api.open-meteo.com/v1/forecast?latitude=45.41&longitude=-92.66')).toMatchObject({ status: 404, misses: 1 })
  })
})

describe('shiftBody', () => {
  const recorded = '2026-10-21'

  it('moves dates, date-times and epoch seconds and milliseconds by whole days', () => {
    const sec = Date.UTC(2026, 9, 21, 19, 53) / 1000
    const body = JSON.stringify({ time: ['2026-10-21T00:00', '2026-10-22T01:00'], day: '2026-10-21', unix: sec, ms: sec * 1000 })
    expect(JSON.parse(shiftBody(body, recorded, 3))).toEqual({
      time: ['2026-10-24T00:00', '2026-10-25T01:00'],
      day: '2026-10-24',
      unix: sec + 3 * 86_400,
      ms: (sec + 3 * 86_400) * 1000,
    })
  })

  it('crosses a month end', () => {
    expect(shiftBody('"2026-10-30"', recorded, 5)).toBe('"2026-11-04"')
  })

  it('leaves a 1991-2020 normals period and short numbers alone', () => {
    const body = '{"sdate":"1991-01-01","lat":45.3955,"lon":-92.1792612380,"elev":274,"id":42}'
    expect(shiftBody(body, recorded, 9)).toBe(body)
  })
})

describe('daysBetween and tapeDay', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-10-21', '2026-11-02')).toBe(12)
  })

  it('reads the day in Minnesota, not UTC', () => {
    expect(tapeDay(new Date('2026-10-22T03:00:00Z'))).toBe('2026-10-21')
  })
})

describe('addEntry', () => {
  it('keeps a success over a failure for the same key, whichever came first', () => {
    const tape: Tape = { recordedOn: '2026-10-21', entries: [] }
    addEntry(tape, { key: 'k', status: 500, contentType: null, body: 'a' })
    addEntry(tape, { key: 'k', status: 200, contentType: null, body: 'b' })
    addEntry(tape, { key: 'k', status: 503, contentType: null, body: 'c' })
    expect(tape.entries).toEqual([{ key: 'k', status: 200, contentType: null, body: 'b' }])
  })
})

describe('record, then replay on a later day', () => {
  const upstream = (input: Parameters<typeof fetch>[0]): Promise<Response> =>
    Promise.resolve(
      new Response(JSON.stringify({ asked: String(input), time: ['2026-10-21T00:00'] }), { headers: { 'content-type': 'application/json' } }),
    )

  it('serves the recorded answer, moved to the replay day, and passes local calls through', async () => {
    const tape: Tape = { recordedOn: '2026-10-21', entries: [] }
    const rec = recordingFetch(upstream as typeof fetch, tape)
    await rec('https://api.open-meteo.com/v1/forecast?start_date=2026-10-14')
    await rec('http://localhost:3096/api/v1/locations')
    expect(tape.entries.map((e) => e.key)).toEqual(['https://api.open-meteo.com/v1/forecast?start_date=@D-7'])

    const misses = new Set<string>()
    const local: string[] = []
    const play = replayingFetch(((input: Parameters<typeof fetch>[0]) => {
      local.push(String(input))
      return Promise.resolve(new Response('local'))
    }) as typeof fetch, tape, '2026-10-25', misses)

    const res = await play('https://api.open-meteo.com/v1/forecast?start_date=2026-10-18')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/json')
    expect(((await res.json()) as { time: string[] }).time).toEqual(['2026-10-25T00:00'])

    expect(await (await play('http://localhost:5173/')).text()).toBe('local')
    expect(local).toEqual(['http://localhost:5173/'])
    expect(misses.size).toBe(0)
  })

  it('asks MRMS radar live in both modes and never tapes it', async () => {
    const mrms = 'https://noaa-mrms-pds.s3.amazonaws.com/?list-type=2&prefix=CONUS/PrecipRate_00.00/20261021/'
    const tape: Tape = { recordedOn: '2026-10-21', entries: [] }
    await recordingFetch(upstream as typeof fetch, tape)(mrms)
    expect(tape.entries).toEqual([])

    const misses = new Set<string>()
    const res = await replayingFetch(upstream as typeof fetch, tape, '2026-10-25', misses)(mrms)
    expect(((await res.json()) as { asked: string }).asked).toBe(mrms)
    expect(misses.size).toBe(0)
  })

  it('tapes IEM rain gauges like the rest of IEM, and replays them days later', async () => {
    const recordedUrls = [
      'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=OEO&data=p01i&year1=2026&month1=11&day1=3&year2=2026&month2=11&day2=11&tz=Etc/UTC&format=onlycomma&missing=M&trace=T&report_type=3',
      'https://mesonet.agron.iastate.edu/api/1/daily.json?station=MN-CG-37&network=MN_COCORAHS&year=2026&month=11',
      'https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json',
    ]
    const tape: Tape = { recordedOn: '2026-11-11', entries: [] }
    for (const url of recordedUrls) await recordingFetch(upstream as typeof fetch, tape)(url)
    expect(tape.entries).toHaveLength(3)

    // Four days on, the same requests name the same span relative to today.
    const misses = new Set<string>()
    const play = replayingFetch(upstream as typeof fetch, tape, '2026-11-15', misses)
    for (const url of [
      'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=OEO&data=p01i&year1=2026&month1=11&day1=7&year2=2026&month2=11&day2=15&tz=Etc/UTC&format=onlycomma&missing=M&trace=T&report_type=3',
      'https://mesonet.agron.iastate.edu/api/1/daily.json?station=MN-CG-37&network=MN_COCORAHS&year=2026&month=11',
    ]) {
      expect((await play(url)).status).toBe(200)
    }
    expect(misses.size).toBe(0)
  })

  it('finds a UTC window recorded on a Minnesota evening from a replay before one (#777)', async () => {
    // Recorded 2026-12-15 about 19:00 in Minnesota, 01:00 UTC on the 16th: the window's
    // UTC days sit one later against the tape's Minnesota day than they do in the morning.
    const usgs = (from: string, to: string) =>
      `https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&time=${from}%2F${to}&limit=2000`
    const wisconet = (from: number, to: number) => `https://api.wisconet.wisc.edu/api/v1/stations/DFRC/measures?start_time=${from}&end_time=${to}`
    const tape: Tape = { recordedOn: '2026-12-15', entries: [] }
    const rec = recordingFetch(upstream as typeof fetch, tape)
    await rec(usgs('2026-12-01T01%3A00%3A00.000Z', '2026-12-16T01%3A00%3A00.000Z'))
    await rec(wisconet(1794790800, 1797382800)) // 2026-11-16 and 2026-12-16, 01:00 UTC
    await rec('https://api.open-meteo.com/v1/forecast?start_date=2026-12-08')
    expect(tape.entries.map((e) => e.key)).toEqual([
      'https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&time=@D-14T*%2F@D+1T*&limit=2000',
      'https://api.wisconet.wisc.edu/api/v1/stations/DFRC/measures?start_time=@E-29&end_time=@E+1',
      'https://api.open-meteo.com/v1/forecast?start_date=@D-7',
    ])

    // The CI run that failed: 2026-12-16 10:59 UTC, 04:59 in Minnesota, the same calendar day.
    const misses = new Set<string>()
    const play = replayingFetch(upstream as typeof fetch, tape, '2026-12-16', misses)
    expect((await play(usgs('2026-12-01T10%3A59%3A26.776Z', '2026-12-16T10%3A59%3A26.776Z'))).status).toBe(200)
    expect((await play(wisconet(1794826784, 1797418784))).status).toBe(200)
    expect(misses.size).toBe(0)

    // A bare local date is not an instant: a day off is a different request, and still misses.
    expect((await play('https://api.open-meteo.com/v1/forecast?start_date=2026-12-08')).status).toBe(404)
    // Nor is a window two days off.
    expect((await play(usgs('2026-11-30T10%3A59%3A26.776Z', '2026-12-15T10%3A59%3A26.776Z'))).status).toBe(404)
  })

  it('answers a request the tape does not hold with a 404 and lists it', async () => {
    const misses = new Set<string>()
    const play = replayingFetch(upstream as typeof fetch, { recordedOn: '2026-10-21', entries: [] }, '2026-10-21', misses)
    expect((await play('https://api.weather.gov/alerts/active?point=45,-92')).status).toBe(404)
    expect([...misses]).toEqual(['https://api.weather.gov/alerts/active?point=45,-92'])
  })
})
