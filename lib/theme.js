export function normalizeTheme(value){
    return value==='light'||value==='dark'?value:'auto';
}

export function resolveTheme(mode,prefersDark){
    const theme=normalizeTheme(mode);
    return theme==='auto'?(prefersDark?'dark':'light'):theme;
}

export function toggleTheme(mode,prefersDark){
    return resolveTheme(mode,prefersDark)==='dark'?'light':'dark';
}

export function themeToggleMeta(effectiveTheme){
    const pressed=effectiveTheme==='dark';
    return {label:pressed?'切换到浅色模式':'切换到深色模式',pressed};
}
