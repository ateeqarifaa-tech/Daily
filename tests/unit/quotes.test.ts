import { describe, expect, it } from 'vitest'
import bank from '../../src/data/quotes.json'
import { addDays } from '../../src/lib/dates'
import { anotherQuote, QUOTE_KINDS, quoteFor, quotePool } from '../../src/lib/quotes'
import type { Quote } from '../../src/lib/types'

const all = bank as Quote[]
describe('the quote bank', () => {
  it('holds at least 1,000 different quotes', () => {
    expect(all.length).toBeGreaterThanOrEqual(1000)
    expect(new Set(all.map(q => q.id)).size).toBe(all.length)
    expect(new Set(all.map(q => q.text.toLowerCase().replace(/[^a-z]/g, ''))).size).toBe(all.length)
  })
  it('credits every quote, and fits every one on the card', () => {
    for (const q of all) {
      expect(q.by.trim() && q.source.trim(), q.text).toBeTruthy()
      expect(q.text.length, q.text).toBeLessThanOrEqual(300)
      expect(q.text, q.text).toMatch(/[.!?…”)]$/)
      expect(q.text, q.text).not.toMatch(/[_[\]<>]|\s\s/)
    }
  })
  it('gives a chapter and verse for the Quran with plain words, and a numbered reference for hadith', () => {
    for (const q of all.filter(x => x.kind === 'quran')) { expect(q.by).toMatch(/^Quran \d{1,3}:\d{1,3}(–\d{1,3})?$/); expect(q.plain).toBeTruthy() }
    for (const q of all.filter(x => x.kind === 'hadith')) expect(q.source).toMatch(/^(Sahih al-Bukhari|Sahih Muslim|Jami at-Tirmidhi|Sunan Ibn Majah|Sunan Abi Dawud) \d+, paraphrased$/)
  })
  it('has every kind', () => { for (const [k] of QUOTE_KINDS) expect(all.filter(q => q.kind === k).length, k).toBeGreaterThan(50) })
})
describe('the daily quote', () => {
  it('changes every day and repeats nothing until all have been seen', () => {
    const seen = Array.from({ length: all.length }, (_, i) => quoteFor(all, addDays('2027-03-20', i)).id)
    expect(new Set(seen).size).toBe(all.length)
    expect(quoteFor(all, '2020-02-29')).toBeTruthy()
  })
  it('uses only the chosen kinds, and never ends up empty', () => {
    expect(quotePool(all, ['quran', 'hadith', 'sufi', 'wisdom', 'drive']).every(q => q.kind === 'stoic')).toBe(true)
    expect(quotePool(all, QUOTE_KINDS.map(k => k[0]))).toHaveLength(all.length)
  })
  it('randomise never gives the same one back', () => {
    for (let i = 0; i < 500; i++) expect(anotherQuote(all, all[i].id).id).not.toBe(all[i].id)
    expect(anotherQuote(all.slice(0, 2), all[0].id, () => 0.999)).toBe(all[1])
  })
})
