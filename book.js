import { getContext } from '../../../extensions.js';
import { TABS, TAB_IDS } from './constants.js';
import { I, G, locIconFor } from './icons.js';
import {
    rt, ui, vecCache, t, escapeHtml, clamp, genId, chatKey,
    freshState, loadState, saveState, saveSettings, currentStamp,
} from './state.js';
import { updateCarry, scheduleEmbed, buildInjection } from './memory.js';
import {
    summarizeChat, generateEntry, checkContradictions,
    compactMemory, toggleMemLock, applyDraft, restoreVersion,
    saveToLibrary, mergeSummaries, compactCard, applyCardCompact, restoreDossierBackup,
} from './summarize.js';
import {
    findItem, buildL, buildR, fullR, mergeForm, continueForm, alertsForm,
    memEditForm, bondEditForm, editForm, cardCompactForm, inspectForm, carrySources, renameLib, deleteLib,
    applyContinue, peopleList, bondList, togglePin, toggleOld,
} from './views.js';
import { enhanceNumberInputs, pickClose } from './picks.js';

let tabsMetaKey = '';
let carrySaveTimer = null;

function scheduleCarrySave() {
    clearTimeout(carrySaveTimer);
    carrySaveTimer = setTimeout(() => {
        try { updateCarry(); saveState(false); scheduleEmbed(); } catch (e) { console.warn('[RPG Diary] deferred save', e); }
    }, 200);
}

function renderTabs(merged) {
    const tabsEl = document.getElementById('rd-tabs');
    if (!tabsEl) return;
    const key = `${merged ? 1 : 0}:${rt.settings.language || ''}`;
    if (key !== tabsMetaKey || !tabsEl.children.length) {
        tabsMetaKey = key;
        tabsEl.innerHTML = TABS.map((tb, i) => (merged && i === 5) ? '' : `<button class="rd-tab ${tb[2]} ${i === ui.tab ? 'on' : ''}" data-t="${i}">${escapeHtml(t(merged && i === 3 ? 'tab_people' : tb[0]))}</button>`).join('');
        wireTabs(tabsEl);
    } else {
        tabsEl.querySelectorAll('.rd-tab').forEach(b => b.classList.toggle('on', +b.dataset.t === ui.tab));
    }
}

function rightHtml() {
    return ui.editing ? (
        ui.editing.type === 'merge' ? mergeForm()
            : ui.editing.type === 'continue' ? continueForm()
                : ui.editing.type === 'alerts' ? alertsForm()
                    : ui.editing.type === 'memory' ? memEditForm()
                        : ui.editing.type === 'bond' ? bondEditForm()
                            : ui.editing.type === 'card_compact' ? cardCompactForm()
                                : ui.editing.type === 'inspect' ? inspectForm()
                                    : editForm()
    ) : buildR();
}

function currentSelKey() {
    return `${ui.tab}:${ui.ei}:${ui.seasonSel}:${ui.bondSel}:${ui.evtSel}:${ui.npcSel}:${ui.locSel}:${ui.giftSel}:${ui.editing ? ui.editing.type + ':' + (ui.editing.id || '') : ''}`;
}

function renderLeftOnly() {
    const pageL = document.getElementById('rd-pageL');
    if (!pageL || !rt.state) return;
    const keep = [];
    ['.rd-listcol', '.rd-feed', '.rd-grid', '.rd-vercol', '.rd-entry'].forEach(sel => {
        const el = pageL.querySelector(sel);
        if (el && el.scrollTop) keep.push([sel, el.scrollTop]);
    });
    pageL.innerHTML = buildL();
    keep.forEach(([sel, top]) => { const el = pageL.querySelector(sel); if (el) el.scrollTop = top; });
    enhanceNumberInputs(pageL);
    wire(pageL);
}

function renderRightOnly(noFade = false) {
    const pageR = document.getElementById('rd-pageR');
    if (!pageR || !rt.state) return;
    const prevFade = noFade ? pageR.querySelector('.rd-fade') : null;
    const rfTop = prevFade ? prevFade.scrollTop : 0;
    ui.lastRenderKey = currentSelKey();
    pageR.innerHTML = rightHtml();
    if (rt.aiBusy) pageR.insertAdjacentHTML('beforeend', `<div class="rd-busy">…</div>`);
    const nextFade = pageR.querySelector('.rd-fade');
    if (noFade && nextFade) { nextFade.classList.add('rd-nofade'); if (rfTop) nextFade.scrollTop = rfTop; }
    enhanceNumberInputs(pageR);
    wire(pageR);
    if (ui.editing && isOnePage()) setSide('R');
}

