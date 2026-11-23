# Retrieval tool remediation specification (proposal)

Status: **PROPOSAL. Not approved, not implemented.** Prepared 23 November 2026. `knowledge-base/tools/fetch_official_sources.py` was not
changed or executed and no network request was made. This specification describes how a *future, separately approved* change to the
retrieval tool (or a replacement) would remove the weaknesses recorded in `SOURCE_ACQUISITION_READINESS.md` section 1. It is not law
and not a statement of what the tool does today. Every requirement below is stated as "shall" for the future version; the current
tool satisfies none of them except where noted.

Baseline findings this addresses (from the read-only assessment): selection is by category only; redirects are followed to any host;
proxy and `.netrc` settings are trusted implicitly; a 403 is retried like any error; the final URL and response headers are not
recorded; timestamps are UTC only; the log is rewritten each run; document identity is not checked; and the docstring claims
`robots.txt` is honoured although the code never reads it.

## 1. Principles

1. **Acquisition is evidence, not interpretation.** The tool stores bytes and metadata. It never decides what a document means.
2. **Explicit is safer than clever.** The tool fetches only what a named, reviewed request authorises.
3. **A refusal is final for automation.** An access restriction is reported, never worked around.
4. **Archived bytes are immutable.** Nothing already archived is ever replaced; corrections are new records.
5. **A person confirms identity.** The tool can check what it can read from the bytes; a named person signs the identity check.

## 2. Requirements

### R-1 Explicit source-ID selection
- The tool shall take one or more `--source-id` values (required; repeatable). Running with none shall fetch nothing and exit non-zero.
- `--only <category>` and any "fetch everything" mode shall be removed or shall require an explicit `--all-reviewed` flag that is
  refused unless every selected entry carries a `retrieval_approval` record (R-12).
- An unknown id shall abort the run before any request. The set of ids actually requested shall be printed and written to the record
  before the first request is made.
- Each selected id shall resolve to exactly one URL in the manifest. An entry with no URL (B-02, B-04 to B-06 today) shall be refused
  with "URL not identified"; the tool shall never infer or search for a URL.

### R-2 Approved-host allow-list and redirect validation
- A reviewed allow-list file (`approved_hosts.yml`, hash-recorded, changed only by a reviewed commit) shall list permitted hosts by
  exact name, scheme (`https` only) and the manifest ids each may serve. Initial candidates, subject to CA confirmation (Q1):
  `www.incometaxindia.gov.in`, `www.incometax.gov.in`, `egazette.gov.in`, and, if the CA approves, `www.indiacode.nic.in`.
  Wildcards and "any `.gov.in`" shall not be used.
- The request URL's host shall be checked before the request. Redirects shall be followed manually, one hop at a time, with a hop
  limit of 5; **each** target shall be checked against the allow-list and the scheme before it is requested. A redirect to a host
  outside the list, to `http`, or to a different path class for the same id shall stop the run for that item with status
  `REDIRECT_REFUSED`, recording the offending target. Nothing is downloaded from the unapproved host.
- The final URL and the full redirect chain shall be recorded (R-5).

### R-3 Proxy and credential handling
- The tool shall create its session with `trust_env = False` so that `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`,
  `REQUESTS_CA_BUNDLE`, `CURL_CA_BUNDLE` and `~/.netrc` are **not** used implicitly.
- A proxy or a CA bundle may be used only if named on the command line (`--proxy`, `--ca-bundle`) and shall then be written to the
  record (proxy host only; never credentials). Corporate-proxy use is a CA/owner decision (Q1), not a default.
- The tool shall accept **no credentials**: no username, password, token, cookie or API key option shall exist. It shall not read
  browser profiles or cookie stores. Any `Set-Cookie` received shall be discarded (cookies are not replayed within the run).
- The identifying `User-Agent` stays (`SVMD-TaxSuite-SourceArchiver/<tool-version> (official-source retrieval)`), and shall include the
  tool version. The tool shall not imitate a browser.
