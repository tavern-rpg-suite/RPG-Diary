export const VERSION = '3.10.1';
export const MODULE_NAME = 'rpg_diary';
export const PROMPT_KEY = 'rpg_diary_memory';
export const GRADE_MAX = 5;

export const LOC_ICONS = ['pin', 'tavern', 'clinic', 'school', 'alley', 'roof', 'home', 'map', 'key'];
export const KEY_SOURCES = ['tavern_rpg_engine', 'rpg_phone', 'rpg_map_engine', 'rpg_map', 'rpg_dungeons', 'tavern_bonds_engine', 'rpg_codex', 'tavern_doors'];
export const SRC_LABEL = {
    en: { tavern_rpg_engine: 'Tavern RPG Engine', rpg_phone: 'RPG Phone', rpg_map_engine: 'RPG Map', rpg_map: 'RPG Map', rpg_dungeons: 'RPG Dungeons', tavern_bonds_engine: 'RPG Status Bar + Bonds', rpg_codex: 'RPG Codex', tavern_doors: 'Tavern Doors' },
    ru: { tavern_rpg_engine: 'Tavern RPG Engine', rpg_phone: 'Телефон', rpg_map_engine: 'Карта', rpg_map: 'Карта', rpg_dungeons: 'Кроличья нора', tavern_bonds_engine: 'Отношения', rpg_codex: 'Книга', tavern_doors: 'Двери' }
};

export const IDB_NAME = 'rpg_diary_vectors';
export const IDB_STORE = 'v';

export const STOPWORDS = new Set(('the and for that with was were has had have his her she him you your they them this from but not are and of to in on it is as at be or an a ' +
    'по что как это был была были быть его ему её они их для так вот уже или же над под при без the a но да нет там тут этот эта они мы вы я ты').split(/\s+/));

// Light stemming so "пожар" matches "пожара"/"пожаре": Russian case endings used to make BM25
// miss entries referenced in a different inflection. Query and documents go through the same cut.
export const TOK_GRAM = ['ического', 'ическая', 'ически', 'ами', 'ями', 'ого', 'ому', 'ыми', 'ими', 'ies', 'ах', 'ях', 'ов', 'ев', 'ей', 'ой', 'ый', 'ий', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ым', 'им', 'ых', 'их', 'ом', 'ем', 'ую', 'юю', 'ся', 'es', 'а', 'я', 'ы', 'и', 'у', 'ю', 'е', 'о', 'ь', 'й', 's'];

export const TABS = [['tab_diary', 'book', 't0'], ['tab_mem', 'key', 't7'], ['tab_seasons', 'book', 't8'], ['tab_bond', 'heart', 't6'], ['tab_evt', 'spark', 't5'], ['tab_npc', 'user', 't1'], ['tab_loc', 'map', 't2'], ['tab_gift', 'gift', 't3'], ['tab_gloss', 'gloss', 't4']];
export const TAB_IDS = ['diary', 'mem', 'seasons', 'bond', 'evt', 'npc', 'loc', 'gift', 'gloss'];

export const defaultSettings = {
    enabled: false,
    language: 'en',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: '',
    model: 'google/gemma-4-31b-it',
    temperature: 0.7,
    maxTokens: 16000,
    outputLang: 'follow',
    injectMemory: true,
    injectSummary: true,        // the summary text block specifically (separate from RAG/diary)
    lockNewMemory: false,      // new chats start with the memory text locked
    libraryMode: 'update',      // 'update' = one living memory per chat · 'append' = a new one each time
    autoEvery: 0,               // auto-summarize every N messages (0 = off; works without a Scene Card)         // master switch: off = collect only, never touch the prompt
    injectMode: 'depth',        // 'depth' | 'top' | 'both'
    inChat: false,              // off: everything goes to the top of the prompt, as always; on: the "depth" memory goes into the chat at its depth (a local model then re-reads only the end); "top" stays at the top
    injectOnNew: true,
    injectDiary: true,
    injectWhenFull: true,
    ragToggle: false,
    injectDepth: 4,
    injectEntries: 3,
    injectBudget: 1400,
    notesToAI: false,
    anchorSceneOnly: true,
    whoHere: true,
    compactTemp: 0.5,        // the temperature of 🗜 Compact (copying: lower than the summary's)
    bondsSync: true,         // with RPG Status Bar + Bonds: its live relationship on the People page, and its level taken at each summary
    mergePeople: true,       // "Bonds" and "NPCs" as one tab, "People"
    bookScale: 125,          // % — how large the open book may grow on a big screen (it always fits the screen)
    // what goes to the AI from the book (unticked: kept in the book, not sent)
    sendBond: true, sendEvents: true, sendPeople: true, sendGifts: true, sendPlaces: true, sendGloss: true, sendSeasons: true,           // full cards of the people in the scene (or just mentioned), straight from the book
    // finding memories (all done by code unless marked)
    ragMinScore: true,       // weak matches are not sent
    skipKnown: true,         // not what the summary or the chat in view already say
    sceneSplit: true,        // scenes cut where the scene changes; recalled as whole lines, never mid-word
    ctxHeaders: true,        // each piece searched together with its date, place and who was there
    ragDedupe: true,         // near-identical memories: one of them
    recencyWeight: false,    // fresher and more important first (old plot is never pushed below 60%)
    rerank: false,           // one small model call after each reply re-sorts the found pieces
    persistVectors: true,    // vectors kept in the browser between sessions
    outdatedFacts: true,     // the summary marks records that are no longer true; they stop going to the AI   // relationship levels: only of those in the scene (the main bond always)
    trimCarried: true,       // carried facts do not repeat the summary or the bond line
    autoEntry: false,
    autoSummarize: false,
    autoEntryDays: 1,
    incremental: true,
    carryOver: true,
    carryMode: 'off',
    carryDossier: true,
    carryEntries: true,
    carryScenes: false,
    carrySceneMax: 40,
    ragDossiers: true,
    carry: { summary: '', dossier: '', ts: 0, from: '' },
    sceneSearch: true,
    sceneSkipTail: 30,
    sceneMax: 2,
    useEmbeddings: false,
    embedUrl: '',
    embedKey: '',
    embedModel: 'openai/text-embedding-3-small',
    summaryLibrary: [],
    chatStates: {}
};
