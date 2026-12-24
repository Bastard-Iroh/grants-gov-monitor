import { log } from 'apify';

const SEARCH2_URL = 'https://api.grants.gov/v1/api/search2';
const FETCH_OPP_URL = 'https://api.grants.gov/v1/api/fetchOpportunity';
const USER_AGENT = 'GrantsGovOpportunityMonitor/0.1 (WebExtract; +https://apify.com/webextract/grants-gov-monitor)';
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 3;
const DETAIL_DELAY_MS = 150;
const MAX_SYNOPSIS_CHARS = 4000;

const NAMED_ENTITIES = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    hellip: '…',
    bull: '•',
    copy: '©',
    reg: '®',
    trade: '™',
    sect: '§',
};

export function decodeHtmlEntities(input) {
    if (typeof input !== 'string' || !input) return '';
    return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity) => {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
        }
        if (entity.startsWith('#')) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
        }
        const key = entity.toLowerCase();
        return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : match;
    });
}

export function cleanText(input, maxChars = null) {
    if (typeof input !== 'string') return null;
    const withoutTags = input.replace(/<[^>]*>/g, ' ');
    const decoded = decodeHtmlEntities(withoutTags).replace(/[ \t\r]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!decoded) return null;
    if (maxChars && decoded.length > maxChars) {
        return `${decoded.slice(0, maxChars - 1).trimEnd()}…`;
    }
    return decoded;
}

export function parseGrantsDateToIso(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;

    // Grants.gov search2 format: MM/DD/YYYY
    const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
    if (slashMatch) {
        const month = slashMatch[1].padStart(2, '0');
        const day = slashMatch[2].padStart(2, '0');
        const year = slashMatch[3];
        return `${year}-${month}-${day}`;
    }

    // Fallback: parseable date string like "Dec 02, 2026 12:00:00 AM EST"
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
        return new Date(parsed).toISOString().slice(0, 10);
    }
    return null;
}

export function computeDaysUntilClose(closeDateIso) {
    if (!closeDateIso) return null;
    const closeMs = Date.parse(`${closeDateIso}T23:59:59Z`);
    if (!Number.isFinite(closeMs)) return null;
    const now = new Date();
    const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return Math.floor((closeMs - todayUtcMs) / 86_400_000);
}

export function parseNullableNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const cleaned = String(value).replace(/[$,\s]/g, '');
    if (!cleaned || /^none$/i.test(cleaned)) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postJsonWithRetry(url, payload, contextLabel) {
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'User-Agent': USER_AGENT,
                },
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
            clearTimeout(timer);

            if (response.status === 429 || response.status >= 500) {
                const retryAfter = Number(response.headers.get('retry-after')) || 0;
                const backoffMs = Math.max(retryAfter * 1000, attempt * 1000);
                log.warning(`${contextLabel}: HTTP ${response.status} on attempt ${attempt}/${MAX_RETRIES}; retrying in ${backoffMs}ms`);
                await sleep(backoffMs);
                continue;
            }

            if (!response.ok) {
                throw new Error(`${contextLabel}: HTTP ${response.status} ${response.statusText}`);
            }

            const json = await response.json();
            if (json && typeof json.errorcode === 'number' && json.errorcode !== 0) {
                throw new Error(`${contextLabel}: Grants.gov API errorcode ${json.errorcode} (${json.msg || 'unknown'})`);
            }
            return json;
        } catch (err) {
            clearTimeout(timer);
            lastError = err;
            if (attempt < MAX_RETRIES) {
                const backoffMs = attempt * 1000;
                log.warning(`${contextLabel}: attempt ${attempt}/${MAX_RETRIES} failed (${err.message}); retrying in ${backoffMs}ms`);
                await sleep(backoffMs);
            }
        }
    }
    throw lastError || new Error(`${contextLabel}: failed after ${MAX_RETRIES} attempts`);
}

function joinPipe(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return '';
    return arr
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join('|');
}

