# Grants.gov Opportunity Monitor: Federal Grant Tracking for New & Changed Opportunities

**Find new federal grant opportunities and get alerted only when a grant is new or changes.** This Actor searches the official **Grants.gov API** by keyword, agency, funding category, eligibility, funding instrument, or Assistance Listing Number (ALN/CFDA). It saves a hash of each opportunity, so scheduled hourly or daily runs return **only brand-new postings or updated grants** (for example a deadline change or status change).

Built by **Dylan Hersch** (**WebExtract**). It uses pure HTTP/JSON, needs no API key and no browser, and runs at 256 MB. It suits nonprofits, universities, grant writers and consultants, local governments, and AI agent pipelines.

> **Official API Notice:** This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.

---

## Sample Output (real Grants.gov opportunity, returned with `fetchDetails: true`)

```json
{
  "opportunityId": "364330",
  "opportunityNumber": "DE-FOA-0003642",
  "title": "Frontier Advancement in Scalable Technologies for Energy Resilience (FASTER)",
  "agencyCode": "DOE-ARPAE",
  "agencyName": "Advanced Research Projects Agency Energy",
  "status": "posted",
  "openDate": "2026-12-02",
  "closeDate": "2027-02-02",
  "daysUntilClose": 40,
  "docType": "synopsis",
  "alnList": ["81.135"],
  "fundingCategories": [
    "Opportunity Zone Benefits",
    "Science and Technology and other Research and Development"
  ],
  "eligibilities": [
    "Unrestricted (i.e., open to any type of entity above), subject to any clarification in text field entitled \"Additional Information on Eligibility\""
  ],
  "fundingInstruments": ["Grant"],
  "awardCeiling": 500000,
  "awardFloor": 0,
  "estimatedTotalFunding": 10000000,
  "synopsis": "NOFO Number: DE-FOA-0003642 - Frontier Advancement in Scalable Technologies for Energy Resilience (FASTER)...",
  "opportunityUrl": "https://www.grants.gov/search-results-detail/364330",
  "matchedWatchlists": ["DOE Clean Energy"],
  "changeType": "new",
  "fetchedAt": "2026-12-24T21:30:00.000Z"
}
```

With `fetchDetails: false` (the default), the detail fields `fundingCategories`, `eligibilities`, `fundingInstruments`, `awardCeiling`, `awardFloor`, `estimatedTotalFunding`, and `synopsis` are `null`.

## Pricing (Pay-Per-Event) and Run-Cost Examples

Pricing is flat on every Apify plan:

| Event | Price (USD) | When it is charged |
| --- | ---: | --- |
| `apify-actor-start` | `$0.00005` | Once per run, when the Actor starts |
| `search-check` | `$0.005` | Once per search or watchlist evaluated in a run, even if no new grants match |
| `grant-record` *(primary)* | `$0.003` | Once per new or changed grant opportunity written to the dataset |

| Example run | Calculation | Approx. cost |
| --- | --- | ---: |
| Daily check, 1 search, 0 new or changed grants | 0.00005 + 1 × 0.005 | **$0.00505** |
| Daily check, 2 watchlists, 10 new or changed grants | 0.00005 + 2 × 0.005 + 10 × 0.003 | **$0.04005** |
| First run, 1 search, 25 grants returned | 0.00005 + 1 × 0.005 + 25 × 0.003 | **$0.08005** |

With `onlyNewOrChanged: true` on a paid plan, unchanged opportunities are skipped and not charged as `grant-record`, so a quiet day costs only the start plus the search checks.

## Copy-Paste Input Example (scheduled multi-watchlist grant tracking)

```json
{
  "watchlists": [
    {
      "name": "DOE Clean Energy",
      "keyword": "energy",
      "agencies": ["DOE"],
      "oppStatuses": ["posted", "forecasted"],
      "maxRecords": 100
    },
    {
      "name": "501(c)(3) Health Grants",
      "fundingCategories": ["HL"],
      "eligibilities": ["12"],
      "oppStatuses": ["posted"],
      "maxRecords": 100
    }
  ],
  "fetchDetails": true,
  "onlyNewOrChanged": true,
  "stateStoreName": "grants-gov-monitor-state",
  "stateKey": "GRANT_STATE"
}
```

Single keyword search:

```json
{
  "keyword": "energy",
  "oppStatuses": ["posted", "forecasted"],
  "sortBy": "openDate|desc",
  "maxRecords": 50,
  "fetchDetails": false,
  "onlyNewOrChanged": true
}
```

---

## Key Features

- **Only new or changed grants (stateful diff mode):** SHA-256 content hashes per opportunity ID are saved in a named Apify Key-Value Store. Later runs return only brand-new postings or modified grants.
- **Multi-watchlist grant monitoring in one run:** Track several topics, agencies, ALNs, or eligibility classes at once. An opportunity that matches several watchlists is returned once, with all matches listed in `matchedWatchlists`.
- **Optional funding and synopsis details:** `fetchDetails: true` adds award ceiling, award floor, estimated total funding, funding categories, eligibilities, funding instruments, and cleaned synopsis text from `fetchOpportunity`.
- **No personal data:** Only agency, program, and opportunity fields are returned. Individual grantor contact names, emails, and phone numbers are excluded.
- **Run summary:** A `RUN_SUMMARY` JSON object is saved to the default Key-Value Store after each run, with watchlist hit counts, new/updated counts, unchanged skipped, and billing event totals.