export function renderPanel() {
    const root = document.getElementById('rpg-diary-root');
    if (!root || !rt.state) return;
    const merged = rt.settings.mergePeople !== false;
    if (merged && ui.tab === 5) ui.tab = 3;
    renderTabs(merged);
    const pageL = document.getElementById('rd-pageL'), pageR = document.getElementById('rd-pageR');
    const selKey = currentSelKey();
    const sameCard = selKey === ui.lastRenderKey;
    const keepScroll = [];
    ['.rd-listcol', '.rd-feed', '.rd-grid', '.rd-vercol', '.rd-entry'].forEach(sel => {
        const el = root.querySelector(sel);
        if (el && el.scrollTop) keepScroll.push([sel, el.scrollTop]);
    });
    if (sameCard) {
        const rf = pageR.querySelector('.rd-fade');
        if (rf && rf.scrollTop) keepScroll.push(['#rd-pageR .rd-fade', rf.scrollTop]);
    }
    ui.lastRenderKey = selKey;
    pageL.innerHTML = buildL();
    pageR.innerHTML = rightHtml();
    if (rt.aiBusy) pageR.insertAdjacentHTML('beforeend', `<div class="rd-busy">…</div>`);
    if (sameCard) {
        const nextFade = pageR.querySelector('.rd-fade');
        if (nextFade) nextFade.classList.add('rd-nofade');
    }
    keepScroll.forEach(([sel, top]) => {
        const el = root.querySelector(sel);
        if (el) el.scrollTop = top;
    });
    enhanceNumberInputs(pageL);
    enhanceNumberInputs(pageR);
    wire(pageL);
    wire(pageR);
    renderNav();
    if (ui.editing && isOnePage()) setSide('R');
}

function wireTabs(tabsEl) {
    tabsEl.querySelectorAll('.rd-tab').forEach(b => b.onclick = () => {
        pickClose(false);
        const n = +b.dataset.t;
        if (ui.tab === n && !ui.editing) { setSide('L'); return; }
        ui.tab = n; ui.editing = null; ui.mobileSide = 'L';
        renderPanel(); setSide('L');
    });
}

export function renderNav() {
    const nav = document.getElementById('rd-nav');
    if (ui.tab !== 0 || !rt.state.entries.length || ui.editing) { nav.innerHTML = ''; return; }
    nav.innerHTML = `<button class="rd-arrow" id="rd-prev"><svg viewBox="0 0 60 26" fill="currentColor"><path d="M2 13l14-9v6h44v6H16v6z"/></svg></button>
        <span class="rd-pagenum">${t('record_n', { i: ui.ei + 1, n: rt.state.entries.length })}</span>
        <button class="rd-arrow" id="rd-next"><svg viewBox="0 0 60 26" fill="currentColor"><path d="M58 13l-14-9v6H0v6h44v6z"/></svg></button>`;
    document.getElementById('rd-prev').onclick = () => turn(-1);
    document.getElementById('rd-next').onclick = () => turn(1);
}