export async function searchOpportunities(filters, maxRecords) {
    const pageSize = Math.min(100, Math.max(1, maxRecords));
    const hits = [];
    let startRecordNum = 0;
    let totalHitCount = 0;

    while (hits.length < maxRecords) {
        const remaining = maxRecords - hits.length;
        const rows = Math.min(pageSize, remaining);
        const payload = {
            rows,
            startRecordNum,
            keyword: typeof filters.keyword === 'string' ? filters.keyword.trim() : '',
            oppStatuses: joinPipe(filters.oppStatuses),
            agencies: joinPipe(filters.agencies),
            fundingCategories: joinPipe(filters.fundingCategories),
            eligibilities: joinPipe(filters.eligibilities),
            fundingInstruments: joinPipe(filters.fundingInstruments),
            // Grants.gov search2 expects Assistance Listing Number under the "cfda" parameter
            cfda: typeof filters.aln === 'string' ? filters.aln.trim() : '',
            sortBy: typeof filters.sortBy === 'string' ? filters.sortBy.trim() : '',
        };

        const res = await postJsonWithRetry(SEARCH2_URL, payload, `search2(offset=${startRecordNum})`);
        const data = res?.data || {};
        totalHitCount = typeof data.hitCount === 'number' ? data.hitCount : totalHitCount;
        const pageHits = Array.isArray(data.oppHits) ? data.oppHits : [];

        if (pageHits.length === 0) break;
        hits.push(...pageHits);
        startRecordNum += pageHits.length;

        if (startRecordNum >= totalHitCount) break;
        if (hits.length < maxRecords) {
            await sleep(100);
        }
    }

    return {
        hitCount: totalHitCount,
        hits: hits.slice(0, maxRecords),
    };
}

export function normalizeSearchHit(hit) {
    const opportunityId = hit?.id !== undefined && hit?.id !== null ? String(hit.id).trim() : null;
    const openDate = parseGrantsDateToIso(hit?.openDate);
    const closeDate = parseGrantsDateToIso(hit?.closeDate);
    const alnList = Array.isArray(hit?.cfdaList)
        ? hit.cfdaList.map((c) => String(c || '').trim()).filter(Boolean)
        : [];

    return {
        opportunityId,
        opportunityNumber: cleanText(hit?.number),
        title: cleanText(hit?.title),
        agencyCode: cleanText(hit?.agencyCode),
        agencyName: cleanText(hit?.agency),
        status: cleanText(hit?.oppStatus)?.toLowerCase() || null,
        openDate,
        closeDate,
        daysUntilClose: computeDaysUntilClose(closeDate),
        docType: cleanText(hit?.docType)?.toLowerCase() || null,
        alnList,
        fundingCategories: null,
        eligibilities: null,
        fundingInstruments: null,
        awardCeiling: null,
        awardFloor: null,
        estimatedTotalFunding: null,
        synopsis: null,
        opportunityUrl: opportunityId ? `https://www.grants.gov/search-results-detail/${opportunityId}` : null,
    };
}

function extractDescriptions(list) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const values = list
        .map((item) => cleanText(item?.description || item?.id))
        .filter(Boolean);
    return values.length > 0 ? values : null;
}

/**
 * Fetches optional non-PII opportunity details from Grants.gov fetchOpportunity.
 * Uses a strict allow-list so individual grantor contact names, emails, and phone numbers
 * (agencyContactName, agencyContactEmail, agencyContactPhone, agencyPhone, publisherUid, etc.)
 * are NEVER stored or emitted.
 */
export async function enrichOpportunityDetails(baseRecord) {
    if (!baseRecord?.opportunityId) return baseRecord;
    const numericId = Number(baseRecord.opportunityId);
    if (!Number.isInteger(numericId) || numericId <= 0) return baseRecord;

    await sleep(DETAIL_DELAY_MS);
    try {
        const res = await postJsonWithRetry(
            FETCH_OPP_URL,
            { opportunityId: numericId },
            `fetchOpportunity(${numericId})`,
        );
        const data = res?.data || {};
        const detail = data.synopsis || data.forecast || null;
        if (!detail) return baseRecord;

        const closeDate = baseRecord.closeDate
            || parseGrantsDateToIso(detail.responseDate || detail.estApplicationResponseDate);

        const cfdasFromDetail = Array.isArray(data.cfdas)
            ? data.cfdas.map((c) => cleanText(c?.cfdaNumber)).filter(Boolean)
            : [];

        return {
            ...baseRecord,
            agencyName: baseRecord.agencyName
                || cleanText(detail.agencyName)
                || cleanText(detail.agencyDetails?.agencyName)
                || cleanText(data.agencyDetails?.agencyName),
            closeDate,
            daysUntilClose: computeDaysUntilClose(closeDate),
            alnList: baseRecord.alnList?.length ? baseRecord.alnList : cfdasFromDetail,
            fundingCategories: extractDescriptions(detail.fundingActivityCategories),
            eligibilities: extractDescriptions(detail.applicantTypes),
            fundingInstruments: extractDescriptions(detail.fundingInstruments),
            awardCeiling: parseNullableNumber(detail.awardCeiling),
            awardFloor: parseNullableNumber(detail.awardFloor),
            estimatedTotalFunding: parseNullableNumber(detail.estimatedFunding),
            synopsis: cleanText(detail.synopsisDesc || detail.forecastDesc, MAX_SYNOPSIS_CHARS),
        };
    } catch (err) {
        log.warning(`Could not enrich opportunity ${baseRecord.opportunityId}: ${err.message}`);
        return baseRecord;
    }
}
