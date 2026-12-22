import { getContext } from '../../../extensions.js';
import { setExtensionPrompt, extension_prompt_roles } from '../../../../script.js';
import { PROMPT_KEY, STOPWORDS, TOK_GRAM } from './constants.js';
import { I18N } from './locales/i18n.js';
import { rt, vecCache, hooks, t, saveState, ownsChat, isExternal, externalLines, sceneDayNumber, readScene, names, parseAliases } from './state.js';
import { apiKey, callAI, parseJSON } from './api.js';
import { RERANK_SYS } from './prompts.js';
import { vecKey, indexText, hashText, idbGetMany, idbPutMany, embedConfigured, embed, cosine } from './embeddings.js';

export { cosineScored };
function cosineScored(chunks) {
    if (!rt.lastQueryVec) return null;
    const scored = [];
    for (const c of chunks) { const v = vecCache.get(vecKey(c)); if (v) scored.push({ c, s: cosine(rt.lastQueryVec, v) }); }
    if (scored.length < Math.min(chunks.length, 2)) return null;
    return scored.sort((a, b) => b.s - a.s);
}

/* ============================================================ TRANSCRIPT */
export function buildTranscript() {
    const ext = externalLines();      // viewing an external diary: summarize ITS conversation
    if (ext) return ext;
    const ctx = getContext();
    const chat = ctx.chat || [];
    const out = [];
    for (const m of chat) {
        if (!m || m.is_system) continue;
        if (m.extra && m.extra.rpg_diary_memory) continue;
        const who = m.is_user ? (ctx.name1 || 'User') : (m.name || ctx.name2 || 'Character');
        const txt = String(m.mes || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
        if (txt) out.push(`${who}: ${txt}`);
    }
    return out;
}

export function chunkLines(lines, maxChars) {
    const chunks = []; let buf = '';
    for (const ln of lines) {
        if (buf.length + ln.length + 1 > maxChars && buf) { chunks.push(buf); buf = ''; }
        buf += (buf ? '\n' : '') + ln;
    }
    if (buf) chunks.push(buf);
    return chunks;
}

/* ============================================================ EMBEDDINGS REFRESH */
export function scheduleEmbed() {
    if (!embedConfigured() || !rt.state) return;
    clearTimeout(rt.embedTimer);
    rt.embedTimer = setTimeout(() => { refreshEmbeddings(); }, 1200);
}

export async function refreshEmbeddings() {
    if (rt.embedWorking || !embedConfigured() || !rt.state) return;
    rt.embedWorking = true;
    const myChat = rt.currentChatId;   // an in-flight refresh must not hand its query vector to another chat
    try {
        const chunks = memoryChunks();
        const need = [], needKeys = [];
        for (const c of chunks) {
            const key = vecKey(c);
            if (!vecCache.has(key)) { need.push(indexText(c)); needKeys.push(key); }
        }
        if (need.length && rt.settings.persistVectors !== false) {
            const got = await idbGetMany(needKeys);
            for (let i = need.length - 1; i >= 0; i--) { const v = got[needKeys[i]]; if (v) { vecCache.set(needKeys[i], v); need.splice(i, 1); needKeys.splice(i, 1); } }
        }
        const BATCH = 64;
        for (let i = 0; i < need.length; i += BATCH) {
            const vs = await embed(need.slice(i, i + BATCH));
            const fresh = {};
            vs.forEach((v, j) => { const k = needKeys[i + j]; if (k && v) { vecCache.set(k, v); fresh[k] = v; } });
            if (rt.settings.persistVectors !== false) idbPutMany(fresh);
        }
        if (vecCache.size > 2500) {
            const drop = vecCache.size - 2000;
            let i = 0;
            for (const k of vecCache.keys()) { vecCache.delete(k); if (++i >= drop) break; }
        }
        if (isExternal()) { rt.embedWorking = false; return; }
        if (!ownsChat(myChat)) { rt.embedWorking = false; return; }
        const q = buildTranscript().slice(-6).join(' ') + ' ' + (readScene() && readScene().loc || '');
        if (q.trim()) { const qv = await embed([q.slice(0, 4000)]); if (qv && qv[0] && ownsChat(myChat)) rt.lastQueryVec = qv[0]; }
        if (ownsChat(myChat)) buildInjection();
    } catch (e) { /* silent: BM25 remains the fallback */ }
    rt.embedWorking = false;
}

/* ============================================================ HIDDEN INJECTION */
export function contextIsFull() {
    try {
        const ctx = getContext();
        const chars = (ctx.chat || []).reduce((a, m) => a + (m && m.mes ? m.mes.length : 0), 0);
        const approx = chars / 4;
        const max = Number(ctx.maxContext) || 8192;
        return approx > max * 0.7;
    } catch (e) { return false; }
}

export function chatIsNew() {
    try { return (getContext().chat || []).filter(m => m && !m.is_system).length <= 3; } catch (e) { return false; }
}

export function tokStem(w) {
    if (w.length <= 3) return w;
    for (const s of TOK_GRAM) if (w.length - s.length >= 3 && w.endsWith(s)) return w.slice(0, -s.length);
    return w;
}

export function tok(s) {
    return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOPWORDS.has(w)).map(tokStem);
}

