import { getContext } from '../../../extensions.js';
import { TABS } from './constants.js';
import { I, G } from './icons.js';
import { rt, ui, hooks, t, saveSettings, saveState, escapeHtml, clamp, currentStamp, norm, authorName } from './state.js';
import { buildTranscript, snapshotFromChat, bondsLive, buildInjection, scheduleEmbed } from './memory.js';
import { mainTwin, applyDossierData } from './summarize.js';

export function findItem(type, id) {
    const map = { entry: 'entries', evt: 'events', npc: 'npcs', loc: 'locations', gift: 'gifts', gloss: 'glossary', season: 'seasons' };
    return (rt.state[map[type]] || []).find(x => x.id === id);
}

export function filterBar(arr) {
    if (!Array.isArray(arr) || !arr.some(x => x && x.old)) return '';
    const f = ui.filterOld || 'all';
    return `<div class="rd-fbar">
        <button type="button" class="rd-fpill${f === 'all' ? ' on' : ''}" data-filter="all">${escapeHtml(t('filter_all'))}</button>
        <button type="button" class="rd-fpill${f === 'active' ? ' on' : ''}" data-filter="active">${escapeHtml(t('filter_active'))}</button>
        <button type="button" class="rd-fpill${f === 'old' ? ' on' : ''}" data-filter="old">${escapeHtml(t('filter_old'))}</button>
    </div>`;
}

export function passOldFilter(item, hasOld) {
    if (!hasOld) return true;
    const f = ui.filterOld || 'all';
    if (f === 'active') return !item.old;
    if (f === 'old') return !!item.old;
    return true;
}

export function noteHistHtml(kind, id, hist) {
    if (!Array.isArray(hist) || !hist.length) return '';
    return `<details class="rd-hist-fold">
        <summary>${escapeHtml(t('card_hist', { n: hist.length }))}</summary>
        <div class="rd-hist-list">${hist.map(h => `<div class="rd-hist-row">
            <div style="flex:1;min-width:0">
                <div class="rd-sub">${escapeHtml(new Date(h.ts).toLocaleString())} · ${h.words || String(h.text || '').split(/\s+/).length} ${escapeHtml(t('mem_words_short'))}</div>
                <div class="rd-hist-prev">${escapeHtml(String(h.text || '').slice(0, 110))}…</div>
            </div>
            <button type="button" class="rd-mini rpg-d-histrestore" data-kind="${escapeHtml(kind)}" data-id="${escapeHtml(id || '')}" data-hid="${escapeHtml(h.id)}" title="${escapeHtml(t('card_hist_restore'))}">↩</button>
        </div>`).join('')}</div>
    </details>`;
}

export function searchBox() {
    return `<input class="rd-search rpg-d-q" type="search" placeholder="${escapeHtml(t('search_ph'))}" value="${escapeHtml(ui.query)}">`;
}

export function matchQ(...fields) {
    if (!ui.query.trim()) return true;
    const q = ui.query.toLowerCase().trim();
    return fields.some(f => String(f || '').toLowerCase().includes(q));
}

export function pinBtn(type, id, pinned) {
    return `<button class="rd-btn ${pinned ? 'gold' : ''} rpg-d-pin" data-type="${type}" data-id="${escapeHtml(id)}" title="${escapeHtml(t('pin_hint'))}">${pinned ? '📌 ' + t('pinned') : '📌 ' + t('pin')}</button>`;
}

export function oldBtn(type, it) {
    return `<button class="rd-btn ${it.old ? 'gold' : ''} rpg-d-old" data-type="${type}" data-id="${escapeHtml(it.id)}" title="${escapeHtml(t('old_hint'))}">${it.old ? '↺ ' + t('old_unmark') : '⌛ ' + t('old_mark')}</button>`;
}

export function oldNote(it) {
    return it && it.old ? `<div class="rd-oldnote">⌛ <b>${escapeHtml(t('old_note'))}</b>${it.old.why ? ': ' + escapeHtml(it.old.why) : ''}</div>` : '';
}

export function toggleOld(type, id) {
    const it = findItem(type, id); if (!it) return;
    if (it.old) delete it.old; else it.old = { why: '', ts: Date.now(), day: currentStamp().day, by: 'you' };
    saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
    toastr.info(it.old ? t('old_on') : t('old_off'));
}

export function togglePin(type, id) {
    const it = findItem(type, id); if (!it) return;
    it.pin = !it.pin;
    saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection();
    toastr.info(it.pin ? t('pin_on') : t('pin_off'));
}

export function bar(v, c) { return `<div class="rd-bar"><i style="width:${clamp(v, 0, 100)}%;background:${c}"></i></div>`; }

export function trustPeak(n) { const h = n.trustHistory || []; return h.reduce((m, p) => Math.max(m, p.v), (typeof n.trust === 'number' ? n.trust : 0)); }

export function sparkline(n) {
    const h = (n.trustHistory || []).map(p => p.v);
    if (typeof n.trust === 'number') h.push(n.trust);
    if (h.length < 2) return '';
    const W = 250, H = 34, max = 100;
    const pts = h.map((v, i) => `${(i / (h.length - 1)) * W},${H - (v / max) * (H - 4) - 2}`).join(' ');
    const drop = trustPeak(n) - (typeof n.trust === 'number' ? n.trust : 0);
    const col = drop >= 25 ? 'var(--oxblood)' : 'var(--green)';
    return `<div class="rd-spark">
        <div class="rd-l"><span>${escapeHtml(t('drift'))}</span><span>${h[0]}% → ${h[h.length - 1]}%</span></div>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>
        ${drop >= 25 ? `<div class="rd-warn">⚠ ${escapeHtml(t('drift_warn', { peak: trustPeak(n), now: n.trust }))}</div>` : ''}
    </div>`;
}

export function statRow(label, v, c) { return `<div class="rd-stat"><div class="rd-l"><span>${escapeHtml(label)}</span><span>${clamp(v, 0, 100)}%</span></div>${bar(v, c)}</div>`; }

