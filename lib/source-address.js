// Local P identifiers can recur when a second question finds a different
// window in the same paragraph. A previously offered address never changes.
export function addressPassage(row, lookup) {
    if (!row.passage) return row;
    let id = row.id;
    let previous = lookup(id);
    if (!previous) return row;
    const suffix = '-' + (row.offset ?? 0);
    for (let attempt = 0; previous; attempt++) {
        if (
            previous.passage &&
            previous.floor === row.floor &&
            previous.part === row.part &&
            previous.offset === row.offset &&
            previous.quote === row.quote
        )
            return previous;
        id = row.id + suffix + (attempt ? '-' + attempt : '');
        previous = lookup(id);
    }
    return { ...row, id };
}

// Offsets and quotes refer to the same cleaned UTF-16 segment. Old events
// without coordinates can identify a quote, but not which repetition it was.
export function quoteStart(row, part) {
    if (!part || typeof row?.quote !== 'string' || row.quote.length < 2) return -1;
    if (row.offset != null) {
        const n = row.offset;
        return Number.isSafeInteger(n) && n >= 0 && part.startsWith(row.quote, n) ? n : -1;
    }
    return part.indexOf(row.quote);
}
