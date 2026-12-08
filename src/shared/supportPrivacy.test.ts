import { describe, expect, it } from 'vitest'
import { buildSupportReport, redactReportText, serializeSupportReport } from './supportBundle'
import { serializePublicReport } from './supportPublic'
import { emptySupportDraft } from './support'

describe('F6 synthetic free-text privacy corpus', () => {
  const cases = [
    ['quoted JSON credential keys', '{"token":"FAKE_TOKEN_61","password": "FAKE_PASS_62","accountId":"FAKE_ACCOUNT_63"}', ['FAKE_TOKEN_61','FAKE_PASS_62','FAKE_ACCOUNT_63']],
    ['cookie header with multiple values', 'Cookie: session=FAKE_COOKIE_64; tracking=FAKE_TRACK_65\nNext step: open menu', ['FAKE_COOKIE_64','FAKE_TRACK_65']],
    ['quoted paths with spaces', 'Open "C:\\Users\\Synthetic Person\\FAKE_PATH_66.txt" and "/home/Synthetic Person/FAKE_PATH_67.txt"', ['Synthetic Person','FAKE_PATH_66','FAKE_PATH_67']],
    ['unquoted path with spaces', 'Path C:\\Users\\Synthetic Person\\FAKE_PATH_68.txt\nNext step: open menu', ['Synthetic Person','FAKE_PATH_68']],
    ['IPv6 addresses', 'IPv6 2001:db8::61 and fe80::62%synthetic; mapped ::ffff:192.0.2.65', ['2001:db8::61','fe80::62%synthetic','::ffff:192.0.2.65']],
    ['invisible controls inside recognizable keys', 'to\u0000ken=FAKE_CTRL_69; pass\u202eword=FAKE_CTRL_70', ['FAKE_CTRL_69','FAKE_CTRL_70']],
  ] as const
  it.each(cases)('masks %s in every export format', (_name, input, markers) => {
    const result=redactReportText(input)
    for(const marker of markers)expect(result.text).not.toContain(marker)
    expect(result.replacements).toBeGreaterThan(0)
    expect(redactReportText(result.text)).toEqual({text:result.text,replacements:0})
    const report=buildSupportReport({draft:{...emptySupportDraft('bug'),summary:'Synthetic failure',description:input},selection:{}})
    expect(report).not.toBeNull()
    for(const output of [serializeSupportReport(report,'text'),serializeSupportReport(report,'json'),serializePublicReport(report)]){
      expect(output).not.toBeNull()
      for(const marker of markers)expect(output).not.toContain(marker)
    }
  })
  it('masks full IPv6, bracketed literals and scoped addresses without truncating the value',()=>{
    const input='IPv6 [2001:db8:0:0:0:0:0:99]:443; ::1; fe80::abcd%eth0.'
    expect(redactReportText(input)).toEqual({text:'IPv6 [[redacted IP]]:443; [redacted IP]; [redacted IP].',replacements:3})
  })
  it('retains separate lines after an unquoted path or cookie header',()=>{
    const result=redactReportText('Cookie: one=FAKE_ONE; two=FAKE_TWO\nC:\\Users\\Fake Person\\secret.txt\nNormal explanation')
    expect(result.text).toBe('[redacted cookie]\n[redacted path]\nNormal explanation')
    expect(result.replacements).toBe(2)
  })
  it('masks quoted credential values with escaped quotes and mixed-case keys',()=>{
    const result=redactReportText('{"API_KEY":"FAKE_A\\"FAKE_B","PassWord":"FAKE_C"}')
    for(const value of ['FAKE_A','FAKE_B','FAKE_C'])expect(result.text).not.toContain(value)
    expect(redactReportText(result.text).replacements).toBe(0)
  })
  it('does not interpret ordinary short colon-separated codes as IPv6',()=>{
    const input='code ab:cd:ef; duration 01:02:03; version 0.4.30'
    expect(redactReportText(input)).toEqual({text:input,replacements:0})
  })
  it('preserves ordinary timestamps, version numbers and multilingual user text',()=>{
    const input='At 12:34:56, version 0.4.30: tela em branco; 中文; emoji 🎮; retry after 5 seconds.'
    expect(redactReportText(input)).toEqual({text:input,replacements:0})
  })
})
