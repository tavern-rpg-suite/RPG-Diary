import { getContext } from '../../../extensions.js';
import { locIconFor } from './icons.js';
import {
    rt, ui, hooks, t, saveSettings, ownsChat, saveState, genId,
    clamp, readVitals, currentStamp, norm, names, authorName, chatKey,
} from './state.js';
import { apiKey, callAI, coerceText, parseJSON } from './api.js';
import {
    mapPrompt, memoryPrompt, dossierPrompt, mergeSummariesSys,
    entryPromptSys, contradictionSys, COMPACT_SYS,
} from './prompts.js';
import {
    buildTranscript, chunkLines, snapshotDossier, snapshotFromChat,
    dossierDigest, buildSceneArchive, updateCarry, firstName,
    bondsLive, buildInjection,
} from './memory.js';

export function mainTwin() {
    if (!rt.state.bond || typeof rt.state.bond.trust !== 'number') return null;
    const f = firstName(authorName());
    return f ? rt.state.npcs.find(n => firstName(n.name) === f) || null : null;
}

export function mergeText(oldV, newV, cap) {
    const o = String(oldV || '').trim(), n = String(newV || '').trim();
    if (!n) return o;
    if (!o) return n;
    const no = norm(o), nn = norm(n);
    if (nn.includes(no)) return n;
    if (no.includes(nn)) return o;
    let out = o.replace(/[.;\s]+$/, '') + '. ' + n;
    const lim = cap || 700;
    if (out.length > lim) out = out.slice(0, lim) + '…';
    return out;
}

export function markOutdated(arr) {
    if (!Array.isArray(arr)) return [];
    const lists = { event: ['events', 'title'], npc: ['npcs', 'name'], gift: ['gifts', 'item'], location: ['locations', 'name'], glossary: ['glossary', 'term'] };
    const done = [];
    for (const o of arr) {
        if (!o || !o.name) continue;
        const kinds = lists[o.kind] ? [o.kind] : Object.keys(lists);
        for (const k of kinds) {
            const [key, field] = lists[k];
            const hit = (rt.state[key] || []).find(x => norm(x[field]) === norm(o.name));
            if (hit && !hit.pin && !hit.old) { hit.old = { why: String(o.why || '').slice(0, 200), ts: Date.now(), day: currentStamp().day, by: 'ai' }; done.push(hit[field]); break; }
        }
    }
    return done;
}

export function syncFromBonds() {
    if (rt.settings.bondsSync === false || !rt.state) return 0;
    const put = (holder, histKey, v) => {
        if (typeof v !== 'number' || v === holder.trust) return false;
        if (!Array.isArray(holder[histKey])) holder[histKey] = (typeof holder.trust === 'number') ? [{ v: holder.trust, ts: 0, day: null }] : [];
        holder[histKey].push({ v, ts: Date.now(), day: currentStamp().day, by: 'bonds' });
        if (holder[histKey].length > 40) holder[histKey] = holder[histKey].slice(-40);
        holder.trust = v;
        return true;
    };
    const fair = (cur, d) => {
        if (!d || typeof d.level !== 'number') return null;
        if (typeof cur !== 'number' || d.level >= cur) return d.level;
        return (d.seen || 0) >= 15 && cur - d.level <= 25 ? d.level : null;
    };
    let n = 0;
    const main = bondsLive(authorName());
    if (main) { if (!rt.state.bond) rt.state.bond = { trust: null, status: '', history: [] }; const v = fair(rt.state.bond.trust, main); if (v != null && put(rt.state.bond, 'history', v)) n++; }
    const twin = mainTwin();
    for (const p of rt.state.npcs) { if (p === twin || p.old) continue; const v = fair(p.trust, bondsLive(p.name)); if (v != null && put(p, 'trustHistory', v)) n++; }
    return n;
}

