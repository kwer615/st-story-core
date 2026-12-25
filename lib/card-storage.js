// A local rename can keep the original SQLite and portrait keys. Never
// infer aliases by stripping a version, or accept them from an import.
export function storageAvatar(ctx){
    const avatar=ctx.characters?.[ctx.characterId]?.avatar;
    const names=ctx.extensionSettings?.st_story_core?.storageAliases;
    if(!avatar||!names||!Object.hasOwn(names,avatar))return avatar;
    const previous=names[avatar];
    return typeof previous==='string'&&previous.trim()?previous:avatar;
}
