import { defaultSettings } from './constants.js';
import { rt, ui, t, escapeHtml, saveSettings } from './state.js';
import { refreshBorrowNote } from './api.js';
import { testEmbeddings } from './embeddings.js';
import { scheduleEmbed, buildInjection } from './memory.js';
import {
    renderPanel, fitBook, ensureButton, syncModalChrome,
    exportDiary, importDiary, exportAll, importAll,
} from './book.js';
import { installDiaryPicks, enhanceNumberInputs, pickClose } from './picks.js';

export function settingsHtml() {
    const opt = (v, cur, label) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    const sub = (title, body) => `<div class="rd-sub"><div class="rd-subhead">${title}</div>${body}</div>`;
    const chk = (id, key) => `<label class="checkbox_label"><input type="checkbox" id="${id}"> <span>${escapeHtml(t(key))}</span></label>`;
    const num = (id, key, attrs) => `<div class="rd-srow"><label for="${id}">${escapeHtml(t(key).replace(/[:：]\s*$/, ''))}</label><input id="${id}" class="text_pole" type="number" ${attrs}></div>`;
    const field = (id, key, type, ph) => `<div class="rd-srow rd-field"><label for="${id}">${escapeHtml(t(key).replace(/[:：]\s*$/, ''))}</label><input id="${id}" class="text_pole" type="${type}"${ph ? ` placeholder="${escapeHtml(ph)}"` : ''}></div>`;
    const note = key => `<div class="rd-hint">${escapeHtml(t(key))}</div>`;
    return `<div class="rpg-diary-settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header"><b><i class="fa-solid fa-feather-pointed"></i> ${escapeHtml(t('set_title'))}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
            <div class="inline-drawer-content">
                <div class="rd-top">
                    <label class="checkbox_label"><input type="checkbox" id="rpgd-enable"> <span>${escapeHtml(t('set_enable'))}</span></label>
                </div>
                <div class="rd-srow"><label for="rpgd-lang">🌐 ${escapeHtml(t('set_lang').replace(/[:：]\s*$/, ''))}</label><select id="rpgd-lang" class="text_pole">${opt('en', rt.settings.language, 'English')}${opt('ru', rt.settings.language, 'Русский')}</select></div>
                <div class="rd-srow"><label for="rpgd-bookscale">📖 ${escapeHtml(t('set_bookscale'))}</label><input id="rpgd-bookscale" class="text_pole" type="number" min="80" max="160" step="5"></div>
                <div class="rd-srow"><label for="rpgd-outlang">✍️ ${escapeHtml(t('set_output_lang').replace(/[:：]\s*$/, ''))}</label><select id="rpgd-outlang" class="text_pole">${opt('follow', rt.settings.outputLang, t('lang_follow'))}${opt('en', rt.settings.outputLang, t('lang_en'))}${opt('ru', rt.settings.outputLang, t('lang_ru'))}</select></div>
                ${sub(`💾 ${escapeHtml(t('set_files_h'))}`, `<div class="rd-tools">
                    <button id="rpgd-export" class="menu_button rd-tool">⤓ ${escapeHtml(t('export_btn'))}</button><button id="rpgd-import" class="menu_button rd-tool">⤒ ${escapeHtml(t('import_btn'))}</button>
                    <button id="rpgd-exportall" class="menu_button rd-tool">⤓⤓ ${escapeHtml(t('exportall_btn'))}</button><button id="rpgd-importall" class="menu_button rd-tool">⤒⤒ ${escapeHtml(t('importall_btn'))}</button></div>`)}
                ${sub(`🔌 ${escapeHtml(t('set_api'))}`, `
                    ${field('rpgd-url', 'set_url', 'text')}${field('rpgd-key', 'set_key', 'password')}${field('rpgd-model', 'set_model', 'text')}
                    <div class="rd-srow" id="rpgd-borrow" style="display:none"><small style="opacity:.75"></small></div>
                    ${num('rpgd-temp', 'set_temp', 'min="0" max="2" step="0.1"')}${num('rpgd-compacttemp', 'set_compacttemp', 'min="0" max="2" step="0.1"')}${num('rpgd-maxtok', 'set_maxtok', 'min="1000" max="64000" step="1000"')}
                    ${note('set_maxtok_note')}`)}
                ${sub(`🧠 ${escapeHtml(t('set_inject_h'))}`, `
                    ${chk('rpgd-injmemory', 'set_injmemory')}${chk('rpgd-injsummary', 'set_injsummary')}${note('set_injmemory_note')}
                    <div class="rd-srow"><label for="rpgd-injmode">${escapeHtml(t('set_injmode').replace(/[:：]\s*$/, ''))}</label><select id="rpgd-injmode" class="text_pole">${opt('depth', rt.settings.injectMode, t('inj_depth'))}${opt('top', rt.settings.injectMode, t('inj_top'))}${opt('both', rt.settings.injectMode, t('inj_both'))}</select></div>
                    ${chk('rpgd-injnew', 'set_injnew')}${chk('rpgd-injdiary', 'set_injdiary')}${chk('rpgd-injfull', 'set_injfull')}${chk('rpgd-ragtoggle', 'set_ragtoggle')}${chk('rpgd-notesai', 'set_notes_ai')}
                    ${chk('rpgd-bondssync', 'set_bondssync')}${chk('rpgd-mergepeople', 'set_mergepeople')}${chk('rpgd-whohere', 'set_whohere')}${chk('rpgd-anchorscene', 'set_anchor_scene')}${chk('rpgd-trimcarried', 'set_trim_carried')}
                    ${chk('rpgd-inchat', 'set_inchat')}${num('rpgd-injdepth', 'set_injdepth', 'min="0" max="20"')}${num('rpgd-injentries', 'set_injentries', 'min="0" max="12"')}${num('rpgd-injbudget', 'set_injbudget', 'min="200" max="6000"')}`)}
                ${sub(`📤 ${escapeHtml(t('set_send_h'))}`, `<div class="rd-sendgrid">
                    ${chk('rpgd-sendbond', 'send_bond')}${chk('rpgd-sendevents', 'send_events')}${chk('rpgd-sendpeople', 'send_people')}
                    ${chk('rpgd-sendgifts', 'send_gifts')}${chk('rpgd-sendplaces', 'send_places')}${chk('rpgd-sendgloss', 'send_gloss')}${chk('rpgd-sendseasons', 'send_seasons')}</div>${note('set_send_note')}`)}
                ${sub(`🔎 ${escapeHtml(t('set_find_h'))}`, `
                    ${chk('rpgd-minscore', 'set_minscore')}${chk('rpgd-skipknown', 'set_skipknown')}${chk('rpgd-scenesplit', 'set_scenesplit')}${chk('rpgd-ctxheaders', 'set_ctxheaders')}
                    ${chk('rpgd-dedupe', 'set_dedupe')}${chk('rpgd-recency', 'set_recency')}${chk('rpgd-outdated', 'set_outdated')}${chk('rpgd-rerank', 'set_rerank')}${note('set_find_note')}`)}
                ${sub(`📦 ${escapeHtml(t('set_memory_h'))}`, `
                    <div class="rd-srow"><label for="rpgd-carrymode">${escapeHtml(t('set_carrymode').replace(/[:：]\s*$/, ''))}</label><select id="rpgd-carrymode" class="text_pole">${opt('off', rt.settings.carryMode, t('carry_off'))}${opt('char', rt.settings.carryMode, t('carry_char'))}${opt('all', rt.settings.carryMode, t('carry_all'))}</select></div>
                    ${chk('rpgd-carrydossier', 'set_carrydossier')}${chk('rpgd-carryentries', 'set_carryentries')}${chk('rpgd-carryscenes', 'set_carryscenes')}${note('set_carryscenes_note')}
                    ${chk('rpgd-ragdossiers', 'set_ragdossiers')}${chk('rpgd-incremental', 'set_incremental')}`)}
                ${sub(`⏰ ${escapeHtml(t('set_auto_h'))}`, `
                    ${chk('rpgd-autosum', 'set_autosum')}${chk('rpgd-autoentry', 'set_autoentry')}
                    ${num('rpgd-autodays', 'set_autodays', 'min="1" max="30"')}${num('rpgd-autoevery', 'set_autoevery', 'min="0" max="200"')}${note('set_autoevery_note')}
                    ${chk('rpgd-locknew', 'set_locknew')}
                    <div class="rd-srow"><label for="rpgd-librarymode">${escapeHtml(t('set_librarymode').replace(/[:：]\s*$/, ''))}</label><select id="rpgd-librarymode" class="text_pole">${opt('update', rt.settings.libraryMode, t('lib_update'))}${opt('append', rt.settings.libraryMode, t('lib_append'))}</select></div>`)}
                ${sub(`🧲 ${escapeHtml(t('set_embed_h'))}`, `
                    ${chk('rpgd-useembed', 'set_useembed')}${chk('rpgd-persistvec', 'set_persistvec')}
                    ${field('rpgd-emburl', 'set_url', 'text', t('set_embed_url_ph'))}${field('rpgd-embkey', 'set_key', 'password', t('set_embed_url_ph'))}${field('rpgd-embmodel', 'set_model', 'text')}
                    <div class="rd-tools"><button id="rpgd-embtest" class="menu_button rd-tool">${escapeHtml(t('embed_test'))}</button></div>${note('set_embed_note')}`)}
                ${sub(`🎞️ ${escapeHtml(t('set_scene_h'))}`, `
                    ${chk('rpgd-scenesearch', 'set_scenesearch')}${num('rpgd-scenemax', 'set_scenemax', 'min="0" max="5"')}${num('rpgd-sceneskip', 'set_sceneskip', 'min="0" max="200"')}`)}
            </div>
        </div>
    </div>`;
}