export function mergeEvents(arr) {
    if (!Array.isArray(arr)) return;
    for (let e of arr) {
        if (typeof e === 'string') e = e.trim() ? { what: e.trim() } : null;
        if (!e || (!e.title && !e.what)) continue;
        const title = String(e.title || (e.what || '').slice(0, 40));
        const dup = rt.state.events.find(x => norm(x.title) === norm(title));
        if (dup) {
            delete dup.old;
            dup.what = mergeText(dup.what, e.what, 900);
            if (!dup.when && e.when) dup.when = String(e.when);
            if (!dup.where && e.where) dup.where = String(e.where);
            if (!dup.who && e.who) dup.who = String(e.who);
            continue;
        }
        const stx = currentStamp();
        rt.state.events.push({ id: genId(), ts: Date.now(), title, when: String(e.when || stx.label || ''), day: stx.day, where: String(e.where || ''), who: String(e.who || ''), what: String(e.what || '') });
    }
}

export function mergeNpcs(arr) {
    if (!Array.isArray(arr)) return;
    for (const n of arr) {
        if (!n || !n.name) continue;
        let ex = rt.state.npcs.find(x => x.name.toLowerCase() === String(n.name).toLowerCase());
        if (!ex) { ex = { id: genId(), name: String(n.name), icon: 'user' }; rt.state.npcs.push(ex); }
        delete ex.old;
        if (n.role) ex.role = String(n.role);
        ex.look = mergeText(ex.look, n.look, 400);
        const met = n.how_met != null ? n.how_met : n.met;
        const metStr = (met == null || typeof met === 'boolean') ? '' : String(met).trim();
        if (metStr && !/^(yes|no|true|false|да|нет|y|n)[.!]?$/i.test(metStr)) ex.met = mergeText(ex.met, metStr, 400);
        ex.note = mergeText(ex.note, n.note, 800);
        if (typeof n.trust === 'number') {
            const v = clamp(n.trust, 0, 100);
            if (!Array.isArray(ex.trustHistory)) ex.trustHistory = (typeof ex.trust === 'number') ? [{ v: ex.trust, ts: 0, day: null }] : [];
            if (ex.trust !== v) {
                const st = currentStamp();
                ex.trustHistory.push({ v, ts: Date.now(), day: st.day });
                if (ex.trustHistory.length > 40) ex.trustHistory = ex.trustHistory.slice(-40);
            }
            ex.trust = v;
        }
    }
}

export function mergeLocations(arr) {
    if (!Array.isArray(arr)) return;
    for (const l of arr) {
        if (!l || !l.name) continue;
        let ex = rt.state.locations.find(x => x.name.toLowerCase() === String(l.name).toLowerCase());
        if (!ex) { ex = { id: genId(), name: String(l.name), known: true }; rt.state.locations.push(ex); }
        ex.desc = mergeText(ex.desc, l.desc, 600);
        ex.icon = locIconFor(l.name, l.icon);
        ex.known = true;
    }
}

export function mergeGifts(arr) {
    if (!Array.isArray(arr)) return;
    for (const g of arr) {
        if (!g || !g.item) continue;
        const dir = g.dir === 'in' ? '←' : '→';
        const dup = rt.state.gifts.find(x => norm(x.item) === norm(g.item) && norm(x.who) === norm(g.who || ''));
        if (dup) { dup.why = mergeText(dup.why, g.why, 400); if (!dup.when && g.when) dup.when = String(g.when); continue; }
        rt.state.gifts.push({ id: genId(), dir, item: String(g.item), who: String(g.who || ''), when: String(g.when || ''), why: String(g.why || '') });
    }
}

export function mergeGlossary(arr) {
    if (!Array.isArray(arr)) return;
    for (const t2 of arr) {
        if (!t2 || !t2.term) continue;
        let ex = rt.state.glossary.find(x => x.term.toLowerCase() === String(t2.term).toLowerCase());
        if (!ex) { ex = { id: genId(), term: String(t2.term) }; rt.state.glossary.push(ex); }
        ex.def = mergeText(ex.def, t2.def, 500);
    }
}

