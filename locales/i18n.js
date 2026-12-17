import en from './en.js';
import ru from './ru.js';

export const LANGUAGES = ['en', 'ru'];
export const I18N = { en, ru };

export function translate(lang, key, vars) {
    const l = lang === 'ru' ? 'ru' : 'en';
    let str = (I18N[l] && I18N[l][key] !== undefined) ? I18N[l][key] : (I18N.en[key] !== undefined ? I18N.en[key] : key);
    if (vars) for (const k in vars) str = str.split('{' + k + '}').join(vars[k]);
    return str;
}
