import { extension_settings } from '../../../extensions.js';
import { MODULE_NAME, KEY_SOURCES, SRC_LABEL } from './constants.js';
import { rt, t } from './state.js';

export function isLocalEndpoint(url) {
    const u = String(url || '').toLowerCase();
    if (!u) return false;
    return /(^|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal)([:/]|$)/.test(u)
        || /:(5001|5000|8080|8000|1234|11434|5002)(\/|$)/.test(u)
        || /192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\./.test(u);
}

/* An address you typed always wins. Borrowing used to take the neighbour's URL and
   model along with the key whenever your own pair was incomplete — so pointing this
   at LM Studio or KoboldCpp and leaving the key blank (neither needs one) quietly
   sent every request somewhere else, and it looked like it was working. A local
   endpoint needs no key, so a placeholder is used rather than a borrowed one. */
export function borrowedRaw() {
    for (const src of KEY_SOURCES) {
        if (src === MODULE_NAME) continue;
        try {
            const x = extension_settings[src];
            if (x && x.apiKey && x.model) return { url: x.baseUrl, key: x.apiKey, model: x.model, from: src };
        } catch (e) { /* a neighbour with broken settings must not break us */ }
    }
    return { url: '', key: '', model: '', from: null };
}

/* OpenAI-style backends live under /v1. Leave that off — "http://localhost:1234" —
   and the request goes to /chat/completions, which LM Studio and KoboldCpp answer
   with "Unexpected endpoint or method". The segment is added when the address has
   no version in it at all, so ".../api/v1" and ".../v1" are left exactly as typed. */
export function normalizeBase(url) {
    let u = String(url || '').trim().replace(/\s+/g, '');
    if (!u) return u;
    u = u.replace(/\/+$/, '');
    u = u.replace(/\/(chat\/completions|completions|images|images\/generations|embeddings)$/i, '');
    if (!/\/v\d+($|\/)/i.test(u)) u += '/v1';
    return u;
}

export function apiConf() {
    const own = String(rt.settings.baseUrl || '').trim();
    const ownKey = String(rt.settings.apiKey || '').trim();
    const ownModel = String(rt.settings.model || '').trim();
    if (own) {
        const local = isLocalEndpoint(own);
        const b = (ownKey && ownModel) ? { key: '', model: '', from: null } : borrowedRaw();
        return {
            url: own,
            key: ownKey || (local ? 'local' : b.key),
            model: ownModel || (local ? '' : b.model),
            from: ownKey ? null : (local ? null : b.from)
        };
    }
    if (ownKey && ownModel) return { url: '', key: ownKey, model: ownModel, from: null };
    const b = borrowedRaw();
    return b.key ? b : { url: '', key: ownKey, model: ownModel, from: null };
}

export function apiKey() { return apiConf().key || ''; }
export function apiUrl() { return normalizeBase(apiConf().url) || 'https://openrouter.ai/api/v1'; }
export function apiModel() { return apiConf().model || rt.settings.model || ''; }
export function borrowedFrom() { return apiConf().from; }

export function refreshBorrowNote() {
    const row = document.getElementById('rpgd-borrow');
    if (!row) return;
    const from = borrowedFrom();
    row.style.display = from ? '' : 'none';
    const el = row.querySelector('small');
    if (el && from) {
        const labels = rt.settings.language === 'ru' ? SRC_LABEL.ru : SRC_LABEL.en;
        const srcName = (labels && labels[from]) || from;
        el.textContent = (rt.settings.language === 'ru')
            ? `Поля пусты — ключ и модель берутся из «${srcName}». Заполни оба поля, чтобы использовать свои.`
            : `Empty — key and model are taken from "${srcName}". Fill in both to use your own.`;
    }
}

// Cached local context-limit detection (KoboldCpp standard endpoint) so we never
// request max_tokens large enough to evict the system prompt from a local context window.
const ctxLimitCache = new Map();

export function estimateTokens(text) {
    return Math.ceil(String(text || '').length / 2.8);
}

export async function getLocalContextLimit(endpointUrl) {
    if (!isLocalEndpoint(endpointUrl)) return null;
    let origin = '';
    try { origin = new URL(endpointUrl).origin; } catch (e) { return null; }
    const now = Date.now();
    const cached = ctxLimitCache.get(origin);
    if (cached && now - cached.ts < 60000) return cached.limit;

    let ctrl = null, timer = null;
    try {
        ctrl = new AbortController();
        timer = setTimeout(() => ctrl.abort(), 2000);
        const res = await fetch(origin + '/api/extra/true_max_context_length', { signal: ctrl.signal });
        if (res.ok) {
            const data = await res.json();
            const val = parseInt(data && data.value, 10);
            const limit = (Number.isFinite(val) && val > 0) ? val : null;
            ctxLimitCache.set(origin, { limit, ts: now });
            return limit;
        }
    } catch (e) { /* endpoint may not be KoboldCpp — fall back gracefully */ }
    finally { if (timer) clearTimeout(timer); }
    ctxLimitCache.set(origin, { limit: null, ts: now });
    return null;
}

