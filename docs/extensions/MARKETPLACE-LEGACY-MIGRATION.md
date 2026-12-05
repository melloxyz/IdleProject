# Reviewed Companion migration (CM5)

The initial Marketplace Companion release is prepared as 0.3.1, not 0.3.0. The SDK preserves exact resource bytes, so a Windows CRLF checkout and Linux LF checkout of the historical sources produced different valid packages of the same version. Publishing one historical variant would make the other fail the signed-identity check.

The shared migration predicate recognizes only local-unverified idleproject.pokeidle with one of six exact SHA-256 digests, bound to its historical version:

| Version | Source commit | LF SHA-256 | CRLF SHA-256 |
| --- | --- | --- | --- |
| 0.1.0 | b32488fce5306a622907e0db5053067364a711e4 | 4f6520b9b7a9aed824341f858947c19fd5197ee9151bbed1552e4d4c9898948b | c9e6a9761cb05e4ff89527adfacb359f37d5ed4a42c70a73f59224fcc7a0c045 |
| 0.2.6 | cd4ce656682ee7732e43235d61d0bbfe4c86e950 | d0786e32ac83c09e3e2dfc43539b854aaf4d7762abec74bdbc147e02391c81ae | 0a6d2e9bab0cc3371b1b62d603043de2616671919803039f3f18f976ad19c090 |
| 0.3.0 | 24df82b5e56b637838401185c3b5931a983e2b9c | bf360b9370cc1c9498f1ff75b3d7cf4692b0e4f582a59fecfc730456593decfe | 36e98a8701c0a8763d841ba59283b6c6ecc59cbfb3f7fa75a24a0475407bd175 |

Reconstructed from the listed tracked source blobs with the unchanged SDK packer (SDK source introduced in 99ca88b; pinned app commit 9b3a210). CRLF variants convert line endings only. These identities are migration inputs, never authenticated releases or authority grants. Unknown local packages are not silently replaced. The target must be the same ID, reserved official publisher numeric ID 93786073, stable version at least 0.3.1, compatible, fresh and non-revoked. The existing exact catalog and installed digest checks, native cancel-default review, serialized commit, revocations and package verification remain mandatory. Cancellation leaves existing bytes and permissions unchanged; successful replacement clears every account consent, and only the new package gets marketplace-official provenance. No game session is deleted or modified.

The app source metadata is incremented to 0.3.1 with the same dashboard resource, engine and permissions. Marketplace publication must use canonical committed LF source bytes. The old 0.3.0 variants remain local-unverified, not silently relabeled. A user with an unrecognized package can still explicitly manage it through the existing local flow; no broad automatic migration. The tests reconstruct both 0.3.0 variants using the SDK, exercise actual registry and signed synthetic catalog transactions, and check cancellation and consent reset. No production root, signing secrets, or real user profiles are used.

Production activation, actual Marketplace release and signed catalog remain separate gates.

The canonical 0.3.1 candidate is 1555 bytes, SHA-256 ce48646a98657c0f7a783819aed3eff4dd1cd57208c01fe043efa4cb9d529104. The app fixes LF for official Companion source JSON via .gitattributes and asserts the exact SDK package digest in tests. Real public Hello Panel download revealed the GitHub CDN path github-production-release-asset/<numeric repository>/<UUID>; the downloader now accepts this strictly shaped path on the same pinned HTTPS CDN host, still one redirect, no credentials, bounded size and exact signed digest/manifest. An actual public download using the bundled main downloader passed (983 bytes, digest abfaf4faaddcf6a1d0d4f2c85f1afe1384f62438b1fb188ff15d144658a3a704).
