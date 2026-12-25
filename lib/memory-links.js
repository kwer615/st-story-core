import { participants, playerIdentity } from './shared.js';
import { witnesses } from './continuity.js';

export { compile as eventLinks } from './mira.js';

// Compare independent snippets. People and locations cannot double as the topic.
function sharedDetail(group, textOf) {
    const names = new Set(group.flatMap((e) => [...(e.people || []), e.place]).filter(Boolean));
    const [first, ...others] = group.map((e) => {
        let text = textOf(e);
        for (const n of names) text = text.replaceAll(n, ' ');
        return text;
    });
    const pairs = new Set();
    for (const word of first.match(/[\p{L}]+/gu) || []) {
        for (let i = 0; i + 1 < word.length; i++) {
            const pair = word.slice(i, i + 2);
            if (others.every((t) => t.includes(pair))) {
                pairs.add(pair);
                if (pairs.size === 2) return true;
                i++;
            }
        }
    }
    return false;
}

// A turn can split a transaction across several places. A notification often
// points back to the promise, while the later handover has no pointer. The
// extra context is local to this read and never becomes a stored relationship.
export function evidenceContext(events, player, query, verify, blocked) {
    const me = playerIdentity(player),
        byFloor = new Map(),
        addresses = new Map(),
        commitments = new Map();
    const direct = (e) => e && !e.inactive && !e.manual && !e.revisions?.length && !e.clarification;
    const successors = new Map();
    for (const e of events.values()) {
        if (e.follows && events.get(e.follows)?.quote === e.previousQuote) {
            if (!successors.has(e.follows)) successors.set(e.follows, new Set());
            successors.get(e.follows).add(e.id);
        }
        if (!byFloor.has(e.floor)) byFloor.set(e.floor, []);
        byFloor.get(e.floor).push(e);
        if (e.kind === '约定' && direct(e))
            for (const actor of participants(e, me)) {
                if (!commitments.has(actor)) commitments.set(actor, []);
                commitments.get(actor).push(e);
            }
        if (!direct(e) || e.kind !== '亲历') continue;
        // Only look for an address the player actually used. A summary can
        // locate the line, but cannot by itself establish a new identity.
        const text = [e.summary, e.quote].join(' ');
        for (const m of text.matchAll(
            /(?:外号|别名|别称|绰号|代号|化名|昵称|曾用名|称作|称为|人称|绰称|叫作|唤作)(?:是|为|叫)?[：: ]*[“‘「『"']?([\p{L}\d·-]{2,32})/gu
        )) {
            const key = m[1];
            if (!query.includes(key)) continue;
            const owners = participants(e, me).filter((n) => text.includes(n));
            if (owners.length !== 1) continue;
            const name = owners[0],
                proof = verify(e);
            if (!proof) continue;
            for (const part of proof.parts) {
                if (blocked.has(e.floor + '-' + part.id)) continue;
                const at = part.text.indexOf(key);
                if (at < 0) continue;
                const excerpt = part.text.slice(Math.max(0, at - 180), at + key.length + 220);
                if (!excerpt.includes(name)) continue;
                if (!addresses.has(key)) addresses.set(key, { name, e, excerpt });
                else if (addresses.get(key)?.name !== name) addresses.set(key, null);
                break;
            }
        }
    }
    function identity(e) {
        const actors = participants(e, me);
        return [...addresses.values()].filter((a) => a && actors.includes(a.name) && a.e.id !== e.id);
    }
    function conflicts(a, b) {
        const tokens = (s) =>
            s.match(/[A-Za-z]*\d+[A-Za-z\d-]*|[零〇一二三四五六七八九十百千万两]+(?=号|组|班|枚|张|件)/gu) || [];
        const left = tokens(a),
            right = tokens(b);
        return left.length && right.length && !left.some((n) => right.includes(n));
    }
    // Unlinked older saves: require one unambiguous long verbatim phrase
    // in both original quotations. Exclude cast, location and broken links.
    function unlinked(head, actors) {
        const options = new Set(actors.flatMap((n) => commitments.get(n) || []));
        if (!options.size) return;
        const strip = (e) => {
            let text = e.quote;
            for (const name of [...e.people, e.place].filter(Boolean)) text = text.replaceAll(name, ' ');
            return text;
        };
        const target = strip(head);
        const phrases = [...target.matchAll(/(?=([\p{L}\d]{6}))/gu)].map((m) => m[1]);
        if (!phrases.length) return;
        let found;
        for (const e of options) {
            if (e.floor >= head.floor || e.follows || successors.has(e.id)) continue;
            const text = strip(e);
            if (!phrases.some((p) => text.includes(p)) || conflicts(text, target) || !verify(e)) continue;
            if (found) return;
            found = e;
        }
        if (found) return [found];
    }
    function origin(head) {
        if (!direct(head) || head.kind !== '亲历' || head.follows) return;
        const candidates = byFloor.get(head.floor);
        if (!candidates) return;
        const actors = participants(head, me),
            matches = new Map();
        if (!candidates.some((e) => e.follows)) return unlinked(head, actors);
        for (const link of candidates) {
            if (!link.follows || !direct(link) || link.kind !== '亲历') continue;
            const prior = events.get(link.follows);
            if (
                !direct(prior) ||
                prior.floor >= head.floor ||
                link.previousQuote !== prior.quote ||
                prior.kind !== '约定'
            )
                continue;
            if (successors.get(prior.id)?.size !== 1 || successors.has(link.id) || conflicts(head.quote, prior.quote))
                continue;
            const other = participants(link, me),
                partners = participants(prior, me);
            if (!partners.some((n) => actors.includes(n) && other.includes(n))) continue;
            // Two independent spans in all three records. A shared actor,
            // address, date or venue alone must never join two errands.
            const group = [head, link, prior];
            if (
                !sharedDetail(group, (e) => [e.title, e.summary, e.quote].join(' ')) ||
                !verify(link) ||
                !verify(prior)
            )
                continue;
            matches.set(prior.id, [prior, link]);
        }
        if (matches.size === 1) return matches.values().next().value;
    }
    // A handover can change every participant except the player. Only use
    // two separate stretches of original wording, each unique to this pair.
    // A single long shared phrase still counts once.
    const eligible = (e) => direct(e) && e.quote && !blocked.has(e.floor + '-' + e.part);
    function earlier(selected) {
        const personal = (e) => eligible(e) && e.kind === '亲历' && e.people?.some(me) && witnesses(e).some(me);
        const signature = (e) => {
            let text = e.quote;
            for (const n of [...e.people, e.place].filter(Boolean)) text = text.replaceAll(n, ' ');
            return text;
        };
        const grams = (text) => new Set([...text.matchAll(/(?=([\p{L}\d]{3}))/gu)].map((m) => m[1]));
        const heads = selected.filter((e) => personal(e) && verify(e));
        const needles = new Map(),
            items = new Map();
        for (const head of heads) {
            const text = signature(head);
            items.set(head, text);
            for (const gram of grams(text)) needles.set(gram, []);
        }
        if (!needles.size) return [];
        for (const e of events.values()) {
            if (!personal(e)) continue;
            const text = signature(e);
            const hits = [...grams(text)].map((g) => needles.get(g)).filter((list) => list && list.length < 3);
            if (!hits.length || !verify(e)) continue;
            items.set(e, text);
            for (const list of hits) list.push(e);
        }
        const found = [];
        const separate = (text, keys) => {
            let count = 0,
                last = -3;
            for (let i = 0; i < text.length - 2; i++) {
                if (!keys.has(text.slice(i, i + 3))) continue;
                if (i > last + 2) count++;
                last = i;
            }
            return count >= 2;
        };
        for (const head of heads) {
            const candidates = new Map();
            for (const g of grams(items.get(head))) {
                const pair = needles.get(g);
                if (pair.length !== 2 || !pair.some((e) => e.id === head.id)) continue;
                const prior = pair.find((e) => e.floor < head.floor);
                if (!prior) continue;
                if (!candidates.has(prior)) candidates.set(prior, new Set());
                candidates.get(prior).add(g);
            }
            for (const [mid, keys] of candidates) {
                if (keys.size < 2 || conflicts(head.quote, mid.quote)) continue;
                if (separate(items.get(head), keys) && separate(items.get(mid), keys)) found.push({ mid, end: head });
            }
        }
        return found;
    }
    // Read between two verified encounters. An intermediary can mention
    // the principal without the principal being present or knowing about it.
    // Never infer a permanent link or change the status of an agreement.
    function between(selected) {
        const partners = new Map(),
            spans = [],
            found = new Map();
        const quote = (e) => e.quote;
        for (const e of selected.filter(eligible).sort((a, b) => a.floor - b.floor)) {
            for (const actor of participants(e, me)) {
                if (!e.quote.includes(actor) || !verify(e)) continue;
                if (!partners.has(actor)) partners.set(actor, []);
                const prior = partners.get(actor);
                for (const a of prior) {
                    if (e.floor - a.floor < 2 || conflicts(a.quote, e.quote)) continue;
                    if (sharedDetail([a, e], quote)) spans.push({ a, e, actor });
                }
                prior.push(e);
            }
        }
        if (!spans.length) return [];
        const chosen = new Set(selected.map((e) => e.id));
        for (const mid of events.values()) {
            if (chosen.has(mid.id) || !eligible(mid) || !['听闻', '亲历', '约定'].includes(mid.kind)) continue;
            for (const { a, e, actor } of spans) {
                if (mid.floor <= a.floor || mid.floor >= e.floor || !mid.quote.includes(actor)) continue;
                if (!witnesses(mid).some(me) || conflicts(a.quote, mid.quote) || conflicts(e.quote, mid.quote))
                    continue;
                if (!sharedDetail([a, e, mid], quote) || !verify(mid)) continue;
                found.set(mid.id, { mid, end: e });
                break;
            }
        }
        return [...found.values()].sort((a, b) => a.mid.floor - b.mid.floor);
    }
    function supporting(selected) {
        return [...between(selected), ...earlier(selected)];
    }
    return { identity, origin, supporting, floor: (n) => byFloor.get(n) };
}

// Keep an end and a beginning before using the remaining room on intermediate
// steps. These are search candidates only. A shared name never creates a link.
export function endpoints(records) {
    if (records.length < 2) return records;
    return [records.at(-1), records[0], ...records.slice(1, -1).reverse()];
}

export function associatedEvents(rows, ranking, semantic, links, names, resolve = (x) => x) {
    const byId = new Map(rows.map((e) => [e.id, e])),
        result = new Map();
    const add = (e) => {
        if (e && !e.inactive) result.set(e.id, e);
    };
    const leads = [
        ...new Set([
            ...ranking
                .filter((x) => x.pairs)
                .slice(0, 6)
                .map((x) => x.row.id),
            ...semantic.slice(0, 6),
        ]),
    ];
    for (const id of leads) for (const e of endpoints(links.related(id)).slice(0, 2)) add(byId.get(e.id));
    // Old saves may have no explicit link. Let the selector see later records
    // for the subject as alternatives, without asserting that they are outcomes.
    // Rotate between subjects rather than letting the first actor take every
    // slot. Include the encounters on either side of the closest match.
    const histories = [];
    for (const name of names) {
        const related = rows.filter((e) => e.people?.some((n) => resolve(n) === name));
        if (!related.length) continue;
        const ids = new Set(related.map((e) => e.id));
        const ordered = ranking.filter((hit) => ids.has(hit.row.id) && hit.pairs).map((hit) => hit.row);
        // A cast list can include a bystander. Prefer the subject's own
        // encounters, then retain witnesses as additional possibilities.
        const direct = related.filter((e) => e.title?.includes(name));
        const sequence = direct.length >= 2 ? direct : related;
        const primary = new Set(sequence);
        const first = ordered.find((e) => primary.has(e)) || sequence.at(-1);
        const at = sequence.indexOf(first);
        const lane = [
            first,
            sequence[at + 1],
            related.at(-1),
            sequence[at + 2],
            at > 0 && sequence[at - 1],
            sequence[0],
        ];
        histories.push({
            size: related.length,
            lane: [...new Set([...lane, ...ordered, ...sequence, ...related].filter(Boolean))],
        });
    }
    histories.sort((a, b) => a.size - b.size);
    for (let i = 0; i < 12; i++) for (const h of histories) add(h.lane[i]);
    for (const hit of ranking.slice(0, 20)) if (hit.pairs) add(hit.row);
    return [...result.values()];
}