export function computeSafeMaxTokens(url, systemPrompt, userPrompt, explicitMax, ctxLimit) {
    const configured = parseInt(rt.settings.maxTokens, 10) || 16000;
    let req = explicitMax || configured;
    if (!isLocalEndpoint(url)) return req;
    if (!explicitMax) req = Math.min(req, 6000);
    if (Number.isFinite(ctxLimit) && ctxLimit > 0) {
        const estPrompt = estimateTokens(systemPrompt) + estimateTokens(userPrompt) + 256;
        const room = ctxLimit - estPrompt - 256;
        const cap = Math.floor(ctxLimit * 0.45);
        req = room < 512 ? 512 : Math.max(512, Math.min(req, room, cap));
    }
    return Math.max(256, Math.floor(req));
}

export async function callAI(systemPrompt, userPrompt, maxTokens, temperature) {
    rt.lastFinish = '';
    if (!apiKey()) throw new Error('no-key');
    const url = (apiUrl() || 'https://openrouter.ai/api/v1').replace(/\/$/, '') + '/chat/completions';
    const ctxLimit = isLocalEndpoint(url) ? await getLocalContextLimit(url) : null;
    const effMax = computeSafeMaxTokens(url, systemPrompt, userPrompt, maxTokens, ctxLimit);
    rt.lastMaxTokens = effMax;
    rt.lastCtxLimit = ctxLimit;
    // (3.9.5) A local server (KoboldCpp and the like) writes one answer at a time; asked while it is still busy with
    // the tavern's reply or another extension, it answers «503 busy» at once, and the summary was lost. Now a busy
    // server is waited for: up to about three minutes for a local one, a few seconds for a remote one.
    const busyWaits = isLocalEndpoint(url) ? [5, 10, 15, 20, 30, 40, 60] : [3, 6];
    let busy = 0;
    for (let i = 0; i < 2; i++) {
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${apiKey().trim()}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: apiModel(),
                    messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
                    temperature: typeof temperature === 'number' ? temperature : (typeof rt.settings.temperature === 'number' ? rt.settings.temperature : 0.7),
                    max_tokens: effMax
                })
            });
            if (res.status === 429 && i === 0) { await new Promise(r => setTimeout(r, 2000)); continue; }
            if (res.status === 503 && busy < busyWaits.length) {
                if (busy === 0) toastr.info(t('t_busy_wait'), '', { timeOut: 6000 });
                await new Promise(r => setTimeout(r, busyWaits[busy++] * 1000)); i--; continue;
            }
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            rt.lastFinish = String((data.choices && data.choices[0] && data.choices[0].finish_reason) || '');   // 'length' = cut off by the token limit
            return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '').trim();
        } catch (e) { if (i === 1) throw e; }
    }
    return '';
}

// Models don't always honour the schema: "memory" can arrive as a string, an array of paragraphs,
// or an object. Previously anything but a string was silently dropped — the dossier updated and the
// memory stayed empty. Coerce whatever we get into text.
export function coerceText(v) {
    if (!v) return '';
    if (typeof v === 'string') return v.trim();
    if (Array.isArray(v)) return v.map(coerceText).filter(Boolean).join('\n\n');
    if (typeof v === 'object') {
        if (typeof v.text === 'string') return v.text.trim();
        if (typeof v.summary === 'string') return v.summary.trim();
        return Object.values(v).map(coerceText).filter(Boolean).join('\n');
    }
    return String(v).trim();
}

/* A local model's JSON (single quotes, a lost closing quote, a missing comma, // notes) — the
   same repair the other extensions of the suite use. Only the punctuation is touched, never the words. */