export function wire(scope) {
    const root = scope || document.getElementById('rpg-diary-root');
    if (!root) return;
    root.querySelectorAll('.rd-frow[data-e]').forEach(el => el.onclick = () => { turnTo(+el.dataset.e); setSide('R'); });
    root.querySelectorAll('.rd-lrow[data-i]').forEach(el => el.onclick = () => {
        const i = +el.dataset.i, id = TAB_IDS[ui.tab];
        const prev = id === 'seasons' ? ui.seasonSel : id === 'bond' ? ui.bondSel : id === 'evt' ? ui.evtSel : id === 'npc' ? ui.npcSel : id === 'gift' ? ui.giftSel : -1;
        if (prev === i && !ui.editing) { setSide('R'); return; }
        if (id === 'seasons') ui.seasonSel = i;
        else if (id === 'bond') ui.bondSel = i; else if (id === 'evt') ui.evtSel = i; else if (id === 'npc') ui.npcSel = i; else if (id === 'gift') ui.giftSel = i;
        ui.editing = null;
        const pageL = document.getElementById('rd-pageL');
        if (pageL) pageL.querySelectorAll('.rd-lrow[data-i]').forEach(r => r.classList.toggle('sel', +r.dataset.i === i));
        renderRightOnly(false);
        setSide('R');
    });
    root.querySelectorAll('.rd-fpill[data-filter]').forEach(b => b.onclick = () => {
        const next = b.dataset.filter || 'all';
        if (ui.filterOld === next) return;
        ui.filterOld = next;
        renderLeftOnly();
    });
    root.querySelectorAll('.rd-smode-btn[data-mode]').forEach(b => b.onclick = () => {
        const s = (rt.state.seasons || []).find(x => x.id === b.dataset.id);
        if (!s) return;
        const nextMode = ['always', 'rag', 'book'].includes(b.dataset.mode) ? b.dataset.mode : 'always';
        if (s.mode === nextMode) return;
        s.mode = nextMode;
        const group = b.closest('.rd-smode');
        if (group) {
            group.querySelectorAll('.rd-smode-btn').forEach(btn => {
                const on = btn === b;
                btn.classList.toggle('on', on);
                btn.classList.remove('m-always', 'm-rag', 'm-book');
                if (on) btn.classList.add('m-' + nextMode);
            });
        }
        const idx = (rt.state.seasons || []).indexOf(s);
        const pageL = document.getElementById('rd-pageL');
        const badge = pageL && idx >= 0 ? pageL.querySelector(`.rd-lrow[data-i="${idx}"] .rd-badge`) : null;
        if (badge) {
            badge.className = 'rd-badge m-' + nextMode;
            badge.textContent = nextMode === 'always' ? t('season_mode_always_short') : nextMode === 'rag' ? t('season_mode_rag_short') : t('season_mode_book_short');
        }
        buildInjection();
        scheduleCarrySave();
    });
    const smem = root.querySelector('.rpg-d-seasonmem');
    if (smem) smem.onclick = () => {
        ui.editing = { type: 'season', id: null, data: { title: '', status: 'closed', mode: 'rag', text: String(rt.state.summary || '').trim() } };
        renderRightOnly(false);
    };
    root.querySelectorAll('.rpg-d-compactcard').forEach(b => b.onclick = () => compactCard(b.dataset.kind, b.dataset.id));
    const cca = root.querySelector('.rpg-d-ccapply'); if (cca) cca.onclick = applyCardCompact;
    root.querySelectorAll('.rpg-d-histrestore').forEach(b => b.onclick = () => {
        const kind = b.dataset.kind, id = b.dataset.id, hid = b.dataset.hid;
        let target = null, field = '';
        if (kind === 'bond') { target = rt.state.bond; field = 'status'; }
        else if (kind === 'npc') { target = (rt.state.npcs || []).find(x => x.id === id); field = 'note'; }
        else if (kind === 'season') { target = (rt.state.seasons || []).find(x => x.id === id); field = 'text'; }
        if (!target || !Array.isArray(target.noteHistory)) return;
        const h = target.noteHistory.find(x => x.id === hid);
        if (!h) return;
        const cur = String(target[field] || '').trim();
        target[field] = h.text;
        target.noteHistory = target.noteHistory.filter(x => x.id !== hid);
        if (cur) { target.noteHistory.unshift({ id: genId(), ts: Date.now(), text: cur, words: cur.split(/\s+/).length }); target.noteHistory = target.noteHistory.slice(0, 5); }
        updateCarry(); saveState(); buildInjection(); renderPanel();
        toastr.success(t('card_hist_restored'));
    });
    const insp = root.querySelector('.rpg-d-inspect'); if (insp) insp.onclick = () => { buildInjection(); ui.editing = { type: 'inspect' }; renderPanel(); };
    const icopy = root.querySelector('.rpg-d-inspcopy');
    if (icopy) icopy.onclick = async () => {
        const txt = (rt.lastInjection && rt.lastInjection.text || '').trim();
        if (!txt) return;
        try { await navigator.clipboard.writeText(txt); toastr.success(t('insp_copied')); }
        catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toastr.success(t('insp_copied')); }
    };
    root.querySelectorAll('.rd-rag-tog').forEach(b => b.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        const lib = rt.settings.summaryLibrary || [];
        const sm = lib.find(x => x.id === b.dataset.id);
        if (!sm) return;
        sm.inRag = !sm.inRag;
        b.classList.toggle('on', !!sm.inRag);
        b.textContent = sm.inRag ? t('lib_rag_on') : t('lib_rag_off');
        saveSettings(false); buildInjection(); scheduleEmbed();
        toastr.info(sm.inRag ? t('lib_rag_added') : t('lib_rag_removed'));
    });
    root.querySelectorAll('.rpg-d-drestore').forEach(b => b.onclick = () => restoreDossierBackup(b.dataset.id));
    root.querySelectorAll('.rd-gcell[data-i]').forEach(el => el.onclick = () => {
        const i = +el.dataset.i;
        if (ui.locSel === i && !ui.editing) { setSide('R'); return; }
        ui.locSel = i; ui.editing = null;
        const pageL = document.getElementById('rd-pageL');
        if (pageL) pageL.querySelectorAll('.rd-gcell[data-i]').forEach(c => c.classList.toggle('sel', +c.dataset.i === i));
        renderRightOnly(false);
        setSide('R');
    });
    const sum = root.querySelector('.rpg-d-sum'); if (sum) sum.onclick = () => summarizeChat(false);
    const rsum = root.querySelector('.rpg-d-resum'); if (rsum) rsum.onclick = () => { if (confirm(t('resum_confirm'))) summarizeChat(true); };
    const chk = root.querySelector('.rpg-d-check'); if (chk) chk.onclick = checkContradictions;
    const wr = root.querySelector('.rpg-d-write'); if (wr) wr.onclick = generateEntry;
    const mg = root.querySelector('.rpg-d-merge'); if (mg) mg.onclick = () => { ui.editing = { type: 'merge', sel: {} }; renderPanel(); };
    const ea = root.querySelector('.rpg-d-editauthor'); if (ea) ea.onclick = () => { ui.editing = { type: 'author', data: { author: (rt.state && rt.state.author) || '' } }; renderPanel(); };
    root.querySelectorAll('.rpg-d-mchk').forEach(ch => ch.onchange = () => { if (!ui.editing.sel) ui.editing.sel = {}; ui.editing.sel[ch.dataset.id] = ch.checked; });
    root.querySelectorAll('.rpg-d-libren').forEach(b => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); renameLib(b.dataset.id); });
    root.querySelectorAll('.rpg-d-libdel').forEach(b => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); deleteLib(b.dataset.id); });
    root.querySelectorAll('.rpg-d-verrestore').forEach(b => b.onclick = () => restoreVersion(b.dataset.id));
    const dom = root.querySelector('.rpg-d-domerge'); if (dom) dom.onclick = doMerge;
    const ct = root.querySelector('.rpg-d-continue'); if (ct) ct.onclick = () => { ui.editing = { type: 'continue' }; renderPanel(); };
    const me = root.querySelector('.rpg-d-memedit'); if (me) me.onclick = () => { ui.editing = { type: 'memory', data: { summary: rt.state.summary || '' } }; renderPanel(); };
    const ml = root.querySelector('.rpg-d-memlock'); if (ml) ml.onclick = toggleMemLock;
    const cpt = root.querySelector('.rpg-d-compact'); if (cpt) cpt.onclick = compactMemory;
    const ls = root.querySelector('.rpg-d-libsave');
    if (ls) ls.onclick = () => {
        if (saveToLibrary()) { saveSettings(); renderPanel(); toastr.success(t('mem_tolib_ok')); }
        else toastr.info(t('mem_none'));
    };
    const da = root.querySelector('.rpg-d-draft-apply'); if (da) da.onclick = () => applyDraft('replace');
    const dp = root.querySelector('.rpg-d-draft-append'); if (dp) dp.onclick = () => applyDraft('append');
    const dd = root.querySelector('.rpg-d-draft-drop'); if (dd) dd.onclick = () => applyDraft('drop');
    const dct = root.querySelector('.rpg-d-docont'); if (dct) dct.onclick = applyContinue;
    root.querySelectorAll('.rpg-d-pick').forEach(b => b.onclick = pickPortrait);
    root.querySelectorAll('.rpg-d-add').forEach(b => b.onclick = () => openEditor(b.dataset.type, null));
    root.querySelectorAll('.rpg-d-edit').forEach(b => b.onclick = () => openEditor(b.dataset.type, b.dataset.id));
    root.querySelectorAll('.rpg-d-del').forEach(b => b.onclick = () => delItem(b.dataset.type, b.dataset.id));
    root.querySelectorAll('.rpg-d-del2').forEach(b => b.onclick = () => {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.dataset.was = b.textContent; b.textContent = t('del_sure'); setTimeout(() => { if (b.isConnected && b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = b.dataset.was; } }, 3000); return; }
        delItem(b.dataset.type, b.dataset.id);
        ui.bondSel = Math.min(ui.bondSel, Math.max(0, (rt.settings.mergePeople !== false ? peopleList() : bondList()).length - 1));
        renderPanel();
    });
    root.querySelectorAll('.rpg-d-pin').forEach(b => b.onclick = () => togglePin(b.dataset.type, b.dataset.id));
    root.querySelectorAll('.rpg-d-old').forEach(b => b.onclick = () => toggleOld(b.dataset.type, b.dataset.id));
    const sv = root.querySelector('.rpg-d-savef'); if (sv) sv.onclick = saveEditor;
    const cn = root.querySelector('.rpg-d-cancelf'); if (cn) cn.onclick = () => { ui.editing = null; renderPanel(); };
    const notes = root.querySelector('.rpg-d-notes'); if (notes) notes.oninput = () => { rt.state.notes = notes.value; saveState(false); };
    const qbox = root.querySelector('.rpg-d-q');
    if (qbox) {
        qbox.oninput = () => { ui.query = qbox.value; renderPanel(); const b = document.querySelector('#rpg-diary-root .rpg-d-q'); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } };
    }
}

