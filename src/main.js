import { createHash } from 'node:crypto';
import { Actor, log } from 'apify';
import { enrichOpportunityDetails, normalizeSearchHit, searchOpportunities } from './grantsApi.js';

const FREE_MAX_WATCHLISTS = 1;
const FREE_MAX_RECORDS = 25;
const DEFAULT_MAX_RECORDS = 100;
const HARD_MAX_RECORDS = 2000;
const DEFAULT_STATE_STORE = 'grants-gov-monitor-state';
const DEFAULT_STATE_KEY = 'GRANT_STATE';
const HHS_ATTRIBUTION = 'This product uses the Grants.gov API but is not endorsed or certified by the U.S. Department of Health and Human Services.';

function sanitizeStringArray(value) {
    if (!Array.isArray(value)) return [];
    return value.map((v) => String(v || '').trim()).filter(Boolean);
}

function clampMaxRecords(value, fallback, cap) {
    const parsed = Number.isFinite(Number(value)) ? Math.floor(Number(value)) : fallback;
    return Math.min(cap, Math.max(1, parsed));
}

function buildWatchlists(input, maxRecordsCap) {
    const baseOppStatuses = sanitizeStringArray(input.oppStatuses);
    const defaultStatuses = baseOppStatuses.length > 0 ? baseOppStatuses : ['posted', 'forecasted'];
    const defaultMax = clampMaxRecords(input.maxRecords, DEFAULT_MAX_RECORDS, maxRecordsCap);

    if (Array.isArray(input.watchlists) && input.watchlists.length > 0) {
        return input.watchlists
            .filter((w) => w && typeof w === 'object')
            .map((w, idx) => {
                const wlStatuses = sanitizeStringArray(w.oppStatuses);
                return {
                    name: typeof w.name === 'string' && w.name.trim() ? w.name.trim() : `Watchlist ${idx + 1}`,
                    keyword: typeof w.keyword === 'string' ? w.keyword : (input.keyword || ''),
                    oppStatuses: wlStatuses.length > 0 ? wlStatuses : defaultStatuses,
                    agencies: sanitizeStringArray(w.agencies).length > 0 ? sanitizeStringArray(w.agencies) : sanitizeStringArray(input.agencies),
                    fundingCategories: sanitizeStringArray(w.fundingCategories).length > 0 ? sanitizeStringArray(w.fundingCategories) : sanitizeStringArray(input.fundingCategories),
                    eligibilities: sanitizeStringArray(w.eligibilities).length > 0 ? sanitizeStringArray(w.eligibilities) : sanitizeStringArray(input.eligibilities),
                    fundingInstruments: sanitizeStringArray(w.fundingInstruments).length > 0 ? sanitizeStringArray(w.fundingInstruments) : sanitizeStringArray(input.fundingInstruments),
                    aln: typeof w.aln === 'string' && w.aln.trim() ? w.aln.trim() : (typeof input.aln === 'string' ? input.aln.trim() : ''),
                    sortBy: typeof w.sortBy === 'string' ? w.sortBy : (typeof input.sortBy === 'string' ? input.sortBy : 'openDate|desc'),
                    maxRecords: clampMaxRecords(w.maxRecords, defaultMax, maxRecordsCap),
                };
            });
    }

    return [
        {
            name: 'Default Search',
            keyword: typeof input.keyword === 'string' ? input.keyword : '',
            oppStatuses: defaultStatuses,
            agencies: sanitizeStringArray(input.agencies),
            fundingCategories: sanitizeStringArray(input.fundingCategories),
            eligibilities: sanitizeStringArray(input.eligibilities),
            fundingInstruments: sanitizeStringArray(input.fundingInstruments),
            aln: typeof input.aln === 'string' ? input.aln.trim() : '',
            sortBy: typeof input.sortBy === 'string' ? input.sortBy : 'openDate|desc',
            maxRecords: defaultMax,
        },
    ];
}