export function memL() {
    const mem = (rt.state.summary || '').trim();
    const words = mem ? mem.split(/\s+/).length : 0;
    const done = rt.state.summarizedCount || 0;
    const total = buildTranscript().length;
    const behind = Math.max(0, total - done);
    const head = `<div class="rd-eyebrow">${t('mem_h1')}</div><div class="rd-htitle">${t('tab_mem')}</div>
        <div class="rd-meta"><b>${t('mem_words')}:</b> ${words} · <b>${t('mem_covered')}:</b> ${done}/${total}${behind ? ` · <span style="color:var(--oxblood)">${t('mem_behind', { n: behind })}</span>` : ` · ${t('mem_uptodate')}`}</div>
        <div class="rd-rule"></div>`;
    const lockBtn = `<button class="rd-btn ${rt.state.memoryLocked ? 'gold' : ''} rpg-d-memlock" title="${escapeHtml(t('mem_lock_hint'))}">${rt.state.memoryLocked ? '🔒 ' + t('mem_locked') : '🔓 ' + t('mem_lock')}</button>`;
    const draft0 = (rt.state.pendingMemory || '').trim();
    if (!mem) return head
        + (rt.state.memoryLocked ? `<div class="rd-warn" style="margin-bottom:6px">🔒 ${escapeHtml(t('mem_lock_on'))}</div>` : '')
        + (draft0 ? `<div class="rd-draft">
            <div class="rd-eyebrow">${t('mem_draft')}</div>
            <div class="rd-draft-t">${escapeHtml(draft0.slice(0, 220))}…</div>
            <div class="rd-acts">
                <button class="rd-btn rpg-d-draft-apply">${t('mem_draft_apply')}</button>
                <button class="rd-btn rpg-d-draft-drop">${t('mem_draft_drop')}</button>
            </div></div>` : `<div class="rd-empty">${t('mem_none')}</div>`)
        + `<div class="rd-acts"><button class="rd-btn prim rpg-d-sum">${t('act_summarize')}</button>
            ${lockBtn}
            <button class="rd-btn rpg-d-inspect" title="${escapeHtml(t('insp_hint'))}">👁 ${escapeHtml(t('insp_btn'))}</button>
            <button class="rd-btn rpg-d-continue">${t('cont_btn')}</button></div>`;
    const draft = (rt.state.pendingMemory || '').trim();
    const pi = rt.state.pendingInfo && rt.state.pendingInfo.kind === 'compact' ? rt.state.pendingInfo : null;
    const draftCard = draft ? (pi ? `<div class="rd-draft">
            <div class="rd-eyebrow">🗜 ${t('mem_compact_draft')}</div>
            <div class="rd-meta">${escapeHtml(t('mem_compact_words', { from: pi.from, to: pi.to }))}</div>
            ${pi.lost && pi.lost.length ? `<div class="rd-warn">⚠ ${escapeHtml(t('mem_compact_lost', { list: pi.lost.join(', ') }))}</div>` : `<div class="rd-meta">✓ ${escapeHtml(t('mem_compact_kept'))}</div>`}
            ${pi.fewer ? `<div class="rd-warn">⚠ ${escapeHtml(t('mem_compact_fewer', { n: pi.fewer }))}</div>` : ''}
            ${pi.broken && pi.broken.length ? `<div class="rd-warn">⚠ ${escapeHtml(t('mem_compact_broken', { list: pi.broken.map(x => '«' + x + '…»').join(', ') }))}</div>` : ''}
            ${pi.restored ? `<div class="rd-meta">↩ ${escapeHtml(t('mem_compact_restored'))}</div>` : ''}
            ${pi.typos && pi.typos.length ? `<div class="rd-meta">✎ ${escapeHtml(t('mem_compact_typos', { list: pi.typos.join(', ') }))}</div>` : ''}
            ${pi.small ? `<div class="rd-meta">ℹ ${escapeHtml(t('mem_compact_small'))}</div>` : ''}
            <details class="rd-draft-full"><summary>${escapeHtml(t('mem_compact_read'))}</summary><div class="rd-draft-t" style="white-space:pre-wrap">${escapeHtml(draft)}</div></details>
            <div class="rd-acts">
                <button class="rd-btn rpg-d-draft-apply">${t('mem_draft_apply')}</button>
                <button class="rd-btn rpg-d-draft-drop">${t('mem_draft_drop')}</button>
            </div></div>` : `<div class="rd-draft">
            <div class="rd-eyebrow">${t('mem_draft')}</div>
            <div class="rd-draft-t">${escapeHtml(draft.slice(0, 220))}…</div>
            <div class="rd-acts">
                <button class="rd-btn rpg-d-draft-apply">${t('mem_draft_apply')}</button>
                <button class="rd-btn rpg-d-draft-append">${t('mem_draft_append')}</button>
                <button class="rd-btn rpg-d-draft-drop">${t('mem_draft_drop')}</button>
            </div></div>`) : '';
    return head + `<div class="rd-entry" style="flex:1;overflow-y:auto"><p>${escapeHtml(mem).replace(/\n/g, '<br>')}</p></div>
        ${draftCard}
        <div class="rd-acts">
            <button class="rd-btn prim rpg-d-sum">${t('act_summarize')}</button>
            ${lockBtn}
            <button class="rd-btn rpg-d-memedit">${t('mem_edit')}</button>
            <button class="rd-btn rpg-d-compact" title="${escapeHtml(t('mem_compact_hint'))}">🗜 ${t('mem_compact')}</button>
            <button class="rd-btn rpg-d-inspect" title="${escapeHtml(t('insp_hint'))}">👁 ${escapeHtml(t('insp_btn'))}</button>
            <button class="rd-btn rpg-d-libsave">${t('mem_tolib')}</button>
            <button class="rd-btn rpg-d-resum" title="${escapeHtml(t('act_resum'))}">⟲</button>
        </div>`;
}

export function memR() {
    const lib = Array.isArray(rt.settings.summaryLibrary) ? rt.settings.summaryLibrary : [];
    const head = `<div class="rd-eyebrow">${t('mem_lib_h')}</div><div class="rd-htitle">${t('mem_lib')}</div>
        <div class="rd-eyebrow" style="margin-bottom:6px">${t('mem_lib_hint')}</div><div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-continue">${t('cont_btn')}</button>
        <button class="rd-btn rpg-d-merge">${t('merge_btn')}</button></div>`;
    const vers = (rt.state.summaries || []);
    const versBlock = vers.length ? `<div class="rd-rule"></div>
        <div class="rd-eyebrow">${t('mem_versions')} (${vers.length})</div>
        <div class="rd-eyebrow" style="margin:3px 0 6px;color:var(--sepia)">${t('mem_versions_hint')}</div>
        <div class="rd-vercol">${vers.slice(0, 8).map(v => `<div class="rd-lrow" style="cursor:default;align-items:center;margin-bottom:5px">
            <div style="flex:1;min-width:0">
                <div class="rd-sub">${escapeHtml(new Date(v.ts).toLocaleString())} · ${v.words || (v.text || '').split(/\s+/).length} ${escapeHtml(t('mem_words_short'))}</div>
                <div style="font-size:12px;color:var(--ink-soft);margin-top:2px">${escapeHtml((v.text || '').slice(0, 70))}…</div>
            </div>
            <button class="rd-mini rpg-d-verrestore" data-id="${escapeHtml(v.id)}" title="${escapeHtml(t('mem_restore'))}">⟲</button>
        </div>`).join('')}</div>` : '';
    const backups = Array.isArray(rt.state.dossierBackups) ? rt.state.dossierBackups : [];
    const bkBlock = backups.length ? `<div class="rd-rule"></div>
        <div class="rd-eyebrow">${escapeHtml(t('bk_title'))} (${backups.length})</div>
        <div class="rd-eyebrow" style="margin:3px 0 6px;color:var(--sepia)">${escapeHtml(t('bk_hint'))}</div>
        <div class="rd-vercol">${backups.map(bk => `<div class="rd-lrow" style="cursor:default;align-items:center;margin-bottom:5px">
            <div style="flex:1;min-width:0">
                <div class="rd-sub">${escapeHtml(new Date(bk.ts).toLocaleString())}${bk.label ? ' · ' + escapeHtml(bk.label) : ''}</div>
                <div style="font-size:11.5px;color:var(--ink-soft);margin-top:2px">NPC: ${(bk.npcs || []).length} · ${escapeHtml(t('tab_evt'))}: ${(bk.events || []).length} · ${escapeHtml(t('tab_seasons'))}: ${(bk.seasons || []).length}</div>
            </div>
            <button class="rd-mini rpg-d-drestore" data-id="${escapeHtml(bk.id)}" title="${escapeHtml(t('bk_restore'))}">⟲</button>
        </div>`).join('')}</div>` : '';
    const extraBlocks = versBlock + bkBlock;
    if (!lib.length) return head + `<div class="rd-empty">${t('no_library')}</div>` + extraBlocks + acts;
    return head + `<div class="rd-listcol${extraBlocks ? ' rd-libcol' : ''}">${lib.map(sm => `<div class="rd-lrow" style="cursor:default;align-items:flex-start">
        <div style="flex:1;min-width:0">
            <div class="rd-nm">${escapeHtml(libTitle(sm))}</div>
            <div class="rd-sub">${libMeta(sm)}</div>
            <div style="font-size:12px;color:var(--ink-soft);margin-top:3px">${escapeHtml((sm.text || '').slice(0, 110))}…</div>
        </div>
        <button class="rd-mini rd-rag-tog${sm.inRag ? ' on' : ''}" data-id="${escapeHtml(sm.id)}" title="${escapeHtml(t('lib_rag_hint'))}">${escapeHtml(sm.inRag ? t('lib_rag_on') : t('lib_rag_off'))}</button>
        <button class="rd-mini rpg-d-libren" data-id="${escapeHtml(sm.id)}" title="${escapeHtml(t('lib_rename'))}">✎</button>
        <button class="rd-mini rpg-d-libdel" data-id="${escapeHtml(sm.id)}" title="${escapeHtml(t('lib_del'))}">✕</button>
    </div>`).join('')}</div>` + extraBlocks + acts;
}

export function alertsForm() {
    const list = (ui.editing && ui.editing.list) || [];
    const rows = list.map(c => `<div class="rd-conflict ${c.severity === 'high' ? 'high' : ''}">
        <div class="rd-cf-f">${escapeHtml(c.fact || '')}</div>
        <div class="rd-cf-s">↯ ${escapeHtml(c.scene || '')}</div></div>`).join('');
    return `<div class="rd-htitle">${t('chk_title')}</div><div class="rd-rule"></div>
        <div class="rd-eyebrow" style="margin-bottom:6px">${t('chk_hint')}</div>
        <div class="rd-edit" style="gap:7px">${rows}</div>
        <div class="rd-acts"><button class="rd-btn rpg-d-cancelf">${t('act_cancel')}</button></div>`;
}

export function mainCard() {
    const b = rt.state.bond || {}, tw = mainTwin() || {};
    const pick = k => (b[k] != null && String(b[k]).trim() !== '') ? b[k] : (tw[k] || '');
    return { portrait: pick('portrait'), role: pick('role'), aliases: pick('aliases'), look: pick('look'), met: pick('met'), note: tw.note || '', noteHistory: b.noteHistory || [] };
}

export function bondList() {
    const out = [];
    const twin = mainTwin();
    if (rt.state.bond && typeof rt.state.bond.trust === 'number')
        out.push({ kind: 'main', name: authorName(), trust: rt.state.bond.trust, status: rt.state.bond.status || '', history: rt.state.bond.history || [], portrait: mainCard().portrait || '', role: mainCard().role || '', twin });
    for (const n of rt.state.npcs) if (typeof n.trust === 'number' && n !== twin)
        out.push({ kind: 'npc', id: n.id, name: n.name, role: n.role || '', trust: n.trust, status: n.note || '', history: n.trustHistory || [], portrait: n.portrait || '' });
    return out;
}

