import { worldRecords } from './continuity.js';

// An enabled Tavern Helper script answers only for the character that owns it.
// JSON metadata is a routing hint. It never contains code to evaluate here.
export function ownerOf(ctx) {
    const ch = ctx.groupId == null && ctx.characters?.[ctx.characterId];
    if (!ch?.avatar) return null;
    return { avatar: ch.avatar, id: ch.data?.extensions?.story_card_module || '' };
}
export function cardModule(ctx) {
    const owner = ownerOf(ctx);
    if (!owner?.id || typeof globalThis.CustomEvent !== 'function' || !globalThis.dispatchEvent) return;
    let provider;
    globalThis.dispatchEvent(new CustomEvent('st-story-core:card-module', { detail: {
        ...owner,
        provide(value) {
            if (value?.version === 1 && value.id === owner.id && typeof value.plan === 'function' && typeof value.readBook === 'function')
                provider = value;
        },
    }}));
    return provider;
}
// A card can use the current book store, but gets no model keys, arbitrary
// endpoint, other characters' library handles, or direct writes to the ledger.
export function bindCardTools(host, context, engine, signal) {
    host.addEventListener('st-story-core:card-service', event => {
        const request = event.detail;
        if (typeof request?.connect !== 'function') return;
        const provider = cardModule(context());
        if (!provider || request.module !== provider) return;
        const avatar = ownerOf(context()).avatar, scope = engine.current();
        function verify() {
            if (signal.aborted || engine.current() !== scope || avatar !== ownerOf(context())?.avatar ||
                provider !== cardModule(context())) throw Error('角色卡已切换，请重新打开');
        }
        request.connect({
            async read() {
                verify();
                const era = engine.era(), key = engine.library.key();
                const result = await engine.loadBook(era);
                verify();
                if (key !== engine.library.key() || era !== engine.era()) throw Error('资料已更换，请重新打开');
                const history = worldRecords(engine.data.active, era);
                const world = provider.timelineWorld?.(result.world, history, engine.data.events, context().name1) ?? result.world;
                return { ...result, world, key, era, scene: engine.scene(), history, reference: engine.data.cardReference };
            },
            save(data,key) {
                verify();
                if (!['import','delete'].includes(data.action)) throw Error('无效的资料操作');
                return engine.novels(data,key);
            },
            key() { verify(); return engine.library.key(); },
            theme: engine.config.theme,
            radius: engine.config.novelRadius,
            setRadius(value) {
                verify();
                if (![0,1,4,8].includes(value)) throw Error('无效的阅读范围');
                engine.config.novelRadius = value;
                engine.saved();
            }
        });
    }, { signal });
}
