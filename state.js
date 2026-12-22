import { getContext, extension_settings } from '../../../extensions.js';
import { saveSettingsDebounced, saveSettings as stSaveSettings } from '../../../../script.js';
import { MODULE_NAME, defaultSettings } from './constants.js';
import { locIconFor } from './icons.js';
import { translate } from './locales/i18n.js';

export const rt = {
    settings: {},
    state: null,
    currentChatId: null,   // chat the in-memory `state` belongs to
    pendingChatId: null,   // id reported by CHAT_CHANGED, before the state is (re)loaded
    stateReady: false,     // false while switching chats; saving is blocked
    externalKey: null,
    externalLabel: '',
    extSources: {},
    lastFinish: '',        // why the last reply ended, as the server says ('stop', 'length', or '' when it does not say)
    aiBusy: false,
    lastQueryVec: null,
    embedBusy: false,
    embedTimer: null,
    embedWorking: false,
    idbP: null,
    rerankCache: null,
    rerankBusy: false,
    lastQSet: new Set(),
    hereIds: new Set(),
    lastInjection: { text: '', chars: 0, tokensEst: 0, parts: [] },
};

export const vecCache = new Map();   // key `${chunkId}:${hash}` -> Float array. In-memory only (not persisted).

export const ui = {
    query: '',
    tab: 0,
    ei: 0,
    seasonSel: 0,
    bondSel: 0,
    evtSel: 0,
    npcSel: 0,
    locSel: 0,
    giftSel: 0,
    filterOld: 'all',
    lastRenderKey: '',
    editing: null,
    bookOpen: false,
    animating: false,
    mobileSide: 'L',
    bigFromMenu: false,   // opened from the Suite Menu: the larger book, until it is closed
};

export const hooks = {
    scheduleEmbed: null,
    buildInjection: null,
    renderPanel: null,
    openModal: null,
    closeModal: null,
    ensureButton: null,
    applyDossierData: null,
};

export function setHooks(next) {
    Object.assign(hooks, next);
}

export function t(key, vars) {
    return translate(rt.settings.language, key, vars);
}

export function outLang() {
    if (rt.settings.outputLang === 'en') return 'English';
    if (rt.settings.outputLang === 'ru') return 'Russian';
    return rt.settings.language === 'ru' ? 'Russian' : 'English';
}

/* ============================================================ SETTINGS + STATE */
export function loadSettings() {
    if (!extension_settings[MODULE_NAME]) extension_settings[MODULE_NAME] = {};
    rt.settings = Object.assign({}, defaultSettings, extension_settings[MODULE_NAME]);
    if (!rt.settings.chatStates) rt.settings.chatStates = {};
}

export function saveSettings(immediate = true) {
    extension_settings[MODULE_NAME] = rt.settings;
    if (immediate && typeof stSaveSettings === 'function') {
        try { const p = stSaveSettings(); if (p && typeof p.catch === 'function') p.catch(() => { }); return; }
        catch (e) { /* fall through */ }
    }
    if (typeof saveSettingsDebounced === 'function') saveSettingsDebounced();
}

export function ownsChat(id) {
    return !!(rt.stateReady && id && rt.currentChatId === id && chatKey() === id);
}

export function freshState() {
    return { author: '', entries: [], events: [], npcs: [], locations: [], gifts: [], glossary: [], seasons: [], dossierBackups: [], notes: '', summary: '', memoryLocked: false, pendingMemory: '', carriedDossier: '', archiveScenes: [], bond: null, summaries: [], summarizedCount: 0, lastSummaryDay: null, meta: { created: Date.now() } };
}

/* Anything saved under a bare "group_<id>" key was written when every chat in that
   group shared one diary. It cannot be split apart after the fact — there is no way to
   tell which entry belonged to which chat — so it is handed to the first group chat
   that asks for it and left alone otherwise. Nothing is deleted: the old key stays put,
   and an export still contains it. */
