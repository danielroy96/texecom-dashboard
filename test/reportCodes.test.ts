import type { Field } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { formatValue } from '~/utils/format'
import { reportLabel, sharedReportRisk } from '~/utils/reportCodes'

const field = {
  key: 'contact_id',
  label: 'Contact ID',
  kind: 'enum',
  risk: 'Check with the ARC',
  writable: true,
  options: [
    { label: 'Not reported', value: 0 },
    { label: '100 Medical', value: 1 },
  ],
} as Field

describe('wintex report codes', () => {
  it('shows the code from the option label, preserving the Wintex index', () => {
    expect(reportLabel(formatValue(field, 1))).toEqual({ code: '100', name: 'Medical' })
    expect(reportLabel('BA Burglary Alarm')).toEqual({ code: 'BA', name: 'Burglary Alarm' })
    expect(field.options?.[1]?.value).toBe(1)
    expect(reportLabel(formatValue(field, 0))).toEqual({ name: 'Not reported' })
    expect(reportLabel(formatValue(field, 199))).toEqual({ name: 'Unknown (199)' })
  })
  it('only combines identical warnings for a whole set of editable report codes', () => {
    const other = { ...field, key: 'sia_alarm' }
    expect(sharedReportRisk('event_reports', [field, other])).toBe(field.risk)
    expect(sharedReportRisk('zone_reports', [
      field,
      { ...other, risk: 'Another risk' },
    ])).toBeUndefined()
    expect(sharedReportRisk('zone_reports', [
      field,
      { ...other, writable: false },
    ])).toBeUndefined()
    expect(sharedReportRisk('zone_reports', [field])).toBeUndefined()
    expect(sharedReportRisk('arcs', [field, other])).toBeUndefined()
  })
})