export function applyDossierData(d) {
    if (!d || typeof d !== 'object') return;
    if (Array.isArray(d.events)) mergeEvents(d.events.map(e => ({ title: e.title, when: e.when, where: e.where, who: e.who, what: e.what })));
    if (Array.isArray(d.npcs)) mergeNpcs(d.npcs.map(n => ({ name: n.name, role: n.role, look: n.look, how_met: n.met, note: n.note, trust: n.trust })));
    if (Array.isArray(d.locations)) mergeLocations(d.locations.map(l => ({ name: l.name, desc: l.desc })));
    if (Array.isArray(d.gifts)) mergeGifts(d.gifts.map(g => ({ dir: g.dir === '←' ? 'in' : 'out', item: g.item, who: g.who, when: g.when, why: g.why })));
    if (Array.isArray(d.glossary)) mergeGlossary(d.glossary.map(g => ({ term: g.term, def: g.def })));
    if (d.bond && typeof d.bond === 'object' && !rt.state.bond) rt.state.bond = JSON.parse(JSON.stringify(d.bond));
    if (d.notes && String(d.notes).trim()) {
        const cur = (rt.state.notes || '').trim(), inc = String(d.notes).trim();
        if (!cur) rt.state.notes = inc;
        else if (!norm(cur).includes(norm(inc))) rt.state.notes = cur + '\n\n— — —\n' + inc;
    }
    if (rt.settings.carryEntries !== false && Array.isArray(d.entries)) {
        for (const e of d.entries) {
            if (!e || !e.text) continue;
            if (rt.state.entries.some(x => norm(x.text) === norm(e.text))) continue;
            rt.state.entries.push(Object.assign({}, e, { id: genId(), carried: true }));
        }
        rt.state.entries.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    }
    const carryOld = (arr, key, field) => { if (Array.isArray(arr)) for (const x of arr) if (x && x.old) { const y = rt.state[key].find(z => norm(z[field]) === norm(x[field])); if (y && !y.pin) y.old = x.old; } };
    carryOld(d.events, 'events', 'title'); carryOld(d.npcs, 'npcs', 'name'); carryOld(d.gifts, 'gifts', 'item'); carryOld(d.locations, 'locations', 'name'); carryOld(d.glossary, 'glossary', 'term');
    if (Array.isArray(d.events)) for (const e of d.events) if (e.pin) { const x = rt.state.events.find(y => norm(y.title) === norm(e.title)); if (x) x.pin = true; }
    if (Array.isArray(d.npcs)) for (const n of d.npcs) if (n.pin) { const x = rt.state.npcs.find(y => norm(y.name) === norm(n.name)); if (x) x.pin = true; }
}

export function saveToLibrary(autoTitleRaw) {
    if (!rt.state) return false;
    if (rt.externalKey || (rt.state.meta && rt.state.meta.external)) return false;
    const text = (rt.state.summary || '').trim();
    const hasDossier = rt.state.events.length || rt.state.npcs.length || rt.state.gifts.length;
    if (!text && !hasDossier) return false;
    if (!Array.isArray(rt.settings.summaryLibrary)) rt.settings.summaryLibrary = [];
    const key = chatKey() || '';
    const autoTitle = (autoTitleRaw && String(autoTitleRaw).trim()) || (getContext().name2 || '') || t('merge_label');
    const entry = {
        ts: Date.now(), char: getContext().name2 || '', srcChat: key,
        chat: (getContext().name2 || '') + ' · ' + new Date().toLocaleDateString(),
        text: text, dossier: dossierDigest(rt.state), data: snapshotDossier(),
        scenes: rt.settings.carryScenes ? buildSceneArchive() : []
    };
    const existing = (rt.settings.libraryMode !== 'append') ? rt.settings.summaryLibrary.find(x => x.srcChat && x.srcChat === key) : null;
    if (existing) {
        const keepTitle = existing.title;
        Object.assign(existing, entry);
        existing.title = keepTitle || String(autoTitle).slice(0, 60);
    } else {
        rt.settings.summaryLibrary.unshift(Object.assign({ id: genId(), title: String(autoTitle).slice(0, 60) }, entry));
    }
    rt.settings.summaryLibrary = rt.settings.summaryLibrary.slice(0, 40);
    return true;
}