/* page flip */
export function turnTo(ni) {
    const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced || ui.animating || ui.tab !== 0 || ui.editing || ni === ui.ei || !rt.state.entries[ni]) { ui.ei = ni; renderPanel(); return; }
    ui.animating = true;
    const pr = document.getElementById('rd-pageR');
    if (!pr) { ui.animating = false; ui.ei = ni; renderPanel(); return; }
    let done = false;
    let safety = setTimeout(() => {
        if (done) return;
        done = true;
        ui.animating = false;
        if (pr.isConnected) { pr.style.transition = ''; pr.style.transform = ''; }
        ui.ei = ni;
        renderPanel();
    }, 750);
    pr.style.transformOrigin = 'left center';
    pr.style.transition = 'transform .26s ease-in';
    pr.style.transform = 'perspective(1300px) rotateY(-90deg)';
    const out = () => {
        if (done) return;
        pr.removeEventListener('transitionend', out);
        ui.ei = ni;
        pr.innerHTML = fullR(rt.state.entries[ui.ei]);
        document.querySelectorAll('#rd-pageL .rd-frow').forEach(el => el.classList.toggle('sel', +el.dataset.e === ui.ei));
        pr.style.transition = 'transform .3s ease-out';
        pr.style.transform = 'perspective(1300px) rotateY(0deg)';
        const inn = () => {
            if (done) return;
            done = true;
            clearTimeout(safety);
            pr.removeEventListener('transitionend', inn);
            pr.style.transition = ''; pr.style.transform = '';
            ui.animating = false;
            wire(pr); renderNav();
        };
        pr.addEventListener('transitionend', inn);
    };
    pr.addEventListener('transitionend', out);
}

export function turn(d) { const N = rt.state.entries.length; if (!N) return; turnTo((ui.ei + d + N) % N); }

/* ============================================================ EDIT ACTIONS */
export function downscaleImage(src, maxDim, cb) {
    const img = new Image();
    img.onload = () => {
        let w = img.width, h = img.height;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        w = Math.round(w * scale); h = Math.round(h * scale);
        try { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h); cb(cv.toDataURL('image/jpeg', 0.82)); }
        catch (e) { cb(src); }
    };
    img.onerror = () => cb(src);
    img.src = src;
}

export function pickPortrait() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => downscaleImage(r.result, 320, (url) => { const tf = document.querySelector('#rpg-diary-root .rd-edit [data-f="portrait"]'); if (tf) tf.value = url; });
        r.readAsDataURL(f);
    };
    inp.click();
}