/* ---- raw-scene index: lets the character recall the ACTUAL scene, not just the summary ---- */
export function sceneStampFor(chat, i) {
    for (let k = i; k >= 0 && k > i - 40; k--) {
        const d = chat[k] && chat[k].extra && chat[k].extra.rpg_info_box;
        if (d && (d.date || d.time)) return { date: [d.date, d.time].filter(Boolean).join(' · '), day: sceneDayNumber(d.date), loc: d.location || '' };
    }
    return { date: '', day: null, loc: '' };
}

export function sceneChunksAll() { return sceneChunksImpl(0); }

export function sceneChunks() {
    if (rt.settings.sceneSearch === false) return [];
    return sceneChunksImpl(Math.max(0, parseInt(rt.settings.sceneSkipTail) || 30));
}

export function sceneChunksImpl(skipTail) {
    const ctx = getContext();
    const chat = ctx.chat || [];
    const end = Math.max(0, chat.length - skipTail);
    const out = [];
    const split = rt.settings.sceneSplit !== false;
    const cap = split ? 1600 : 900;
    let buf = '', from = 0, stamp = null, who = new Set();
    const flush = (to) => {
        const txt = buf.trim();
        if (txt.length > 120) out.push({
            id: 's' + from + '_' + to, type: 'scene', date: (stamp && stamp.date) || '', day: stamp && stamp.day,
            ts: 0, pin: false, name: '', text: txt, extra: (stamp && stamp.loc) || '',
            loc: split ? (stamp && stamp.loc) || '' : '', who: split ? [...who].join(', ') : ''
        });
        buf = ''; who = new Set();
    };
    for (let i = 0; i < end; i++) {
        const m = chat[i];
        if (!m || m.is_system) continue;
        if (m.extra && m.extra.rpg_diary_memory) continue;
        const speaker = m.is_user ? (ctx.name1 || 'User') : (m.name || ctx.name2 || 'Character');
        const line = `${speaker}: ${String(m.mes || '').replace(/\s+/g, ' ').trim()}`;
        if (!line || line.length < 4) continue;
        if (split && buf && stamp) {
            const now = sceneStampFor(chat, i);
            const moved = (now.date && stamp.date && now.date.split(' · ')[0] !== stamp.date.split(' · ')[0]) || (now.loc && stamp.loc && now.loc !== stamp.loc);
            if (moved) flush(i - 1);
        }
        if (!buf) { from = i; stamp = sceneStampFor(chat, i); }
        buf += (buf ? '\n' : '') + line;
        who.add(speaker);
        if (buf.length >= cap) flush(i);
    }
    if (buf) flush(end - 1);
    return out;
}

export function memoryChunks() {
    const c = [];
    for (const e of rt.state.entries) c.push({ id: 'e' + e.id, type: 'diary', date: e.date || '', day: e.gameDay, ts: e.ts, pin: !!e.pin, name: '', text: e.text || '', extra: (e.tags || []).join(' ') + ' ' + (e.loc || '') + ' ' + (e.mood || '') });
    for (const v of rt.state.events) if (!v.old && rt.settings.sendEvents !== false) c.push({ id: 'v' + v.id, type: 'event', date: v.when || '', day: v.day, ts: v.ts, pin: !!v.pin, name: v.title, text: `${v.title}: ${v.what || ''}`.trim(), extra: (v.where || '') + ' ' + (v.who || '') });
    if (rt.settings.ragDossiers !== false) {
        for (const n of rt.state.npcs) if (!n.old && rt.settings.sendPeople !== false) c.push({ id: 'n' + n.id, type: 'npc', date: '', ts: 0, pin: !!n.pin, name: n.name, aliases: n.aliases || '', text: `${n.name}: ${n.role || ''}. ${n.look || ''} ${n.met || ''} ${n.note || ''}`.trim(), extra: n.name + (n.aliases ? ' ' + n.aliases : '') });
        for (const g of rt.state.gifts) if (!g.old && rt.settings.sendGifts !== false) c.push({ id: 'g' + g.id, type: 'gift', date: g.when || '', ts: 0, pin: !!g.pin, name: g.item, text: `${g.item} — ${g.who || ''}. ${g.why || ''}`.trim(), extra: g.item + ' ' + (g.who || '') });
        for (const l of rt.state.locations) if (l.known && !l.old && rt.settings.sendPlaces !== false) c.push({ id: 'l' + l.id, type: 'loc', date: '', ts: 0, pin: !!l.pin, name: l.name, text: `${l.name}: ${l.desc || ''}`.trim(), extra: l.name });
        for (const gl of rt.state.glossary) if (!gl.old && rt.settings.sendGloss !== false) c.push({ id: 'x' + gl.id, type: 'gloss', date: '', ts: 0, pin: !!gl.pin, name: gl.term, text: `${gl.term}: ${gl.def || ''}`.trim(), extra: gl.term });
    }
    if (rt.settings.sendSeasons !== false) {
        for (const s of (rt.state.seasons || [])) {
            if (!s || s.mode !== 'rag' || !String(s.text || '').trim()) continue;
            c.push({ id: 'sn' + s.id, type: 'season', date: '', day: null, ts: s.ts || 0, pin: !!s.pin, name: s.title || '', text: `${s.title ? s.title + ': ' : ''}${s.text || ''}`.trim(), extra: s.title || '' });
        }
        for (const sm of (rt.settings.summaryLibrary || [])) {
            if (!sm || !sm.inRag || !String(sm.text || '').trim()) continue;
            if (sm.srcChat && sm.srcChat === rt.currentChatId) continue;
            c.push({ id: 'lib' + sm.id, type: 'season', date: '', day: null, ts: sm.ts || 0, pin: false, name: sm.title || '', text: `${sm.title ? sm.title + ': ' : ''}${sm.text || ''}`.trim(), extra: (sm.title || '') + ' ' + (sm.char || '') });
        }
    }
    for (const sc of sceneChunks()) c.push(sc);
    (rt.state.archiveScenes || []).forEach((a, i) => c.push({ id: 'a' + i, type: 'scene', date: a.date || '', day: a.day, ts: 0, pin: false, name: '', text: a.text || '', extra: '' }));
    return c;
}

