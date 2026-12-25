import { cardTemplate } from './card-template.js';
import { specialFields } from './douluo-profile.js';
import { douluoRuntime } from './douluo-runtime.js';
import { sceneOf, sceneWindow } from './timeline.js';
import { worldRecords } from './continuity.js';
// Generic lore is searchable under its own title and keywords. No edition,
// card-specific chapter parsing, calendar or inferred plot is needed.
export function ordinaryBook(book) {
    const world = [];
    for (const [i, item] of Object.entries(book?.entries ?? {})) {
        if (typeof item?.content !== 'string' || !item.content.trim()) continue;
        const terms = [item.key ?? item.keys ?? []].flat().filter((x) => typeof x === 'string' && x.trim());
        const title = [item.comment, item.name, terms[0], item.content.slice(0, 32)]
            .find((t) => typeof t === 'string' && t.trim())
            .trim();
        const matches = [...new Set([title, ...terms])];
        world.push({
            id: 'W' + i,
            label: matches.join(' ').slice(0, 112),
            title,
            matches,
            body: item.content,
            fullText: item.content,
            category: '条目',
            section: '',
            plot: '',
            nodes: [],
            foreign: false,
            control: false,
            ...(item.storyPersonal ? { personal: true } : {}),
        });
    }
    return { world, profiles: new Map() };
}
function ordinaryRuntime(context) {
    return {
        excludedFields: specialFields,
        scene: (rows) => sceneOf(rows ?? []),
        era: () => '',
        syncEra: () => '',
        readBook: ordinaryBook,
        seed: (through) => {
            const ctx = context();
            const first = ctx.chat?.find(
                (m, i) => i <= (through ?? Infinity) && m?.is_user && !m.is_system && !m.is_hidden
            );
            const name = first?.name === ctx.name1 ? ctx.name1?.trim() : '';
            return name && !/^(?:user|玩家|主角|我|你|\{\{user\}\})$/i.test(name)
                ? [{ type: '主角', name: '主角', field: '姓名', value: name, floor: 0 }]
                : [];
        },
        plan({ sourceBook, snapshot, query, last, scene }) {
            const { world } = sourceBook;
            const { preview, transition } = sceneWindow(scene, query);
            return {
                timeline: {
                    world,
                    original: world,
                    covered: new Set(),
                    route: { nodes: [], nearest: [], ...(transition && { transition }) },
                    preview,
                    topic: query,
                    subject: query,
                    query,
                    arriving: [],
                    recent: last.slice(-420),
                },
                references: { schedule: [], facts: [], plots: [] },
                history: worldRecords(snapshot.active, ''),
                plotNote: '',
            };
        },
        projectPlot: () => new Set(),
        historyText: (text) => text,
        header: () => [],
        facts: () => ({}),
        notes: () => [],
    };
}
export function cardRuntime(context, current, config) {
    const universal = ordinaryRuntime(context);
    const fourEras = douluoRuntime(context, current);
    const template = () => cardTemplate(context(), config);
    const use = (spec = template()) => (spec.base === 'douluo' ? fourEras : universal);
    return { template, use };
}
