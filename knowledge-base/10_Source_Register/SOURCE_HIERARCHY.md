# Source hierarchy and conflict resolution

1. **Constitution / Acts of Parliament / enacted Finance Acts** — controlling primary legislation.
2. **Gazette-notified Rules and statutory notifications** — binding delegated legislation within enabling powers; verify publication, commencement, amendment and savings.
3. **Binding judicial decisions** — assess jurisdiction, court level, ratio, subsequent appeal/overruling and applicability; CA/legal reviewer decides.
4. **CBDT circulars, instructions and orders** — verify statutory basis, date, scope, whether beneficial/adverse, status and judicial treatment. A circular cannot override the Act or Rules.
5. **Prescribed statutory forms and notified form instructions** — determine prescribed disclosures and form-specific obligations.
6. **Official e-filing JSON schema, schema-change notes and validation rules** — technical contract for submission. They do not amend substantive tax law. If technically inconsistent with law, block and escalate.
7. **CBDT/Income Tax Department FAQs, tutorials, tax reference tables and calculator** — useful official explanatory aids; not substitutes for the Act/Rules and may contain simplifications.
8. **TRACES / Protean RPU-FVU and other authorised utility documentation** — technical filing formats / service behaviour in their specific scope.
9. **Professional publications, vendor manuals, commentaries and case databases** — research aids only; verify every material claim against primary/official source.
10. **AI model memory / forum posts / search snippets** — discovery only; never sole authority for a production tax rule.

## Conflict handling

- Record each conflicting source and its publication/effective dates.
- Determine if conflict is only apparent (e.g. different tax period, amended form, or delayed portal release).
- Do not silently prefer a portal validation rule over primary law, or vice versa.
- Create a blocking issue with exact provisions, URLs, extracts and unresolved question.
- Obtain CA/legal approval; version the decision in the rule release and test library.

## Provenance requirements

For each source file, save: source ID, canonical URL, title, publisher, instrument number, publication date, effective date(s), retrieval timestamp (Asia/Kolkata), filename, file type, file size, SHA-256, previous/superseded relationship, and reviewer status. Never overwrite a source binary in place; store each version immutably.