/* ---- retrieval helpers ---- */
export function recentText() {
    const sc = readScene();
    return (buildTranscript().slice(-6).join(' ') + ' ' + (sc && sc.loc ? sc.loc : '')).toLowerCase();
}

export function escapeRegExp(s) {
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchNameInText(name, aliases, hay) {
    if (!hay) return false;
    const h = String(hay).toLowerCase();
    const hitTerm = (raw, minLen) => {
        const term = String(raw || '').toLowerCase().trim();
        if (term.length < minLen) return false;
        return new RegExp('(^|[^\\p{L}\\p{N}])' + escapeRegExp(term) + '($|[^\\p{L}\\p{N}])', 'u').test(h);
    };
    const nm = String(name || '').toLowerCase().trim();
    if (nm.length >= 3 && (h.includes(nm) && hitTerm(nm, 3))) return true;
    const first = nm.split(/[\s(]+/)[0];
    if (first && first.length >= 4 && hitTerm(first, 4)) return true;
    for (const al of parseAliases(aliases)) {
        if (hitTerm(al, 3)) return true;
    }
    return false;
}

export function triggeredChunks(chunks, hay) {
    const hits = [];
    for (const c of chunks) {
        if (!c.name || c.type === 'diary' || c.type === 'season') continue;
        if (matchNameInText(c.name, c.aliases || '', hay)) hits.push(c);
    }
    return hits;
}

export function rrfRank(chunks, topK) {
    const lists = [];
    const q = queryTokens();
    const strict = rt.settings.ragMinScore !== false;
    let bm;
    if (strict) {
        const sc = bm25Scored(chunks, q);
        bm = sc.filter(x => x.hits >= 2 || x.rare).slice(0, Math.max(topK * 3, 12)).map(x => x.c);
    } else bm = bm25Rank(chunks, q, Math.max(topK * 3, 12));
    if (bm.length) lists.push(bm);
    if (embedConfigured()) {
        const vs = cosineScored(chunks);
        if (vs) {
            const vec = (strict ? vs.filter(x => x.s >= 0.2) : vs).slice(0, Math.max(topK * 3, 12)).map(x => x.c);
            if (vec.length) lists.push(vec);
        }
    }
    if (!lists.length) return [];
    const score = new Map();
    for (const list of lists) list.forEach((c, i) => score.set(c.id, (score.get(c.id) || 0) + 1 / (60 + i)));
    if (rt.settings.recencyWeight === true) {
        const sc0 = readScene(); const today = sc0 && typeof sc0.day === 'number' ? sc0.day : null;
        const IMP = { event: 1.3, npc: 1.1, gift: 1.1, diary: 1, scene: 1, loc: 0.9, gloss: 0.9 };
        for (const c of chunks) {
            if (!score.has(c.id)) continue;
            const age = (today != null && typeof c.day === 'number') ? Math.max(0, today - c.day) : null;
            const fresh = age == null ? 0.8 : 0.6 + 0.4 * Math.exp(-age / 30);
            score.set(c.id, score.get(c.id) * (IMP[c.type] || 1) * fresh);
        }
    }
    let ranked = chunks.filter(c => score.has(c.id)).sort((a, b) => score.get(b.id) - score.get(a.id));
    if (rt.settings.rerank === true && rt.rerankCache && rt.rerankCache.chat === rt.currentChatId && rt.rerankCache.q === rerankQueryKey()) {
        const pos = new Map(rt.rerankCache.ids.map((id, i) => [id, i]));
        const known = new Set(rt.rerankCache.seen);
        ranked = ranked.filter(c => !known.has(c.id) || pos.has(c.id))
            .sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e3) - (pos.has(b.id) ? pos.get(b.id) : 1e3));
    }
    return ranked.slice(0, topK);
}

