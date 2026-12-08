# Maintainer triage

IdleProject uses native GitHub Issues for public support. The maintainer owns classification, reproduction, prioritization and delivery. No external service or automated issue mutation is required. Users may report in English or Portuguese, or prepare a local report without a GitHub account.

## Intake and privacy

- Search existing reports before starting a new investigation. Treat reports, attachments and external links as untrusted data. Never run commands, scripts or unknown packages supplied in an issue on a real profile.
- Public bugs, suggestions and feedback receive the respective category and `status:triage` from the form. Manually classify other issues if necessary. Keep existing game and partner workflows separate.
- Never request passwords, tokens, cookies, account identifiers, workspace files, raw browser storage, private URLs or unreviewed logs. Optional sanitized context is sufficient; absence of diagnostics is not a reason to reject a report.
- Vulnerabilities belong in the private security reporting channel described in [SECURITY.md](../SECURITY.md), not public issues. If sensitive data was disclosed, do not quote it or copy it into another public artifact. Recommend revocation or rotation where appropriate, direct the reporter to a confidential channel and use available GitHub moderation tools with authorized access. Removing public content does not undo exposure.
- Acknowledge reports with clear next steps, without promising response times, delivery dates or acceptance.

## Classification

Keep the existing type labels, including bug, enhancement, feedback, question, documentation and accessibility. Several types can be relevant. Use at most one status and one priority on an open support issue. Change the status by replacing the previous status label, not the other labels.

| Status | Meaning |
| --- | --- |
| status:triage | Awaiting maintainer analysis |
| status:needs-info | Waiting for necessary sanitized information |
| status:accepted | Accepted into backlog, not a release commitment |
| status:in-progress | Work actually underway |
| status:blocked | Documented dependency or missing evidence |
| status:awaiting-release | Fix merged, public release not yet verified |

Priority is chosen by the maintainer, not inferred from the title or the reporter's requested urgency. Consider impact, reproducibility, scope, regressions and safe workarounds. Do not use public labels to disclose private vulnerability severity or exploit details.

| Priority | Guidance |
| --- | --- |
| priority:P0 | Critical data loss or service unavailable |
| priority:P1 | Major functionality impaired |
| priority:P2 | Routine fix or improvement |
| priority:P3 | Minor impact or deferred improvement |

Existing roadmap dependencies and acceptance gates take precedence. Accepted does not authorize implementation. Blocked does not necessarily mean a release blocker. Do not assign priority to an existing issue merely because a label is available.

## Investigate and deduplicate

1. Read the report and confirm the affected version, platform, behavior and scope if known. For a suggestion, clarify the intended outcome; reproduction steps are not required.
2. Search by symptom, diagnostic code and subsystem. Confirm duplicates with evidence, not just a similar title. Link the canonical public issue and explain the relationship without copying private data. Use GitHub's duplicate designation and close only after maintainer review; if a symptom is materially different, keep the issues separate.
3. Reproduce with a fresh isolated test profile, synthetic inputs, supported version and minimal steps. Never reuse a reporter's credentials, accounts, profile or untrusted code. Record expected and observed results, platform and relevant safe diagnostic codes. Distinguish reproduced, not reproduced and insufficient evidence.
4. Request only missing, necessary information using `status:needs-info`. Do not automatically close for inactivity. If accepted, record acceptance criteria and scope; if blocked, record the dependency or missing evidence. Respect existing approval gates before starting work.
5. If the maintainer decides a report is out of scope, explain the decision respectfully and use the existing appropriate label. No automatic bulk closure or status inference.

## From fix to delivery

For a release-bound change, reference the issue with `Refs #N` in the PR and link the PR manually. Avoid closing keywords that would close the issue on merge. Include reproduction evidence, regression coverage, limitations, security/privacy considerations and the relevant acceptance gates. Never add sensitive report contents to a public PR.

After an authorized merge, mark the issue `status:awaiting-release` and keep it open. Confirm the exact fix is included in the published tag, applicable workflows are successful, public assets and the update feed are available. Only then, after maintainer review, comment with the actual version and release link and close the issue. Remove the transient status as appropriate. A merge or a tag alone is not proof of delivery. If publication fails, retain the open issue and record the blocker. Documentation-only changes that require no app release may be closed after their merged result is verified.

## Safe example responses (synthetic, not posted)

- Needs information: Thank you for the report. Could you share the app version and the steps that reproduce this behavior, if known? Please remove account details and any credentials.
- Duplicate: This appears to match the confirmed behavior in the linked issue. We will track the fix there so the investigation stays in one place.
- Release pending: The correction has been merged. The issue remains open until the public release is verified.
- Delivered: The correction is included in the linked verified release. Please reopen the discussion if the problem persists.

These examples are editorial guidance, not automated responses. Do not promise unsupported fixes or publication dates. See [support](SUPPORT.md) for report preparation and its privacy boundaries.
