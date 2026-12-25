import { cardClock, calendarEra } from './card-sync.js';
import { plotScene, projectPlot } from './plot-window.js';
import { bookContext } from './recall.js';
import { plan, plotReadings, readingFallback } from './douluo-story.js';
import { sceneFields } from './ledger.js';
import { playerSeed } from './player.js';
import { powerNotes, soulHeading, soulNaming, missingRingSkills } from './soul-skills.js';

export function douluoRuntime(context, current) {
    const clock = cardClock(context, current);
    return {
        scene: (rows, through, waiting) => plotScene(context(), rows, through, waiting),
        era: (rows, facts) =>
            calendarEra(facts?.时间 || rows?.find((r) => r.type === '场景' && r.field === '时间')?.value) ||
            clock.era(),
        syncEra: clock.sync,
        seed: (through) => playerSeed(context(), through),
        readBook: (source, target) => ({ ...bookContext(source, target, true), novelLibrary: source?.novelLibrary }),
        header: sceneFields,
        plan,
        projectPlot,
        plotReadings,
        readingFallback,
        historyText(text) {
            if (/<douluo_scene\b/i.test(text)) text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
            return text.replace(/<(douluo_state|UpdateVariable)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
        },
        facts: (world, state, body, book) => ({
            skillReferences: powerNotes(world, state, body, book),
            missingRingSkills: missingRingSkills(state, body),
        }),
        notes: (profiles, visible, query) =>
            powerNotes(profiles, visible, query).map((text) => ({
                text,
                heads: [{ key: 'soulSkills', text: soulHeading + '。' + soulNaming }],
            })),
    };
}