function computeOpportunityHash(record) {
    const canonical = {
        opportunityId: record.opportunityId,
        opportunityNumber: record.opportunityNumber,
        title: record.title,
        agencyCode: record.agencyCode,
        agencyName: record.agencyName,
        status: record.status,
        openDate: record.openDate,
        closeDate: record.closeDate,
        docType: record.docType,
        alnList: [...(record.alnList || [])].sort(),
    };
    return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function sanitizeStoreName(name) {
    if (typeof name !== 'string') return DEFAULT_STATE_STORE;
    const cleaned = name.trim().replace(/[^a-zA-Z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
    return cleaned || DEFAULT_STATE_STORE;
}

function sanitizeStateKey(key) {
    if (typeof key !== 'string') return DEFAULT_STATE_KEY;
    const cleaned = key.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);
    return cleaned || DEFAULT_STATE_KEY;
}

await Actor.init();

try {
    const input = (await Actor.getInput()) || {};
    const isPaying = process.env.APIFY_USER_IS_PAYING === '1';
    const fetchDetails = Boolean(input.fetchDetails);

    log.info(HHS_ATTRIBUTION);

    let effectiveOnlyNewOrChanged = input.onlyNewOrChanged !== false;
    let watchlists = buildWatchlists(input, isPaying ? HARD_MAX_RECORDS : FREE_MAX_RECORDS);
    let freeGateApplied = false;

    if (!isPaying) {
        freeGateApplied = true;
        if (watchlists.length > FREE_MAX_WATCHLISTS) {
            watchlists = watchlists.slice(0, FREE_MAX_WATCHLISTS);
        }
        effectiveOnlyNewOrChanged = false;
        const previewNotice = `Free-plan preview mode active: capped to ${FREE_MAX_WATCHLISTS} search/watchlist, max ${FREE_MAX_RECORDS} records, and stateful diff disabled. Upgrade to any paid Apify plan for unlimited watchlists, full pagination, and persistent diffing.`;
        log.warning(previewNotice);
        await Actor.setStatusMessage(previewNotice);
    }

    const stateStoreName = sanitizeStoreName(input.stateStoreName);
    const stateKey = sanitizeStateKey(input.stateKey);
    let stateStore = null;
    let stateMap = {};
    let stateDirty = false;

    if (effectiveOnlyNewOrChanged) {
        stateStore = await Actor.openKeyValueStore(stateStoreName);
        const existing = await stateStore.getValue(stateKey);
        if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
            stateMap = existing;
        }
        log.info(`Loaded ${Object.keys(stateMap).length} tracked opportunity hashes from store "${stateStoreName}" (key "${stateKey}").`);
    }

    const persistState = async () => {
        if (effectiveOnlyNewOrChanged && stateStore && stateDirty) {
            try {
                await stateStore.setValue(stateKey, stateMap);
                stateDirty = false;
                log.info(`Persisted ${Object.keys(stateMap).length} opportunity hashes to "${stateStoreName}/${stateKey}".`);
            } catch (err) {
                log.error(`Failed to persist diff state: ${err.message}`);
            }
        }
    };

    Actor.on('aborting', persistState);
    Actor.on('migrating', persistState);

    const fetchedAt = new Date().toISOString();
    const aggregated = new Map();
    const watchlistSummaries = [];
    let searchChecksCharged = 0;
    let grantRecordsCharged = 0;
    let skippedUnchanged = 0;
    let chargeLimitReached = false;

    for (const wl of watchlists) {
        if (chargeLimitReached) break;

        log.info(`Evaluating watchlist "${wl.name}" (keyword="${wl.keyword}", statuses=${wl.oppStatuses.join('|')}, maxRecords=${wl.maxRecords})`);

        const searchCharge = await Actor.charge({ eventName: 'search-check', count: 1 });
        searchChecksCharged += 1;

        const { hitCount, hits } = await searchOpportunities(wl, wl.maxRecords);
        watchlistSummaries.push({
            name: wl.name,
            totalApiHits: hitCount,
            fetchedHits: hits.length,
        });

        for (const hit of hits) {
            const normalized = normalizeSearchHit(hit);
            if (!normalized.opportunityId) continue;

            if (aggregated.has(normalized.opportunityId)) {
                const entry = aggregated.get(normalized.opportunityId);
                if (!entry.matchedWatchlists.includes(wl.name)) {
                    entry.matchedWatchlists.push(wl.name);
                }
            } else {
                aggregated.set(normalized.opportunityId, {
                    record: normalized,
                    matchedWatchlists: [wl.name],
                });
            }
        }

        if (searchCharge?.eventChargeLimitReached) {
            log.warning('Pay-per-event charge limit reached after search-check; stopping additional searches.');
            chargeLimitReached = true;
            break;
        }
    }

    let emittedCount = 0;
    let newCount = 0;
    let updatedCount = 0;
    const totalUniqueFetched = aggregated.size;

    for (const [oppId, entry] of aggregated.entries()) {
        if (chargeLimitReached) break;
        if (!isPaying && emittedCount >= FREE_MAX_RECORDS) break;

        const contentHash = computeOpportunityHash(entry.record);
        const prev = stateMap[oppId];
        let changeType = 'new';

        if (effectiveOnlyNewOrChanged) {
            if (prev && prev.hash === contentHash) {
                skippedUnchanged += 1;
                continue;
            }
            changeType = prev ? 'updated' : 'new';
        }

        let finalRecord = entry.record;
        if (fetchDetails) {
            finalRecord = await enrichOpportunityDetails(finalRecord);
        }

        const outputItem = {
            ...finalRecord,
            matchedWatchlists: entry.matchedWatchlists,
            changeType,
            fetchedAt,
        };

        await Actor.pushData(outputItem);
        emittedCount += 1;
        if (changeType === 'updated') updatedCount += 1;
        else newCount += 1;

        if (effectiveOnlyNewOrChanged) {
            stateMap[oppId] = {
                hash: contentHash,
                firstSeenAt: prev?.firstSeenAt || fetchedAt,
                lastChangedAt: fetchedAt,
            };
            stateDirty = true;
        }

        const recordCharge = await Actor.charge({ eventName: 'grant-record', count: 1 });
        grantRecordsCharged += 1;

        if (recordCharge?.eventChargeLimitReached) {
            log.warning('Pay-per-event charge limit reached after grant-record; stopping cleanly.');
            chargeLimitReached = true;
            break;
        }
    }

    await persistState();

    const summary = {
        attribution: HHS_ATTRIBUTION,
        isPayingUser: isPaying,
        freePreviewMode: freeGateApplied,
        onlyNewOrChanged: effectiveOnlyNewOrChanged,
        fetchDetails,
        watchlistsEvaluated: watchlistSummaries.length,
        watchlistSummaries,
        totalUniqueOpportunitiesFetched: totalUniqueFetched,
        recordsEmitted: emittedCount,
        newOpportunities: newCount,
        updatedOpportunities: updatedCount,
        skippedUnchanged,
        chargeLimitReached,
        billingEvents: {
            'search-check': searchChecksCharged,
            'grant-record': grantRecordsCharged,
        },
        completedAt: new Date().toISOString(),
    };

    await Actor.setValue('RUN_SUMMARY', summary);

    const statusLine = freeGateApplied
        ? `Preview complete: ${emittedCount} grant opportunities emitted (free-plan cap: 1 watchlist, 25 records, diff off). Upgrade for stateful monitoring.`
        : `Done: ${emittedCount} emitted (${newCount} new, ${updatedCount} updated), ${skippedUnchanged} unchanged skipped across ${watchlistSummaries.length} watchlist(s).`;

    log.info(statusLine);
    await Actor.setStatusMessage(statusLine);
} catch (err) {
    log.error(`Grants.gov Opportunity Monitor failed: ${err.message}`);
    throw err;
} finally {
    await Actor.exit();
}
