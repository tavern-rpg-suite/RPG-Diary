import { eventSource, event_types } from '../../../../script.js';
import './suite-core.js';   // the suite's shared core: one seal for the floating buttons, the request queue, one "when and where"
import { locIconFor } from './icons.js';
import {
    rt, ui, setHooks, loadSettings, saveSettings, freshState, loadState, saveState,
    genId, isExternal, chatKey, currentStamp,
} from './state.js';
import { apiKey } from './api.js';
import { embedConfigured } from './embeddings.js';
import {
    buildTranscript, scheduleEmbed, refreshEmbeddings, rerankNow,
    memoryChunks, buildInjection,
} from './memory.js';
import {
    mergeEvents, mergeNpcs, mergeGifts, mergeLocations,
    applyDossierData, summarizeChat, generateEntry,
} from './summarize.js';
import { renderPanel, ensureButton, openModal, closeModal } from './book.js';
import { settingsHtml, bindSettings } from './settings.js';
import { pickClose } from './picks.js';

setHooks({
    scheduleEmbed,
    buildInjection,
    renderPanel,
    openModal,
    closeModal,
    ensureButton,
    applyDossierData,
});

/* ============================================================ EVENTS + INIT */
export function onChatChanged() {
    pickClose(false);
    loadState();
    ensureButton();          // hide it again if we've dropped back to the home screen
    ui.ei = 0; ui.seasonSel = 0; ui.bondSel = 0; ui.evtSel = 0; ui.npcSel = 0; ui.locSel = 0; ui.giftSel = 0; ui.filterOld = 'all'; ui.editing = null; ui.animating = false;
    rt.lastQueryVec = null;
    buildInjection();
    scheduleEmbed();
    if (document.getElementById('rpg-diary-modal') && document.getElementById('rpg-diary-modal').classList.contains('visible')) renderPanel();
}

export function onMessage(id) {
    if (!rt.settings.enabled || !rt.state) return;
    buildInjection();
    scheduleEmbed();
    if (rt.settings.rerank === true) setTimeout(() => { rerankNow(); }, 1600);   // after the vectors are fresh
    if (!apiKey() || rt.aiBusy) return;
    const every = Math.max(0, parseInt(rt.settings.autoEvery) || 0);
    if (every > 0) {
        const total = buildTranscript().length;
        const behind = total - (rt.state.summarizedCount || 0);
        if (behind >= every) { summarizeChat(); return; }
    }
    const st = currentStamp();
    if (st.day == null) return;
    if (rt.state.lastSummaryDay == null) { rt.state.lastSummaryDay = st.day; saveState(false); return; }
    if (st.day <= rt.state.lastSummaryDay) return;
    const gap = Math.max(1, rt.settings.autoEntryDays || 1);
    if (st.day - rt.state.lastSummaryDay < gap) return;
    rt.state.lastSummaryDay = st.day;
    saveState(false);
    if (rt.settings.autoSummarize) summarizeChat();
    else if (rt.settings.autoEntry) generateEntry();
}

jQuery(() => {
    loadSettings();
    const holder = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (holder) { const wrap = document.createElement('div'); wrap.innerHTML = settingsHtml(); holder.appendChild(wrap); bindSettings(); }
    ensureButton();
    if (chatKey()) { loadState(); buildInjection(); }

    eventSource.on(event_types.CHAT_CHANGED, () => {
        rt.externalKey = null; rt.externalLabel = '';
        rt.stateReady = false; rt.currentChatId = null; rt.pendingChatId = null;
        setTimeout(onChatChanged, 120);
    });
    eventSource.on(event_types.MESSAGE_RECEIVED, (id) => { if (isExternal()) return; onMessage(id); });
    eventSource.on(event_types.MESSAGE_SENT, () => {
        if (!rt.settings.enabled || !rt.state || isExternal()) return;
        buildInjection();
        if (embedConfigured()) { clearTimeout(rt.embedTimer); refreshEmbeddings(); }
    });
    if (event_types.GENERATION_STARTED) {
        eventSource.on(event_types.GENERATION_STARTED, () => { if (rt.settings.enabled && rt.state && !isExternal()) buildInjection(); });
    }
});