export function bm25Scored(chunks, q) {
    const N = chunks.length; if (!N || !q.length) return [];
    const docs = chunks.map(c => tok(indexText(c)));
    const df = {};
    docs.forEach(d => { const seen = new Set(d); seen.forEach(w => df[w] = (df[w] || 0) + 1); });
    const avgdl = docs.reduce((a, d) => a + d.length, 0) / N || 1;
    const k1 = 1.5, b = 0.75;
    const qs = [...new Set(q)];
    return chunks.map((c, i) => {
        const d = docs[i], dl = d.length || 1, tf = {};
        d.forEach(w => tf[w] = (tf[w] || 0) + 1);
        let s = 0, hits = 0, rare = false;
        for (const w of qs) {
            const f = tf[w] || 0; if (!f) continue;
            hits++;
            if (df[w] <= Math.max(1, N * 0.05) && w.length >= 4) rare = true;
            const idf = Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5));
            s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / avgdl));
        }
        return { c, s: s + (c.ts ? c.ts / 1e14 : 0), hits, rare };
    }).filter(x => x.hits > 0).sort((a, b2) => b2.s - a.s);
}

export function knownTokens() {
    const tail = Math.max(10, parseInt(rt.settings.sceneSkipTail) || 30);
    const all = buildTranscript();
    const seen = all.slice(-tail, -2);
    const sources = [String(rt.state.summary || '')].concat(seen).filter(Boolean).map(x => new Set(tok(x)));
    return sources;
}

export function alreadyKnown(c, sources) {
    if (c.pin) return false;
    const w = [...new Set(tok(c.text))];
    if (w.length < 6) return false;
    return sources.some(src => { let hit = 0; for (const x of w) if (src.has(x)) hit++; return hit / w.length >= 0.75; });
}

export function tokJaccard(a, b) {
    const A = new Set(tok(a)), B = new Set(tok(b)); if (!A.size || !B.size) return 0;
    let i = 0; for (const x of A) if (B.has(x)) i++;
    return i / (A.size + B.size - i);
}

export function dedupeChunks(list) {
    const out = [];
    for (const c of list) {
        const twin = out.find(o => {
            if (tokJaccard(o.text, c.text) >= 0.6) return true;
            const va = vecCache.get(vecKey(o)), vb = vecCache.get(vecKey(c));
            return !!(va && vb && cosine(va, vb) >= 0.93);
        });
        if (!twin || c.pin) out.push(c);
    }
    return out;
}

export function rerankQueryKey() { return String(hashText(buildTranscript().slice(-2).join('\n'))); }

export async function rerankNow() {
    if (rt.settings.rerank !== true || rt.rerankBusy || !apiKey() || !rt.state || isExternal()) return;
    const ragOn = rt.settings.ragToggle || (rt.settings.injectWhenFull && contextIsFull());
    if (!ragOn || !rt.settings.injectDiary) return;
    const myChat = rt.currentChatId, qk = rerankQueryKey();
    const chunks = memoryChunks().filter(c => !c.pin);
    const saved = rt.rerankCache; rt.rerankCache = null;
    const cands = rrfRank(chunks, 15);
    rt.rerankCache = saved;
    if (cands.length < 2) return;
    rt.rerankBusy = true;
    try {
        const now = buildTranscript().slice(-2).join('\n').slice(-1500);
        const list = cands.map((c, i) => `${i + 1}. ${formatChunk(c).replace(/^• /, '').slice(0, 300)}`).join('\n');
        const raw = await callAI(RERANK_SYS, `NOW:\n${now}\n\nMEMORIES:\n${list}`, 120);
        if (!ownsChat(myChat)) return;
        const j = parseJSON(raw);
        const nums = j && Array.isArray(j.use) ? j.use.map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= cands.length) : null;
        if (!nums) return;
        rt.rerankCache = { chat: myChat, q: qk, ids: [...new Set(nums)].map(n => cands[n - 1].id), seen: cands.map(c => c.id) };
        buildInjection();
    } catch (e) { /* the order found by code stays */ }
    finally { rt.rerankBusy = false; }
}

export function diversify(list, limit) {
    const perType = { diary: 2, event: 3, npc: 3, gift: 2, loc: 2, gloss: 2, season: 2, scene: Math.max(0, parseInt(rt.settings.sceneMax) || 2) };
    const used = {}; const out = [];
    for (const c of list) {
        used[c.type] = used[c.type] || 0;
        if (used[c.type] >= (perType[c.type] || 2)) continue;
        used[c.type]++; out.push(c);
        if (out.length >= limit) break;
    }
    if (out.length < limit) for (const c of list) { if (!out.includes(c)) { out.push(c); if (out.length >= limit) break; } }
    return out;
}

