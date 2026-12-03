import type { GameCatalog } from './types'
/** Stable synthetic unit-test catalog; actual inventory is validated separately. */
export const launchFixture:GameCatalog={schemaVersion:1,revision:1,entries:[{
  id:'fixture-launch',name:'Fixture Launch',description:{en:'Synthetic test game'},
  canonicalUrl:'https://example.com/',categories:['idle'],tags:[],enabled:true,
  reviewedAt:'2026-12-03',sources:['https://example.com/'],
  referral:{url:'https://example.com/?ref=fixture',disclosure:{en:'Synthetic referral disclosure'}}
}]}