export function adoptLegacyGroupState(chatId) {
    if (!chatId || !chatId.startsWith('group_') || !chatId.includes('__')) return null;
    const legacy = 'group_' + chatId.slice(6, chatId.indexOf('__'));
    const old = rt.settings.chatStates && rt.settings.chatStates[legacy];
    if (!old || rt.settings.chatStates[chatId]) return null;
    if (rt.settings.legacyGroupAdopted && rt.settings.legacyGroupAdopted[legacy]) return null;
    if (!rt.settings.legacyGroupAdopted) rt.settings.legacyGroupAdopted = {};
    rt.settings.legacyGroupAdopted[legacy] = chatId;
    console.warn('[RPG Diary] a diary shared by a whole group was moved to', chatId, '- the old copy is kept at', legacy);
    return JSON.parse(JSON.stringify(old));
}

export function loadState() {
    // an explicit external diary always wins over a pending chat switch
    const chatId = rt.externalKey || rt.pendingChatId || chatKey();
    if (!chatId) { rt.currentChatId = null; rt.pendingChatId = null; rt.stateReady = false; rt.state = freshState(); return; }
    rt.currentChatId = chatId; rt.pendingChatId = null; rt.stateReady = true;
    const adopted = adoptLegacyGroupState(chatId);
    if (adopted) { rt.settings.chatStates[chatId] = adopted; saveSettingsDebounced(); }
    if (rt.settings.chatStates[chatId]) {
        rt.state = rt.settings.chatStates[chatId];
        const f = freshState();
        for (const k in f) if (!(k in rt.state)) rt.state[k] = f[k];
        for (const arr of ['entries', 'events', 'npcs', 'locations', 'gifts', 'glossary', 'seasons', 'dossierBackups', 'summaries', 'archiveScenes']) if (!Array.isArray(rt.state[arr])) rt.state[arr] = [];
    } else {
        rt.state = freshState();
        if (rt.settings.lockNewMemory) rt.state.memoryLocked = true;
        rt.settings.chatStates[chatId] = rt.state;
    }
}

export function saveState(immediate = true) {
    if (!rt.stateReady || !rt.currentChatId) return;               // mid-switch: do not write
    if (chatKey() && chatKey() !== rt.currentChatId) return;    // state belongs to a chat we left
    rt.settings.chatStates[rt.currentChatId] = rt.state;
    saveSettings(immediate);
    if (hooks.scheduleEmbed) hooks.scheduleEmbed();
}

/* ============================================================ HELPERS */
export function genId() { return Math.random().toString(36).slice(2, 9); }

export function externalLines() {
    if (!rt.externalKey) return null;
    const fn = rt.extSources[rt.externalKey];
    if (typeof fn !== 'function') return null;
    try {
        const r = fn();
        if (Array.isArray(r)) return r.filter(Boolean).map(String);
        if (typeof r === 'string' && r.trim()) return r.split('\n').filter(Boolean);
    } catch (e) { console.error('[Diary] external source error:', e); }
    return null;
}

export function isExternal() { return !!rt.externalKey; }

export function chatKey() {
    if (rt.externalKey) return rt.externalKey;
    const c = getContext();
    if (c.chatId) return c.chatId;
    const gid = c.groupId || c.selected_group;
    if (gid) {
        try {
            const g = (c.groups || []).find(x => x && x.id === gid);
            // chat_id is the file currently open; chats[] is every chat this group has
            const cid = g && (g.chat_id || (Array.isArray(g.chats) && g.chats.length === 1 ? g.chats[0] : null));
            if (cid) return 'group_' + gid + '__' + cid;
        } catch (e) { /* fall through */ }
        return null;   // do NOT fall back to the group id: it would merge every chat in it
    }
    return null;
}

export function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function clamp(n, lo, hi) {
    n = parseInt(n);
    if (!isFinite(n)) n = lo;
    return Math.max(lo, Math.min(hi, n));
}

/* ============================================================ BRIDGE READS */
export function readVitals() {
    try {
        const v = window.RPG && window.RPG.vitals;
        if (!v || !v.available) return null;
        if (v.isEnabled && !v.isEnabled()) return null;
        const hp = v.getHp ? v.getHp() : null;
        return {
            hp: hp ? hp.hp : null, hpMax: hp ? hp.max : null,
            mana: v.getMana ? v.getMana() : null, fatigue: v.getFatigue ? v.getFatigue() : null,
            level: v.getLevel ? v.getLevel() : null, buffs: (v.listBuffs ? v.listBuffs() : []) || []
        };
    } catch (e) { return null; }
}