export function retrieveMemory() {
    if (!rt.settings.injectDiary) return '';
    const chunks = memoryChunks(); if (!chunks.length) return '';
    const ragOn = rt.settings.ragToggle || (rt.settings.injectWhenFull && contextIsFull());
    const limit = Math.max(1, rt.settings.injectEntries || 4);
    const picked = [];
    const push = (c) => { if (c && !picked.some(x => x.id === c.id)) picked.push(c); };

    for (const c of chunks) if (c.pin) push(c);
    const known = rt.settings.skipKnown !== false ? knownTokens() : null;
    const fresh = c => !(c.type === 'npc' && rt.hereIds.has(c.id.slice(1))) && (!known || !alreadyKnown(c, known));
    if (ragOn) {
        const hay = recentText();
        for (const c of triggeredChunks(chunks, hay)) if (fresh(c)) push(c);
        const rest = chunks.filter(c => !picked.some(x => x.id === c.id) && fresh(c));
        let ranked = rrfRank(rest, limit * 3);
        if (rt.settings.ragDedupe !== false) ranked = dedupeChunks(picked.concat(ranked)).filter(c => !picked.includes(c));
        for (const c of diversify(ranked, limit)) push(c);
    } else {
        for (const e of rt.state.entries.slice(-limit)) { const c = { id: 'e' + e.id, type: 'diary', date: e.date, day: e.gameDay, text: e.text }; if (fresh(c)) push(c); }
    }
    picked.sort((a, b) => (a.day ?? 1e9) - (b.day ?? 1e9) || (a.ts || 0) - (b.ts || 0));
    rt.lastQSet = new Set(queryTokens());
    const lines = picked.map(formatChunk);
    const budget = rt.settings.injectBudget || 1400;
    let out = lines.join('\n');
    if (out.length > budget) {
        if (rt.settings.sceneSplit !== false) {
            const keep = []; let len = 0;
            for (const l of lines) { if (len + l.length + 1 > budget && keep.length) break; keep.push(l); len += l.length + 1; }
            out = keep.join('\n');
            if (out.length > budget) out = cutAtWord(out, budget);
        } else out = out.slice(0, budget) + '…';
    }
    return out;
}

export function snapshotDossier() {
    const strip = (o) => { const c = Object.assign({}, o); delete c.portrait; return c; };
    return {
        bond: rt.state.bond ? JSON.parse(JSON.stringify(rt.state.bond)) : null,
        notes: rt.state.notes || '',
        entries: rt.state.entries.map(strip),
        events: rt.state.events.map(strip),
        npcs: rt.state.npcs.map(strip),
        locations: rt.state.locations.map(strip),
        gifts: rt.state.gifts.map(strip),
        glossary: rt.state.glossary.map(strip),
        seasons: (rt.state.seasons || []).map(strip)
    };
}

export function snapshotFromChat(chatId) {
    const src = rt.settings.chatStates && rt.settings.chatStates[chatId];
    if (!src) return null;
    const strip = (o) => { const c = Object.assign({}, o); delete c.portrait; return c; };
    return {
        bond: src.bond ? JSON.parse(JSON.stringify(src.bond)) : null,
        notes: src.notes || '',
        entries: (src.entries || []).map(strip),
        events: (src.events || []).map(strip),
        npcs: (src.npcs || []).map(strip),
        locations: (src.locations || []).map(strip),
        gifts: (src.gifts || []).map(strip),
        glossary: (src.glossary || []).map(strip),
        seasons: (src.seasons || []).map(strip)
    };
}

export function dossierDigest(s0) {
    const live = a => (a || []).filter(x => !x.old);
    const s = Object.assign({}, s0, { events: live(s0.events), npcs: live(s0.npcs), gifts: live(s0.gifts), locations: live(s0.locations), glossary: live(s0.glossary) });
    const parts = [];
    if (s.bond && typeof s.bond.trust === 'number') parts.push(`BOND — ${(getContext().name2 || 'the character')}: ${s.bond.trust}/100${s.bond.status ? ' — ' + s.bond.status : ''}`);
    if (s.events.length) parts.push(t('tab_evt') + ' — ' + s.events.map(e => `${e.title}${e.when ? ` (${e.when})` : ''}${e.where ? `, ${e.where}` : ''}: ${e.what || ''}`).join('; '));
    if (s.npcs.length) parts.push('NPCs — ' + s.npcs.map(n => `${n.name}${n.role ? ` (${n.role})` : ''}${typeof n.trust === 'number' ? ` [${t('relationship')}: ${n.trust}]` : ''}${n.note ? `: ${n.note}` : ''}`).join('; '));
    if (s.gifts.length) parts.push((t('tab_gift')) + ' — ' + s.gifts.map(g => `${g.dir} ${g.item} (${g.who}${g.when ? `, ${g.when}` : ''}${g.why ? ` — ${g.why}` : ''})`).join('; '));
    const known = s.locations.filter(l => l.known);
    if (known.length) parts.push((t('tab_loc')) + ' — ' + known.map(l => l.name).join(', '));
    if (s.glossary.length) parts.push((t('tab_gloss')) + ' — ' + s.glossary.map(g => `${g.term}: ${g.def || ''}`).join('; '));
    let out = parts.join('\n');
    if (out.length > 3200) {
        const cut = out.slice(0, 3200);
        const at = Math.max(cut.lastIndexOf('; '), cut.lastIndexOf('\n'));
        out = (at > 1200 ? cut.slice(0, at) : cut.slice(0, Math.max(0, cut.lastIndexOf(' ')))) + ' …';
    }
    return out;
}

