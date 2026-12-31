import { expect, it } from 'vitest'
import { saveSettings } from '../../src/data/actions'
import { calendarFile } from '../../src/data/reminders'
import { store } from '../../src/data/store'

it('the reminder calendar holds one daily alert for each reminder that is on', async () => {
  await store.open('reminders')
  saveSettings({ reminders: store.settings.reminders.map(r => ({ ...r, on: r.id !== 'outstanding' })) })
  const f = calendarFile()
  expect(f.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  expect(f.match(/RRULE:FREQ=DAILY/g)).toHaveLength(2)
  expect(f).toMatch(/DTSTART:\d{8}T213000\r\n/)
  expect(f.match(/BEGIN:VALARM/g)).toHaveLength(2)
})