- TLS verification shall remain on; there shall be no `--insecure` option.

### R-4 No retries to overcome access restrictions
- `401`, `403`, `407`, `429`, `451`, any response with a `Retry-After` header, any CAPTCHA or WAF challenge page, and any body that
  asks for sign-in or consent shall each end the item at once with status `ACCESS_RESTRICTED` (or `RATE_LIMITED`). **No retry.**
- Retries are allowed only for transport failures (connection reset, timeout) and `502`/`503`/`504`, at most 2, with back-off
  1 s then 2 s, and only against the identical URL and headers. The retry count shall be recorded.
- After an `ACCESS_RESTRICTED` result the tool shall write the record and shall not be re-run for the same id until a person has
  recorded in the retrieval record why a later attempt is appropriate (R-12). The manual-download route (owner in a normal browser
  session) is the permitted alternative and is governed by the acquisition records, not by the tool.
- The tool shall never alter headers, user agent, referrer, IP, or timing pattern to avoid a block, and shall not use headless
  browsers, scraping or screenshot capture to obtain a document.

### R-5 Final URL and response metadata
For every attempt (success or failure) the record shall hold: requested URL; each redirect hop (status, target); final URL; HTTP
status; response headers `Content-Type`, `Content-Length`, `Content-Disposition`, `Content-Language`, `Date`, `Last-Modified`,
`ETag`, `Server`, `Retry-After` where present; TLS peer certificate subject and issuer and the negotiated protocol; bytes
received; request elapsed time; tool name and version; allow-list hash; Python and `requests` versions. Headers are metadata only
and shall not be treated as the publication date of the instrument (R-8).

### R-6 UTC and Asia/Kolkata timestamps
Every timestamp shall be stored twice: ISO-8601 UTC (`2026-11-23T04:30:00Z`) and the same instant in Asia/Kolkata
(`2026-11-23T10:00:00+05:30`), taken from one clock reading per event, as `SOURCE_HIERARCHY.md` requires. Events: run start, each
request start, each response complete, record written. The tool reads the clock only to stamp records; no tax logic exists in it.

### R-7 Immutable, append-only retrieval records
- Each attempt shall append one JSON object to `10_Source_Register/retrieval_records/<YYYYMMDD>/<run_id>.jsonl` (one file per run,
  created exclusively; refusal to open an existing file). The existing `download_log.json` shall stop being rewritten; it may be
  kept as a historical file and shall be marked superseded.
- A record is never edited. A later correction is a new record with `corrects: <record_id>`.
- Each record shall carry `record_id`, `run_id`, `previous_record_sha256` (a hash chain within and across run files) and its own
  `record_sha256`, so that deletion or alteration is detectable. The run file's final line shall be its hash.
- Records shall be committed to the repository only by a person; the tool does not commit.

### R-8 Document identity checks
Identity is checked in two layers and both results are recorded; **a failed or unchecked identity never silently passes**.
1. **Machine checks, recorded as evidence only.** For a PDF: signature `%PDF`, page count, document-info title, and the text of
   page 1 as extracted; match against the manifest entry's `expected_identity` fields: `title_contains`, `instrument_kind`,
   `instrument_number`, `publication_date`, `effective_from`, `edition_note`, and a list of `must_not_contain` markers (for example a
   different Finance Act year). Result `IDENTITY_MATCH`, `IDENTITY_MISMATCH` or `IDENTITY_NOT_CHECKABLE` (scanned image, no text).
2. **Human confirmation.** A named reviewer records, in a separate append-only record, the title, instrument number, date and
   edition seen in the bytes, with page references. Only this record can move an item to `VERIFIED_ARCHIVED` (together with the CA
   confirmation of provisions). A machine `IDENTITY_MATCH` alone shall not.
