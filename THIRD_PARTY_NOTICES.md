# Third-party notices

## itr-wala

TaxSuite's QA tooling can run a pinned, development-only checkout of `itr-wala` as a differential reference. The raw import candidate adapters in `packages/document-ingestion/src/imports/raw-form26as-text.ts` and `packages/document-ingestion/src/imports/raw-ais-json.ts` are TypeScript layouts derived from the structures observed in itr-wala's `parse_26as.py`, `ais_schema.py` and `redact_ais.py`. The reference checkout and the candidate adapters are development-only; they are not production dependencies, are not imported by the TaxSuite tax engine, and their outputs are not treated as golden tax truth.

- Project: `itr-wala`
- Repository: https://github.com/karanb192/itr-wala
- Pinned commit: `4aa32fbded6545c16b8da25f9f5f67246ceb03ca`
- License: MIT

```text
MIT License

Copyright (c) 2026 Karan Bansal
Copyright (c) 2026 file-itr contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
