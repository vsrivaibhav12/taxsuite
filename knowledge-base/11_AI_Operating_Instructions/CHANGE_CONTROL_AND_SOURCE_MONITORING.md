# Change control and source monitoring

## What to monitor

- Finance Acts, Bills becoming Acts, commencement notifications.
- Annual amendments to 1962 Rules and 2026 Rules.
- CBDT notifications, circulars, instructions, orders and FAQs.
- New / revised ITR forms, instructions, schemas, schema-change notes and validation documents.
- ITR offline utility releases and bug-fix notes.
- New Act tax-year forms and filing APIs.
- RPU / FVU versions for e-TDS/TCS.
- Important Supreme Court / High Court / Tribunal judgments relevant to coded tax positions.
- Treaty notifications, protocols and MAP/MLI updates for international tax features.

## Release process

1. Source monitor detects a change; create a source record, don't overwrite.
2. Download official file; hash it; capture publication date and retrieval date.
3. Diff against prior source release (PDF text diff, schema structural diff, form diff).
4. Determine affected legal rule IDs, adapter IDs, validation rules and user workflows.
5. Draft code change and new test cases.
6. CA reviewer signs off legal interpretation and expected result.
7. Automated regression suite passes.
8. Create a new immutable rule / schema adapter release.
9. Deploy with release notes and rollback path.
10. Preserve old calculations and returns against their old rule/schema releases.

## Do not

- Replace an old schema file with a new one under the same filename.
- Change historical rule data in place.
- silently update tax rate tables on the filing server.
- rely on an undocumented portal behaviour.
- use scraping / browser automation to bypass ERI or taxpayer consent.