export function buildSceneArchive() {
    const cap = Math.max(1, parseInt(rt.settings.carrySceneMax) || 40);
    const all = (rt.settings.sceneSearch === false) ? [] : sceneChunksAll();
    return all.slice(-cap).map(c => ({ date: c.date, day: c.day, text: c.text }));
}

export function updateCarry() {
    if (!rt.state || !rt.settings.carryOver) return;
    if (isExternal() || (rt.state.meta && rt.state.meta.external)) return;
    const mem = (rt.state.summary || '').trim();
    if (!mem) return;
    rt.settings.carry = { summary: mem, dossier: dossierDigest(rt.state), data: snapshotDossier(), scenes: rt.settings.carryScenes ? buildSceneArchive() : [], ts: Date.now(), char: getContext().name2 || '', from: rt.currentChatId || '' };
}

export function bm25Rank(chunks, q, topK) {
    const N = chunks.length; if (!N || !q.length) return [];
    const docs = chunks.map(c => tok(indexText(c)));
    const df = {};
    docs.forEach(d => { const seen = new Set(d); seen.forEach(w => df[w] = (df[w] || 0) + 1); });
    const avgdl = docs.reduce((a, d) => a + d.length, 0) / N || 1;
    const k1 = 1.5, b = 0.75;
    const scored = chunks.map((c, i) => {
        const d = docs[i], dl = d.length || 1, tf = {};
        d.forEach(w => tf[w] = (tf[w] || 0) + 1);
        let s = 0;
        for (const w of q) {
            const f = tf[w] || 0; if (!f) continue;
            const idf = Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5));
            s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / avgdl));
        }
        return { c, s: s + (c.ts ? c.ts / 1e14 : 0) };
    });
    return scored.filter(x => x.s > 0).sort((a, b2) => b2.s - a.s).slice(0, topK).map(x => x.c);
}

export function queryTokens() {
    const recent = buildTranscript().slice(-6).join(' ');
    const sc = readScene();
    return tok(recent + ' ' + (sc && sc.loc ? sc.loc : ''));
}

export function relDay(day) {
    if (day == null) return '';
    const sc = readScene(); const cur = sc && sc.day;
    if (cur == null || cur === day) return '';
    const diff = cur - day;
    return diff > 0 ? ` · ${diff} ${t('days_ago')}` : '';
}

export function typeTag(type) { return type === 'scene' ? (t('scene_tag') + ' — ') : type === 'event' ? (t('tab_evt') + ' — ') : type === 'npc' ? 'NPC — ' : type === 'gift' ? (t('tab_gift') + ' — ') : type === 'loc' ? (t('tab_loc') + ' — ') : type === 'gloss' ? (t('tab_gloss') + ' — ') : type === 'season' ? (t('season_tag') + ' — ') : ''; }

export function cutAtWord(s, max) {
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const sp = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('» '), cut.lastIndexOf('" '));
    const at = sp > max * 0.5 ? sp + 1 : cut.lastIndexOf(' ');
    return cut.slice(0, at > 0 ? at : max).trimEnd() + ' …';
}

export function sceneExcerpt(text, qset, max) {
    const lines = String(text).split('\n').filter(Boolean);
    const score = l => { let n = 0; for (const w of new Set(tok(l))) if (qset.has(w)) n++; return n; };
    const sc = lines.map(score);
    let best = 0, bestS = -1;
    for (let i = 0; i < lines.length; i++) {
        let len = 0, s0 = 0;
        for (let j = i; j < lines.length && len + lines[j].length <= max; j++) { len += lines[j].length + 1; s0 += sc[j]; }
        if (s0 > bestS) { bestS = s0; best = i; }
    }
    const out = []; let len = 0;
    for (let j = best; j < lines.length; j++) { if (len + lines[j].length > max && out.length) break; out.push(lines[j]); len += lines[j].length + 1; }
    let body = out.join(' / ');
    if (body.length > max) body = cutAtWord(body, max);
    return (best > 0 ? '… ' : '') + body + (best + out.length < lines.length && !/…$/.test(body) ? ' …' : '');
}

export function formatChunk(c) {
    const when = c.date ? `[${c.date}${relDay(c.day)}] ` : '';
    const pin = c.pin ? '📌 ' : '';
    let body = c.text;
    if (c.type === 'scene' && body.length > 420) {
        body = rt.settings.sceneSplit !== false ? sceneExcerpt(body, rt.lastQSet, 460) : body.slice(0, 420) + '…';
    }
    return `• ${pin}${when}${typeTag(c.type)}${body}`;
}

