import { extension_settings } from '../../../extensions.js';
import { IDB_NAME, IDB_STORE } from './constants.js';
import { rt, vecCache, t, escapeHtml } from './state.js';
import { isLocalEndpoint, normalizeBase, apiUrl, apiKey } from './api.js';

// What a piece is searched by: its text, and — with "date, place, who" on — a short header in front, so
// "the library with Mark" finds the scene that happened there even when the lines never say "library".
export function chunkHeader(c) {
    const bits = [c.date, c.loc, c.who].map(x => String(x || '').trim()).filter(Boolean);
    return bits.length ? `[${bits.join(' · ')}]` : '';
}

export function indexText(c) {
    const h = rt.settings.ctxHeaders !== false ? chunkHeader(c) : '';
    return (h ? h + '\n' : '') + String(c.text || '') + ' ' + String(c.extra || '');
}

export function vecKey(c) { const x = indexText(c); return 'h' + hashText(x) + ':' + x.length; }

export function hashText(s) { let h = 0; s = String(s || ''); for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return h; }

/* ---- vectors kept in the browser (IndexedDB), by the embedding model and the text's hash ---- */
export function idb() {
    if (rt.idbP) return rt.idbP;
    rt.idbP = new Promise((res) => {
        try {
            const rq = indexedDB.open(IDB_NAME, 1);
            rq.onupgradeneeded = () => { try { rq.result.createObjectStore(IDB_STORE); } catch (e) { /* exists */ } };
            rq.onsuccess = () => res(rq.result);
            rq.onerror = () => res(null);
        } catch (e) { res(null); }   // private mode, blocked storage: work without it
    });
    return rt.idbP;
}

export function idbKey(k) { return (embedEff().model || 'default') + '|' + k; }

export async function idbGetMany(keys) {
    const out = {};
    const db = await idb(); if (!db || !keys.length) return out;
    await new Promise((res) => {
        try {
            const tx = db.transaction(IDB_STORE, 'readonly'), st = tx.objectStore(IDB_STORE);
            keys.forEach(k => { const r = st.get(idbKey(k)); r.onsuccess = () => { const v = r.result; if (v && v.v) out[k] = Array.from(v.v); }; });
            tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
        } catch (e) { res(); }
    });
    return out;
}

export async function idbPutMany(map) {
    const db = await idb(); const ks = Object.keys(map); if (!db || !ks.length) return;
    try {
        const tx = db.transaction(IDB_STORE, 'readwrite'), st = tx.objectStore(IDB_STORE);
        ks.forEach(k => st.put({ v: new Float32Array(map[k]), ts: Date.now() }, idbKey(k)));
    } catch (e) { /* full or blocked: it is only a cache */ }
}

/* (Suite Hub 1.3) Which embeddings: this panel's own address first; blank — the ones filled once in the Suite Hub
   (its own address, key and model; its key goes only to its own address); none there — the API above, as before. */
export function hubEmbed() {
    try {
        const e = extension_settings.tavern_rpg_engine && extension_settings.tavern_rpg_engine.embed;
        const url = e && String(e.url || '').trim();
        if (!url) return null;
        return { url: normalizeBase(url), key: String(e.key || '').trim() || (isLocalEndpoint(url) ? 'local' : ''), model: String(e.model || '').trim() };
    } catch (e) { return null; }
}

export function embedEff() {
    if (!String(rt.settings.embedUrl || '').trim()) {
        const h = hubEmbed();
        if (h) return { url: h.url, key: h.key, model: h.model || rt.settings.embedModel || 'openai/text-embedding-3-small' };
    }
    const own = normalizeBase(rt.settings.embedUrl || '');
    const mine = String(rt.settings.embedKey || '').trim();
    if (own && !mine) {
        const same = own.toLowerCase() === String(apiUrl() || '').trim().replace(/\/+$/, '').toLowerCase();
        return { url: own, key: same ? String(apiKey() || '').trim() : (isLocalEndpoint(own) ? 'local' : ''), model: rt.settings.embedModel || 'openai/text-embedding-3-small' };
    }
    return { url: (own || String(apiUrl() || '')).replace(/\/$/, ''), key: (mine || apiKey() || '').trim(), model: rt.settings.embedModel || 'openai/text-embedding-3-small' };
}

export function embedConfigured() { const e = embedEff(); return rt.settings.useEmbeddings && !!e.url && !!e.key; }

export async function testEmbeddings() {
    const btn = document.getElementById('rpgd-embtest');
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    try {
        const v = await embed(['test']);
        const dim = (v && v[0] && v[0].length) || 0;
        if (!dim) throw new Error('empty');
        toastr.success(t('embed_ok', { model: embedEff().model, dim }));
    } catch (e) {
        toastr.error(t('embed_fail', { err: escapeHtml(String(e.message || e)) }), '', { timeOut: 12000 });
    }
    if (btn) { btn.disabled = false; btn.textContent = t('embed_test'); }
}

export async function embed(texts) {
    const eff = embedEff();
    const url = eff.url + '/embeddings';
    const key = eff.key;
    if (!key) throw new Error('no key for this address');
    const ctl = new AbortController();
    const bell = setTimeout(() => { try { ctl.abort(); } catch (e) { /* gone */ } }, 60000);
    const res = await fetch(url, {
        method: 'POST', signal: ctl.signal,
        headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: eff.model, input: texts, encoding_format: 'float' })
    }).finally(() => clearTimeout(bell));
    if (!res.ok) {
        let detail = '';
        try { const j = await res.json(); detail = (j.error && (j.error.message || j.error)) || ''; } catch (_) { }
        throw new Error('HTTP ' + res.status + (detail ? ' — ' + detail : ''));
    }
    const data = await res.json();
    return (data.data || []).map(d => d.embedding);
}

export function cosine(a, b) {
    if (!a || !b || a.length !== b.length) return -1;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return (na && nb) ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : -1;
}

export function cosineRetrieve(chunks, topK) {
    if (!rt.lastQueryVec) return null;
    const scored = [];
    for (const c of chunks) {
        const v = vecCache.get(vecKey(c));
        if (!v) continue;
        scored.push({ c, s: cosine(rt.lastQueryVec, v) });
    }
    if (scored.length < Math.min(chunks.length, 2)) return null; // not enough vectors yet → let BM25 handle it
    return scored.sort((a, b) => b.s - a.s).slice(0, topK).map(x => x.c);
}
