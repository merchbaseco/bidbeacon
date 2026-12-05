/** Amazon's bucket for impressions on search terms it does not name (terms with no clicks). */
export const OTHER_SEARCH_TERM = '(Other)';

/** BidBeacon's sentinel for a report row Amazon returned with a null search term. */
export const UNKNOWN_SEARCH_TERM = '(Unknown)';

const ASIN_SEARCH_TERM_REGEX = /^b0[0-9a-z]{8}$/i;

export type SearchTermType = 'KEYWORD' | 'ASIN' | 'OTHER' | 'UNKNOWN';

/**
 * Classify a stored search term. ASIN "searches" come from product and auto targeting and
 * become negative product targets rather than negative keywords.
 */
export const classifySearchTerm = (term: string): SearchTermType => {
    if (term === OTHER_SEARCH_TERM) {
        return 'OTHER';
    }
    if (term === UNKNOWN_SEARCH_TERM) {
        return 'UNKNOWN';
    }
    return ASIN_SEARCH_TERM_REGEX.test(term) ? 'ASIN' : 'KEYWORD';
};
