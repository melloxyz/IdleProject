import type {ExtensionManifest} from '../extensions/manifest'
export type PackageProvenance='local-unverified'|'marketplace-official'|'marketplace-community'
export type PackageOperation='install'|'enable'|'runtime'
export type PackageIdentity=Readonly<{manifest:ExtensionManifest;digest:string}>
export type PackagePolicy=(pkg:PackageIdentity,source:PackageProvenance,operation:PackageOperation)=>boolean
export const localOnlyPolicy:PackagePolicy=(_pkg,source)=>source==='local-unverified'
