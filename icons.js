/* ============================================================ ICONS */
export function I(p, w) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w || 1.6}" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`; }

export const G = {
    book: '<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h11"/>',
    user: '<circle cx="12" cy="9" r="4"/><path d="M5 20c0-3.9 3.1-6 7-6s7 2.1 7 6"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
    gift: '<path d="M4 9h16v11H4zM4 9l1-4h14l1 4M12 5v15"/>',
    gloss: '<path d="M4 5h16M4 12h16M4 19h10"/>',
    heart: '<path d="M12 21s-7-4.6-9-9C1.5 8 3.2 5 6 5c2 0 3 1 4 2.3C11 6 12 5 14 5c2.8 0 4.5 3 3 7-2 4.4-9 9-9 9z"/>',
    spark: '<path d="M12 2l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    pin: '<path d="M12 21s-6-5-6-10a6 6 0 0 1 12 0c0 5-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
    tavern: '<path d="M4 10h16v10H4zM4 10l2-5h12l2 5M9 20v-5h6v5"/>',
    clinic: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M12 9v6M9 12h6M8 6V4h8v2"/>',
    school: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M6 10v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>',
    alley: '<path d="M6 21V6l6-3 6 3v15M9 21v-6h6v6"/>',
    roof: '<path d="M3 12l9-7 9 7M6 10v10h12V10"/>',
    key: '<circle cx="8" cy="8" r="4"/><path d="M11 11l8 8M16 16l2-2M18 18l2-2"/>',
    home: '<path d="M3 11l9-7 9 7M6 10v9h12v-9"/>'
};

export function locIconFor(name, given) {
    if (given && G[given]) return given;
    const s = String(name || '').toLowerCase();
    if (/tavern|bar|pub|inn|таверн|бар|паб/.test(s)) return 'tavern';
    if (/clinic|hospital|клиник|больниц|госпит/.test(s)) return 'clinic';
    if (/school|class|акадэм|школ|класс|универ/.test(s)) return 'school';
    if (/alley|переул|тупик/.test(s)) return 'alley';
    if (/roof|крыш/.test(s)) return 'roof';
    if (/home|house|apartment|дом|кварти/.test(s)) return 'home';
    return 'pin';
}