export function repairModelJson(src) {
    const t0 = String(src || '');
    let out = '', inS = false, q = '"', isKey = false, k = 0;
    const stack = [];   // the open { and [ around
    const nextSolid = j => { while (j < t0.length && /\s/.test(t0[j])) j++; return j; };
    const bareKeyAt = j => /^[A-Za-zА-Яа-яЁё_][\wА-Яа-яЁё$-]*\s*:/.test(t0.slice(j, j + 80));   // title: — a name without quotes
    for (; k < t0.length; k++) {
        const c = t0[k];
        if (inS) {
            if (c === '\\') { if (t0[k + 1] === "'") out += "'"; else out += c + (t0[k + 1] ?? ''); k++; continue; }
            if (c === '"' && q === "'") { out += '\\"'; continue; }                 // 'say "no"' -> "say \"no\""
            if (isKey && (c === ':' || c === '\n')) { inS = false; out += '"' + (c === ':' ? ':' : '\n'); continue; }   // "fatigue: 5  -> "fatigue": 5
            if (c === q) {
                const j = nextSolid(k + 1), d = t0[j];
                // a real closing quote is followed by , : } ] or the end; a quote then a new line then "..." is a missing comma
                const after = d === ',' || d === ':' ? t0[nextSolid(j + 1)] : '';
                const ends = j >= t0.length || '}]'.includes(d)
                    || (d === ',' && (after === undefined || '"\'{[}]/'.includes(after) || bareKeyAt(nextSolid(j + 1)) || /[\r\n]/.test(t0.slice(j + 1, nextSolid(j + 1)))))           // "...", "next"  — not  "a "ghost", it walks"
                    || (d === ':' && (after === undefined || /["'{\[\d\-tfn]/.test(after)))
                    || (d === '"' && /[\r\n]/.test(t0.slice(k + 1, j)));
                if (ends) { inS = false; out += '"'; }
                else out += q === '"' ? '\\"' : "'";
                continue;
            }
            if (c === '\n') { out += '\\n'; continue; }
            if (c === '\r') continue;
            if (c === '\t') { out += ' '; continue; }
            out += c; continue;
        }
        if (c === '/' && t0[k + 1] === '/') { while (k < t0.length && t0[k] !== '\n') k++; out += '\n'; continue; }
        if (/[A-Za-zА-Яа-яЁё_]/.test(c)) {
            let e = k; while (e < t0.length && /[\wА-Яа-яЁё$-]/.test(t0[e])) e++;
            const word = t0.slice(k, e), j = nextSolid(e);
            if (t0[j] === ':' && stack[stack.length - 1] === '{') { out += '"' + word + '"'; k = e - 1; continue; }
            if (/^(true|false|null)$/.test(word) || (/^[eE]/.test(word) && /\d\.?$/.test(out))) { out += word; k = e - 1; continue; }
            let m = e;
            if (t0[m] === '"') { const n = nextSolid(m + 1); if (t0[n] === ',' || '}]'.includes(t0[n])) m = t0[n] === ',' ? n + 1 : m + 1; }
            else if (t0[j] === ',' && stack[stack.length - 1] === '{') { m = j + 1; }
            k = m - 1; continue;
        }
        if (c === '/' && t0[k + 1] === '*') { const e = t0.indexOf('*/', k + 2); k = e < 0 ? t0.length : e + 1; continue; }
        if (c === '"' || c === "'") {
            const prev = out.replace(/\s+$/, '').slice(-1);
            q = c; isKey = stack[stack.length - 1] === '{' && prev !== ':';
            if (prev && /["}\]\w]/.test(prev) && /\s$/.test(out)) out = out.replace(/\s+$/, '') + ',' + out.match(/\s+$/)[0];
            inS = true; out += '"'; continue;
        }
        if (c === '}' || c === ']') stack.pop();
        if (c === '{' || c === '[') {
            stack.push(c);
            const prev = out.replace(/\s+$/, '').slice(-1);
            if (prev && '"}]'.includes(prev)) out = out.replace(/\s+$/, '') + ',' + (out.match(/\s+$/) || [''])[0];
        }
        out += c;
    }
    return out;
}

export function parseJSON(raw) {
    if (!raw) return null;
    let s = String(raw).replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/^[\s\S]*?<\/(think|thinking|reasoning)\s*>/i, '')
        .replace(/```json/gi, '').replace(/```/g, '').trim();
    const tryOne = (x) => {
        try { return JSON.parse(x); } catch (e) { /* tidy and try again */ }
        try { return JSON.parse(x.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')); } catch (e) { /* the punctuation of a local model */ }
        try {
            const cleaned = repairModelJson(x)
                .replace(/,\s*(?:,\s*)+/g, ',')
                .replace(/([{[])\s*,+/g, '$1')
                .replace(/,\s*([}\]])/g, '$1');
            return JSON.parse(cleaned);
        } catch (e) { return null; }
    };
    const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    const KEYS = ['events', 'npcs', 'entry', 'title', 'bond', 'locations', 'gifts', 'glossary', 'outdated', 'memory'];
    const hits = v => isObj(v) ? KEYS.filter(k => k in v).length : 0;
    const objs = [];
    for (let i = 0, depth = 0, start = -1, inS = false; i < s.length && objs.length < 12; i++) {
        const c = s[i];
        if (inS) { if (c === '\\') i++; else if (c === '"') inS = false; continue; }
        if (c === '"') { if (depth > 0) inS = true; continue; }
        if (c === '{') { if (depth === 0) start = i; depth++; }
        else if (c === '}' && depth > 0) { depth--; if (depth === 0 && start >= 0) { objs.push(s.slice(start, i + 1)); start = -1; } }
    }
    let best = null, bestHits = 0;
    for (const o of objs) { const v = tryOne(o); const h = hits(v); if (h > bestHits) { best = v; bestHits = h; } }
    if (best) return best;
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
    const v = tryOne(s);
    return isObj(v) ? v : null;
}