/* ============================================================ CROSS-EXTENSION BRIDGE */
window.RPG = window.RPG || {};
window.RPG.diary = {
    available: true,
    open: (opts) => { if (!rt.settings.enabled || !chatKey()) return false; ui.bigFromMenu = !!(opts && opts.big); openModal(); return true; },
    close: () => closeModal(),
    isEnabled: () => !!rt.settings.enabled,
    pieces: () => (rt.state ? memoryChunks().map(c => ({ type: c.type, date: c.date || '', loc: c.loc || c.extra || '', who: c.who || '', len: String(c.text || '').length, head: String(c.text || '').slice(0, 60) })) : []),
    addEntry: (e) => {
        if (!rt.state) return null;
        const st = currentStamp();
        const item = {
            id: genId(), ts: Date.now(), date: e && e.date || st.label, loc: e && e.loc || st.loc, weather: e && e.weather || st.weather,
            locIcon: locIconFor(e && e.loc || st.loc), mood: e && e.mood || '', tags: (e && Array.isArray(e.tags)) ? e.tags.map(String) : [],
            text: String(e && e.text || ''), source: (e && e.source) || 'manual'
        };
        rt.state.entries.push(item); saveState(); buildInjection(); return item.id;
    },
    addEvent: (e) => { if (!rt.state) return; mergeEvents([e]); saveState(); buildInjection(); },
    addNpc: (n) => { if (!rt.state) return; mergeNpcs([n]); saveState(); buildInjection(); },
    addGift: (g) => { if (!rt.state) return; mergeGifts([g]); saveState(); buildInjection(); },
    addLocation: (l) => { if (!rt.state) return; mergeLocations([l]); saveState(); buildInjection(); },
    revealLocation: (name) => { if (!rt.state) return; const l = rt.state.locations.find(x => x.name.toLowerCase() === String(name).toLowerCase()); if (l) { l.known = true; saveState(); buildInjection(); } },
    getSummary: () => rt.state ? (rt.state.summary || '') : '',
    summarizeNow: () => summarizeChat(),
    refresh: () => { loadState(); buildInjection(); },

    /* ---- external diaries: a separate diary "chat" owned by another extension ---- */
    supportsExternal: true,
    setExternalSource: (key, fn) => { if (key) { if (typeof fn === 'function') rt.extSources[key] = fn; else delete rt.extSources[key]; } },
    hasExternal: (key) => !!(rt.settings.chatStates && rt.settings.chatStates[key]),
    ensureExternal: (key, seed) => {
        if (!key) return false;
        if (!rt.settings.chatStates) rt.settings.chatStates = {};
        if (!rt.settings.chatStates[key]) {
            const st = freshState();
            if (seed && seed.author) st.author = String(seed.author);
            st.meta = st.meta || {};
            st.meta.external = true;
            st.meta.label = (seed && seed.label) || key;
            rt.settings.chatStates[key] = st;
            saveSettings(true);
        }
        return true;
    },
    openExternal: (key, label, seed) => {
        if (!rt.settings.enabled || !key) return false;
        window.RPG.diary.ensureExternal(key, Object.assign({ label }, seed || {}));
        rt.externalKey = key; rt.externalLabel = label || key;
        rt.pendingChatId = null;
        ui.tab = 0; ui.ei = 0; ui.bondSel = 0; ui.evtSel = 0; ui.npcSel = 0; ui.locSel = 0; ui.giftSel = 0; ui.editing = null;
        loadState();
        openModal();
        return true;
    },
    closeExternal: () => { closeModal(); },
    addEntryTo: (key, e) => {
        if (!key) return null;
        window.RPG.diary.ensureExternal(key, e && e.seed);
        const target = rt.settings.chatStates[key];
        if (!target) return null;
        if (!Array.isArray(target.entries)) target.entries = [];
        const d = new Date();
        const item = {
            id: genId(), ts: Date.now(),
            date: (e && e.date) || (d.toLocaleDateString() + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')),
            loc: (e && e.loc) || '', weather: '', locIcon: '', mood: (e && e.mood) || '',
            tags: (e && Array.isArray(e.tags)) ? e.tags.map(String) : [],
            text: String((e && e.text) || ''), source: (e && e.source) || 'external'
        };
        target.entries.push(item);
        saveSettings(true);
        if (rt.externalKey === key) { loadState(); renderPanel(); }
        return item.id;
    },
    getExternal: (key) => (rt.settings.chatStates && rt.settings.chatStates[key]) || null
};
