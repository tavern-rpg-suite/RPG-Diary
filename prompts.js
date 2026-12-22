import { rt, outLang, names, earlierEntries, parseAliases } from './state.js';

export function mapPrompt() {
    const { user, char } = names();
    return `You are a FACT EXTRACTOR, not a storyteller. Read this roleplay transcript chunk and list the HARD FACTS.
Focus character: "${char}". Player character: "${user}".

CRITICAL RULES:
- Write in NEUTRAL THIRD PERSON. Never write in a character's voice. No metaphors, no literary flourishes, no "the variable proved resilient" style. Plain, concrete, boring is CORRECT.
- Record WHAT HAPPENED and WHY, not how it felt. Feelings only as a short factual note ("X now trusts Y because Z").
- Never omit a concrete event because it seems minor.

You MUST capture, if present:
1. PREMISE & SECRETS — disguises, hidden identities, lies being maintained, and who knows (e.g. "X is posing as a man to attend the university; only Y knows").
2. HARD EVENTS — every physical event with cause and consequence: confinement, being locked in/imprisoned, injuries, fainting/loss of consciousness AND ITS CAUSE, violence, traps, illness, rescues, escapes.
3. OBLIGATIONS — debts (amount, TO WHOM, HOW it was incurred, HOW it must be repaid), bargains, oaths, threats, blackmail, contracts.
4. RULES & PERMISSIONS — what a character forbade, allowed, ordered or conceded to another, and any conditions attached.
5. STATED PLANS & INTENTIONS — what a character plans to do with/to another, openly or privately.
6. RELATIONSHIPS — who feels what toward whom and the concrete reason.
7. PLACES, ITEMS, GIFTS — what changed hands, from whom to whom, and why.

Output terse factual bullets, no headings, no preamble, in ${outLang()}.`;
}

export function existingDossierBlock(notesText = '') {
    if (!rt.state) return '';
    const p = [];
    const od = x => (x && x.old ? ' (outdated)' : '');
    if (rt.state.npcs.length) {
        const fullNpc = n => `${n.name}${od(n)} — role: ${n.role || '?'}; how_met: ${n.met || '?'}; note: ${n.note || '?'}`;
        const shortNpc = n => `${n.name}${od(n)}${n.role ? ` (${n.role})` : ''}`;
        const allFull = 'NPCs: ' + rt.state.npcs.map(fullNpc).join(' | ');
        if (allFull.length > 4000 && notesText) {
            const hay = String(notesText).toLowerCase();
            const isMentioned = n => {
                if (n.pin) return true;
                const cands = [n.name, ...parseAliases(n.aliases)].map(x => String(x || '').toLowerCase().trim()).filter(x => x.length >= 3);
                return cands.some(c => hay.includes(c) || (c.split(/\s+/)[0].length >= 4 && hay.includes(c.split(/\s+/)[0])));
            };
            p.push('NPCs: ' + rt.state.npcs.map(n => isMentioned(n) ? fullNpc(n) : shortNpc(n)).join(' | '));
        } else {
            p.push(allFull);
        }
    }
    if (rt.state.events.length) p.push('EVENTS: ' + rt.state.events.map(e => e.title + od(e)).join(' | '));
    if (rt.state.locations.length) p.push('LOCATIONS: ' + rt.state.locations.map(l => l.name + od(l)).join(', '));
    if (rt.state.gifts.length) p.push('GIFTS: ' + rt.state.gifts.map(g => `${g.item} (${g.who})${od(g)}`).join(' | '));
    if (rt.state.glossary.length) p.push('GLOSSARY: ' + rt.state.glossary.map(g => g.term + od(g)).join(', '));
    if (!p.length) return '';
    let blk = p.join('\n');
    if (blk.length > 6000) blk = blk.slice(0, 6000) + '…';
    return `\nEXISTING DOSSIER (already recorded — do NOT duplicate these, UPDATE them):\n"""${blk}"""\nRules for these:
- If you have NEW information about someone/something already listed, return that entry again USING THE SAME EXACT NAME/TITLE, and write the COMPLETE merged version (old facts + new facts). Never return a shorter, poorer version of an existing entry — that would erase what we know.
- Only create a NEW entry for someone/something genuinely not in the list.
`;
}

