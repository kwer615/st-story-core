import { cardModule } from './card-module.js';
import { cardTemplate, withStatus } from './card-template.js';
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
export function cardRuntime(context, current, config, resolveModule = cardModule) {
    const universal = ordinaryRuntime(context);
    let legacy,activeProvider,adapter,activeOwner;
    const template=()=>{
        const spec=cardTemplate(context(),config);
        return withStatus(spec,resolveModule(context(),spec)?.status);
    };
    function use(spec=template()){
        const provider=resolveModule(context(),spec);
        const owner=current();
        if(activeProvider!==provider||activeOwner!==owner){
            activeOwner=owner;activeProvider=provider;
            adapter=provider?.runtime?.(context,current);
        }
        // Only pre-template cards use the compatibility reader. A v2 profile never
        // infers a ruleset from the book title, time label, or character name.
        const base=spec.version===1&&spec.base!=='generic'&&!adapter?
            (legacy??={plan:universal.plan,projectPlot:universal.projectPlot,...douluoRuntime(context,current)}):universal;
        if(!provider)return base;
        return {...base,...adapter,...provider,provider};
    }
    return { template, use };
}
