import { describe,it,expect } from 'vitest'
import { companionSections,companionLayoutText } from './companionLayout'
describe('Companion sections',()=>{
 it('preserves version-specific sections and starts with a compact overview',()=>{
  expect(companionSections(1)).toEqual(['dashboard','hunt'])
  expect(companionSections(4)).toEqual(['dashboard','hunt','inventory','market'])
 })
 it('provides localized navigation for every supported locale',()=>{
  for(const locale of ['en','pt','es','zh-Hans'] as const)for(const key of companionSections(4))expect(companionLayoutText(locale,key)).toBeTruthy()
 })
})