export function bondL() {
    const list = bondList();
    const head = `<div class="rd-eyebrow">${t('bond_h1')}</div><div class="rd-htitle">${t('tab_bond')}</div><div class="rd-rule"></div>`;
    if (!list.length) return head + `<div class="rd-empty">${t('no_bond')}</div>`;
    return head + `<div class="rd-listcol">${list.map((b, i) => {
        const peak = (b.history || []).reduce((m, p) => Math.max(m, p.v), b.trust);
        const cold = peak - b.trust >= 25;
        return `<button class="rd-lrow ${i === ui.bondSel ? 'sel' : ''}" data-i="${i}">
            <div class="rd-av">${b.portrait ? `<img src="${escapeHtml(b.portrait)}">` : I(b.kind === 'main' ? G.heart : G.user)}</div>
            <div style="flex:1;min-width:0">
                <div class="rd-nm">${escapeHtml(b.name)}${b.kind === 'main' ? ' ★' : ''}${cold ? ' ⚠' : ''}</div>
                <div class="rd-bmini">${bar(b.trust, b.kind === 'main' ? 'linear-gradient(90deg,#8a2c23,#c1663a)' : 'linear-gradient(90deg,#5e3a96,#7e57c2)')}</div>
            </div>
            <span class="rd-bpct">${b.trust}%</span>
        </button>`;
    }).join('')}</div>`;
}

export function bondR() {
    const list = bondList();
    const b = list[ui.bondSel];
    if (!b) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_bond')}</p></div>`;
    const fake = { trust: b.trust, trustHistory: b.history };
    const peak = (b.history || []).reduce((m, p) => Math.max(m, p.v), b.trust);
    return `<div class="rd-fade">
        <div class="rd-photo" style="transform:rotate(-1.2deg);width:150px;margin:0 auto 8px">
            <div class="rd-pic" style="height:120px">${b.portrait ? `<img src="${escapeHtml(b.portrait)}">` : I(b.kind === 'main' ? G.heart : G.user, 1.2)}</div>
            <div class="rd-cap">${escapeHtml(b.name)}</div></div>
        ${b.role ? `<div class="rd-meta"><b>${t('occupation')}:</b> ${escapeHtml(b.role)}</div>` : ''}
        ${b.kind === 'main' && mainCard().aliases ? `<div class="rd-aliases"><b>${escapeHtml(t('aliases_lbl'))}:</b> ${escapeHtml(mainCard().aliases)}</div>` : ''}
        ${statRow(b.kind === 'main' ? t('bond_label', { name: b.name }) : t('relationship'), b.trust, b.kind === 'main' ? 'linear-gradient(90deg,#8a2c23,#c1663a)' : 'linear-gradient(90deg,#5e3a96,#7e57c2)')}
        ${sparkline(fake)}
        <div class="rd-meta" style="margin-top:6px"><b>${t('bond_peak')}:</b> ${peak}%</div>
        ${b.status ? `<div class="rd-rule"></div><div style="font-size:13.5px;line-height:1.6;font-style:italic">${escapeHtml(b.status)}</div>` : ''}
        ${b.twin && (b.twin.look || b.twin.met || b.twin.note) ? `<div class="rd-rule"></div><div style="font-size:13.5px;line-height:1.55">
            ${b.twin.look ? `<span class="rd-eyebrow">${t('appearance')}</span><br>${escapeHtml(b.twin.look)}<br><br>` : ''}
            ${b.twin.met ? `<span class="rd-eyebrow">${t('how_met')}</span><br>${escapeHtml(b.twin.met)}<br><br>` : ''}
            ${b.twin.note ? `<span class="rd-eyebrow">${t('note')}</span><br><i>${escapeHtml(b.twin.note)}</i>` : ''}</div>` : ''}
        ${b.kind === 'main' ? noteHistHtml('bond', '', mainCard().noteHistory) : ''}
        <div class="rd-acts">${b.kind === 'npc'
            ? `${b.status ? `<button class="rd-btn rpg-d-compactcard" data-kind="npc" data-id="${escapeHtml(b.id)}" title="${escapeHtml(t('card_compact_hint'))}">🗜 ${escapeHtml(t('card_compact'))}</button>` : ''}<button class="rd-btn rpg-d-edit" data-type="npc" data-id="${escapeHtml(b.id)}">${t('act_edit')}</button><button class="rd-btn rpg-d-del2" data-type="npc" data-id="${escapeHtml(b.id)}">${t('act_del')}</button>`
            : `${b.status ? `<button class="rd-btn rpg-d-compactcard" data-kind="bond" data-id="" title="${escapeHtml(t('card_compact_hint'))}">🗜 ${escapeHtml(t('card_compact'))}</button>` : ''}<button class="rd-btn rpg-d-edit" data-type="bond">${t('act_edit')}</button>${b.twin ? `<button class="rd-btn rpg-d-edit" data-type="npc" data-id="${escapeHtml(b.twin.id)}">✎ ${escapeHtml(t('dossier'))}</button><button class="rd-btn rpg-d-del2" data-type="npc" data-id="${escapeHtml(b.twin.id)}" title="${escapeHtml(t('del_twin_hint'))}">✕ ${escapeHtml(t('del_twin'))}</button>` : ''}`}</div>
    </div>`;
}

export function feedL() {
    const es = rt.state.entries.filter(e => matchQ(e.text, e.date, e.loc, e.mood, (e.tags || []).join(' ')));
    const head = `<div class="rd-author"><span class="rd-aav">${I(G.user)}</span> ${t('kept_by')} <b>${escapeHtml(authorName())}</b> <button class="rd-mini rpg-d-editauthor" title="${escapeHtml(t('f_author'))}">✎</button></div>
        <div class="rd-htitle">${t('tab_diary')}</div>
        <div class="rd-eyebrow" style="color:var(--sepia)">${es.length ? t('entries_n', { n: es.length }) : ''}</div>
        ${searchBox()}
        <div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts">
        <button class="rd-btn prim rpg-d-sum">${t('act_summarize')}</button>
        <button class="rd-btn rpg-d-resum" title="${escapeHtml(t('act_resum'))}">⟲</button>
        <button class="rd-btn rpg-d-write">${t('act_write')}</button>
        <button class="rd-btn rpg-d-check">${t('chk_btn')}</button>
        <button class="rd-btn rpg-d-merge">${t('merge_btn')}</button>
        <button class="rd-btn rpg-d-continue">${t('cont_btn')}</button>
        <button class="rd-btn rpg-d-add" data-type="entry">${t('act_add')}</button></div>`;
    if (!es.length) return head + `<div class="rd-empty">${t('no_entries')}</div>` + acts;
    const feed = `<div class="rd-feed">${es.map((e) => { const i = rt.state.entries.indexOf(e); return `<button class="rd-frow ${i === ui.ei ? 'sel' : ''}" data-e="${i}">
        <div class="rd-fdate">${escapeHtml(e.date || '')}</div>
        <div class="rd-fprev">${escapeHtml((e.text || '').slice(0, 100))}…</div>
        <div class="rd-fchips">${e.pin ? '<span class="rd-chip">📌</span>' : ''}${e.mood ? `<span class="rd-chip">${escapeHtml(e.mood)}</span>` : ''}<span class="rd-floc">${I(G[e.locIcon] || G.pin)}</span></div>
    </button>`; }).join('')}</div>`;
    return head + feed + acts;
}

export function fullR(e) {
    if (!e) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_entries')}</p></div>`;
    const txt = escapeHtml(e.text || '').replace(/^(.)/, '<span class="rd-drop">$1</span>');
    const stampTxt = e.source === 'manual' ? t('stamp_manual') : t('stamp_rag');
    const trustRow = (typeof e.trust === 'number') ? statRow(t('trust'), e.trust, 'linear-gradient(90deg,#5e3a96,#7e57c2)') : '';
    return `<div class="rd-fade">
        <span class="rd-clip" style="top:-8px;right:40px;transform:rotate(6deg)"></span>
        <div class="rd-photo" style="transform:rotate(-1.4deg)"><div class="rd-pic" style="height:${e.portrait ? 132 : 92}px">${e.portrait ? `<img src="${escapeHtml(e.portrait)}">` : I(G[e.locIcon] || G.pin, 1.4)}</div><div class="rd-cap">${escapeHtml(e.loc || authorName())}</div></div>
        <div class="rd-band" style="margin:12px 0 2px">${escapeHtml(e.date || '')}<span class="rd-mk"></span></div>
        <div class="rd-meta">${e.weather ? `<b>${t('weather')}</b> ${escapeHtml(e.weather)} · ` : ''}${e.mood ? `<b>${t('mood')}</b> ${escapeHtml(e.mood)}` : ''}</div>
        <div class="rd-entry" style="margin:8px 0;flex:none;overflow:visible"><p>${txt}</p></div>
        ${trustRow}
        ${(e.tags && e.tags.length) ? `<div class="rd-chips">${e.tags.map(x => `<span class="rd-chip">${escapeHtml(x)}</span>`).join('')}</div>` : ''}
        <div class="rd-acts">${pinBtn('entry', e.id, e.pin)}<button class="rd-btn rpg-d-edit" data-type="entry" data-id="${escapeHtml(e.id)}">${t('act_edit')}</button>
        <button class="rd-btn rpg-d-del" data-type="entry" data-id="${escapeHtml(e.id)}">${t('act_del')}</button></div>
        <div class="rd-genstamp" style="margin-top:8px">${I(G.spark)}${stampTxt}</div>
    </div>`;
}