export function sceneDayNumber(dateStr) {
    if (!dateStr) return null;
    const m = String(dateStr).match(/(\d{1,4})/);
    return m ? parseInt(m[1]) : null;
}

export function readScene() {
    // 1) preferred: the RPG Scene Card bridge (window.RPG.scene.get())
    try {
        const s = window.RPG && window.RPG.scene;
        if (s) {
            let d = null;
            for (const m of ['get', 'state', 'now', 'getTime', 'current']) { if (typeof s[m] === 'function') { d = s[m](); break; } }
            if (d && typeof d === 'object') {
                // the place: the suite's one answer (the newer of a move on the Map and the story's), else the card's
                let wp = null;
                try { wp = window.RPG && window.RPG.world && window.RPG.world.place ? window.RPG.world.place() : null; } catch (e) { wp = null; }
                return {
                    label: d.timeLabel || d.label || [d.date, d.time].filter(Boolean).join(' · ') || d.time || null,
                    day: (typeof d.day === 'number') ? d.day : sceneDayNumber(d.date),
                    weather: d.weather || null, season: d.season || null,
                    loc: wp || d.location || d.loc || d.place || null
                };
            }
        }
    } catch (e) { /* ignore */ }
    // 2) fallback: read the Scene Card's per-message data directly (works even if it has no bridge)
    try {
        const chat = getContext().chat || [];
        for (let i = chat.length - 1; i >= 0; i--) {
            const d = chat[i] && chat[i].extra && chat[i].extra.rpg_info_box;
            if (d && typeof d === 'object') {
                const label = [d.date, d.time].filter(Boolean).join(' · ') || d.date || d.time || null;
                if (!label && !d.location) continue;
                return { label, day: sceneDayNumber(d.date), weather: d.weather || null, season: null, loc: d.location || null };
            }
        }
    } catch (e) { /* ignore */ }
    return null;
}

export function currentStamp() {
    // An external diary (phone conversation etc.) does not live in the open chat's scene:
    // its entries must not be stamped with the CHAT's Scene Card day/weather/location.
    if (isExternal() || (rt.state && rt.state.meta && rt.state.meta.external)) {
        return { label: nowLabel(), day: null, weather: '', loc: '', locIcon: 'pin', source: 'system' };
    }
    const sc = readScene();
    if (sc && (sc.label || sc.day != null || sc.loc)) {
        const label = sc.label || (sc.day != null ? `${t('day_word')} ${sc.day}` : nowLabel());
        return { label, day: sc.day, weather: sc.weather || '', loc: sc.loc || '', locIcon: locIconFor(sc.loc), source: 'scene' };
    }
    return { label: nowLabel(), day: null, weather: '', loc: '', locIcon: 'pin', source: 'system' };
}

export function nowLabel() {
    const now = new Date();
    const loc = rt.settings.language === 'ru' ? 'ru-RU' : 'en-US';
    return now.toLocaleDateString(loc, { day: 'numeric', month: 'long' }) + ' · ' + now.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
}

export function norm(x) {
    return String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function parseAliases(str) {
    if (Array.isArray(str)) return str.map(x => String(x || '').trim()).filter(Boolean);
    return String(str || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean);
}

export function names() {
    const ctx = getContext();
    return { user: ctx.name1 || 'User', char: (rt.state && rt.state.author) || ctx.name2 || 'Character' };
}

export function authorName() {
    return (rt.state && rt.state.author) || getContext().name2 || 'Character';
}

/* The diary's last entries, so a new one is not the same page again: the same opening, the same
   images, the same conclusion. Only shown to the model as what is already written. */
export function earlierEntries(n = 3) {
    const list = (rt.state && rt.state.entries || []).filter(e => e && e.text).slice(-n);
    if (!list.length) return '';
    return list.map(e => `— ${e.date ? '[' + e.date + '] ' : ''}${String(e.text).replace(/\s+/g, ' ').trim().slice(0, 700)}`).join('\n');
}