export function applySummary(obj, hadPrior, msgN) {
    const memText = coerceText(obj.memory);
    if (memText && rt.state.memoryLocked) {
        rt.state.pendingMemory = memText; rt.state.pendingInfo = null;
        toastr.info(t('mem_locked_kept'), '', { timeOut: 9000 });
    } else if (memText) {
        const prevText = (rt.state.summary || '').trim();
        const nextText = memText;
        if (prevText) {
            rt.state.summaries.unshift({ id: genId(), ts: Date.now(), name: getContext().name2 || '', text: prevText, words: prevText.split(/\s+/).length });
            rt.state.summaries = rt.state.summaries.slice(0, 20);
        }
        rt.state.summary = nextText;
        const pw = prevText ? prevText.split(/\s+/).length : 0;
        const nw = nextText.split(/\s+/).length;
        if (pw > 80 && nw < pw * 0.65) toastr.warning(t('mem_shrunk', { was: pw, now: nw }), '', { timeOut: 12000 });
    }
    if (obj.bond && typeof obj.bond === 'object') {
        const v = (typeof obj.bond.trust === 'number') ? clamp(obj.bond.trust, 0, 100) : (rt.state.bond && rt.state.bond.trust);
        if (!rt.state.bond) rt.state.bond = { trust: null, status: '', history: [] };
        if (typeof v === 'number' && v !== rt.state.bond.trust) {
            const st2 = currentStamp();
            if (!Array.isArray(rt.state.bond.history)) rt.state.bond.history = [];
            rt.state.bond.history.push({ v, ts: Date.now(), day: st2.day });
            if (rt.state.bond.history.length > 40) rt.state.bond.history = rt.state.bond.history.slice(-40);
            rt.state.bond.trust = v;
        }
        if (obj.bond.status) rt.state.bond.status = mergeText(rt.state.bond.status, String(obj.bond.status), 300);
    }
    const asList = v => Array.isArray(v) ? v : (v && typeof v === 'object') ? [v] : [];
    mergeEvents(Array.isArray(obj.events) ? obj.events : typeof obj.events === 'string' ? [obj.events] : asList(obj.events));
    mergeNpcs(asList(obj.npcs)); mergeLocations(asList(obj.locations)); mergeGifts(asList(obj.gifts)); mergeGlossary(asList(obj.glossary));
    if (obj.outdated && !Array.isArray(obj.outdated)) obj.outdated = asList(obj.outdated);
    syncFromBonds();
    if (rt.settings.outdatedFacts !== false) {
        const marked = markOutdated(obj.outdated);
        if (marked.length) toastr.info(t('old_marked', { list: marked.join(', ') }), '', { timeOut: 12000 });
    }
    if (obj.entry && obj.entry.text) {
        const st = currentStamp();
        rt.state.entries.push({
            id: genId(), ts: Date.now(), date: st.label, gameDay: st.day, weather: st.weather, loc: st.loc, locIcon: st.locIcon,
            mood: String(obj.entry.mood || ''), trust: null, tags: Array.isArray(obj.entry.tags) ? obj.entry.tags.slice(0, 5).map(String) : [],
            text: String(obj.entry.text).trim(), source: 'ai'
        });
    }
    const st = currentStamp(); if (st.day != null) rt.state.lastSummaryDay = st.day;
    saveToLibrary(obj.title);
}