- `expected_identity` is entered by a person from the acquisition record. The tool shall not populate it from the downloaded bytes.
- Where identity fails (`IDENTITY_MISMATCH`), the bytes shall be quarantined under `quarantine/` (never under an archive path) and
  the manifest unchanged.

### R-9 No overwriting archived bytes
- Archive paths shall embed the content hash: `<category>/<source_id>/<sha256>.<ext>`, with a stable alias file (a small JSON
  pointer, not a symlink) naming the current archived hash. Writing shall use exclusive creation; an existing path is never opened for writing.
- If the same hash already exists the tool records `DUPLICATE_BYTES` and writes nothing. If different bytes arrive for the same id,
  the new bytes are stored under their own hash and the item is marked `CONTENT_CHANGED_REVIEW_REQUIRED`; the older archived file is
  untouched and remains the cited one until a person re-points the alias in a reviewed commit.
- A leftover `.part` file shall cause the item to stop with `STALE_PART_FILE`; the tool shall not reopen it. Partial files are written
  in a run-specific temporary directory and removed by the tool only when it created them.
- The 250 MB cap stays.

### R-10 Correct the `robots.txt` statement
The current docstring says the script never bypasses "robots controls". The code does not read `robots.txt`. One of two corrections
shall be made, and the CA is asked to choose (Q1 option):
- **(a) Remove the claim** and state truthfully: "This tool identifies itself, requests only the listed URLs, does not follow links
  and does not read `robots.txt`; allowed hosts and paths are fixed by the reviewed allow-list." (Recommended: the tool never
  crawls, so `robots.txt` governs a behaviour it does not have; claiming compliance without checking it is the defect.)
- **(b) Implement** a `robots.txt` check per host before the first request, cache it for the run, record its hash, and refuse a path
  that the file disallows for the tool's agent token, recording `ROBOTS_DISALLOWED`.
The documentation (`knowledge-base/README`, `SOURCE_HIERARCHY.md` if it repeats the claim, and any `tool-scope` text) shall be
searched for the same statement and made consistent.

### R-11 Further hardening carried with the above
- Remove the unused `--include-installers` flag, or implement and document it.
- A `--dry-run` that prints the exact requests that would be made and exits, writing no record, shall exist; it never opens a socket.
- The tool shall not write into `source_manifest.json`. Hash entries are added to the manifest by a person in a reviewed commit.
- The tool shall exit non-zero if any selected item is not `DOWNLOADED_AND_IDENTITY_MATCHED` or `ALREADY_PRESENT_SAME_HASH`.

### R-12 Pre-run authorisation record
Before any run, a signed (committed) `retrieval_approval` file shall name: run purpose; source ids; approved hosts; whether a proxy is
allowed; the person who approved; the CA decision id (Q1); and the date. The tool shall refuse to run without a matching approval
file whose hash it records. A later change to the approved list needs a new approval file.

## 3. Test and review plan for the future change (not executed now)

The future increment shall add automated tests using a local fake server only (no real hosts): id selection; unknown id aborts;
off-list host refused; redirect to an off-list host, to `http` and to a long chain refused; 403/429/`Retry-After` produce one
request only and `ACCESS_RESTRICTED`; `trust_env` off proves proxy variables and `.netrc` ignored; both timestamps present and
consistent; record file exclusive-create and hash-chain verification detects tampering; identity mismatch quarantines; same-hash and
changed-hash behaviour; `.part` handling; no network call in `--dry-run`. A CA-or-owner reviewer then reads the tool and the
allow-list before first use.

## 4. Out of scope
This specification does not authorise changing or running the tool, fetching any document, editing the manifest, or changing
`source_manifest.json` hashes. It does not decide whether a host is acceptable (that is Q1). It does not address the ITR schema and
validation downloads, which share the tool but need their own identity fields.

## 5. Acceptance criteria for the future implementation
All requirements R-1 to R-12 implemented and tested; the tool reviewed by a person other than its author; the CA's Q1 decision
recorded; the allow-list approved; and the first run limited to the ids named in an approval file.