export function doMerge() {
    const root = document.getElementById('rpg-diary-root');
    const lib = carrySources();
    const sel = ui.editing.sel || {};
    const picked = lib.filter(s => sel[s.id]);
    const texts = picked.map(s => s.text).filter(x => (x || '').trim());
    const pasted = root.querySelector('.rpg-d-mpaste'); if (pasted && pasted.value.trim()) texts.push(pasted.value.trim());
    if (texts.length < 2) { toastr.info(t('t_merge_need2')); return; }
    mergeSummaries(texts, picked);
}

export function openEditor(type, id) {
    if (type === 'bond') { ui.editing = { type: 'bond', id: null, data: {} }; renderPanel(); return; }
    let data;
    if (id) { const it = findItem(type, id); data = it ? Object.assign({}, it) : {}; }
    else {
        if (type === 'entry') { const st = currentStamp(); data = { date: st.label, loc: st.loc, weather: st.weather, mood: '', tags: [], text: '' }; }
        else if (type === 'evt') { const st = currentStamp(); data = { title: '', when: st.label, where: st.loc, who: '', what: '' }; }
        else if (type === 'season') { data = { title: '', status: 'closed', mode: 'always', text: '' }; }
        else data = {};
    }
    ui.editing = { type, id: id || null, data };
    renderPanel();
}