export function evtListL() {
    const hasOld = (rt.state.events || []).some(e => e && e.old);
    const list = rt.state.events.filter(e => passOldFilter(e, hasOld) && matchQ(e.title, e.what, e.when, e.where, e.who));
    const head = `<div class="rd-eyebrow">${t('evt_h1')}</div><div class="rd-htitle">${t('tab_evt')}</div>${searchBox()}${filterBar(rt.state.events)}<div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-add" data-type="evt">${t('act_add')}</button></div>`;
    if (!list.length) return head + `<div class="rd-empty">${t('no_evt')}</div>` + acts;
    return head + `<div class="rd-listcol">${list.map((e) => { const i = rt.state.events.indexOf(e); return `<button class="rd-lrow ${i === ui.evtSel ? 'sel' : ''}${e.old ? ' rd-old' : ''}" data-i="${i}">
        <div class="rd-av" style="color:var(--oxblood)">${I(G.spark)}</div>
        <div style="flex:1"><div class="rd-nm">${e.pin ? '📌 ' : ''}${escapeHtml(e.title)}</div><div class="rd-sub">${escapeHtml([e.when, e.where].filter(Boolean).join(' · '))}</div></div></button>`; }).join('')}</div>` + acts;
}

export function evtR() {
    const e = rt.state.events[ui.evtSel]; if (!e) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_evt')}</p></div>`;
    return `<div class="rd-fade">
        <span class="rd-clip" style="top:-8px;right:44px;transform:rotate(4deg)"></span>
        ${e.portrait ? `<div class="rd-photo" style="transform:rotate(1.2deg);width:170px;margin:0 auto 8px"><div class="rd-pic" style="height:120px"><img src="${escapeHtml(e.portrait)}"></div><div class="rd-cap">${escapeHtml(e.title)}</div></div>` : ''}
        <div class="rd-band" style="margin-top:6px">${escapeHtml(e.title)}<span class="rd-mk"></span></div>
        <div class="rd-meta">${e.when ? `<b>${t('f_when')}:</b> ${escapeHtml(e.when)}<br>` : ''}${e.where ? `<b>${t('f_where')}:</b> ${escapeHtml(e.where)}<br>` : ''}${e.who ? `<b>${t('f_who2')}:</b> ${escapeHtml(e.who)}` : ''}</div>
        <div class="rd-rule"></div>
        <div class="rd-entry" style="flex:none;overflow:visible"><p>${escapeHtml(e.what || '')}</p></div>
        ${oldNote(e)}
        <div class="rd-acts">${pinBtn('evt', e.id, e.pin)}${oldBtn('evt', e)}<button class="rd-btn rpg-d-edit" data-type="evt" data-id="${escapeHtml(e.id)}">${t('act_edit')}</button>
        <button class="rd-btn rpg-d-del" data-type="evt" data-id="${escapeHtml(e.id)}">${t('act_del')}</button></div>`;
}

export function npcListL() {
    const hasOld = (rt.state.npcs || []).some(n => n && n.old);
    const list = rt.state.npcs.filter(n => passOldFilter(n, hasOld) && matchQ(n.name, n.aliases, n.role, n.look, n.met, n.note));
    const head = `<div class="rd-eyebrow">${t('dossier')}</div><div class="rd-htitle">${t('known_faces')}</div>${searchBox()}${filterBar(rt.state.npcs)}<div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-add" data-type="npc">${t('act_add')}</button></div>`;
    if (!list.length) return head + `<div class="rd-empty">${t('no_npc')}</div>` + acts;
    return head + `<div class="rd-listcol">${list.map((n) => { const i = rt.state.npcs.indexOf(n); return `<button class="rd-lrow ${i === ui.npcSel ? 'sel' : ''}${n.old ? ' rd-old' : ''}" data-i="${i}">
        <div class="rd-av">${n.portrait ? `<img src="${escapeHtml(n.portrait)}">` : I(G.user)}</div>
        <div><div class="rd-nm">${n.pin ? '📌 ' : ''}${escapeHtml(n.name)}${n === mainTwin() ? ' ★' : ''}</div><div class="rd-sub">${escapeHtml(n.role || '')}</div></div></button>`; }).join('')}</div>` + acts;
}

export function npcR() {
    const n = rt.state.npcs[ui.npcSel]; if (!n) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_npc')}</p></div>`;
    return `<div class="rd-fade"><span class="rd-clip" style="top:-8px;right:44px;transform:rotate(-7deg)"></span>
        <div class="rd-photo" style="transform:rotate(1.5deg);width:150px;margin:0 auto 4px"><div class="rd-pic" style="height:150px">${n.portrait ? `<img src="${escapeHtml(n.portrait)}">` : I(G.user, 1.3)}</div><div class="rd-cap">${escapeHtml(n.name)}</div></div>
        <div class="rd-meta"><b>${t('occupation')}:</b> ${escapeHtml(n.role || '—')}</div>
        ${n.aliases ? `<div class="rd-aliases"><b>${escapeHtml(t('aliases_lbl'))}:</b> ${escapeHtml(n.aliases)}</div>` : ''}
        ${typeof n.trust === 'number' ? statRow(t('relationship'), n.trust, 'linear-gradient(90deg,#8a2c23,#c1663a)') : ''}
        ${sparkline(n)}
        <div class="rd-rule"></div>
        <div style="font-size:13.5px;line-height:1.55">
            ${n.look ? `<span class="rd-eyebrow">${t('appearance')}</span><br>${escapeHtml(n.look)}<br><br>` : ''}
            ${n.met ? `<span class="rd-eyebrow">${t('how_met')}</span><br>${escapeHtml(n.met)}<br><br>` : ''}
            ${n.note ? `<span class="rd-eyebrow">${t('note')}</span><br><i>${escapeHtml(n.note)}</i>` : ''}
        </div>
        ${noteHistHtml('npc', n.id, n.noteHistory)}
        ${oldNote(n)}
        <div class="rd-acts">${pinBtn('npc', n.id, n.pin)}${oldBtn('npc', n)}${n.note ? `<button class="rd-btn rpg-d-compactcard" data-kind="npc" data-id="${escapeHtml(n.id)}" title="${escapeHtml(t('card_compact_hint'))}">🗜 ${escapeHtml(t('card_compact'))}</button>` : ''}<button class="rd-btn rpg-d-edit" data-type="npc" data-id="${escapeHtml(n.id)}">${t('act_edit')}</button>
        <button class="rd-btn rpg-d-del" data-type="npc" data-id="${escapeHtml(n.id)}">${t('act_del')}</button></div>`;
}

export function locGridL() {
    const head = `<div class="rd-eyebrow">${t('travel_log')}</div><div class="rd-htitle">${t('locations')}</div><div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-add" data-type="loc">${t('act_add')}</button></div>`;
    if (!rt.state.locations.length) return head + `<div class="rd-empty">${t('no_loc')}</div>` + acts;
    return head + `<div class="rd-grid">${rt.state.locations.map((l, i) => `<div class="rd-gcell ${l.known ? '' : 'lock'} ${i === ui.locSel ? 'sel' : ''}${l.old ? ' rd-old' : ''}" data-i="${i}">
        <div class="rd-disc">${l.known ? (l.portrait ? `<img src="${escapeHtml(l.portrait)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover">` : I(G[l.icon] || G.pin, 1.4)) : '<span style="font-family:Caveat;font-size:26px;color:#b6a479">?</span>'}</div>
        <div class="rd-gl">${l.known ? escapeHtml(l.name) : '???'}</div></div>`).join('')}</div>` + acts;
}