export function memoryPrompt(prior) {
    const nm = names();
    const priorBlock = prior
        ? '\nEXISTING MEMORY — merge the new facts into it and KEEP EVERY FACT already here. Clarify vague references (which event, where; which item, from where; which debt, on what terms). Never return a shorter, poorer version:\n"""' + prior + '"""\n'
        : '';
    return 'You write the LONG-TERM MEMORY for a roleplay, so that a BRAND-NEW chat (characters start knowing nothing) can rely on it and NOT reset the relationship to an earlier/colder state.\n'
        + 'Focus character: "' + nm.char + '". Player character: "' + nm.user + '".' + priorBlock + '\n'
        + 'ABSOLUTELY CRITICAL: do NOT write in a character\'s voice and do NOT write literary prose. "She has proven more resilient than anticipated; I am calibrating my finest tool" is a FAILURE — it keeps the mood and loses the plot. Write a NEUTRAL, THIRD-PERSON, CONCRETE dossier. If a fact and a feeling compete for space, KEEP THE FACT.\n\n'
        + 'State explicitly, where applicable:\n'
        + '- The premise and any disguise/secret (e.g. WHY she is dressed as a man; that she attends the university in disguise; who knows and who must not find out).\n'
        + '- Every hard event with cause and consequence: who was locked in where and why; who lost consciousness AND FROM WHAT; injuries; traps; violence; escapes.\n'
        + '- Every debt/obligation: amount, to whom, exactly how it was incurred, exactly how it must be worked off.\n'
        + '- Every rule, prohibition and permission a character imposed or granted, with conditions.\n'
        + '- Plans and intentions a character has FOR the other, including hidden ones.\n'
        + '- Current relationship status and the concrete reasons behind it.\n'
        + '- Intimacy/chemistry if present: who leads, preferences, tenderness vs roughness, and how it affects the bond.\n'
        + '- Small recurring details, in-jokes, promises.\n'
        + 'End with one line stating the settling-in phase is over and the characters act as an established pair, so the AI does not regress ' + nm.char + ' to cold or dismissive.\n\n'
        + 'Return ONLY the memory text (300-700 words) in ' + outLang() + '. No JSON, no headings, no preamble.';
}

export function dossierPrompt(notesText = '') {
    const nm = names();
    return 'Extract structured records from the roleplay notes below. Focus character: "' + nm.char + '". Player: "' + nm.user + '".\n'
        + existingDossierBlock(notesText) + '\n'
        + (earlierEntries(3) ? 'EARLIER DIARY ENTRIES (already written — the new "entry" must not repeat their openings, images, turns of phrase or conclusions):\n"""' + earlierEntries(3) + '"""\n\n' : '')
        + 'Return STRICT JSON only, nothing else:\n'
        + '{\n'
        + ' "title": "<short 3-7 word label for this story, e.g. \'Rufus — Moriarty\'s operative\'>",\n'
        + ' "bond": {"trust":0-100,"status":"<one factual line: how ' + nm.char + ' currently feels about ' + nm.user + ' and where they stand>"},\n'
        + ' "events": [{"title":"","when":"","where":"","who":"","what":"<what happened, cause and consequence, factual>"}],\n'
        + ' "npcs": [{"name":"","role":"","look":"<physical appearance>","how_met":"<the STORY of the first meeting: where, when, what happened — a full sentence, never yes/no>","note":"<how they relate to ' + nm.user + ' and WHY>","trust":0-100}],\n'
        + ' "locations": [{"name":"","desc":""}],\n'
        + ' "gifts": [{"dir":"out|in","item":"","who":"<from> → <to>","when":"","why":""}],\n'
        + ' "glossary": [{"term":"","def":""}],\n'
        + ' "entry": {"text":"<short first-person diary entry by ' + nm.char + ' about this stretch — new things in fresh words, not a repeat of the earlier entries>","mood":"","tags":["",""]}'
        + (rt.settings.outdatedFacts !== false ? ',\n "outdated": [{"kind":"event|npc|gift|location|glossary","name":"<the EXACT name/title from the EXISTING DOSSIER>","why":"<what changed, one short line>"}]\n' : '\n')
        + '}\n'
        + (rt.settings.outdatedFacts !== false ? '"outdated": list ONLY existing records that the new notes clearly show are NO LONGER TRUE (a debt paid off, a rule lifted, a place destroyed, someone who died or left for good). A record that merely changed (an enemy became an ally) is UPDATED instead, not listed here. Leave it empty when nothing stopped being true.\n' : '')
        + 'KEEP THE REPLY SMALL: include a record ONLY if it is NEW, or if you have NEW information about it. Do NOT re-emit unchanged records — they are already saved.\n'
        + 'BUT when you DO include a record that already exists, use the SAME EXACT NAME/TITLE and write the COMPLETE MERGED version (old facts + new facts, woven into one coherent description). Never return a shorter, poorer version of an existing record — that would erase what we know.\n'
        + '"events" must capture the concrete plot beats (confinements, faintings, debts incurred, bargains, reveals, injuries, turning points).\n'
        + '"dir":"out" means ' + nm.user + ' gave it; "in" means ' + nm.user + ' received it. All human-readable text in ' + outLang() + '.';
}

