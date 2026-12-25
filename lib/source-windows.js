// Split only inside an existing evidence part. Its id and UTF-16 offsets
// are also used for edits, corrections and the final check against the chat.
const width = 200;
const stop = /[。！？!?…\n]|\.(?=\s)/gu;
function boundary(text, start) {
    let end = start + width;
    if (end >= text.length) return text.length;
    const tail = text.slice(start + Math.floor(width / 2), end);
    let cut = 0;
    for (const m of tail.matchAll(stop)) cut = m.index + 1;
    if (cut) return end - tail.length + cut;
    if (/[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
    return end;
}
export function sourceWindows(page, parts) {
    const rows = [];
    for (const { id: part, text: original } of parts) {
        // Legacy parts can break a surrogate pair. Do not shift the stored
        // coordinates by joining parts or substituting a character.
        const text = /[\uD800-\uDBFF]$/u.test(original) ? original.slice(0, -1) : original;
        let offset = /^[\uDC00-\uDFFF]/u.test(text) ? 1 : 0;
        while (offset < text.length) {
            let end = boundary(text, offset);
            // A hard cut through an unpunctuated sentence gets a small overlap.
            const next =
                end < text.length && end - offset >= width - 1 && !/[。！？!?.…\n]/u.test(text[end - 1])
                    ? end - 28
                    : end;
            if (text.length - end === 1) end++;
            const quote = text.slice(offset, end);
            if (quote.length >= 2 && /[\p{L}\p{N}]/u.test(quote)) rows.push({ page, part, offset, quote });
            if (end === text.length) break;
            offset = next;
            if (/[\uDC00-\uDFFF]/u.test(text[offset])) offset--;
        }
    }
    return rows;
}
