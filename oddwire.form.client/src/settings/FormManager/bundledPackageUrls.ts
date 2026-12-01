export const bundledPackageUrls = Object.values(
    {...import.meta.glob('../../_context/data/forms/*.zip', { eager: true, query: '?url', import: 'default' })
    ,...import.meta.glob('../../mods/*/forms/*.zip', { eager: true, query: '?url', import: 'default' })
    })
    .map(url => String(url));
