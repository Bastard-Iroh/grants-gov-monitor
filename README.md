# Grants.gov Opportunity Monitor (New & Changed)

Monitor new and updated **U.S. federal grant opportunities** directly from the official **Grants.gov API** with **stateful Key-Value Store diffing**, multi-watchlist filtering, and optional synopsis/funding enrichment.

Built by **Dylan Hersch** (**WebExtract**) as a fast, lightweight, pure-HTTP/JSON Apify Actor — no headless browser overhead, no API key required, and zero personal data collection.

> **Official API Notice:** This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.

---

## Why Use Grants.gov Opportunity Monitor?

- **Only What's New or Changed (Stateful Diff Mode):** Stores SHA-256 content hashes per opportunity ID in a named Apify Key-Value Store. Schedule hourly or daily runs and receive **only brand-new postings or modified grants** (deadline shifts, status transitions, title updates) — never pay twice for unchanged opportunities.
- **Multi-Watchlist Monitoring in One Run:** Track multiple grant topics, agencies, Assistance Listing Numbers (ALN / CFDA), or eligibility classes in a single scheduled run, with automatic cross-watchlist deduplication.
- **Optional Enriched Funding & Synopsis Details:** Toggle `fetchDetails: true` to pull award ceiling, award floor, estimated total funding, funding categories, eligibilities, funding instruments, and cleaned plain-text synopsis from `fetchOpportunity`.
- **Zero Personal Data (Strict PII Exclusion):** Emits only official federal agency, program, and funding opportunity fields. Individual grantor contact names, personal emails, and phone numbers are strictly excluded.
- **Fast & Low-Memory:** Pure Node.js HTTP/JSON running cleanly at 256 MB RAM. Ideal for nonprofits, universities, grant consultants, local governments, and AI agent pipelines.

---

## Pricing (Pay-Per-Event)

Flat, transparent pricing across all Apify plan tiers — no surprise monthly rentals:

| Event | Price (USD) | When Charged |
| --- | ---: | --- |
| `apify-actor-start` | `$0.00005` | Once when the Actor starts |
| `search-check` | `$0.005` | Once per search/watchlist evaluated in a run (even if 0 new grants match) |
| `grant-record` *(primary)* | `$0.003` | Once per new or changed grant opportunity written to the dataset |

With `onlyNewOrChanged: true` enabled on a daily schedule, quiet days with zero new grants cost only the actor start + `search-check` event.

---

## Free-Plan Preview Limits

Free Apify accounts can test the Actor in **preview mode**:
- Maximum **1 search/watchlist** per run
- Maximum **25 grant records** per run
- **Stateful diffing disabled** (no Key-Value Store state read/written)

Upgrade to any paid Apify plan to unlock unlimited watchlists, full pagination (up to 2,000 records per watchlist), and persistent `onlyNewOrChanged` diff mode.

---

## Input Example

### Single Keyword Search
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

### Multi-Watchlist Scheduled Monitor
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

---

## Output Example

Each dataset item is a normalized JSON object:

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

A machine-readable `RUN_SUMMARY` JSON object is also saved to the default Key-Value Store after every run with watchlist hit counts, new/updated counts, skipped unchanged counts, and billing event totals.

---

## Data Source & Compliance

- **Official Source:** [Grants.gov Public REST API](https://www.grants.gov/api) (`api.grants.gov/v1/api/search2` and `api.grants.gov/v1/api/fetchOpportunity`).
- **Attribution:** This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.
- **Privacy:** No personal information of individuals is collected or emitted.

---

## Support

Have a filter request, schema suggestion, or bug report? Open an issue on this Actor's Issues tab on Apify Store.
