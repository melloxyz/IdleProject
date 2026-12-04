import { describe,it,expect } from 'vitest'
import { companionSections,companionLayoutText } from './companionLayout'
describe('Companion sections',()=>{
 it('preserves version-specific sections and starts with a compact overview',()=>{
  expect(companionSections(1)).toEqual(['dashboard','hunt'])
  expect(companionSections(4)).toEqual(['dashboard','hunt','inventory','market'])
  expect(companionSections(7)).toEqual(['dashboard','hunt','inventory','market','automation'])
 })
 it('provides localized navigation for every supported locale',()=>{
  for(const locale of ['en','pt','es','zh-Hans'] as const)for(const key of companionSections(7))expect(companionLayoutText(locale,key)).toBeTruthy()
 })
})