export async function summarizeChat(force) {
    if (rt.aiBusy) return;
    if (!apiKey()) { toastr.warning(t('t_need_key')); return; }
    const allLines = buildTranscript();
    if (!allLines.length) { toastr.info(t('t_sum_empty')); return; }
    const already = rt.state.summarizedCount || 0;
    const incremental = !force && rt.settings.incremental !== false && !!(rt.state.summary || '').trim() && already > 0 && already < allLines.length;
    const lines = incremental ? allLines.slice(already) : allLines;
    if (incremental && !lines.length) { toastr.info(t('t_sum_nonew')); return; }
    const myChat = rt.currentChatId;
    rt.aiBusy = true; if (hooks.renderPanel) hooks.renderPanel();
    try {
        const chunks = chunkLines(lines, 15000).slice(0, 200);
        if (chunks.length > 20 && !confirm(t('t_sum_many', { n: chunks.length }))) { rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel(); return; }
        let notes = '';
        if (chunks.length === 1) {
            notes = chunks[0];
        } else {
            const parts = [];
            for (let i = 0; i < chunks.length; i++) {
                if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
                toastr.info(t('t_sum_chunk', { i: i + 1, n: chunks.length }));
                const n = await callAI(mapPrompt(), chunks[i], 2500);
                if (n) parts.push(n);
            }
            notes = parts.join('\n');
        }
        if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
        const prior = (rt.state.summary || '').trim();
        toastr.info(incremental ? t('t_sum_inc', { n: lines.length }) : t('t_summing'));
        const memText = (await callAI(memoryPrompt(prior), notes, 3500) || '').trim();

        const rawJson = await callAI(dossierPrompt(), notes);
        const dossierFinish = rt.lastFinish;
        if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
        const parsed = parseJSON(rawJson);
        const obj = parsed || {};
        if (rawJson && !parsed) {
            const cut = dossierFinish ? dossierFinish === 'length' : !/}\s*(```)?\s*$/.test(rawJson.trim());
            console.warn('[RPG Diary] the records reply could not be read:', cut ? 'cut off by the token limit' : 'not valid JSON', '· finish:', dossierFinish || '?', '· length:', rawJson.length);
            console.warn('[RPG Diary] the start of that reply (to see what the model sent):', rawJson.slice(0, 600));
            toastr.warning(t(cut ? 't_sum_trunc' : 't_sum_badjson'), '', { timeOut: 14000 });
        }
        if (memText) obj.memory = memText;

        if (!coerceText(obj.memory) && !obj.events && !obj.npcs) { toastr.error(t('t_sum_err')); rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel(); return; }
        applySummary(obj, prior, lines.length);
        if (!(rt.state.summary || '').trim() && !rt.state.memoryLocked) toastr.warning(t('t_sum_nomem'), '', { timeOut: 12000 });
        rt.state.summarizedCount = allLines.length;
        updateCarry();
        toastr.success(prior ? t('t_merged') : t('t_sum_done', { n: lines.length }));
    } catch (e) {
        console.error('[RPG Diary] summarize failed:', e);
        toastr.error(t('t_sum_err'));
    }
    rt.aiBusy = false;
    saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
}

export async function mergeSummaries(texts, sources) {
    if (rt.aiBusy) return;
    if (!apiKey()) { toastr.warning(t('t_need_key')); return; }
    const clean = (texts || []).map(s => String(s || '').trim()).filter(Boolean);
    if (clean.length < 2) { toastr.info(t('t_merge_need2')); return; }
    const myChat = rt.currentChatId;
    rt.aiBusy = true; if (hooks.renderPanel) hooks.renderPanel();
    try {
        const { user, char } = names();
        const sys = mergeSummariesSys(char, user);
        const usr = clean.map((s, i) => `--- SUMMARY ${i + 1} ---\n${s}`).join('\n\n');
        const merged = await callAI(sys, usr);
        if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
        if (!merged) { toastr.error(t('t_sum_err')); rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel(); return; }
        rt.state.summary = merged.trim();
        rt.state.summaries.unshift({ id: genId(), ts: Date.now(), name: 'merge', text: rt.state.summary });
        rt.state.summaries = rt.state.summaries.slice(0, 12);
        let addedE = 0, addedN = 0;
        for (const src of (sources || [])) {
            const d = src.data || snapshotFromChat(src.srcChat);
            if (!d) continue;
            const beforeE = rt.state.events.length, beforeN = rt.state.npcs.length;
            applyDossierData(d);
            addedE += rt.state.events.length - beforeE;
            addedN += rt.state.npcs.length - beforeN;
            if (rt.settings.carryScenes && Array.isArray(src.scenes) && src.scenes.length) {
                rt.state.archiveScenes = (rt.state.archiveScenes || []).concat(src.scenes).slice(-120);
            }
        }
        if (addedE || addedN) toastr.info(t('merge_dossier', { e: addedE, n: addedN }));
        saveToLibrary(t('merge_label') + ': ' + (getContext().name2 || ''));
        updateCarry();
        toastr.success(t('t_merged'));
    } catch (e) { console.error('[RPG Diary] failed:', e); toastr.error(t('t_sum_err')); }
    rt.aiBusy = false; ui.editing = null;
    saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
}

export async function generateEntry() {
    if (rt.aiBusy) return;
    if (!apiKey()) { toastr.warning(t('t_need_key')); return; }
    const lines = buildTranscript();
    if (!lines.length) { toastr.info(t('t_sum_empty')); return; }
    const myChat = rt.currentChatId;
    rt.aiBusy = true; if (hooks.renderPanel) hooks.renderPanel();
    try {
        const { user, char } = names();
        const recent = lines.slice(-24).join('\n').slice(-6000);
        const vit = readVitals();
        const st = currentStamp();
        const vitLine = vit ? `Current state: ${vit.hp != null ? `HP ${vit.hp}/${vit.hpMax}` : ''}${(vit.buffs && vit.buffs.length) ? `; conditions: ${vit.buffs.map(b => b.name).join(', ')}` : ''}.` : '';
        const sys = entryPromptSys(char, user, vitLine);
        const text = await callAI(sys, recent);
        if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
        if (!text) { toastr.error(t('t_write_err')); rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel(); return; }
        rt.state.entries.push({
            id: genId(), ts: Date.now(), date: st.label, gameDay: st.day, weather: st.weather, loc: st.loc, locIcon: st.locIcon,
            mood: '', trust: (vit && vit.hp != null) ? null : null, tags: [], text: text.trim(), source: 'ai',
            hp: vit ? vit.hp : null
        });
        ui.ei = rt.state.entries.length - 1;
        toastr.success(t('t_write_done'));
    } catch (e) { console.error('[RPG Diary] writing failed:', e); toastr.error(t('t_write_err')); }
    rt.aiBusy = false;
    saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
}

export function keyFactsForCheck() {
    const f = [];
    for (const e of rt.state.events) f.push(`${e.pin ? '[KEY] ' : ''}EVENT — ${e.title}: ${e.what || ''}`);
    for (const n of rt.state.npcs) f.push(`${n.pin ? '[KEY] ' : ''}NPC — ${n.name}: ${n.role || ''}. ${n.note || ''}`);
    for (const g of rt.state.gifts) f.push(`${g.pin ? '[KEY] ' : ''}GIFT — ${g.item} (${g.who || ''})`);
    for (const x of rt.state.glossary) f.push(`${x.pin ? '[KEY] ' : ''}TERM — ${x.term}: ${x.def || ''}`);
    const mem = (rt.state.summary || '').trim();
    if (mem) f.unshift('MEMORY — ' + mem);
    let out = f.join('\n');
    if (out.length > 4000) out = out.slice(0, 4000) + '…';
    return out;
}

export async function checkContradictions() {
    if (rt.aiBusy) return;
    if (!apiKey()) { toastr.warning(t('t_need_key')); return; }
    const facts = keyFactsForCheck();
    if (!facts.trim()) { toastr.info(t('chk_nofacts')); return; }
    const recent = buildTranscript().slice(-12).join('\n').slice(-5000);
    if (!recent.trim()) { toastr.info(t('t_sum_empty')); return; }
    const myChat = rt.currentChatId;
    rt.aiBusy = true; if (hooks.renderPanel) hooks.renderPanel();
    try {
        const raw = await callAI(contradictionSys(), `ESTABLISHED FACTS:\n${facts}\n\nRECENT SCENE:\n${recent}`);
        if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
        const obj = parseJSON(raw);
        const list = (obj && Array.isArray(obj.conflicts)) ? obj.conflicts : [];
        rt.aiBusy = false;
        if (!list.length) { toastr.success(t('chk_clean')); if (hooks.renderPanel) hooks.renderPanel(); return; }
        ui.editing = { type: 'alerts', list };
        if (hooks.renderPanel) hooks.renderPanel();
        toastr.warning(t('chk_found', { n: list.length }));
        return;
    } catch (e) { console.error('[RPG Diary] failed:', e); toastr.error(t('t_sum_err')); }
    rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel();
}

export function editDist(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
}

export function repairTypos(text, source, fixed) {
    const words = new Set((String(source).match(/[\p{L}][\p{L}'’-]*/gu) || []));
    const list = [...words].filter(w => w.length >= 5);
    const src = String(source).replace(/\s+/g, ' ');
    const clean = x => String(x || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    let out = String(text).replace(/[\p{L}][\p{L}'’-]*/gu, (w, at, all) => {
        if (w.length < 5 || words.has(w)) return w;
        const prev = clean((all.slice(0, at).match(/(\S+)\s*$/) || [])[1]);
        const next = clean((all.slice(at + w.length).match(/^\s*(\S+)/) || [])[1]);
        const hit = list.find(o => editDist(o, w) <= 2 && o.slice(0, 2) === w.slice(0, 2) && o.slice(-3) === w.slice(-3)
            && ((prev && src.includes(prev + ' ' + o)) || (next && src.includes(o + ' ' + next))));
        if (hit) { fixed.push(`${w} → ${hit}`); return hit; }
        return w;
    });
    out = out.replace(/(\s)\.(\p{L}+)/gu, (m, sp, w) => (String(source).includes('.' + w) ? m : (fixed.push(`.${w} → ${w}`), sp + w)));
    return out;
}

export function memoryMarkers(text) {
    const out = new Set();
    const src = String(text || '');
    (src.match(/\b\d[\d.,:/]*\b/g) || []).forEach(x => out.add(x));
    (src.match(/(?<![\p{L}])\p{Lu}[\p{L}'’-]{2,}/gu) || []).forEach(x => out.add(x));
    const skip = new Set(['The', 'This', 'That', 'They', 'When', 'After', 'Before', 'Hard', 'Events', 'Rules', 'Permissions', 'Current', 'Status', 'Relationship', 'Intimacy', 'Intentions', 'Full', 'Recent', 'Again', 'And', 'But', 'Also', 'His', 'Her', 'She', 'He', 'It', 'In', 'On', 'At', 'With', 'For', 'From', 'Into', 'Then', 'Now', 'Later', 'Once', 'Every', 'Each', 'Other', 'First', 'Second', 'New', 'Old',
        'Он', 'Она', 'Они', 'Это', 'Потом', 'Затем', 'Снова', 'Теперь', 'После', 'Перед', 'Когда', 'Правила', 'События', 'Отношения', 'Статус', 'Текущий', 'Текущее', 'Намерения', 'Близость']);
    return [...out].filter(x => !skip.has(x));
}

export async function compactMemory() {
    if (rt.aiBusy) return;
    if (!apiKey()) { toastr.warning(t('t_need_key')); return; }
    const mem = (rt.state.summary || '').trim();
    if (!mem) { toastr.info(t('mem_none')); return; }
    const myChat = rt.currentChatId;
    rt.aiBusy = true; if (hooks.renderPanel) hooks.renderPanel();
    try {
        toastr.info(t('mem_compact_busy'));
        const ct = Number.isFinite(+rt.settings.compactTemp) ? Math.max(0, Math.min(2, +rt.settings.compactTemp)) : 0.5;
        const out = String(await callAI(COMPACT_SYS, mem, 3500, ct) || '').trim();
        if (!ownsChat(myChat)) { rt.aiBusy = false; return; }
        if (!out) { toastr.error(t('t_sum_err')); rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel(); return; }
        const fixedTypos = [];
        let draft = repairTypos(out, mem, fixedTypos);
        const lastOld = mem.split('\n').map(x => x.trim()).filter(Boolean).pop() || '';
        let restored = false;
        if (lastOld && !draft.includes(lastOld)) { draft = draft.replace(/\s+$/, '') + '\n\n' + lastOld; restored = true; }
        const low = draft.toLowerCase();
        const lost = memoryMarkers(mem).filter(x => !low.includes(x.toLowerCase())).slice(0, 14);
        const bullets = x => x.split('\n').filter(l => /^\s*[-•*]\s/.test(l)).length;
        const fewer = Math.max(0, bullets(mem) - bullets(draft));
        const broken = draft.split('\n').filter(l => /^\s*(and|or|but|then|и|а|но)\b/i.test(l) || /^\s+\p{Ll}/u.test(l)).map(l => l.trim().slice(0, 50));
        const from = mem.split(/\s+/).length, to = draft.split(/\s+/).length;
        rt.state.pendingMemory = draft;
        rt.state.pendingInfo = { kind: 'compact', from, to, lost, fewer, broken, restored, small: to > from * 0.85, typos: fixedTypos.slice(0, 12), ts: Date.now() };
        saveState();
        toastr.success(t('mem_compact_ready'));
    } catch (e) { console.error('[RPG Diary] failed:', e); toastr.error(t('t_sum_err')); }
    rt.aiBusy = false; if (hooks.renderPanel) hooks.renderPanel();
}

export function toggleMemLock() {
    rt.state.memoryLocked = !rt.state.memoryLocked;
    saveState(); if (hooks.renderPanel) hooks.renderPanel();
    toastr.info(rt.state.memoryLocked ? t('mem_lock_on') : t('mem_lock_off'));
}

export function applyDraft(mode) {
    const draft = (rt.state.pendingMemory || '').trim();
    if (!draft) return;
    const cur = (rt.state.summary || '').trim();
    if (mode === 'drop') { rt.state.pendingMemory = ''; rt.state.pendingInfo = null; saveState(); if (hooks.renderPanel) hooks.renderPanel(); return; }
    if (cur) { rt.state.summaries.unshift({ id: genId(), ts: Date.now(), name: getContext().name2 || '', text: cur, words: cur.split(/\s+/).length }); rt.state.summaries = rt.state.summaries.slice(0, 20); }
    rt.state.summary = (mode === 'append' && cur) ? (cur + '\n\n— — —\n' + draft) : draft;
    rt.state.pendingMemory = ''; rt.state.pendingInfo = null;
    updateCarry(); saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
    toastr.success(t('mem_saved'));
}

export function restoreVersion(id) {
    const v = (rt.state.summaries || []).find(x => x.id === id); if (!v) return;
    if (!confirm(t('mem_restore_confirm'))) return;
    const cur = (rt.state.summary || '').trim();
    if (cur) rt.state.summaries.unshift({ id: genId(), ts: Date.now(), name: getContext().name2 || '', text: cur, words: cur.split(/\s+/).length });
    rt.state.summary = v.text;
    rt.state.summaries = rt.state.summaries.slice(0, 20);
    updateCarry(); saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
    toastr.success(t('mem_restored'));
}