export function locR() {
    const l = rt.state.locations[ui.locSel]; if (!l) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_loc')}</p></div>`;
    if (!l.known) return `<div class="rd-locked rd-fade"><div class="rd-q">?</div><p>${t('loc_locked')}</p></div>`;
    return `<div class="rd-fade"><span class="rd-clip" style="top:-8px;right:40px;transform:rotate(5deg)"></span>
        <div class="rd-photo" style="transform:rotate(-1.5deg)"><div class="rd-pic">${l.portrait ? `<img src="${escapeHtml(l.portrait)}">` : I(G[l.icon] || G.pin, 1.3)}</div><div class="rd-cap">${escapeHtml(l.name)}</div></div>
        <div class="rd-rule"></div>
        <div class="rd-band">${escapeHtml(l.name)}<span class="rd-mk"></span></div>
        <p style="font-size:14px;line-height:1.6;margin-top:10px">${escapeHtml(l.desc || '')}</p>
        ${oldNote(l)}
        <div class="rd-acts">${pinBtn('loc', l.id, l.pin)}${oldBtn('loc', l)}<button class="rd-btn rpg-d-edit" data-type="loc" data-id="${escapeHtml(l.id)}">${t('act_edit')}</button>
        <button class="rd-btn rpg-d-del" data-type="loc" data-id="${escapeHtml(l.id)}">${t('act_del')}</button></div>`;
}

export function giftsL() {
    const head = `<div class="rd-eyebrow">${t('gifts_h1')}</div><div class="rd-htitle">${t('gifts_h2')}</div><div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-add" data-type="gift">${t('act_add')}</button></div>`;
    if (!rt.state.gifts.length) return head + `<div class="rd-empty">${t('no_gift')}</div>` + acts;
    return head + `<div class="rd-listcol">${rt.state.gifts.map((g, i) => `<button class="rd-lrow ${i === ui.giftSel ? 'sel' : ''}${g.old ? ' rd-old' : ''}" data-i="${i}">
        <div class="rd-av" style="color:${g.dir === '→' ? 'var(--green)' : 'var(--oxblood)'}">${I(G.gift)}</div>
        <div><div class="rd-nm">${escapeHtml(g.item)}</div><div class="rd-sub">${escapeHtml(g.who || '')}${g.when ? ' · ' + escapeHtml(g.when) : ''}</div></div></button>`).join('')}</div>` + acts;
}

export function giftsR() {
    const g = rt.state.gifts[ui.giftSel]; if (!g) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_gift')}</p></div>`;
    return `<div class="rd-fade"><div class="rd-photo" style="transform:rotate(1deg);width:150px;margin:0 auto 8px"><div class="rd-pic" style="height:120px">${I(G.gift, 1.2)}</div><div class="rd-cap">${escapeHtml(g.item)}</div></div>
        <div class="rd-band">${t('circumstances')}<span class="rd-mk"></span></div>
        <p style="font-size:13.5px;line-height:1.6;margin-top:10px"><b>${escapeHtml(g.who || '')}</b><br>${escapeHtml(g.when || '')}<br><br><i>${escapeHtml(g.why || '')}</i></p>
        ${oldNote(g)}
        <div class="rd-acts">${pinBtn('gift', g.id, g.pin)}${oldBtn('gift', g)}<button class="rd-btn rpg-d-edit" data-type="gift" data-id="${escapeHtml(g.id)}">${t('act_edit')}</button>
        <button class="rd-btn rpg-d-del" data-type="gift" data-id="${escapeHtml(g.id)}">${t('act_del')}</button></div>
        <div class="rd-genstamp" style="margin-top:12px">${I(G.spark)}${t('gift_link')}</div>`;
}

export function glossL() {
    const head = `<div class="rd-eyebrow">${t('world_terms')}</div><div class="rd-htitle">${t('glossary')}</div><div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-add" data-type="gloss">${t('act_add')}</button></div>`;
    const body = rt.state.glossary.length
        ? `<div class="rd-listcol">${rt.state.glossary.map(g => `<div class="rd-lrow${g.old ? ' rd-old' : ''}" style="cursor:default;align-items:flex-start">
            <div style="flex:1"><div class="rd-nm" style="color:var(--oxblood)">${escapeHtml(g.term)}</div>
            <div style="font-size:13px;line-height:1.5;margin-top:3px">${escapeHtml(g.def || '')}</div></div>
            <button class="rd-mini rpg-d-old" data-type="gloss" data-id="${escapeHtml(g.id)}" title="${escapeHtml(g.old ? t('old_unmark') : t('old_mark'))}">${g.old ? '↺' : '⌛'}</button>
            <button class="rd-mini rpg-d-edit" data-type="gloss" data-id="${escapeHtml(g.id)}">✎</button>
            <button class="rd-mini rpg-d-del" data-type="gloss" data-id="${escapeHtml(g.id)}">✕</button></div>`).join('')}</div>`
        : `<div class="rd-empty">${t('no_gloss')}</div>`;
    return head + body + acts;
}

export function notesR() {
    return `<div class="rd-eyebrow">${t('notes_tab')}</div><div class="rd-htitle">${t('notes_tab')}</div><div class="rd-rule"></div>
        <textarea class="rd-note rpg-d-notes" placeholder="${escapeHtml(t('notes_ph'))}">${escapeHtml(rt.state.notes || '')}</textarea>`;
}

export function field(label, name, val, kind) {
    val = val == null ? '' : val;
    if (kind === 'area') return `<label>${escapeHtml(label)}</label><textarea data-f="${name}">${escapeHtml(val)}</textarea>`;
    if (kind === 'check') return `<label style="display:flex;align-items:center;gap:8px;text-transform:none"><input type="checkbox" data-f="${name}" ${val ? 'checked' : ''}> ${escapeHtml(label)}</label>`;
    return `<label>${escapeHtml(label)}</label><input type="text" data-f="${name}" value="${escapeHtml(val)}">`;
}

export function libTitle(s) { return s.title || s.chat || (s.text || '').slice(0, 40); }

export function libMeta(s) {
    const d = s.ts ? new Date(s.ts).toLocaleDateString() : '';
    const cur = getContext().name2 || '';
    return `${s.char ? escapeHtml(s.char) + ' · ' : ''}${escapeHtml(d)}${s.char && s.char === cur ? ` · ✓ ${escapeHtml(t('same_char'))}` : ''}`;
}

export function libRow(s, kind, checked) {
    const input = kind === 'radio'
        ? `<input type="radio" name="rd-cont" class="rpg-d-cchk" data-id="${escapeHtml(s.id)}">`
        : `<input type="checkbox" class="rpg-d-mchk" data-id="${escapeHtml(s.id)}" ${checked ? 'checked' : ''}>`;
    return `<label class="rd-merge-row">${input}
        <span class="rd-mbody">
            <span class="rd-mtitle">${escapeHtml(libTitle(s))}</span>
            <span class="rd-mmeta">${libMeta(s)}</span>
            <span class="rd-mprev">${escapeHtml((s.text || '').slice(0, 120))}…</span>
        </span>
        <span class="rd-macts">
            <button type="button" class="rd-mini rpg-d-libren" data-id="${escapeHtml(s.id)}" title="${escapeHtml(t('lib_rename'))}">✎</button>
            <button type="button" class="rd-mini rpg-d-libdel" data-id="${escapeHtml(s.id)}" title="${escapeHtml(t('lib_del'))}">✕</button>
        </span></label>`;
}

export function renameLib(id) {
    const lib = rt.settings.summaryLibrary || [];
    const it = lib.find(s => s.id === id); if (!it) return;
    const v = prompt(t('lib_rename'), libTitle(it));
    if (v == null) return;
    it.title = String(v).trim().slice(0, 60);
    saveSettings(); if (hooks.renderPanel) hooks.renderPanel();
}

export function deleteLib(id) {
    const lib = rt.settings.summaryLibrary || [];
    const it = lib.find(s => s.id === id); if (!it) return;
    if (!confirm(t('lib_del_confirm', { name: libTitle(it) }))) return;
    rt.settings.summaryLibrary = lib.filter(s => s.id !== id);
    saveSettings(); if (hooks.renderPanel) hooks.renderPanel();
    toastr.success(t('lib_deleted'));
}

export function carrySources() {
    const lib = (Array.isArray(rt.settings.summaryLibrary) ? rt.settings.summaryLibrary : []).map(x => Object.assign({ src: 'lib' }, x));
    const seen = new Set(lib.map(x => x.srcChat).filter(Boolean));
    for (const key in (rt.settings.chatStates || {})) {
        if (seen.has(key)) continue;
        const st = rt.settings.chatStates[key];
        if (!st) continue;
        const size = (st.entries || []).length + (st.events || []).length + (st.npcs || []).length + ((st.notes || '').trim() ? 1 : 0);
        if (!size) continue;
        const isExt = !!(st.meta && st.meta.external);
        const label = (st.meta && st.meta.label) || '';
        lib.push({
            src: 'chat', id: 'chat:' + key, srcChat: key, ts: (st.meta && st.meta.created) || 0,
            title: (isExt ? '📱 ' + (label || key) : (st.author || '') + (st.author ? ' · ' : '') + t('cont_unsummarized')),
            char: st.author || '', chat: key,
            text: (st.summary || '').trim() || t('cont_diary_only', { e: (st.entries || []).length, v: (st.events || []).length, n: (st.npcs || []).length })
        });
    }
    return lib;
}

