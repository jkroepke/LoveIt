// Cookie Consent banner; the library is a classic script.
//
// With the type "info" (the default), the banner is a notice and changes nothing else.
// With "opt-in" and "opt-out", it asks the visitor, and the analytics scripts that
// layouts/_partials/assets.html made inert (script[data-cookieconsent="analytics"])
// run only while analytics are allowed: after "Allow" with "opt-in", until "Decline"
// with "opt-out". "Decline" after "Allow" stops Google Analytics on the page and
// deletes the analytics cookies. Any link to "#cookie-settings" opens the banner again.
const ANALYTICS = 'script[data-cookieconsent="analytics"]';
// Cookies of Google Analytics (_ga, _ga_<ID>, _gid, _gat...) and Yandex Metrica (_ym_...).
const ANALYTICS_COOKIES = /^(_ga|_gid|_gat|_ym)/;

function getCookie(name) {
    const prefix = `${name}=`;
    const cookie = document.cookie.split('; ').find(c => c.startsWith(prefix));
    return cookie && decodeURIComponent(cookie.slice(prefix.length));
}

// Deletes the analytics cookies on this host and on each parent domain, where
// Google Analytics sets them by default.
function deleteAnalyticsCookies() {
    const labels = location.hostname.split('.');
    const domains = [''];
    for (let i = 0; i < labels.length - 1; i++) domains.push(`; domain=.${labels.slice(i).join('.')}`);
    for (const cookie of document.cookie.split('; ')) {
        const name = cookie.split('=')[0];
        if (!ANALYTICS_COOKIES.test(name)) continue;
        for (const domain of domains) document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
    }
}

// The IDs of Google Analytics on the page, read from the URL of gtag.js.
function googleIds() {
    const ids = [];
    for (const $script of document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]')) {
        const id = new URL($script.src, location.href).searchParams.get('id');
        if (id) ids.push(id);
    }
    return ids;
}

export default function initConsent(theme) {
    const options = { ...theme.config.cookieconsent };
    const type = options.type || 'info';
    if (type === 'info') {
        cookieconsent.initialise(options);
        return;
    }

    let ran = false;
    let allowed = false;
    // Runs the inert analytics scripts once, in their order, with their attributes.
    const allow = () => {
        if (allowed) return;
        allowed = true;
        if (ran) {
            // Allowed again on the same page: Google Analytics resumes.
            for (const id of googleIds()) window[`ga-disable-${id}`] = false;
            if (typeof window.gtag === 'function') window.gtag('consent', 'update', { analytics_storage: 'granted' });
            return;
        }
        ran = true;
        for (const $inert of document.querySelectorAll(ANALYTICS)) {
            const $script = document.createElement('script');
            for (const { name, value } of $inert.attributes) {
                if (name === 'type' || name === 'data-cookieconsent') continue;
                $script.setAttribute(name === 'data-type' ? 'type' : name, value);
            }
            $script.text = $inert.text;
            $inert.replaceWith($script);
        }
    };
    const deny = () => {
        if (allowed) {
            allowed = false;
            for (const id of googleIds()) window[`ga-disable-${id}`] = true;
            if (typeof window.gtag === 'function') window.gtag('consent', 'update', { analytics_storage: 'denied' });
        }
        deleteAnalyticsCookies();
    };
    const apply = status => {
        if (status === 'allow' || (type === 'opt-out' && status !== 'deny')) allow();
        else deny();
    };

    // A "Got it!" of the notice is no consent: ask again.
    const cookie = options.cookie || {};
    const name = cookie.name || 'cookieconsent_status';
    if (getCookie(name) === 'dismiss') {
        document.cookie = `${name}=; Max-Age=0; path=${cookie.path || '/'}${cookie.domain ? `; domain=${cookie.domain}` : ''}`;
    }

    options.onStatusChange = apply;
    // Withdrawing (the revoke button or a "#cookie-settings" link) clears the choice: with
    // "opt-in", analytics stop until the visitor allows them again.
    options.onRevokeChoice = () => {
        if (type === 'opt-in') deny();
    };
    cookieconsent.initialise(options, popup => {
        apply(popup.getStatus());
        document.addEventListener('click', event => {
            const $link = event.target.closest?.('a[href$="#cookie-settings"]');
            if (!$link) return;
            event.preventDefault();
            popup.revokeChoice();
        });
    });
}