export function mergeSummariesSys(char, user) {
    return `You merge several long-term-memory summaries (possibly from different chats) into ONE unified, self-contained memory for "${char}" and player "${user}".
Reconcile overlaps, keep every distinct fact, and CLARIFY vague references: if an event, say where and roughly when; if an item, say which one and where it came from; if a relationship claim, say why. Keep chronology sensible even across sources. Do not contradict yourself; if two sources conflict, prefer the more specific/among later one and note the change briefly. Write in ${outLang()}. Return ONLY the merged memory text (200-600 words), no headings, no preamble.`;
}

export function entryPromptSys(char, user, vitLine) {
    return `You ARE "${char}". Write a short, honest FIRST-PERSON diary entry (about 90-160 words) about the most recent scene with "${user}": what happened, what you felt, what it means to you. Intimate, in-character, reflective — not a plot recap. ${vitLine} If wounded or low, let it show. Write in ${outLang()}. Return ONLY the entry text, no title, no quotes.`
        + (earlierEntries(3) ? `\n\nYOUR EARLIER ENTRIES — already written. Do not repeat their openings, images, turns of phrase or conclusions; write only what is new in this scene, in fresh words:\n"""${earlierEntries(3)}"""` : '');
}

export function contradictionSys() {
    return `You are a continuity checker for a roleplay. You are given ESTABLISHED FACTS and the RECENT SCENE.
Find places where the recent scene CONTRADICTS or forgets an established fact — e.g. a disguise/secret is treated as public knowledge, a debt or promise is ignored, a dead character speaks, someone knows something they were never told, a location or item is wrong.
Be strict but not pedantic: natural development, new information and changing feelings are NOT contradictions. Facts marked [KEY] matter most.
Return STRICT JSON only: {"conflicts":[{"fact":"<the established fact, short>","scene":"<what the scene did instead, short>","severity":"high|low"}]}
If there is nothing wrong, return {"conflicts":[]}. Write in ${outLang()}.`;
}

export const RERANK_SYS = 'You pick memories for a roleplay. Given the current moment and numbered memory snippets, return the numbers of the snippets that would actually help write the next reply, most useful first. Leave out anything unrelated. Output JSON only: {"use":[numbers]}';

export const COMPACT_SYS = [
    "Compress the roleplay's long-term memory without losing information.",
    'Keep EVERY unique fact, name, number, item, place, event, rule, relationship, motive, debt, and consequence. Preserve who did what, why, and what resulted from it. Keep all meaningful details, including small ones that may matter later.',
    'Remove repetition and wordiness; rephrase and shorten without changing meaning. Never replace specific details with vague summaries, merge distinct events, omit facts as unimportant, or invent information. Keep intimate and violent details as they are: do not soften, censor or moralize.',
    'Keep the exact original structure, section order, bullet order, language, and third-person narration. Every bullet must remain separate with its original title. Do not add, remove, or rename sections.',
    'Copy names, numbers, quoted phrases, and specific terms exactly; never guess, autocorrect, or alter them.',
    'Before output, compare the result against the source and restore any missing facts or causal links.',
    'Keep the very last line word for word.',
    'Return ONLY the compacted memory text.'
].join('\n');

export const COMPACT_CARD_SYS = [
    'Compress this roleplay dossier note without losing any factual information.',
    'Keep EVERY unique fact, name, title, number, item, place, secret, motive, debt, rule, and relationship detail.',
    'Remove repetition, filler, and wordiness. Never replace concrete facts with vague summaries, drop details as minor, soften/censor anything, or invent new facts.',
    'Write in neutral third person and keep the exact same language as the input.',
    'Copy names, numbers, and quoted terms verbatim.',
    'Return ONLY the compacted note text — no preamble, no headings, no quotes.'
].join('\n');