export function continueForm() {
    const lib = carrySources();
    const rows = lib.length ? lib.map(s => libRow(s, 'radio')).join('')
        : `<div class="rd-empty" style="flex:none;padding:14px">${t('no_library')}</div>`;
    return `<div class="rd-htitle">${t('cont_title')}</div><div class="rd-rule"></div>
        <div class="rd-eyebrow" style="margin-bottom:6px">${t('cont_hint')}</div>
        <div class="rd-edit" style="gap:6px">${rows}</div>
        <div class="rd-acts"><button class="rd-btn prim rpg-d-docont">${t('cont_do')}</button><button class="rd-btn rpg-d-cancelf">${t('act_cancel')}</button></div>`;
}

export function mergeForm() {
    const lib = carrySources().filter(x => (x.text || '').trim());
    const sel = ui.editing.sel || {};
    const rows = lib.length ? lib.map(s => libRow(s, 'check', sel[s.id])).join('')
        : `<div class="rd-empty" style="flex:none;padding:14px">${t('no_library')}</div>`;
    return `<div class="rd-htitle">${t('merge_title')}</div><div class="rd-rule"></div>
        <div class="rd-eyebrow" style="margin-bottom:6px">${t('merge_hint')}</div>
        <div class="rd-edit" style="gap:6px">${rows}
            <label style="margin-top:6px">${t('merge_paste')}</label>
            <textarea class="rpg-d-mpaste" style="min-height:60px"></textarea>
        </div>
        <div class="rd-eyebrow" style="margin-top:6px;color:var(--oxblood)">${t('merge_dest', { chat: escapeHtml(getContext().name2 || '') })}</div>
        <div class="rd-acts"><button class="rd-btn prim rpg-d-domerge">${t('merge_do')}</button><button class="rd-btn rpg-d-cancelf">${t('act_cancel')}</button></div>`;
}

export function applyContinue() {
    const root = document.getElementById('rpg-diary-root');
    const pick = root.querySelector('.rpg-d-cchk:checked');
    if (!pick) { toastr.info(t('cont_pick')); return; }
    const item = carrySources().find(s => s.id === pick.dataset.id);
    if (!item) return;
    if (item.src === 'chat') {
        const src = rt.settings.chatStates[item.srcChat];
        if (src && (src.summary || '').trim()) rt.state.summary = String(src.summary).trim();
    }
    if (item.src !== 'chat') rt.state.summary = String(item.text || '').trim();
    if (item.dossier) rt.state.carriedDossier = String(item.dossier);
    rt.state.archiveScenes = (rt.settings.carryScenes && Array.isArray(item.scenes)) ? item.scenes : [];
    applyDossierData(item.data || snapshotFromChat(item.srcChat));
    rt.state.summarizedCount = 0;
    ui.editing = null;
    saveState(); if (hooks.renderPanel) hooks.renderPanel(); buildInjection(); scheduleEmbed();
    const d = item.data || snapshotFromChat(item.srcChat) || {};
    const n = (d.events || []).length, m = (d.npcs || []).length, g = (d.gifts || []).length;
    toastr.success(t('cont_done') + (d.events ? ' ' + t('cont_stats', { e: n, n: m, g }) : ''));
}

export function portraitRow(val) {
    return `<label>${t('f_portrait')}</label>
        <div style="display:flex;gap:6px;align-items:center">
            <input type="text" data-f="portrait" value="${escapeHtml(val || '')}" style="flex:1">
            <button class="rd-btn rpg-d-pick" type="button">${t('pick_file')}</button>
        </div>`;
}

export function memEditForm() {
    return `<div class="rd-htitle">${t('mem_edit')}</div><div class="rd-rule"></div>
        <div class="rd-eyebrow" style="margin-bottom:6px">${t('mem_edit_hint')}</div>
        <div class="rd-edit"><textarea data-f="summary" style="flex:1;min-height:260px">${escapeHtml(ui.editing.data.summary || '')}</textarea></div>
        <div class="rd-acts"><button class="rd-btn prim rpg-d-savef">${t('act_save')}</button><button class="rd-btn rpg-d-cancelf">${t('act_cancel')}</button></div>`;
}

export function bondEditForm() {
    const b = rt.state.bond || {};
    return `<div class="rd-htitle">${t('tab_bond')}</div><div class="rd-rule"></div>
        <div class="rd-eyebrow" style="margin-bottom:6px">${escapeHtml(authorName())}</div>
        <div class="rd-edit">
            <label>${t('relationship')} (0–100)</label>
            <input type="number" data-f="trust" min="0" max="100" value="${typeof b.trust === 'number' ? b.trust : ''}">
            <label>${t('note')}</label>
            <textarea data-f="status" style="min-height:120px">${escapeHtml(b.status || '')}</textarea>
            ${(() => { const m = mainCard(); return field(t('f_role'), 'role', m.role) + `<label>${escapeHtml(t('f_aliases'))}</label><input type="text" data-f="aliases" value="${escapeHtml(m.aliases || '')}" placeholder="${escapeHtml(t('f_aliases_ph'))}">` + field(t('f_look'), 'look', m.look, 'area') + field(t('f_met'), 'met', m.met, 'area') + portraitRow(m.portrait); })()}
        </div>
        <div class="rd-acts"><button class="rd-btn prim rpg-d-savef">${t('act_save')}</button><button class="rd-btn rpg-d-cancelf">${t('act_cancel')}</button></div>`;
}

export function editForm() {
    const e = ui.editing; if (!e) return '';
    let rows = '';
    if (e.type === 'entry') {
        const d = e.data;
        rows = field(t('f_date'), 'date', d.date) + field(t('f_loc'), 'loc', d.loc) + field(t('f_weather'), 'weather', d.weather)
            + field(t('f_mood'), 'mood', d.mood) + field(t('f_tags'), 'tags', (d.tags || []).join(', ')) + field(t('f_text'), 'text', d.text, 'area')
            + portraitRow(d.portrait);
    } else if (e.type === 'npc') {
        const d = e.data;
        rows = field(t('f_name'), 'name', d.name) + `<label>${escapeHtml(t('f_aliases'))}</label><input type="text" data-f="aliases" value="${escapeHtml(d.aliases || '')}" placeholder="${escapeHtml(t('f_aliases_ph'))}">` + field(t('f_role'), 'role', d.role) + `<label>${escapeHtml(t('f_trust'))}</label><input type="number" data-f="trust" min="0" max="100" value="${d.trust != null && d.trust !== '' ? escapeHtml(d.trust) : ''}">`
            + field(t('f_look'), 'look', d.look, 'area') + field(t('f_met'), 'met', d.met, 'area') + field(t('f_note'), 'note', d.note, 'area') + portraitRow(d.portrait);
    } else if (e.type === 'season') {
        const d = e.data;
        const m = ['always', 'rag', 'book'].includes(d.mode) ? d.mode : 'always';
        const st = ['current', 'closed', 'canon'].includes(d.status) ? d.status : 'closed';
        rows = `<label>${escapeHtml(t('f_title_s'))}</label><input type="text" data-f="title" value="${escapeHtml(d.title || '')}" placeholder="${escapeHtml(t('season_title_ph'))}">`
            + `<label>${escapeHtml(t('season_status_label'))}</label><select data-f="status"><option value="current"${st === 'current' ? ' selected' : ''}>${escapeHtml(t('season_st_current'))}</option><option value="closed"${st === 'closed' ? ' selected' : ''}>${escapeHtml(t('season_st_closed'))}</option><option value="canon"${st === 'canon' ? ' selected' : ''}>${escapeHtml(t('season_st_canon'))}</option></select>`
            + `<label>${escapeHtml(t('season_mode_label'))}</label><select data-f="mode"><option value="always"${m === 'always' ? ' selected' : ''}>📌 ${escapeHtml(t('season_mode_always'))}</option><option value="rag"${m === 'rag' ? ' selected' : ''}>🔎 ${escapeHtml(t('season_mode_rag'))}</option><option value="book"${m === 'book' ? ' selected' : ''}>📖 ${escapeHtml(t('season_mode_book'))}</option></select>`
            + `<label>${escapeHtml(t('f_text_s'))}</label><textarea data-f="text" style="min-height:170px">${escapeHtml(d.text || '')}</textarea>`;
    } else if (e.type === 'loc') {
        const d = e.data;
        rows = field(t('f_name'), 'name', d.name) + field(t('f_desc'), 'desc', d.desc, 'area') + field(t('f_known'), 'known', d.known !== false, 'check') + portraitRow(d.portrait);
    } else if (e.type === 'gift') {
        const d = e.data;
        rows = `<label>${t('f_dir')}</label><select data-f="dir"><option value="→" ${d.dir !== '←' ? 'selected' : ''}>${escapeHtml(t('dir_out'))}</option><option value="←" ${d.dir === '←' ? 'selected' : ''}>${escapeHtml(t('dir_in'))}</option></select>`
            + field(t('f_item'), 'item', d.item) + field(t('f_who'), 'who', d.who) + field(t('f_when'), 'when', d.when) + field(t('f_why'), 'why', d.why, 'area');
    } else if (e.type === 'evt') {
        const d = e.data;
        rows = field(t('f_title'), 'title', d.title) + field(t('f_when'), 'when', d.when) + field(t('f_where'), 'where', d.where)
            + field(t('f_who2'), 'who', d.who) + field(t('f_what'), 'what', d.what, 'area') + portraitRow(d.portrait);
    } else if (e.type === 'gloss') {
        const d = e.data;
        rows = field(t('f_term'), 'term', d.term) + field(t('f_def'), 'def', d.def, 'area');
    } else if (e.type === 'author') {
        rows = field(t('f_author'), 'author', e.data.author);
    }
    return `<div class="rd-htitle">${e.id ? t('act_edit') : t('act_add')}</div><div class="rd-rule"></div>
        <div class="rd-edit">${rows}</div>
        <div class="rd-acts"><button class="rd-btn prim rpg-d-savef">${t('act_save')}</button><button class="rd-btn rpg-d-cancelf">${t('act_cancel')}</button></div>`;
}

