# New Act / Rules 2026 forms — initial crosswalk

**Framework:** Income-tax Act, 2025 / Income-tax Rules, 2026.  
**Primary source:** official Forms download portal and CBDT FAQs on forms / interplay and transition.

| Workflow / purpose | Old Act / Rules form | New Act / Rules form | Engineering note |
|---|---|---|---|
| Foreign remittance information | Form 15CA | Form 145 | Check Rule 220, part selection and thresholds for event date |
| CA certificate for foreign remittance | Form 15CB | Form 146 | New rule and form content must be separately mapped |
| Tax audit report where audited under other law | Form 3CA | Form 26 | Unified form under new Rules; map old parts and new schedules carefully |
| Tax audit report other cases | Form 3CB | Form 26 | Do not assume one-to-one field correspondence |
| Tax audit statement of particulars | Form 3CD | Form 26 | Rebuild the new form model; preserve old year templates |
| Self-declaration for no TDS | Forms 15G / 15H | Form 121 | Check eligibility, declaration and submission rules |
| Lower/nil withholding certificate | Form 13 | Form 128 | Check new Act provision and Rule |
| Salary arrears relief application | Form 10E | Form 39 | Revalidate data fields and legal provision |
| PAN application (Indian individual/entity) | Form 49A | Form 93 / 94 | Distinguish person types |
| PAN application (foreign) | Form 49AA | Form 95 / 96 | Distinguish person types |

This list is a partial, commonly used crosswalk from official FAQ material, not a complete forms migration table. For every form feature, retrieve the notified form, corresponding rule, instructions, schema/utility and effective date. The old form is not automatically valid for an event after 1 April 2026.

## Special design requirement

Forms and returns need a form registry with: `framework`, `form_number`, `purpose`, `rule_reference`, `effective_from`, `effective_to`, `schema_release`, `utility_release`, `validation_release`, `supersedes_form`, `source_url`, `source_sha256`, `status`.
