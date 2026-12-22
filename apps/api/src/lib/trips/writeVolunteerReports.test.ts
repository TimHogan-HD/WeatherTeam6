import { describe, expect, it, vi } from 'vitest'

vi.mock('../../db/index.js', () => ({ db: {}, pool: {} }))

const { writeVolunteerReports } = await import('./recordTripDays.js')

type Row = Parameters<typeof writeVolunteerReports>[1][number]

const row = (station: string, report_date: string): Row => ({
  station,
  station_name: station,
  report_date,
  obs_hour: 7,
  recorded_at: new Date('2026-12-22T12:00:00Z'),
  rain_mm: 1,
})

describe('writeVolunteerReports', () => {
  it('writes the rows two crags share in one order, however each ranks its gauges (DB-07)', async () => {
    const written: string[][] = []
    const executor = {
      insert: () => ({
        values: (rows: Row[]) => {
          written.push(rows.map((r) => `${r.station} ${r.report_date}`))
          return { onConflictDoUpdate: () => Promise.resolve() }
        },
      }),
    } as unknown as Parameters<typeof writeVolunteerReports>[0]

    const a = [row('WI-PC-38', '2026-12-21'), row('WI-PC-38', '2026-12-20')]
    const b = [row('MN-GD-7', '2026-12-20')]
    await writeVolunteerReports(executor, [...a, ...b])
    await writeVolunteerReports(executor, [...b, ...a])

    expect(written[0]).toEqual(['MN-GD-7 2026-12-20', 'WI-PC-38 2026-12-20', 'WI-PC-38 2026-12-21'])
    expect(written[1]).toEqual(written[0])
  })
})