## Input Reference

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `keyword` | `string` | `""` | Search keyword or phrase (e.g. `"energy"`, `"rural health"`). |
| `oppStatuses` | `string[]` | `["posted", "forecasted"]` | Any of `posted`, `forecasted`, `closed`, `archived`. |
| `agencies` | `string[]` | `[]` | Agency codes (e.g. `"DOE"`, `"HHS"`, `"NSF"`, `"USDA"`). |
| `fundingCategories` | `string[]` | `[]` | Category codes (e.g. `"EN"`, `"HL"`, `"ST"`, `"ED"`). |
| `eligibilities` | `string[]` | `[]` | Eligibility codes (e.g. `"12"` 501(c)(3) nonprofits, `"23"` small businesses). |
| `fundingInstruments` | `string[]` | `[]` | `"G"` grant, `"CA"` cooperative agreement, `"PC"` procurement contract, `"O"` other. |
| `aln` | `string` | `""` | Assistance Listing Number (e.g. `"81.135"`). |
| `sortBy` | `string` | `"openDate\|desc"` | `openDate\|desc`, `openDate\|asc`, `closeDate\|asc`, `closeDate\|desc`. |
| `maxRecords` | `integer` | `100` | Maximum opportunities per search/watchlist (1–2000; free accounts capped at 25). |
| `watchlists` | `object[]` | `[]` | Named watchlists, each with its own filters. A field left out of a watchlist falls back to the top-level value. |
| `fetchDetails` | `boolean` | `false` | Add funding amounts, categories, eligibilities, instruments, and synopsis. |
| `onlyNewOrChanged` | `boolean` | `true` | Return only new or changed opportunities using saved state (paid plans). |
| `stateStoreName` | `string` | `"grants-gov-monitor-state"` | Named Key-Value Store for opportunity hashes. |
| `stateKey` | `string` | `"GRANT_STATE"` | Key inside the state store. |

## Output Schema

| Field | Description |
| --- | --- |
| `opportunityId`, `opportunityNumber` | Grants.gov internal ID and opportunity number |
| `title` | Opportunity title |
| `agencyCode`, `agencyName` | Funding agency |
| `status`, `docType` | Opportunity status and document type (synopsis or forecast) |
| `openDate`, `closeDate` | `YYYY-MM-DD` dates |
| `daysUntilClose` | Days until the close date |
| `alnList` | Assistance Listing (CFDA) numbers |
| `fundingCategories`, `eligibilities`, `fundingInstruments` | Detail lists (with `fetchDetails: true`) |
| `awardCeiling`, `awardFloor`, `estimatedTotalFunding` | Funding amounts in USD (with `fetchDetails: true`) |
| `synopsis` | Cleaned synopsis text (with `fetchDetails: true`) |
| `opportunityUrl` | Grants.gov detail page |
| `matchedWatchlists` | Watchlists that matched this opportunity |
| `changeType` | `new` or `updated` |
| `fetchedAt` | ISO 8601 UTC time of the run |

## Free-Plan Preview Limits

Free Apify accounts can test the Actor in preview mode:
- Maximum **1 search/watchlist** per run
- Maximum **25 grant records** per run
- **Stateful diffing disabled** (no Key-Value Store state is read or written)

Upgrade to any paid Apify plan for multiple watchlists, full pagination (up to 2,000 records per watchlist), and persistent `onlyNewOrChanged` diff mode.

---

## FAQ: Grants.gov Opportunity Monitoring

**How do I get alerts only for new or changed federal grants?**
Keep `onlyNewOrChanged: true` (the default) on a paid Apify plan and schedule the Actor. Opportunity hashes are saved in the `grants-gov-monitor-state` Key-Value Store, and later runs return only opportunities that are new or whose tracked fields changed (number, title, agency, status, open/close dates, document type, or ALN list).

**Which inputs can I use to filter grants?**
`keyword`, `oppStatuses`, `agencies`, `fundingCategories`, `eligibilities`, `fundingInstruments`, `aln`, `sortBy`, and `maxRecords`, either at the top level or inside named `watchlists`.

**Do I need a Grants.gov API key?**
No. The Actor uses the public Grants.gov search and detail endpoints and needs no API key.

**How many searches am I charged for?**
One `search-check` per search or watchlist evaluated. With no `watchlists`, the top-level filters form one "Default Search".

**Does `fetchDetails` cost extra?**
There is no separate detail event. Details are fetched only for opportunities that are actually returned.

**Does the output include personal data?**
No. Individual grantor contact names, emails, and phone numbers are excluded by an allow-list in the detail fetcher.

**Are there rate limits?**
The Actor paginates search results up to each watchlist's `maxRecords` and retries temporary errors. Detail requests are spaced out when `fetchDetails` is enabled.

**What are the free-plan limits?**
Free Apify accounts get 1 search/watchlist and at most 25 grant records per run, and stateful diffing is disabled.

**What does the output look like?**
One normalized JSON object per opportunity with the fields in the Output Schema above. Export it as JSON, CSV, Excel, or XML, or send it to webhooks, spreadsheets, CRMs, or AI agents.

**How much does a run cost?**
`$0.00005` per start + `$0.005` per search/watchlist checked + `$0.003` per new or changed grant returned. See the run-cost examples above.

---

## Data Source & Compliance

- **Official Source:** [Grants.gov Public REST API](https://www.grants.gov/api) (`api.grants.gov/v1/api/search2` and `api.grants.gov/v1/api/fetchOpportunity`).
- **Attribution:** This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.
- **Privacy:** No personal information of individuals is collected or emitted.

## Support

Have a filter request, schema suggestion, or bug report? Open an issue on this Actor's Issues tab on Apify Store.