export function peopleList() {
    const out = [];
    const twin = mainTwin();
    const hasOld = (rt.state.npcs || []).some(n => n && n.old);
    if (rt.state.bond && typeof rt.state.bond.trust === 'number')
        out.push({ kind: 'main', name: authorName(), trust: rt.state.bond.trust, history: rt.state.bond.history || [], twin, rec: Object.assign({}, mainCard(), twin ? { pin: twin.pin } : {}) });
    for (const n of rt.state.npcs) if (n !== twin) out.push({ kind: 'npc', id: n.id, name: n.name, trust: typeof n.trust === 'number' ? n.trust : null, history: n.trustHistory || [], rec: n });
    return out.filter(p => p.kind === 'main' || (passOldFilter(p.rec || {}, hasOld) && matchQ(p.name, p.rec && p.rec.aliases, p.rec && p.rec.role, p.rec && p.rec.look, p.rec && p.rec.met, p.rec && p.rec.note)));
}

export function peopleL() {
    const list = peopleList();
    const head = `<div class="rd-eyebrow">${t('people_h1')}</div><div class="rd-htitle">${t('tab_people')}</div>${searchBox()}${filterBar(rt.state.npcs)}<div class="rd-rule"></div>`;
    const acts = `<div class="rd-acts"><button class="rd-btn rpg-d-add" data-type="npc">${t('act_add')}</button></div>`;
    if (!list.length) return head + `<div class="rd-empty">${t('no_npc')}</div>` + acts;
    if (ui.bondSel >= list.length) ui.bondSel = 0;
    return head + `<div class="rd-listcol">${list.map((b, i) => {
        const r = b.rec || {};
        const peak = (b.history || []).reduce((m, p) => Math.max(m, p.v), b.trust || 0);
        const cold = typeof b.trust === 'number' && peak - b.trust >= 25;
        return `<button class="rd-lrow ${i === ui.bondSel ? 'sel' : ''}${r.old ? ' rd-old' : ''}" data-i="${i}">
            <div class="rd-av">${r.portrait ? `<img src="${escapeHtml(r.portrait)}">` : I(b.kind === 'main' ? G.heart : G.user)}</div>
            <div style="flex:1;min-width:0">
                <div class="rd-nm">${r.pin ? '📌 ' : ''}${escapeHtml(b.name)}${b.kind === 'main' ? ' ★' : ''}${cold ? ' ⚠' : ''}</div>
                ${typeof b.trust === 'number' ? `<div class="rd-bmini">${bar(b.trust, b.kind === 'main' ? 'linear-gradient(90deg,#8a2c23,#c1663a)' : 'linear-gradient(90deg,#5e3a96,#7e57c2)')}</div>` : `<div class="rd-sub">${escapeHtml(r.role || '')}</div>`}
            </div>
            ${typeof b.trust === 'number' ? `<span class="rd-bpct">${b.trust}%</span>` : ''}
        </button>`;
    }).join('')}</div>` + acts;
}

export function liveBondsHtml(name) {
    const d = bondsLive(name);
    if (!d) return '';
    return `<div class="rd-live"><div class="rd-eyebrow">💞 ${escapeHtml(t('live_h'))}</div>
        <div class="rd-live-st"><b>${escapeHtml(d.stage || '')}</b>${d.conflict ? ` · ⚔ ${escapeHtml(t('live_conflict'))}` : ''} <span class="rd-live-lv">${escapeHtml(t('live_level'))}: ${d.level}%</span></div>
        ${(d.toward || []).length ? `<div class="rd-live-tw">${escapeHtml((d.toward || []).join('; '))}</div>` : ''}
        ${d.now ? `<div class="rd-live-now">${escapeHtml(t('live_now'))}: ${escapeHtml(d.now)}</div>` : ''}</div>`;
}

export function peopleR() {
    const list = peopleList();
    const b = list[ui.bondSel];
    if (!b) return `<div class="rd-locked"><div class="rd-q">?</div><p>${t('no_npc')}</p></div>`;
    const n = b.rec || {};
    const color = b.kind === 'main' ? 'linear-gradient(90deg,#8a2c23,#c1663a)' : 'linear-gradient(90deg,#5e3a96,#7e57c2)';
    const peak = (b.history || []).reduce((m, p) => Math.max(m, p.v), b.trust || 0);
    const status = b.kind === 'main' ? (rt.state.bond && rt.state.bond.status) || '' : '';
    return `<div class="rd-fade"><span class="rd-clip" style="top:-8px;right:44px;transform:rotate(-7deg)"></span>
        <div class="rd-photo" style="transform:rotate(1.5deg);width:150px;margin:0 auto 4px"><div class="rd-pic" style="height:140px">${n.portrait ? `<img src="${escapeHtml(n.portrait)}">` : I(b.kind === 'main' ? G.heart : G.user, 1.3)}</div><div class="rd-cap">${escapeHtml(b.name)}</div></div>
        ${n.role ? `<div class="rd-meta"><b>${t('occupation')}:</b> ${escapeHtml(n.role)}</div>` : ''}
        ${n.aliases ? `<div class="rd-aliases"><b>${escapeHtml(t('aliases_lbl'))}:</b> ${escapeHtml(n.aliases)}</div>` : ''}
        ${typeof b.trust === 'number' ? statRow(b.kind === 'main' ? t('bond_label', { name: b.name }) : t('relationship'), b.trust, color) + sparkline({ trust: b.trust, trustHistory: b.history }) + `<div class="rd-meta" style="margin-top:6px"><b>${t('bond_peak')}:</b> ${peak}%</div>` : ''}
        ${liveBondsHtml(b.name)}
        ${status ? `<div class="rd-rule"></div><div style="font-size:13.5px;line-height:1.6;font-style:italic">${escapeHtml(status)}</div>` : ''}
        ${n.look || n.met || n.note ? `<div class="rd-rule"></div><div style="font-size:13.5px;line-height:1.55">
            ${n.look ? `<span class="rd-eyebrow">${t('appearance')}</span><br>${escapeHtml(n.look)}<br><br>` : ''}
            ${n.met ? `<span class="rd-eyebrow">${t('how_met')}</span><br>${escapeHtml(n.met)}<br><br>` : ''}
            ${n.note ? `<span class="rd-eyebrow">${t('note')}</span><br><i>${escapeHtml(n.note)}</i>` : ''}</div>` : ''}
        ${noteHistHtml(b.kind === 'main' ? 'bond' : 'npc', b.kind === 'main' ? '' : n.id, b.kind === 'main' ? mainCard().noteHistory : n.noteHistory)}
        ${b.kind === 'npc' ? oldNote(n) : ''}
        <div class="rd-acts">${b.kind === 'main'
            ? `${status ? `<button class="rd-btn rpg-d-compactcard" data-kind="bond" data-id="" title="${escapeHtml(t('card_compact_hint'))}">🗜 ${escapeHtml(t('card_compact'))}</button>` : ''}<button class="rd-btn rpg-d-edit" data-type="bond">${t('act_edit')}</button>${b.twin ? `<button class="rd-btn rpg-d-edit" data-type="npc" data-id="${escapeHtml(b.twin.id)}">✎ ${escapeHtml(t('dossier'))}</button><button class="rd-btn rpg-d-del2" data-type="npc" data-id="${escapeHtml(b.twin.id)}" title="${escapeHtml(t('del_twin_hint'))}">✕ ${escapeHtml(t('del_twin'))}</button>` : ''}`
            : `${pinBtn('npc', n.id, n.pin)}${oldBtn('npc', n)}${n.note ? `<button class="rd-btn rpg-d-compactcard" data-kind="npc" data-id="${escapeHtml(n.id)}" title="${escapeHtml(t('card_compact_hint'))}">🗜 ${escapeHtml(t('card_compact'))}</button>` : ''}<button class="rd-btn rpg-d-edit" data-type="npc" data-id="${escapeHtml(n.id)}">${t('act_edit')}</button><button class="rd-btn rpg-d-del2" data-type="npc" data-id="${escapeHtml(n.id)}">${t('act_del')}</button>`}</div>
    </div>`;
}

