import { plotCalendar } from './plot-calendar.js';
import { preparePlot, plotReadings } from './plot-context.js';
import { worldRecords } from './continuity.js';
import { turnTimeline } from './recall.js';
import { currentBranch } from './evolution.js';
import { directPlot } from './plot-window.js';
export { plotReadings };

// Ordinary recall can supply evidence of a change, but it cannot select the scene.
export function plan({ snapshot, scene, currentEra, sourceBook, player, query, continuation, last, resolveScene }) {
    const { world } = sourceBook;
    const history = worldRecords(snapshot.active, currentEra);
    const timeline = turnTimeline(world, history, snapshot.events, player, scene, continuation ? '' : query, last, resolveScene);
    timeline.route.branch = currentBranch(
        timeline.route,
        snapshot.active,
        currentEra,
        snapshot.events,
        world,
        player
    );
    timeline.scripted = world.some((r) => r.plot && !r.foreign);
    const references = preparePlot(timeline, sourceBook.novelLibrary);
    // A player can remember an earlier place without moving the current scene.
    // Offer only that named site as historical background, not the other chapters.
    timeline.pastReferences = new Set();
    if (
        timeline.scripted &&
        !timeline.reading &&
        /想起|记得|记起|回想|回忆|忆起|还记不记得|当年|上回|上次/u.test(query)
    ) {
        for (const n of timeline.route.nodes) {
            if (!(n.distance > 0) || n.chapter.foreign || n.cause || references.affected.has(n.chapter.plot))
                continue;
            const named = n.where
                .split('·')
                .slice(1)
                .some((place) => place.length >= 3 && query.includes(place));
            if (named) timeline.pastReferences.add(n.chapter.id);
        }
    }
    references.schedule = plotCalendar(timeline.route, { ...timeline.preview, 阶段: timeline.calendarStage }, timeline.subject);

    const plotNote =
        references.report ||
        (timeline.scripted && !timeline.route.side && (!currentEra || !timeline.route.dated) ? (currentEra ? '剧情未定位，请核对场景时间和纪年' : '剧情未定位，未识别当前时代') : '');
    return { timeline, references, history, plotNote };
}

export function readingFallback(context, index) {
    const { window, center, affected, remainder } = context;
    if (
        index.reference ||
        index.sources?.some((s) => s.lookup) ||
        index.route.side ||
        !center ||
        !window[0]?.confirmed ||
        !window[0].current ||
        remainder ||
        affected.has(center.chapter.plot)
    )
        return [];
    return directPlot(index.route, index.scene, [window[0]]);
}