export function readForm() {
    const root = document.getElementById('rpg-diary-root');
    const o = {};
    root.querySelectorAll('.rd-edit [data-f]').forEach(el => {
        const f = el.dataset.f;
        o[f] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return o;
}

export function saveEditor() {
    if (!ui.editing) return;
    if (ui.editing.type === 'memory') { const o = readForm(); rt.state.summary = (o.summary || '').trim(); ui.editing = null; updateCarry(); saveState(); renderPanel(); buildInjection(); toastr.success(t('mem_saved')); return; }
    if (ui.editing.type === 'author') { const o = readForm(); rt.state.author = (o.author || '').trim(); ui.editing = null; saveState(); renderPanel(); buildInjection(); return; }
    if (ui.editing.type === 'bond') {
        const o = readForm();
        if (!rt.state.bond) rt.state.bond = {};
        if (o.trust !== '' && o.trust != null && !isNaN(parseInt(o.trust))) {
            const v = clamp(o.trust, 0, 100);
            if (v !== rt.state.bond.trust) {
                if (!Array.isArray(rt.state.bond.history)) rt.state.bond.history = (typeof rt.state.bond.trust === 'number') ? [{ v: rt.state.bond.trust, ts: 0, day: null }] : [];
                rt.state.bond.history.push({ v, ts: Date.now(), day: null });
                if (rt.state.bond.history.length > 40) rt.state.bond.history = rt.state.bond.history.slice(-40);
            }
            rt.state.bond.trust = v;
        }
        rt.state.bond.status = (o.status || '').trim();
        ['role', 'aliases', 'look', 'met', 'portrait'].forEach(k => { if (o[k] != null) rt.state.bond[k] = String(o[k]).trim(); });
        ui.editing = null; saveState(); renderPanel(); buildInjection(); return;
    }
    const o = readForm(); const type = ui.editing.type;
    const mapArr = { entry: 'entries', evt: 'events', npc: 'npcs', loc: 'locations', gift: 'gifts', gloss: 'glossary', season: 'seasons' };
    let target = ui.editing.id ? findItem(type, ui.editing.id) : null;
    if (!target) { target = { id: genId(), ts: Date.now() }; rt.state[mapArr[type]].push(target); if (type === 'entry') target.source = 'manual'; if (type === 'season') ui.seasonSel = rt.state.seasons.length - 1; }
    if (type === 'entry') {
        target.date = o.date || ''; target.loc = o.loc || ''; target.weather = o.weather || ''; target.mood = o.mood || '';
        target.tags = (o.tags || '').split(',').map(s => s.trim()).filter(Boolean); target.text = o.text || '';
        target.locIcon = locIconFor(o.loc);
        target.portrait = o.portrait || '';
        if (!ui.editing.id) target.source = 'manual';
    } else if (type === 'npc') {
        target.name = o.name || '?'; target.aliases = (o.aliases || '').trim(); target.role = o.role || ''; target.look = o.look || ''; target.met = o.met || ''; target.note = o.note || '';
        target.icon = 'user'; target.portrait = o.portrait || '';
        if (o.trust !== '' && o.trust != null && !isNaN(parseInt(o.trust))) {
            const v = clamp(o.trust, 0, 100);
            if (v !== target.trust) {
                if (!Array.isArray(target.trustHistory)) target.trustHistory = (typeof target.trust === 'number') ? [{ v: target.trust, ts: 0, day: null }] : [];
                target.trustHistory.push({ v, ts: Date.now(), day: currentStamp().day });
                if (target.trustHistory.length > 40) target.trustHistory = target.trustHistory.slice(-40);
            }
            target.trust = v;
        }
    } else if (type === 'season') {
        target.title = (o.title || '').trim() || t('season_tag');
        target.status = ['current', 'closed', 'canon'].includes(o.status) ? o.status : 'closed';
        target.mode = ['always', 'rag', 'book'].includes(o.mode) ? o.mode : 'always';
        target.text = (o.text || '').trim();
    } else if (type === 'loc') {
        target.name = o.name || '?'; target.desc = o.desc || ''; target.known = !!o.known; target.icon = locIconFor(o.name); target.portrait = o.portrait || '';
    } else if (type === 'gift') {
        target.dir = o.dir === '←' ? '←' : '→'; target.item = o.item || '?'; target.who = o.who || ''; target.when = o.when || ''; target.why = o.why || '';
    } else if (type === 'evt') {
        target.title = o.title || '?'; target.when = o.when || ''; target.where = o.where || ''; target.who = o.who || ''; target.what = o.what || ''; target.portrait = o.portrait || '';
    } else if (type === 'gloss') {
        target.term = o.term || '?'; target.def = o.def || '';
    }
    ui.editing = null;
    updateCarry();
    saveState(); renderPanel(); buildInjection();
}

export function delItem(type, id) {
    const mapArr = { entry: 'entries', evt: 'events', npc: 'npcs', loc: 'locations', gift: 'gifts', gloss: 'glossary', season: 'seasons' };
    const arr = rt.state[mapArr[type]]; const i = arr.findIndex(x => x.id === id);
    if (i < 0) return;
    arr.splice(i, 1);
    if (type === 'entry' && ui.ei >= arr.length) ui.ei = Math.max(0, arr.length - 1);
    if (type === 'season' && ui.seasonSel >= (rt.state.seasons || []).length) ui.seasonSel = Math.max(0, (rt.state.seasons || []).length - 1);
    if (type === 'evt' && ui.evtSel >= rt.state.events.length) ui.evtSel = Math.max(0, rt.state.events.length - 1);
    if (type === 'npc' && ui.npcSel >= rt.state.npcs.length) ui.npcSel = Math.max(0, rt.state.npcs.length - 1);
    if (type === 'loc' && ui.locSel >= rt.state.locations.length) ui.locSel = Math.max(0, rt.state.locations.length - 1);
    if (type === 'gift' && ui.giftSel >= rt.state.gifts.length) ui.giftSel = Math.max(0, rt.state.gifts.length - 1);
    ui.editing = null;
    saveState(); renderPanel(); buildInjection();
}

/* ============================================================ MODAL / BUTTON */
export function toggleModal() {
    const m = document.getElementById('rpg-diary-modal');
    if (m && m.classList.contains('visible')) closeModal(); else openModal();
}

export function ensureButton() {
    const menuItem = document.getElementById('rpg-diary-menu');
    if (menuItem) menuItem.remove();

    let btn = document.getElementById('rpg-diary-btn');
    if (!btn) {
        btn = document.createElement('div');
        btn.id = 'rpg-diary-btn';
        btn.className = 'rpg-floating-btn';
        btn.innerHTML = '<i class="fa-solid fa-book"></i>';
        document.body.appendChild(btn);
    }
    btn.title = t('btn_open');
    btn.onclick = () => { ui.bigFromMenu = false; toggleModal(); };
    const inChat = !!chatKey();
    btn.style.display = (rt.settings.enabled && inChat) ? 'flex' : 'none';
}

export function ensureModal() {
    if (document.getElementById('rpg-diary-modal')) return;
    const m = document.createElement('div');
    m.id = 'rpg-diary-modal';
    m.innerHTML = `<div id="rpg-diary-drag"><span class="rd-grip">⠿</span><span class="rd-dtitle">${escapeHtml(t('cover_title'))}</span><span class="rd-x" title="${escapeHtml(t('close'))}">✕</span></div>
    <div id="rpg-diary-root"><div class="rd-fit"><div class="rd-book closed" id="rd-book">
        <div class="rd-cover"><div class="rd-spread">
            <div class="rd-page left"><div class="rd-pad" id="rd-pageL"></div></div>
            <div class="rd-page right"><div class="rd-pad" id="rd-pageR"></div></div>
            <div class="rd-spine"></div>
        </div>
        <div class="rd-tabs" id="rd-tabs"></div>
        <div class="rd-nav" id="rd-nav"></div>
        </div>
        <div class="rd-front" id="rd-front">
            <span class="rd-fc-corner tl"></span><span class="rd-fc-corner tr"></span><span class="rd-fc-corner bl"></span><span class="rd-fc-corner br"></span>
            <div class="rd-fc-ribbon"></div>
            <div class="rd-fc-emblem">${I(G.book, 1.4)}</div>
            <div class="rd-fc-title">${escapeHtml(t('cover_title'))}</div>
            <div class="rd-fc-sub">${escapeHtml(t('cover_sub'))}</div>
            <div class="rd-fc-strap"><span class="rd-buckle"></span></div>
            <div class="rd-fc-hint">${escapeHtml(t('cover_hint'))}</div>
        </div>
    </div></div></div>`;
    document.body.appendChild(m);
    const handle = document.getElementById('rpg-diary-drag');
    handle.querySelector('.rd-x').onclick = (e) => { e.stopPropagation(); closeModal(); };
    makeModalDraggable(m, handle);
    document.getElementById('rd-front').onclick = () => {
        const bk = document.getElementById('rd-book'); bk.classList.remove('closed'); bk.classList.add('open'); ui.bookOpen = true;
    };
    fitBook();
    window.addEventListener('resize', () => { if (document.getElementById('rpg-diary-modal').classList.contains('visible')) fitBook(); });
}

export function makeModalDraggable(win, handle) {
    if (!win || !handle) return;
    handle.style.touchAction = 'none';
    handle.onpointerdown = (e) => {
        if (e.target.closest('.rd-x')) return;
        e.preventDefault();
        const r = win.getBoundingClientRect();
        win.style.transform = 'none'; win.style.left = r.left + 'px'; win.style.top = r.top + 'px';
        const baseX = r.left, baseY = r.top;
        const sx = e.clientX, sy = e.clientY;
        let tx = 0, ty = 0, raf = 0;
        win.style.willChange = 'transform';
        try { handle.setPointerCapture(e.pointerId); } catch (_) { }
        handle.onpointermove = (ev) => {
            tx = ev.clientX - sx; ty = ev.clientY - sy;
            if (!raf) raf = requestAnimationFrame(() => {
                raf = 0;
                win.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
            });
        };
        handle.onpointerup = () => {
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
            win.style.transform = 'none';
            win.style.left = (baseX + tx) + 'px';
            win.style.top = (baseY + ty) + 'px';
            win.style.willChange = '';
            handle.onpointermove = null; handle.onpointerup = null;
            try { handle.releasePointerCapture(e.pointerId); } catch (_) { }
        };
    };
}

export function isOnePage() { return window.innerWidth < 640; }

export function fitBook() {
    const book = document.getElementById('rd-book'); if (!book) return;
    const one = isOnePage();
    book.classList.toggle('rd-one', one);
    book.dataset.side = ui.mobileSide;
    const modal = document.getElementById('rpg-diary-modal');
    if (modal) modal.classList.toggle('rd-onepage', one);
    const natW = one ? 404 : 742;
    const fit0 = book.parentElement; if (fit0) fit0.style.height = '';
    let s;
    if (one) {
        s = Math.max(0.4, Math.min(1.15, (window.innerWidth - 12) / natW));
        book.style.removeProperty('--rd-ph');
        const page = book.querySelector('.rd-page');
        const extra = page && page.offsetHeight ? Math.max(0, book.offsetHeight - page.offsetHeight) : 22;
        const ph = Math.max(466, Math.min(1000, Math.floor((window.innerHeight - 64) / s - extra)));
        book.style.setProperty('--rd-ph', ph + 'px');
    } else if (ui.bigFromMenu) {
        book.style.removeProperty('--rd-ph');
        const cap = Math.max(1, Math.min(1.6, (Number(rt.settings.bookScale) || 125) / 100));
        s = Math.max(0.4, Math.min(cap, (window.innerWidth - 40) / 760, (window.innerHeight - 80) / Math.max(480, book.offsetHeight || 520)));
    } else {
        book.style.removeProperty('--rd-ph');
        s = Math.min(1, Math.min(window.innerWidth - 40, 780) / 742);
    }
    const natH = Math.max(480, book.offsetHeight || 520);
    book.style.transform = `scale(${s})`;
    const fit = book.parentElement; if (fit) fit.style.height = (one || ui.bigFromMenu) ? Math.ceil(natH * s) + 'px' : '';
    syncMobileFlip();
}

export function setSide(side) {
    ui.mobileSide = side === 'R' ? 'R' : 'L';
    const book = document.getElementById('rd-book'); if (!book) return;
    if (book.dataset.side === ui.mobileSide) return;
    book.dataset.side = ui.mobileSide;
    if (isOnePage()) { book.classList.remove('rd-turning'); void book.offsetWidth; book.classList.add('rd-turning'); }
    syncMobileFlip();
}

export function syncMobileFlip() {
    const b = document.getElementById('rd-mflip'); if (!b) return;
    const toR = ui.mobileSide === 'L';
    b.textContent = toR ? t('m_to_r') : t('m_to_l');
    b.setAttribute('aria-label', b.textContent);
    b.dataset.to = toR ? 'R' : 'L';
}

export function clampUiIndices() {
    if (!rt.state) return;
    const cl = (i, len) => Math.max(0, Math.min(i || 0, Math.max(0, len - 1)));
    ui.ei = cl(ui.ei, (rt.state.entries || []).length);
    ui.seasonSel = cl(ui.seasonSel, (rt.state.seasons || []).length);
    const bLen = (rt.settings.mergePeople !== false ? peopleList() : bondList()).length;
    ui.bondSel = cl(ui.bondSel, bLen);
    ui.evtSel = cl(ui.evtSel, (rt.state.events || []).length);
    ui.npcSel = cl(ui.npcSel, (rt.state.npcs || []).length);
    ui.locSel = cl(ui.locSel, (rt.state.locations || []).length);
    ui.giftSel = cl(ui.giftSel, (rt.state.gifts || []).length);
}

export function syncModalChrome() {
    const m = document.getElementById('rpg-diary-modal');
    if (!m) return;
    const title = rt.externalLabel || t('cover_title');
    const dt = m.querySelector('#rpg-diary-drag .rd-dtitle'); if (dt) dt.textContent = title;
    const dx = m.querySelector('#rpg-diary-drag .rd-x'); if (dx) dx.title = t('close');
    const ft = m.querySelector('#rd-front .rd-fc-title'); if (ft) ft.textContent = title;
    const fs = m.querySelector('#rd-front .rd-fc-sub'); if (fs) fs.textContent = t('cover_sub');
    const fh = m.querySelector('#rd-front .rd-fc-hint'); if (fh) fh.textContent = t('cover_hint');
}

export function openModal() {
    loadState(); ensureModal(); clampUiIndices(); syncModalChrome();
    if (!document.getElementById('rd-mflip')) {
        const spread = document.querySelector('#rd-book .rd-cover');
        if (spread) {
            const fb = document.createElement('button');
            fb.type = 'button'; fb.id = 'rd-mflip'; fb.className = 'rd-mflip';
            fb.onclick = (e) => { e.stopPropagation(); setSide(fb.dataset.to === 'R' ? 'R' : 'L'); };
            spread.appendChild(fb);
        }
    }
    const bk = document.getElementById('rd-book');
    if (bk) { if (ui.bookOpen) { bk.classList.remove('closed'); bk.classList.add('open'); } else { bk.classList.add('closed'); bk.classList.remove('open'); } }
    renderPanel(); fitBook();
    const m = document.getElementById('rpg-diary-modal');
    m.classList.add('visible');
    fitBook();
    const r = m.getBoundingClientRect();
    if (r.width && (r.right < 60 || r.left > window.innerWidth - 60 || r.bottom < 40 || r.top > window.innerHeight - 40)) { m.style.left = ''; m.style.top = ''; m.style.transform = ''; }
    scheduleEmbed();
}

export function closeModal() {
    pickClose(false);
    const m = document.getElementById('rpg-diary-modal'); if (m) m.classList.remove('visible');
    ui.bigFromMenu = false;
    ui.editing = null;
    ui.animating = false;
    if (rt.externalKey) {
        rt.externalKey = null; rt.externalLabel = '';
        rt.lastQueryVec = null;
        if (chatKey()) { loadState(); clampUiIndices(); buildInjection(); scheduleEmbed(); }
        syncModalChrome();
    }
}

/* ============================================================ IMPORT / EXPORT */
export function exportDiary() {
    if (!rt.state) return;
    const payload = { _type: 'rpg-diary', version: 2, exported: new Date().toISOString(), chatName: getContext().name2 || '', diary: rt.state, library: rt.settings.summaryLibrary || [] };
    try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url;
        a.download = 'diary-' + String(chatKey() || 'chat').replace(/[^\w.-]/g, '_') + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (e) { toastr.error(t('export_fail')); }
}

export function exportAll() {
    const payload = { _type: 'rpg-diary-all', version: 2, exported: new Date().toISOString(), chatStates: rt.settings.chatStates || {}, library: rt.settings.summaryLibrary || [] };
    try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = 'diary-ALL-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (e) { toastr.error(t('export_fail')); }
}

export function importAll() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => {
            let obj; try { obj = JSON.parse(r.result); } catch (e) { toastr.error(t('t_import_bad')); return; }
            if (!obj || !obj.chatStates || typeof obj.chatStates !== 'object') { toastr.error(t('t_import_bad')); return; }
            const n = Object.keys(obj.chatStates).length;
            if (!confirm(t('t_importall_confirm', { n }))) return;
            for (const k of ['__proto__', 'constructor', 'prototype']) delete obj.chatStates[k];
            rt.settings.chatStates = Object.assign({}, rt.settings.chatStates, obj.chatStates);
            if (Array.isArray(obj.library)) {
                if (!Array.isArray(rt.settings.summaryLibrary)) rt.settings.summaryLibrary = [];
                for (const it of obj.library) if (it && it.text && !rt.settings.summaryLibrary.some(x => x.text === it.text)) rt.settings.summaryLibrary.push(it);
                rt.settings.summaryLibrary = rt.settings.summaryLibrary.slice(0, 60);
            }
            loadState(); vecCache.clear(); rt.lastQueryVec = null;
            saveState(); buildInjection();
            if (document.getElementById('rpg-diary-modal')) renderPanel();
            toastr.success(t('t_importall_done', { n }));
        };
        r.readAsText(f);
    };
    inp.click();
}