export function seasonsL() {
    const all = Array.isArray(rt.state.seasons) ? rt.state.seasons : [];
    const list = all.filter(s => matchQ(s.title, s.text, s.status));
    const head = `<div class="rd-eyebrow">${escapeHtml(t('seasons_h1'))}</div><div class="rd-htitle">${escapeHtml(t('tab_seasons'))}</div>${searchBox()}<div class="rd-rule"></div>`;
    const hasMem = !!(rt.state.summary || '').trim();
    const acts = `<div class="rd-acts">
        <button class="rd-btn prim rpg-d-add" data-type="season">${escapeHtml(t('act_add'))}</button>
        ${hasMem ? `<button class="rd-btn rpg-d-seasonmem" title="${escapeHtml(t('season_from_mem_hint'))}">📦 ${escapeHtml(t('season_from_mem'))}</button>` : ''}
    </div>`;
    if (!list.length) return head + `<div class="rd-empty">${escapeHtml(t('seasons_empty'))}</div>` + acts;
    const modeLabel = m => m === 'always' ? t('season_mode_always_short') : m === 'rag' ? t('season_mode_rag_short') : t('season_mode_book_short');
    const stLabel = s => s === 'current' ? t('season_st_current') : s === 'canon' ? t('season_st_canon') : t('season_st_closed');
    return head + `<div class="rd-listcol">${list.map(s => {
        const i = all.indexOf(s);
        const m = ['always', 'rag', 'book'].includes(s.mode) ? s.mode : 'always';
        return `<button class="rd-lrow ${i === ui.seasonSel ? 'sel' : ''}" data-i="${i}">
            <div style="flex:1;min-width:0">
                <div class="rd-nm">${escapeHtml(s.title || t('season_tag'))}</div>
                <div class="rd-sub">${escapeHtml(stLabel(s.status))} · <span class="rd-badge m-${m}">${escapeHtml(modeLabel(m))}</span></div>
            </div>
        </button>`;
    }).join('')}</div>` + acts;
}

export function seasonsR() {
    const all = Array.isArray(rt.state.seasons) ? rt.state.seasons : [];
    const s = all[ui.seasonSel];
    if (!s) return `<div class="rd-locked"><div class="rd-q">?</div><p>${escapeHtml(t('seasons_empty'))}</p></div>`;
    const m = ['always', 'rag', 'book'].includes(s.mode) ? s.mode : 'always';
    const stLabel = s.status === 'current' ? t('season_st_current') : s.status === 'canon' ? t('season_st_canon') : t('season_st_closed');
    const words = String(s.text || '').trim() ? String(s.text).trim().split(/\s+/).length : 0;
    return `<div class="rd-fade">
        <div class="rd-band" style="margin-top:2px">${escapeHtml(s.title || t('season_tag'))}<span class="rd-mk"></span></div>
        <div class="rd-meta"><b>${escapeHtml(t('season_status_label'))}:</b> ${escapeHtml(stLabel)} · <b>${escapeHtml(t('mem_words'))}:</b> ${words}</div>
        <div class="rd-smode" role="group" aria-label="${escapeHtml(t('season_mode_label'))}">
            <button type="button" class="rd-smode-btn${m === 'always' ? ' on m-always' : ''}" data-id="${escapeHtml(s.id)}" data-mode="always">📌 ${escapeHtml(t('season_mode_always_short'))}</button>
            <button type="button" class="rd-smode-btn${m === 'rag' ? ' on m-rag' : ''}" data-id="${escapeHtml(s.id)}" data-mode="rag">🔎 ${escapeHtml(t('season_mode_rag_short'))}</button>
            <button type="button" class="rd-smode-btn${m === 'book' ? ' on m-book' : ''}" data-id="${escapeHtml(s.id)}" data-mode="book">📖 ${escapeHtml(t('season_mode_book_short'))}</button>
        </div>
        <div class="rd-rule"></div>
        <div class="rd-entry" style="flex:none;overflow:visible"><p>${escapeHtml(s.text || '').replace(/\n/g, '<br>')}</p></div>
        ${noteHistHtml('season', s.id, s.noteHistory)}
        <div class="rd-acts">
            ${s.text ? `<button class="rd-btn rpg-d-compactcard" data-kind="season" data-id="${escapeHtml(s.id)}" title="${escapeHtml(t('card_compact_hint'))}">🗜 ${escapeHtml(t('card_compact'))}</button>` : ''}
            <button class="rd-btn rpg-d-edit" data-type="season" data-id="${escapeHtml(s.id)}">${escapeHtml(t('act_edit'))}</button>
            <button class="rd-btn rpg-d-del2" data-type="season" data-id="${escapeHtml(s.id)}">${escapeHtml(t('act_del'))}</button>
        </div>
    </div>`;
}

export function cardCompactForm() {
    const e = ui.editing;
    if (!e || e.type !== 'card_compact') return '';
    return `<div class="rd-htitle">${escapeHtml(t('card_compact_title'))}</div><div class="rd-rule"></div>
        <div class="rd-meta"><b>${escapeHtml(e.name || '')}</b> · ${escapeHtml(t('mem_compact_words', { from: e.from, to: e.to }))}</div>
        ${e.lost && e.lost.length ? `<div class="rd-warn">⚠ ${escapeHtml(t('mem_compact_lost', { list: e.lost.join(', ') }))}</div>` : `<div class="rd-meta">✓ ${escapeHtml(t('mem_compact_kept'))}</div>`}
        ${e.typos && e.typos.length ? `<div class="rd-meta">✎ ${escapeHtml(t('mem_compact_typos', { list: e.typos.join(', ') }))}</div>` : ''}
        <div class="rd-edit" style="margin-top:6px"><textarea class="rpg-d-ccdraft" style="flex:1;min-height:220px" readonly>${escapeHtml(e.draft || '')}</textarea></div>
        <div class="rd-acts">
            <button class="rd-btn prim rpg-d-ccapply">${escapeHtml(t('mem_draft_apply'))}</button>
            <button class="rd-btn rpg-d-cancelf">${escapeHtml(t('act_cancel'))}</button>
        </div>`;
}

export function inspectForm() {
    const info = rt.lastInjection || { text: '', chars: 0, tokensEst: 0, parts: [] };
    if (!info.text) {
        return `<div class="rd-htitle">${escapeHtml(t('insp_title'))}</div><div class="rd-rule"></div>
            <div class="rd-empty" style="flex:none;padding:18px 0">${escapeHtml(t('insp_empty'))}</div>
            <div class="rd-acts"><button class="rd-btn rpg-d-cancelf">${escapeHtml(t('act_cancel'))}</button></div>`;
    }
    const maxC = Math.max(1, ...(info.parts || []).map(p => p.chars || 0));
    const bars = (info.parts || []).map(p => `<div class="rd-insp-row">
        <span class="rd-insp-lbl">${escapeHtml(p.label)}</span>
        <span class="rd-insp-bar"><i style="width:${Math.max(4, Math.round((p.chars / maxC) * 100))}%"></i></span>
        <span class="rd-insp-sz">${p.chars}</span>
    </div>`).join('');
    return `<div class="rd-htitle">${escapeHtml(t('insp_title'))}</div><div class="rd-rule"></div>
        <div class="rd-meta"><b>${escapeHtml(t('insp_total', { chars: info.chars, tok: info.tokensEst }))}</b></div>
        ${bars ? `<div class="rd-inspect-bars">${bars}</div>` : ''}
        <pre class="rd-inspect-pre">${escapeHtml(info.text.trim())}</pre>
        <div class="rd-acts">
            <button class="rd-btn prim rpg-d-inspcopy">${escapeHtml(t('insp_copy'))}</button>
            <button class="rd-btn rpg-d-cancelf">${escapeHtml(t('act_cancel'))}</button>
        </div>`;
}

export function buildL() { return [feedL, memL, seasonsL, rt.settings.mergePeople !== false ? peopleL : bondL, evtListL, npcListL, locGridL, giftsL, glossL][ui.tab](); }
export function buildR() { return [() => fullR(rt.state.entries[ui.ei]), memR, seasonsR, rt.settings.mergePeople !== false ? peopleR : bondR, evtR, npcR, locR, giftsR, notesR][ui.tab](); }