export function firstName(n) { return String(n || '').trim().toLowerCase().split(/[\s(]+/)[0]; }

export function sceneNames() {
    const out = new Set();
    const chat = (getContext().chat || []).filter(m => m && !m.is_user && !m.is_system && m.name);
    let listed = null;
    try {
        const sc = window.RPG && window.RPG.scene && window.RPG.scene.available && window.RPG.scene.get ? window.RPG.scene.get() : null;
        if (sc && Array.isArray(sc.characters) && sc.characters.length) listed = sc.characters.map(c => firstName(c && (c.name || c)));
    } catch (e) { listed = null; }
    if (listed) { listed.forEach(n => out.add(n)); chat.slice(-2).forEach(m => out.add(firstName(m.name))); }
    else chat.slice(-6).forEach(m => out.add(firstName(m.name)));
    return out.size ? out : null;
}

export function whoHereCards() {
    if (rt.settings.whoHere === false || rt.settings.sendPeople === false || !rt.state || !rt.state.npcs.length) return [];
    const { user, char } = names();
    const skip = new Set([firstName(char), firstName(user)]);
    const present = sceneNames() || new Set();
    const said = buildTranscript().slice(-2).join(' ').toLowerCase();
    const out = [];
    for (const n of rt.state.npcs) {
        if (!n || !n.name || n.old) continue;
        const f = firstName(n.name);
        if (!f || skip.has(f)) continue;
        const named = matchNameInText(n.name, n.aliases || '', said);
        if (present.has(f) || named) out.push(n);
    }
    return out.sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || (b.trust || 0) - (a.trust || 0)).slice(0, 5);
}

export function bondsLive(name) {
    try {
        if (rt.settings.bondsSync === false) return null;
        const B = window.BONDS && window.BONDS.relations;
        if (!B || !B.available || !B.isEnabled() || typeof B.describe !== 'function') return null;
        return B.describe(name) || null;
    } catch (e) { return null; }
}

export function bondsTells(name) { const d = bondsLive(name); return !!(d && (d.seen || 0) >= 15); }

export function npcCard(n, levelShown) {
    const bits = [];
    const real = v => { const x = String(v || '').trim(); return x && !/^(unknown|n\/a|none|нет|неизвестно|—|-|\?)\.?$/i.test(x) ? x : ''; };
    if (real(n.look)) bits.push(`${t('inj_here_looks')}: ${cutAtWord(real(n.look), 400)}`);
    if (real(n.met)) bits.push(`${t('inj_here_met')}: ${cutAtWord(real(n.met), 400)}`);
    if (real(n.note)) bits.push(`${t('inj_here_note')}: ${cutAtWord(real(n.note), 900)}`);
    const lvl = typeof n.trust === 'number' && !levelShown && !bondsTells(n.name) ? ` [${t('relationship').toLowerCase()} ${n.trust}/100]` : '';
    return `• ${n.name}${n.role ? ' — ' + n.role : ''}${lvl}${bits.length ? '. ' + bits.join('. ') : ''}`;
}

export function injPos() { return rt.settings.inChat ? 1 : 2; }