export function bindSettings() {
    const $ = (id) => document.getElementById(id);
    const set = (id, key, kind) => {
        const el = $(id); if (!el) return;
        if (kind === 'check') { el.checked = !!rt.settings[key]; el.onchange = () => { rt.settings[key] = el.checked; saveSettings(); postSettingChange(); }; }
        else if (kind === 'num') {
            el.value = rt.settings[key];
            el.onchange = () => {
                const raw = parseFloat(el.value);
                let v = Number.isFinite(raw) ? raw : (Number.isFinite(defaultSettings[key]) ? defaultSettings[key] : 0.7);
                const lo = el.getAttribute('min'), hi = el.getAttribute('max');
                if (lo !== null && lo !== '' && Number.isFinite(Number(lo))) v = Math.max(Number(lo), v);
                if (hi !== null && hi !== '' && Number.isFinite(Number(hi))) v = Math.min(Number(hi), v);
                rt.settings[key] = v; el.value = String(v); saveSettings(); postSettingChange();
            };
        }
        else if (kind === 'int') { el.value = rt.settings[key]; el.onchange = () => { rt.settings[key] = parseInt(el.value) || 0; saveSettings(); postSettingChange(); }; }
        else { el.value = rt.settings[key] || ''; el.onchange = () => { rt.settings[key] = el.value; saveSettings(); postSettingChange(); }; }
    };
    set('rpgd-enable', 'enabled', 'check');
    const exBtn = document.getElementById('rpgd-export'); if (exBtn) exBtn.onclick = exportDiary;
    const imBtn = document.getElementById('rpgd-import'); if (imBtn) imBtn.onclick = importDiary;
    const exAll = document.getElementById('rpgd-exportall'); if (exAll) exAll.onclick = exportAll;
    const imAll = document.getElementById('rpgd-importall'); if (imAll) imAll.onclick = importAll;
    set('rpgd-lang', 'language', 'str'); set('rpgd-outlang', 'outputLang', 'str');
    set('rpgd-url', 'baseUrl', 'str'); set('rpgd-key', 'apiKey', 'str'); set('rpgd-model', 'model', 'str');
    refreshBorrowNote(); set('rpgd-temp', 'temperature', 'num'); set('rpgd-compacttemp', 'compactTemp', 'num'); set('rpgd-maxtok', 'maxTokens', 'int');
    set('rpgd-injmemory', 'injectMemory', 'check'); set('rpgd-injsummary', 'injectSummary', 'check');
    set('rpgd-injmode', 'injectMode', 'str');
    set('rpgd-injnew', 'injectOnNew', 'check'); set('rpgd-injdiary', 'injectDiary', 'check'); set('rpgd-injfull', 'injectWhenFull', 'check');
    set('rpgd-ragtoggle', 'ragToggle', 'check'); set('rpgd-notesai', 'notesToAI', 'check');
    set('rpgd-injdepth', 'injectDepth', 'int');
    { const ic = $('rpgd-inchat'), dp = $('rpgd-injdepth');
      const lock = () => { if (dp) { dp.style.opacity = rt.settings.inChat ? '' : '0.55'; dp.title = rt.settings.inChat ? '' : t('set_depth_off'); } };
      if (ic) { ic.checked = !!rt.settings.inChat; ic.onchange = () => { rt.settings.inChat = ic.checked; saveSettings(); lock(); postSettingChange(); }; }
      lock(); } set('rpgd-injentries', 'injectEntries', 'int'); set('rpgd-injbudget', 'injectBudget', 'int');
    set('rpgd-autoentry', 'autoEntry', 'check'); set('rpgd-autodays', 'autoEntryDays', 'int');
    set('rpgd-autosum', 'autoSummarize', 'check'); set('rpgd-autoevery', 'autoEvery', 'int'); set('rpgd-librarymode', 'libraryMode', 'str'); set('rpgd-locknew', 'lockNewMemory', 'check');
    set('rpgd-carrymode', 'carryMode', 'str'); set('rpgd-carrydossier', 'carryDossier', 'check'); set('rpgd-carryscenes', 'carryScenes', 'check'); set('rpgd-carryentries', 'carryEntries', 'check');
    set('rpgd-ragdossiers', 'ragDossiers', 'check'); set('rpgd-incremental', 'incremental', 'check');
    const et = document.getElementById('rpgd-embtest'); if (et) et.onclick = testEmbeddings;
    set('rpgd-scenesearch', 'sceneSearch', 'check'); set('rpgd-scenemax', 'sceneMax', 'int'); set('rpgd-sceneskip', 'sceneSkipTail', 'int');
    set('rpgd-useembed', 'useEmbeddings', 'check'); set('rpgd-emburl', 'embedUrl', 'str'); set('rpgd-embkey', 'embedKey', 'str'); set('rpgd-embmodel', 'embedModel', 'str');
    const ck = (id, key) => { const el = $(id); if (!el) return; el.checked = rt.settings[key] !== false; el.onchange = () => { rt.settings[key] = el.checked; saveSettings(); postSettingChange(); }; };
    ck('rpgd-whohere', 'whoHere'); ck('rpgd-bondssync', 'bondsSync');
    {
        const mp = $('rpgd-mergepeople');
        if (mp) {
            mp.checked = rt.settings.mergePeople !== false;
            mp.onchange = () => {
                rt.settings.mergePeople = mp.checked;
                saveSettings();
                ui.tab = 0; ui.bondSel = 0;
                postSettingChange();
                try { if (document.getElementById('rpg-diary-modal')?.classList.contains('visible')) renderPanel(); } catch (e) { /* closed */ }
            };
        }
    }
    { const bs = $('rpgd-bookscale'); if (bs) { bs.value = Number(rt.settings.bookScale) || 125; bs.onchange = () => { const v = Math.max(80, Math.min(160, parseInt(bs.value, 10) || 125)); rt.settings.bookScale = v; bs.value = v; saveSettings(); try { if (document.getElementById('rpg-diary-modal')?.classList.contains('visible')) fitBook(); } catch (e) { /* closed */ } }; } }
    ck('rpgd-sendbond', 'sendBond'); ck('rpgd-sendevents', 'sendEvents'); ck('rpgd-sendpeople', 'sendPeople'); ck('rpgd-sendgifts', 'sendGifts'); ck('rpgd-sendplaces', 'sendPlaces'); ck('rpgd-sendgloss', 'sendGloss'); ck('rpgd-sendseasons', 'sendSeasons');
    ck('rpgd-anchorscene', 'anchorSceneOnly'); ck('rpgd-trimcarried', 'trimCarried');
    ck('rpgd-minscore', 'ragMinScore'); ck('rpgd-skipknown', 'skipKnown'); ck('rpgd-scenesplit', 'sceneSplit'); ck('rpgd-ctxheaders', 'ctxHeaders');
    ck('rpgd-dedupe', 'ragDedupe'); ck('rpgd-outdated', 'outdatedFacts'); ck('rpgd-persistvec', 'persistVectors');
    const ck0 = (id, key) => { const el = $(id); if (!el) return; el.checked = rt.settings[key] === true; el.onchange = () => { rt.settings[key] = el.checked; saveSettings(); postSettingChange(); }; };
    ck0('rpgd-recency', 'recencyWeight'); ck0('rpgd-rerank', 'rerank');
    const lg = $('rpgd-lang');
    if (lg) lg.addEventListener('change', () => {
        pickClose(false);
        const box = document.querySelector('.rpg-diary-settings');
        if (!box || !box.parentElement) return;
        const content = box.querySelector('.inline-drawer-content');
        const open = content && getComputedStyle(content).display !== 'none';
        box.parentElement.innerHTML = settingsHtml();
        bindSettings();
        if (open) {
            const c2 = document.querySelector('.rpg-diary-settings .inline-drawer-content'); if (c2) c2.style.display = 'block';
            const ic = document.querySelector('.rpg-diary-settings .inline-drawer-icon'); if (ic) { ic.classList.remove('down', 'fa-circle-chevron-down'); ic.classList.add('up', 'fa-circle-chevron-up'); }
        }
        try { ensureButton(); } catch (e) { /* drawn next time */ }
        try {
            syncModalChrome();
            if (document.getElementById('rpg-diary-modal')?.classList.contains('visible')) renderPanel();
        } catch (e) { /* modal not open */ }
    });
    installDiaryPicks();
    enhanceNumberInputs(document.querySelector('.rpg-diary-settings'));
}

export function postSettingChange() {
    ensureButton();
    buildInjection();
    scheduleEmbed();
}