export function importDiary() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = () => {
        const f = inp.files && inp.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = () => {
            let obj; try { obj = JSON.parse(r.result); } catch (e) { toastr.error(t('t_import_bad')); return; }
            const d = obj && (obj.diary || obj);
            if (!d || typeof d !== 'object' || !Array.isArray(d.entries)) { toastr.error(t('t_import_bad')); return; }
            if (!confirm(t('t_import_confirm'))) return;
            const fresh = freshState();
            for (const k in fresh) if (k in d) fresh[k] = d[k];
            for (const arr of ['entries', 'events', 'npcs', 'locations', 'gifts', 'glossary', 'seasons', 'dossierBackups', 'summaries', 'archiveScenes']) if (!Array.isArray(fresh[arr])) fresh[arr] = [];
            rt.state = fresh;
            const chatId = chatKey(); if (chatId) rt.settings.chatStates[chatId] = rt.state;
            if (Array.isArray(obj.library)) {
                if (!Array.isArray(rt.settings.summaryLibrary)) rt.settings.summaryLibrary = [];
                for (const it of obj.library) if (it && it.text && !rt.settings.summaryLibrary.some(x => x.text === it.text)) rt.settings.summaryLibrary.push(it);
                rt.settings.summaryLibrary = rt.settings.summaryLibrary.slice(0, 40);
            }
            vecCache.clear(); rt.lastQueryVec = null;
            ui.ei = 0; ui.seasonSel = 0; ui.evtSel = 0; ui.npcSel = 0; ui.locSel = 0; ui.giftSel = 0; ui.editing = null;
            saveState(); buildInjection(); scheduleEmbed();
            if (document.getElementById('rpg-diary-modal')) renderPanel();
            toastr.success(t('t_import_done'));
        };
        r.readAsText(f);
    };
    inp.click();
}