export function buildInjection() {
    const TOP_KEY = PROMPT_KEY + '_top';
    const clear = () => {
        rt.lastInjection = { text: '', chars: 0, tokensEst: 0, parts: [] };
        setExtensionPrompt(PROMPT_KEY, '', 2, 0, false, extension_prompt_roles.SYSTEM);
        setExtensionPrompt(TOP_KEY, '', 2, 0, false, extension_prompt_roles.SYSTEM);
    };
    if (isExternal()) return;
    if (!rt.settings.enabled || !rt.state) { clear(); return; }
    if (rt.settings.injectMemory === false) { clear(); return; }
    const blocks = [];
    const parts = [];
    const addBlock = (label, txt) => {
        blocks.push(txt);
        parts.push({ label, chars: txt.length, tokensEst: Math.ceil(txt.length / 3.5) });
    };
    const sc = readScene();
    const nowLine = (sc && (sc.label || sc.loc)) ? `${t('inj_now')}: ${[sc.label, sc.loc].filter(Boolean).join(' · ')}` : '';
    if (nowLine) addBlock(t('inj_now'), nowLine);
    let mem = (rt.state.summary || '').trim();
    let dossier = '';
    let carried = false;
    if (!mem) {
        const c = rt.settings.carry;
        const mode = rt.settings.carryMode || 'char';
        const sameChar = c && c.char && c.char === (getContext().name2 || '');
        const allowed = rt.settings.carryOver && c && c.summary && mode !== 'off' && (mode === 'all' || sameChar);
        if (allowed) {
            mem = c.summary.trim(); carried = true;
            if (rt.settings.carryDossier && c.dossier) dossier = c.dossier.trim();
            if (rt.settings.carryScenes && Array.isArray(c.scenes) && c.scenes.length && !(rt.state.archiveScenes || []).length) rt.state.archiveScenes = c.scenes;
            if (rt.settings.carryDossier && !rt.state.carriedApplied) { const d = c.data || snapshotFromChat(c.from); if (d && hooks.applyDossierData) { hooks.applyDossierData(d); rt.state.carriedApplied = true; saveState(false); } }
        }
    } else if (rt.settings.carryDossier && rt.state.carriedDossier) {
        dossier = String(rt.state.carriedDossier).trim();
    }
    if (mem && rt.settings.injectSummary !== false) addBlock(t('tab_mem'), `${t('inj_memory_head')}\n${mem}`);
    const alwaysSeasons = (rt.settings.sendSeasons !== false)
        ? (rt.state.seasons || []).filter(s => s && s.mode === 'always' && String(s.text || '').trim())
        : [];
    if (alwaysSeasons.length) {
        const sBody = alwaysSeasons.map(s => `${s.title ? '[' + s.title + ']\n' : ''}${String(s.text).trim()}`).join('\n\n');
        addBlock(t('tab_seasons'), `${t('inj_seasons_head')}\n${sBody}`);
    }
    if (dossier && rt.settings.trimCarried !== false) {
        dossier = dossier.split('\n').filter(l => !/^BOND — /.test(l)).join('\n').trim();
    }
    if (dossier) {
        const heads = k => [I18N.en[k], I18N.ru[k]].filter(Boolean).map(h => h + ' — ');
        const off = [];
        if (rt.settings.sendBond === false) off.push('BOND — ');
        if (rt.settings.sendEvents === false) off.push(...heads('tab_evt'));
        if (rt.settings.sendPeople === false) off.push('NPCs — ');
        if (rt.settings.sendGifts === false) off.push(...heads('tab_gift'));
        if (rt.settings.sendPlaces === false) off.push(...heads('tab_loc'));
        if (rt.settings.sendGloss === false) off.push(...heads('tab_gloss'));
        if (off.length) dossier = dossier.split('\n').filter(l => !off.some(h => l.startsWith(h))).join('\n').trim();
    }
    if (dossier) addBlock(t('inj_dossier_head'), `${t('inj_dossier_head')}\n${dossier}`);
    const anchorList = [];
    const { char } = names();
    if (rt.state.bond && typeof rt.state.bond.trust === 'number' && !bondsTells(char))
        anchorList.push(`${char}: ${rt.state.bond.trust}/100${rt.state.bond.status ? ' — ' + rt.state.bond.status : ''}`);
    const botReplies = (getContext().chat || []).filter(m => m && !m.is_user && !m.is_system).length;
    const here = rt.settings.anchorSceneOnly !== false && botReplies >= 6 ? sceneNames() : null;
    const charFirst = firstName(char);
    const anchorNpcs = rt.state.npcs.filter(n => typeof n.trust === 'number' && n.trust >= 50 && !n.old)
        .filter(n => rt.settings.trimCarried === false || !(rt.state.bond && typeof rt.state.bond.trust === 'number' && firstName(n.name) === charFirst))
        .filter(n => !here || here.has(firstName(n.name)))
        .filter(n => !bondsTells(n.name))
        .sort((a, b) => b.trust - a.trust).slice(0, 10);
    for (const n of anchorNpcs) anchorList.push(`${n.name}: ${n.trust}/100`);
    if (rt.settings.sendBond === false) anchorList.length = 0;
    if (anchorList.length) addBlock(t('inj_anchor_head'), `${t('inj_anchor_head')}\n${anchorList.join('; ')}\n${t('inj_anchor_note')}`);
    const hereCards = whoHereCards();
    rt.hereIds = new Set(hereCards.map(n => n.id));
    const leveled = new Set(anchorNpcs.map(n => n.id));
    if (hereCards.length) addBlock(t('inj_here_head'), `${t('inj_here_head')}\n${hereCards.map(n => npcCard(n, leveled.has(n.id))).join('\n')}`);
    const extras = retrieveMemory();
    if (extras) addBlock(t('inj_diary_head'), `${t('inj_diary_head')}\n${extras}`);
    if (rt.settings.notesToAI && rt.state.notes && rt.state.notes.trim()) addBlock(t('notes_tab'), `Player notes:\n${rt.state.notes.trim()}`);
    const hasContent = (mem && rt.settings.injectSummary !== false) || alwaysSeasons.length || extras || dossier || anchorList.length || hereCards.length;
    if (!hasContent) { clear(); return; }
    if (chatIsNew() && rt.settings.injectOnNew === false && !rt.settings.ragToggle && !carried && !alwaysSeasons.length) { clear(); return; }
    const text = `\n[${t('inj_wrap')} — ${t('inj_hint')}]\n${blocks.join('\n\n')}\n[/${t('inj_wrap')}]\n`;
    rt.lastInjection = { text, chars: text.length, tokensEst: Math.ceil(text.length / 3.5), parts };
    if (rt.settings.injectMode === 'both') {
        setExtensionPrompt(PROMPT_KEY, text, injPos(), rt.settings.injectDepth || 4, false, extension_prompt_roles.SYSTEM);
        setExtensionPrompt(TOP_KEY, text, 2, 9999, false, extension_prompt_roles.SYSTEM);
    } else {
        setExtensionPrompt(TOP_KEY, '', 2, 0, false, extension_prompt_roles.SYSTEM);
        const depth = (rt.settings.injectMode === 'top') ? 9999 : (rt.settings.injectDepth || 4);
        setExtensionPrompt(PROMPT_KEY, text, rt.settings.injectMode === 'top' ? 2 : injPos(), depth, false, extension_prompt_roles.SYSTEM);
    }
}
