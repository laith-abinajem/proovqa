import { describe, expect, it } from 'vitest';
import { arabicDetail, DETAIL_RULES } from './index.js';

const ARABIC = /[ء-ي]/;
const WHO = 'a visitor with Arabic (Saudi Arabia) browser settings in Riyadh time';

/** One real English detail per rule (and per variant), as its check builds it, with the parts that
 *  must come through unchanged. An empty keep-list with `same` means the detail is only data. */
const SAMPLES: Array<[ruleId: string, detail: string, keep: string[], same?: true]> = [
  // pipeline/src: a change's API and login checks, one item's amount across pages
  ['api-check-failed', "It answered 500, a server error.\nRequest: curl -X GET 'https://x.test/api/a'", ['500', 'curl -X GET']],
  ['api-check-failed', "It answered 200, not 201 or 202.\nRequest: curl -X POST 'https://x.test/api/a'", ['200', '201', '202', 'curl -X POST']],
  ['api-check-failed', "Its answer lacks: total, id.\nRequest: curl -X GET 'https://x.test/api/a'", ['total, id', 'curl -X GET']],
  ['api-check-failed', "Its answer is not JSON, so it lacks: total.\nRequest: curl -X GET 'https://x.test/api/a'", ['JSON', 'total']],
  ['api-bad-input-server-error', "With a malformed id it answered 500, twice. A wrong request must get a 4xx with a usable message.\nRequest: curl -X GET 'https://x.test/api/a/not-a-real-id'", ['500', '4xx', 'not-a-real-id']],
  ['api-bad-input-server-error', 'With "total" as the wrong type it answered 502 and then 400. A wrong request must get a 4xx with a usable message.\nRequest: curl -X POST \'https://x.test/api/a\'', ['"total"', '502', '400']],
  ['api-accepts-bad-input', "With an empty body it answered 201. Check whether the server should refuse this.\nRequest: curl -X POST 'https://x.test/api/a'", ['201', 'curl -X POST']],
  ['api-open-without-login', "Signed in as admin and with no login at all, it answered 200 with the same structure. If this endpoint is meant to be public, mark this as not a bug.\nRequest: curl -X GET 'https://x.test/api/a'", ['admin', '200', 'curl -X GET']],
  ['auth-login-refused', 'The site refused this test account, which signs in with a saved password. If its password did not change, the change broke signing in.', []],
  ['auth-wrong-password-accepted', 'Proov typed a wrong password into the login form once, and the site signed in.', ['Proov']],
  ['auth-page-open', 'As "admin" and with no login at all, this address shows the same page.', ['"admin"']],
  ['auth-session-survives', 'Proov removed the "admin" account\'s cookies and stored data from the browser and opened the page again.', ['"admin"']],
  ['auth-logout-keeps-session', 'After pressing Log out, /invoices still opens for this browser.', ['/invoices']],
  ['auth-back-after-logout', 'The browser shows the page again from its memory: anyone at this computer can read it. Sending Cache-Control: no-store on signed-in pages stops this.', ['Cache-Control: no-store']],
  ['auth-role-reach', 'No link led "clerk" to this page, but its address opens it. If this account is meant to see it, mark this as not a bug.', ['"clerk"']],
  ['form-saved-field-lost', 'Typed: "+12025550123". The form at the form\'s page https://x.test/contacts/1/edit shows the rest of the entry, without it.', ['+12025550123', 'https://x.test/contacts/1/edit']],
  ['api-other-account-data', "Signed in as yusuf, its answer holds \"dana@x.test\", another test account. If this account may see it, mark this as not a bug.\nRequest: curl -X GET 'https://x.test/api/me'", ['yusuf', 'dana@x.test', 'curl -X GET']],
  ['value-differs-across-pages', 'Invoice 8: 120.00 SAR on /invoices, 135.00 SAR on /invoices/8.', ['Invoice 8', '120.00 SAR', '/invoices', '135.00 SAR', '/invoices/8']],
  // data only
  ['js-uncaught-error', "Cannot read properties of undefined (reading 'map')", [], true],
  ['js-third-party-error', 'Uncaught (in promise) undefined', [], true],
  ['net-4xx', 'https://shop.example.sa/assets/app.js', [], true],
  ['net-5xx', 'https://shop.example.sa/api/cart?x=1', [], true],
  ['sec-mixed-content', 'http://shop.example.sa/a.png\nhttp://cdn.example.com/b.js', [], true],
  ['content-placeholder', 'lorem ipsum', [], true],
  ['bidi-unisolated-run', '0791234567', [], true],
  ['seo-structured-data-invalid', 'Unexpected token } in JSON at position 41', [], true],
  ['compromise-hidden-spam-links', 'https://spam.example/cheap', [], true],
  ['form-script-error', "TypeError: Cannot read properties of null (reading 'value')", [], true],
  ['a11y-image-alt', 'https://dequeuniversity.com/rules/axe/4.10/image-alt?application=axeAPI', [], true],
  ['compromise-cryptominer', 'https://coinhive.example/miner.js', [], true],
  ['compromise-cryptominer', 'inline script', []],
  // browser/src/conditions.ts
  [
    'a11y-color-contrast-dark',
    "3 element(s) pass WCAG contrast in light mode but fail it when the visitor's device is in dark mode: .note, p:nth-child(4) > a[href$=\"products\"], a[href$=\"login\"]. https://dequeuniversity.com/rules/axe/4.10/color-contrast",
    ['3', '.note, p:nth-child(4) > a[href$="products"], a[href$="login"]', 'https://dequeuniversity.com/rules/axe/4.10/color-contrast', 'WCAG'],
  ],
  [
    'a11y-motion-ignores-reduce',
    'With "reduce motion" on (an accessibility setting for people with vestibular disorders), these keep moving for over 5 s or forever: .hero-slider, #ticker. Wrap them in @media (prefers-reduced-motion: no-preference) — WCAG 2.3.3, and 2.2.2 for anything that moves longer than 5 s.',
    ['.hero-slider, #ticker', '@media (prefers-reduced-motion: no-preference)', 'WCAG 2.3.3'],
  ],
  [
    'i18n-page-fails-locale',
    `With English settings the page opens; for ${WHO} the page answered 404. Sites that pick a language or country from the browser's Accept-Language header ("ar-SA,ar") often redirect to a page that is missing.`,
    ['404', 'Accept-Language', '"ar-SA,ar"'],
  ],
  [
    'i18n-page-fails-locale',
    `With English settings the page opens; for ${WHO} page.goto: net::ERR_TOO_MANY_REDIRECTS at https://shop.example.sa/ar, then the page answered 500. Sites that pick a language or country from the browser's Accept-Language header ("ar-SA,ar") often redirect to a page that is missing.`,
    ['page.goto: net::ERR_TOO_MANY_REDIRECTS at https://shop.example.sa/ar', '500'],
  ],
  [
    'i18n-broken-text-locale',
    `"NaN" appears 1 time(s) for ${WHO} and 0 time(s) with English settings — first in span#total. A script formats or reads a date or number with the visitor's settings: with "ar-SA", numbers come out in Arabic-Indic digits (١٬٢٣٤٫٥), which parseFloat() reads as NaN, and in some browsers dates in the Hijri calendar.`,
    ['"NaN"', 'span#total', 'parseFloat()', '"ar-SA"'],
  ],
  // The wording before Chromium 151 (stored findings keep it) still reads in Arabic.
  [
    'i18n-broken-text-locale',
    `"NaN" appears 1 time(s) for ${WHO} and 0 time(s) with English settings — first in span#total. A script formats or reads a date or number with the visitor's settings: with "ar-SA", numbers come out in Arabic-Indic digits (١٬٢٣٤٫٥), which parseFloat() reads as NaN, and dates in the Hijri calendar.`,
    ['"NaN"', 'span#total', 'parseFloat()', '"ar-SA"'],
  ],
  ['i18n-script-error-locale', `On two visits as ${WHO}, and on neither of two with English settings: RangeError: Invalid time value · TypeError: x is undefined.`, ['RangeError: Invalid time value · TypeError: x is undefined']],
  [
    'i18n-hijri-dates-locale',
    `2 date(s) show in the Hijri calendar (e.g. ١٩/٥/١٤٤٨ هـ for 30 Oct 2026) for ${WHO}, and not with English settings: the page formats dates in the Hijri calendar for these settings — some browsers do so by default for "ar-SA" (Chrome 130 did; Chrome 151 shows Gregorian), and a site can ask for it. If that is not what the site means to show, format with a fixed locale and calendar — toLocaleDateString('ar-SA-u-ca-gregory-nu-latn') gives 30/10/2026.`,
    ['2', '١٩/٥/١٤٤٨ هـ', "toLocaleDateString('ar-SA-u-ca-gregory-nu-latn')", '30/10/2026'],
  ],
  ['perf-lcp-slow-4g', 'Largest contentful paint 5.2 s and 4.9 s (lab, mid-range phone on 4G: 150 ms latency, 1.6 Mbps down, 4× slower CPU; good ≤ 2.5 s, poor > 4 s).', ['5.2', '4.9', 'LCP', '4G']],
  ['perf-lcp-slow-4g', 'Largest contentful paint 6.1 s (a second measurement did not finish) (lab, mid-range phone on 4G: 150 ms latency, 1.6 Mbps down, 4× slower CPU; good ≤ 2.5 s, poor > 4 s).', ['6.1', 'LCP', '4G']],
  // browser/src/perf.ts
  ['perf-lcp-poor', 'LCP 7.5 s (lab; good ≤ 2.5 s)', ['LCP', '7.5']],
  ['perf-lcp-needs-improvement', 'LCP 2.6 s (lab; good ≤ 2.5 s)', ['LCP', '2.6']],
  ['perf-cls-poor', 'CLS 0.437 (lab; good ≤ 0.1)', ['CLS 0.437']],
  ['perf-cls-needs-improvement', 'CLS 0.154 (lab; good ≤ 0.1)', ['CLS 0.154']],
  ['perf-ttfb-slow', 'TTFB 2.3 s', ['TTFB', '2.3']],
  ['perf-page-heavy', '6.4 MB transferred', ['6.4 MB']],
  ['perf-many-requests', '168 requests', ['168']],
  // browser/src/resilience.ts
  [
    'perf-third-party-render-blocking',
    'In the page head without async or defer: scripts from cdn.example.com, widgets.example.net. While such a host is slow, visitors see a blank page; add async or defer, or load them after the page.',
    ['cdn.example.com, widgets.example.net', 'async', 'defer'],
  ],
  [
    'functional-breaks-without-third-party',
    'With requests to cdn.shopify.com cut off (as in an outage of that service), the page showed 12 characters of text and 0 controls, against 2400 and 31 normally. If cdn.shopify.com is not the platform the site runs on, load what the page needs without it, or show a fallback.',
    ['cdn.shopify.com', '12', '2400', '31'],
  ],
  // browser: responsive.ts, contrast.ts, exercise.ts
  ['layout-text-overlap', 'iPhone 15 390×844: "Summer collection" is drawn over "Free shipping today" (at 120, 48).', ['390×844', '"Summer collection"', '"Free shipping today"', '120', '48']],
  ['layout-text-overlap', 'Laptop 1280×800: "Total" is drawn over "Including taxes" (at 15, 2410); "Name" is drawn over "Status" (at 300, 90).', ['1280×800', '"Total"', '"Including taxes"', '2410', '"Name"', '"Status"']],
  ['engine-controls-missing', '4 of the 12 buttons, links and fields Chrome shows at the same size are not shown in Safari (WebKit): "Add to cart", "Checkout", "Search", "Menu".', ['4', '12', 'Safari (WebKit)', '"Add to cart"', '"Menu"']],
  ['ui-stuck-loading', 'Still showing 23 s after the page started loading: "Loading customers…", "div.spinner".', ['23', '"Loading customers…"', '"div.spinner"']],
  ['ui-page-wont-scroll', 'The page is 3087px tall in a 800px window, but neither the mouse wheel nor the End key moved it.', ['3087px', '800px', 'End']],
  // pipeline visual.ts compareLayouts (scan step 4b)
  [
    'engine-looks-different',
    "At the same screen size, 41.5% of what is on the page in Firefox has nothing like it in Chrome's picture (allowing for text drawn differently and lines that wrap elsewhere): a section missing, unstyled or laid out another way. The picture marks it.",
    ['41.5%', 'Firefox', 'Chrome'],
  ],
  // browser/src/media.ts, pipeline media-embeds.ts
  ['media-wont-play', "The page's video (video.hero) uses https://shop.test/clips/intro.mp4: the address answers HTTP 404.", ['video.hero', 'https://shop.test/clips/intro.mp4', 'HTTP 404']],
  ['media-wont-play', "The page's video (video.hero) uses https://shop.test/clips/promo.webm: the address answers with a web page (text/html, HTTP 200), not the video.", ['video.hero', 'text/html', 'HTTP 200']],
  ['media-wont-play', "The page's sound file (audio.jingle) uses https://shop.test/a.wav: the browser could not play it — error 4: the address or the format is not supported (it says it plays audio/wav).", ['audio.jingle', 'audio/wav']],
  ['media-autoplay-not-muted', 'video.bg has autoplay but is not muted. Chrome, Safari and Firefox start a video by itself only when it is muted, until the visitor has used the site; add muted (and playsinline for iPhones).', ['video.bg', 'Chrome', 'Safari', 'Firefox', 'muted', 'playsinline', 'iPhone']],
  ['media-embed-unavailable', 'The page embeds the YouTube video abcdefghijk (https://www.youtube.com/embed/abcdefghijk); YouTube answers HTTP 401 for it: the video is private, or its owner turned off embedding. Visitors see "Video unavailable" in its place.', ['abcdefghijk', 'HTTP 401', '"Video unavailable"', 'YouTube']],
  ['media-embed-unavailable', 'The page embeds the Vimeo video 123 (https://player.vimeo.com/video/123); Vimeo answers HTTP 404 for it: the video was deleted or made private. Visitors see "Video unavailable" in its place.', ['Vimeo', 'HTTP 404']],
  // browser/src/time-zone.ts
  [
    'time-shown-in-utc',
    `"Mona Haddad — 06:00": the page's own data (li[data-starts]) says 2026-11-02T09:00:00+03:00, which is 09:00 for a visitor in Asia/Riyadh; the page shows 06:00, the UTC time (2 times like this on the page).`,
    ['"Mona Haddad — 06:00"', 'li[data-starts]', '2026-11-02T09:00:00+03:00', '09:00', 'Asia/Riyadh', '06:00', 'UTC'],
  ],
  [
    'time-shown-in-utc',
    "The page's API (/api/visits) gives 2026-11-02T06:00:00Z, which is 09:00 for a visitor in Asia/Riyadh; the page shows 06:00, the UTC time (2 times like this on the page).",
    ['/api/visits', '2026-11-02T06:00:00Z', 'Asia/Riyadh', 'UTC'],
  ],
  // browser/src/phone.ts, pipeline forms.ts and scan.ts: phones, by touch
  [
    'mobile-nav-missing',
    `On a 390px phone, 7 of the 8 links in the site's navigation are hidden ("Products", "Pricing", "About us", "Contact", "Blog" and 2 more), and Proov found no menu button at the top of the page that could show them.`,
    ['390px', '"Products"', '"Blog"'],
  ],
  [
    'mobile-menu-wont-open',
    `On a 390px phone, 4 of the 4 links in the site's navigation are hidden ("Products", "Pricing", "About us", "Contact"). Tapping "Menu", "☰" did not show them.`,
    ['390px', '"Products"', '"Menu"', '"☰"'],
  ],
  ['mobile-menu-covered', 'On a 390px phone, tapping "Menu" opens the menu, but the page stays on top of its links ("Products", "Pricing"): a tap lands on the page, not on the link.', ['"Menu"', '"Products"', '"Pricing"']],
  ['mobile-menu-wont-close', 'On a 390px phone, "Menu" opens the menu, but neither tapping it again, a close button in the menu, nor the Escape key closes it.', ['"Menu"', 'Escape']],
  ['mobile-carousel-no-swipe', 'The slider (div.swiper) shows 1 of its 5 slides on a 390px phone. Swiping across it, either way, did nothing; its "next" arrow moves it.', ['div.swiper', '390px']],
  ['mobile-carousel-no-swipe', 'The slider (div.carousel) shows 1 of its 4 slides on a 390px phone. Swiping across it, either way, did nothing; its dots move it.', ['div.carousel']],
  ['mobile-carousel-stuck', 'The slider (section#offers) shows 2 of its 12 slides on a 390px phone. Swiping across it, either way, did nothing, and it has no arrow or dot that moves it: the other slides cannot be reached.', ['section#offers', '12']],
  ['mobile-keyboard-hides-field', 'On a 390px phone with the on-screen keyboard open (300px of the screen), the field "Email", once focused, is under div.chat-bar, which stays fixed on the screen.', ['300px', '"Email"', 'div.chat-bar']],
  ['mobile-keyboard-hides-field', 'On a 390px phone with the on-screen keyboard open (300px of the screen), the field "Notes" stays out of view once focused, and scrolling does not bring it up.', ['300px', '"Notes"']],
  ['mobile-keyboard-hides-submit', 'On a 390px phone with the on-screen keyboard open (300px of the screen), the "Save" button is under footer.bottom-bar, which stays fixed on the screen.', ['"Save"', 'footer.bottom-bar']],
  ['mobile-keyboard-hides-submit', 'On a 390px phone with the on-screen keyboard open (300px of the screen), scrolling does not bring the "Save" button into view.', ['"Save"', '300px']],
  ['mobile-form-field-unusable', 'On a 390px phone Proov could not type into "Phone", "City" (hidden, covered or not editable); on a computer the same form takes the entry.', ['"Phone"', '"City"']],
  ['mobile-form-cant-send', 'On a computer the correct entry is sent. On a 390px phone the same entry was typed, but pressing "Send" did not send it: <div class="cookie-bar"> is on top of it.', ['"Send"', '<div class="cookie-bar">']],
  ['mobile-form-cant-send', 'On a computer the correct entry is sent. On a 390px phone the same entry was typed, but pressing "Send" did not send it, and nothing was sent.', ['"Send"']],
  ['mobile-form-cant-send', 'On a computer the correct entry is sent. On a 390px phone the same entry was typed, but pressing "Send" did not send it (element is outside of the viewport).', ['"Send"', 'element is outside of the viewport']],
  ['mobile-form-refuses-entry', 'The same correct entry is accepted by the form on a computer; on a 390px phone the form marks "Phone" as wrong.', ['"Phone"']],
  ['mobile-login-fails', 'The same test account logs in on a computer. On a 390px phone: The login form could not be found on the page.', ['The login form could not be found on the page.']],
  ['mobile-flow-fails', 'It runs to the end on a computer. On a 390px phone: Click "Add note": no element matches.', ['Click "Add note": no element matches.']],
  ['ui-back-button-trapped', 'Opened fresh, the page put 2 entries of its own in the browser history; pressing Back left the visitor on the same page.', ['2']],
  ['ui-back-button-trapped', 'Opened fresh, the page put 1 entry of its own in the browser history; pressing Back left the visitor on the same page.', []],
  ['ui-scroll-jumps-back', 'Scrolled down to 600px; a moment later the page was back at the top.', ['600px']],
  ['responsive-overflow', 'Small phone 320×640: page is 374px wide (widest element: body)\nAndroid 360×780: page is 412px wide (widest element: div.hero > img)', ['320×640', '374px', 'Android 360×780', '412px', 'div.hero > img']],
  [
    'a11y-contrast-non-latin',
    '"نص بتباين منخفض" — text rgb(187, 187, 187) on rgb(255, 255, 255). Standard tools (axe-core) skip contrast on text without Latin letters; Proov checks it with the WCAG formula.',
    ['"نص بتباين منخفض"', 'rgb(187, 187, 187)', 'rgb(255, 255, 255)', 'axe-core', 'WCAG'],
  ],
  ['list-search-misses-row', 'Searched "Haddad", a word from a row on the page. Before: 4 rows. After: no rows.', ['"Haddad"', '4']],
  ['list-search-misses-row', 'Searched "Haddad", a word from a row on the page. Before: 25 rows. After: 3 rows, none with "Haddad".', ['"Haddad"', '25', '3']],
  ['list-search-does-nothing', 'Searched "حداد", a word from one row. All 4 rows stayed as they were, 3 of them without "حداد".', ['"حداد"', '4', '3']],
  ['ui-error-after-click', 'The page showed: "Something went wrong. Please try again.".', ['"Something went wrong. Please try again."']],
  ['ui-error-after-click', "The site's server answered HTTP 500 for https://shop.example.sa/api/report.", ['HTTP 500', 'https://shop.example.sa/api/report']],
  ['ui-error-after-click', 'The page showed: "Failed to load". (A second try could not run: page.goto: Timeout 30000ms exceeded.)', ['"Failed to load"', 'page.goto: Timeout 30000ms exceeded']],
  ['ui-error-after-click', 'The page showed: "Failed to load customers". The site\'s server answered HTTP 503 for https://crm.example.com/api/customers.', ['"Failed to load customers"', 'HTTP 503', 'https://crm.example.com/api/customers']],
  ['ui-dead-click', 'No DOM change, navigation, network request or focus change after 2 clicks.', ['DOM']],
  ['ui-dead-click', 'Using it changed nothing on the page and sent nothing. A person should check whether it is meant to do something here.', []],
  ['ui-dead-click', 'No DOM change, navigation, network request or focus change after 2 clicks. The control has no label, so its purpose is unknown — a person should check it.', ['DOM']],
  // browser/src/libraries.ts
  [
    'sec-vulnerable-library',
    "The page runs jQuery 3.4.1 (read from the library itself), which 2 published advisories cover — fixed in 3.5.0 or later. CVE-2020-11023 (medium): passing HTML containing <option> elements from untrusted sources - even after sanitizing it - to one of jQuery's DOM manipulation methods… https://blog.jquery.com/2020/04/10/jquery-3-5-0-released/ · CVE-2020-11022 (medium): Regex in its jQuery.htmlPrefilter sometimes may introduce XSS https://blog.jquery.com/2020/04/10/jquery-3-5-0-released/. Whether a flaw can be used depends on how the site calls the library; upgrading removes the question. (Retire.js advisory data, 2026-10-29.)",
    ['jQuery 3.4.1', '3.5.0', 'CVE-2020-11023', 'CVE-2020-11022', 'Regex in its jQuery.htmlPrefilter sometimes may introduce XSS', 'https://blog.jquery.com/2020/04/10/jquery-3-5-0-released/', 'Retire.js', '2026-10-29'],
  ],
  [
    'sec-vulnerable-library',
    'The page runs Bootstrap 3.3.7 (from https://cdn.example.com/bootstrap/3.3.7/bootstrap.min.js), which 7 published advisories cover — the latest fixes are in 3.4.1, and this line is end of life, so move to a supported version. CVE-2019-8331 (medium): XSS in tooltip · advisory (low): data-target XSS · CVE-2018-14040 (medium): collapse XSS · CVE-2018-14041 (medium): scrollspy XSS · CVE-2018-14042 (medium): tooltip data-container XSS · and 2 more. Whether a flaw can be used depends on how the site calls the library; upgrading removes the question. (Retire.js advisory data, 2026-10-29.)',
    ['Bootstrap 3.3.7', 'https://cdn.example.com/bootstrap/3.3.7/bootstrap.min.js', '3.4.1', 'CVE-2019-8331', 'data-target XSS', '2'],
  ],
  // browser/src/privacy.ts
  [
    'privacy-tracking-before-consent',
    "The site asks for cookie consent (cookie notice), but before any answer it already loads trackers: Google Analytics, Meta Pixel; tracking cookies: _ga, _fbp. Load these only after the visitor accepts (or use your consent platform's blocking / Google consent mode).",
    ['Google Analytics, Meta Pixel', '_ga, _fbp', 'Google'],
  ],
  [
    'privacy-tracking-before-consent',
    "The site asks for cookie consent (OneTrust), but before any answer it already loads tracking cookies: _ga. Load these only after the visitor accepts (or use your consent platform's blocking / Google consent mode).",
    ['(OneTrust)', '_ga'],
  ],
  [
    'privacy-tracking-without-consent',
    "On the first visit, with nothing clicked, the site loads trackers: TikTok Pixel, and shows no cookie banner. Many privacy laws (the EU's among them) require consent first — check what your market's law asks.",
    ['TikTok Pixel'],
  ],
  ['privacy-policy-link-missing', 'No link to a privacy policy was found on the home page, though it loads tracking cookies: _ga. Visitors (and app stores, payment providers and ad platforms) expect one, usually in the footer.', ['_ga']],
  ['privacy-policy-link-missing', 'No link to a privacy policy was found on the home page. Visitors (and app stores, payment providers and ad platforms) expect one, usually in the footer.', []],
  // detectors
  ['seo-structured-price-mismatch', 'Structured data says 12, 15.50, and the page shows no such price. Search results and AI assistants may quote a wrong price; update the structured data with the price.', ['12, 15.50']],
  // pipeline/src/site-checks.ts
  [
    'seo-ai-crawlers-blocked',
    'Blocked entirely: GPTBot (OpenAI), ClaudeBot (Anthropic). AI assistants and AI search that rely on them cannot read — or cite — your pages. Fine if intended; otherwise remove these groups or narrow their Disallow rules.',
    ['GPTBot (OpenAI), ClaudeBot (Anthropic)', 'Disallow'],
  ],
  ['link-broken-internal', 'Linked from:\nhttps://shop.example.sa/\nhttps://shop.example.sa/about', ['https://shop.example.sa/\nhttps://shop.example.sa/about']],
  ['link-broken-internal', 'Found in sitemap', ['sitemap']],
  ['link-broken-external', 'Linked from:\nhttps://shop.example.sa/blog', ['https://shop.example.sa/blog']],
  // pipeline/src/scan.ts
  ['browser-page-fails', 'It loads in Chrome, but in Safari (WebKit) it failed twice: page.goto: Timeout 45000ms exceeded.', ['Chrome', 'Safari (WebKit)', 'page.goto: Timeout 45000ms exceeded.']],
  [
    'flow-failed',
    'Could not find button "Add to cart" on the page.\nSteps: 1. Open https://shop.example.sa/p/1 · 2. Click button "Add to cart" · 3. Type "2" into field "Quantity" · 4. Check "Added" is shown · 5. Check the address contains "/cart" · 6. Press Enter · 7. Choose "Red" in combobox "Colour"',
    ['"Add to cart"', 'https://shop.example.sa/p/1', '"2"', '"Quantity"', '"Added"', '"/cart"', 'Enter', '"Red"', '"Colour"'],
  ],
  ['flow-failed', 'The address is https://shop.example.sa/login, which does not contain "/account".\nSteps: 1. Open https://shop.example.sa/ · 2. Click #go', ['https://shop.example.sa/login', '"/account"', '#go']],
  ['flow-failed', 'locator.click: Element is outside of the viewport\nSteps: 1. Click link "Sale"', ['locator.click: Element is outside of the viewport', '"Sale"']],
  ['change-check-failed', '"Discount applied" is not shown on the page.\nSteps: 1. Click button "Apply code" · 2. Check "Discount applied" is shown', ['"Discount applied"', '"Apply code"']],
  // pipeline/src/forms.ts (judge)
  ['form-server-error', 'Entered: Email: proov+test@proovqa.com. The server answered HTTP 500. The page said: "Something went wrong.".', ['Email: proov+test@proovqa.com', 'HTTP 500', '"Something went wrong."']],
  ['form-error-not-shown', 'Entered: Enter your note: "   ". The form did not send, but no field was marked and no message appeared — a person would not know what to fix.', ['Enter your note: "   "']],
  ['form-error-not-shown', 'Entered: Email: not-an-email. The server answered HTTP 422, and the page shows nothing — the person does not learn why.', ['Email: not-an-email', 'HTTP 422']],
  [
    'form-validation-missing',
    'Entered: Your name, Message: "   ". The page sent it without a warning (Proov stopped the request; sending was off — turn on "Submit forms with test data" to check). The server may still reject it.',
    ['Your name, Message: "   "', 'Proov', 'إرسال النماذج ببيانات اختبار'],
  ],
  ['form-validation-missing', 'Entered: Phone: abc. The page sent it without a warning (Proov stopped the request; this kind of form is never sent). The server may still reject it.', ['Phone: abc']],
  [
    'form-invalid-accepted',
    'Entered: Your name, Message: "   ". The server answered HTTP 200 with no error — wrong data is saved. The page said: "Thanks — we will reply soon.".',
    ['Your name, Message: "   "', 'HTTP 200', '"Thanks — we will reply soon."'],
  ],
  ['form-invalid-accepted', 'Entered: Age: -1. The server answered with no error — wrong data is saved.', ['Age: -1']],
  ['form-optional-required', 'Left empty: Company. The form refused to send, but the field has no required mark (no * or required attribute). The page said: "Company is required".', ['Company', 'required', '"Company is required"']],
  ['form-valid-refused', 'Entered: Name, Email: Proov Test — اختبار بروف 🙂 O\'Brien & "Co". HTTP 422. The page said: "The email must be a valid email address".', ['Proov Test — اختبار بروف 🙂 O\'Brien & "Co"', 'HTTP 422', '"The email must be a valid email address"']],
  ['form-valid-refused', 'Entered: Phone: +966 50 123 4567. Marked as wrong: Phone.', ['+966 50 123 4567', 'Phone.']],
  ['form-valid-refused', 'Entered: Name: Proov. The page said: "Please choose a city".', ['Name: Proov', '"Please choose a city"']],
  ['form-submit-does-nothing', 'Entered: Email: proov+test@proovqa.com. Nothing was sent, no field was marked and no message appeared.', ['Email: proov+test@proovqa.com']],
  ['form-no-confirmation', 'The server accepted the entry, but no message, page change or update tells the person it worked.', []],
  [
    'form-saved-text-changed',
    `Typed: "Proov Test — اختبار بروف 🙂 O'Brien & "Co" c5ab1". Shown by the new entry's address https://crm.example.com/customers/7: "…O&#39;Brien &amp; &quot;Co&quot; c5ab1".`,
    [`"Proov Test — اختبار بروف 🙂 O'Brien & "Co" c5ab1"`, 'https://crm.example.com/customers/7', '"…O&#39;Brien &amp; &quot;Co&quot; c5ab1"'],
  ],
  [
    'form-saved-text-changed',
    'Typed: "Proov Test c6x". Shown by the form\'s page https://crm.example.com/customers: "Proov Test c6x?".',
    ['"Proov Test c6x"', 'https://crm.example.com/customers'],
  ],
  [
    'form-saved-not-found',
    'The site accepted the entry and named its address, but the new entry\'s address https://crm.example.com/customers/7 does not show it (looked for "Proov Test c6x").',
    ['https://crm.example.com/customers/7', '"Proov Test c6x"'],
  ],
  // pipeline/src/forms.ts: several users saving at once, and rate limits
  [
    'conc-write-errors',
    'Alone the form saved (HTTP 201). Sent by 5 sessions at the same moment, it answered HTTP 201, HTTP 500, HTTP 500, HTTP 500, no answer. Writes that fail only when they arrive together point to a lock, a deadlock or a shared resource that is not safe under parallel use.',
    ['HTTP 201', 'HTTP 500'],
  ],
  [
    'conc-write-duplicates',
    'Sent twice in a row, the site refused the same entry the second time (HTTP 409). Sent by 5 sessions at the same moment, it saved 5 of them (HTTP 201, HTTP 201, HTTP 201, HTTP 201, HTTP 201). The check for an existing entry and the save are not one step, so entries that arrive together all pass the check — a unique constraint or a transaction closes the gap.',
    ['HTTP 409', 'HTTP 201'],
  ],
  [
    'form-double-submit',
    'A double click on "Add member" sent the form twice, and both were saved (HTTP 201, HTTP 201). The site refuses the same entry sent twice in a row (HTTP 409), so the second save is a duplicate it does not mean to keep. Disable the button while the form is sending, or make saving the same entry twice harmless.',
    ['"Add member"', 'HTTP 201', 'HTTP 409'],
  ],
  ['form-double-submit', 'A double click on "Send" sent the form twice, and both were saved (HTTP 200, HTTP 200). Disable the button while the form is sending, or make saving the same entry twice harmless.', ['"Send"', 'HTTP 200']],
  [
    'sec-no-login-rate-limit',
    '15 wrong logins with a made-up account in 31 s, each from a fresh browser: every one was answered as usual (HTTP 200; slowest 0.4 s), with no "too many attempts" message, no CAPTCHA and no slowdown. Someone guessing passwords is not slowed down — limit attempts per account and per address (OWASP ASVS 2.2.1).',
    ['15', 'HTTP 200', 'CAPTCHA', 'OWASP ASVS 2.2.1'],
  ],
  [
    'sec-no-reset-rate-limit',
    '6 reset requests for one address in 12 s, each from a fresh browser: every one was answered as usual (no answer code; slowest 0.0 s), with no "too many attempts" message, no CAPTCHA and no slowdown. Anyone can flood an inbox with reset emails — limit requests per address and per sender.',
    ['6', 'CAPTCHA'],
  ],
  // pipeline/src/speed-history.ts
  ['perf-slower-than-usual', 'Largest contentful paint 4.1 s now; usually 1.9 s (median of the last 3 scan(s), lab). A one-off can be noise — if it shows again, look at what changed on this page.', ['4.1', '1.9', '3', 'LCP']],
  ['perf-heavier-than-usual', 'The page now downloads 3.2 MB; usually 850 KB (median of the last 2 scan(s)). New large images, videos or scripts are the usual cause.', ['3.2 MB', '850 KB']],
  // pipeline/src/concurrency.ts
  [
    'conc-login-fails',
    "3 of 5 logins made at the same time with the correct password failed; one login alone works. It may be the site's protection against many logins — if real customers share an account (a team, a family), they will hit it.",
    ['3', '5'],
  ],
  ['conc-single-session', 'Logging in a second time ended the first session. The site keeps one session per account — fine if intended, a surprise for people who use two devices.', []],
  ['conc-single-session', 'Logging in a second time ended the first session (after 5 logins at once, 1 still worked). The site keeps one session per account — fine if intended, a surprise for people who use two devices.', ['5', '1']],
  ['conc-errors', 'Alone it answered HTTP 200. With 5 users at the same time, 11 of 15 requests failed (401 ×11).', ['HTTP 200', '5', '11', '15', '401 ×11']],
  ['conc-errors', 'Alone it answered HTTP 200. With 10 users at the same time, 4 of 30 requests failed (503 ×2, time-out ×1, no answer ×1).', ['503 ×2', '×1']],
  ['conc-slow', 'Alone: 0.4 s. With 10 users at once: median 3.1 s, slowest 5% over 6.8 s.', ['0.4', '10', '3.1', '6.8', '5%']],
  [
    'conc-sessions-ended',
    'Sessions ended: 56 request(s) of logged-in sessions got the login page or "not allowed" (401 / 403) instead of the page, on: /account, GET /api/me. It can be the site\'s session policy (short sessions, one session per account) — or sessions lost when several users are active. Those requests are not counted as failures.'.replace(
      'Sessions ended: ',
      '',
    ),
    ['56', '(401 / 403)', '/account, GET /api/me'],
  ],
  ['conc-rate-limited', 'With 10 users at once the site answered "too many requests" on: GET /api/cart, /checkout. Rate limits protect a site; check they do not hit real customers (an office behind one address, a busy sale).', ['10', 'GET /api/cart, /checkout']],
  // api-testing/src/index.ts
  [
    'api-slow',
    "1 of 1 call(s) took longer than 1.0 s (median 1.4 s, slowest 1.4 s). Pages waiting on it: http://localhost:4400/products.\ncurl -X GET 'http://localhost:4400/api/reviews?product=all'",
    ['1.0', '1.4', 'http://localhost:4400/products', "\ncurl -X GET 'http://localhost:4400/api/reviews?product=all'"],
  ],
  [
    'api-error-details',
    "An error answer (HTTP 500) contains a database error. Internals like these help an attacker map the server; show a plain message and log the details on the server.\ncurl -X GET 'https://shop.example.sa/api/orders?id=1' -H 'Cookie: <your session cookie>'",
    ['HTTP 500', "-H 'Cookie: <your session cookie>'"],
  ],
  [
    'api-secret-fields',
    "The answer carries \"password_hash\", \"api_key\" with a value (values not recorded). The browser — and anyone who opens the developer tools — receives them; remove them from the answer.\ncurl -X GET 'https://shop.example.sa/api/me'",
    ['"password_hash", "api_key"', "curl -X GET 'https://shop.example.sa/api/me'"],
  ],
  ['api-credential-in-url', 'The address carries "token" in its query (value redacted here). Addresses end up in server logs, browser history and proxies; send it in a header or the body.', ['"token"']],
  ['api-contract-changed', 'Fields gone: items[].price, total. Type changed: id number → string. If an app or integration reads these fields, it breaks; if the change was intended, mark this as not a bug.', ['items[].price, total', 'id number → string']],
  ['api-contract-changed', 'Fields gone: a, b, c and 3 more. If an app or integration reads these fields, it breaks; if the change was intended, mark this as not a bug.', ['a, b, c', '3']],
  // api-testing/src/openapi.ts
  [
    'api-auth-not-enforced',
    "The site's API description (http://localhost:4400/openapi.json) says GET /orders/recent needs credentials; called with none, it answered 200 with 39 bytes of JSON (a list of 1). Values are not shown here.",
    ['http://localhost:4400/openapi.json', 'GET /orders/recent', '200', '39', 'JSON'],
  ],
  [
    'api-auth-not-enforced',
    "The site's API description (https://shop.example.sa/openapi.yaml) says GET /me needs credentials; called with none, it answered 200 with 88 bytes of JSON (fields: id, email, phone). Values are not shown here.",
    ['https://shop.example.sa/openapi.yaml', 'id, email, phone'],
  ],
  ['api-spec-server-error', 'A documented read (https://shop.example.sa/v3/api-docs) answered 500 and then 500 to a plain GET with no values Proov made up.', ['https://shop.example.sa/v3/api-docs', '500', 'GET']],
  [
    'api-spec-mismatch',
    'GET /products/{id} answered 200, and required field missing: price (https://shop.example.sa/openapi.json). Apps built on the description — mobile apps, partners, generated clients — read this answer wrongly.',
    ['GET /products/{id}', '200', 'price', 'https://shop.example.sa/openapi.json'],
  ],
  [
    'api-spec-mismatch',
    'GET /orders answered 200, and first item: required fields missing: name, price (https://shop.example.sa/openapi.json). Apps built on the description — mobile apps, partners, generated clients — read this answer wrongly.',
    ['name, price'],
  ],
  ['api-spec-mismatch', 'GET /orders answered 200, and the answer is an object, documented as an array (https://shop.example.sa/openapi.json). Apps built on the description — mobile apps, partners, generated clients — read this answer wrongly.', ['object', 'array']],
];

describe('arabicDetail', () => {
  it.each(SAMPLES)('%s: %s', (ruleId, detail, keep, same) => {
    const ar = arabicDetail(ruleId, detail);
    expect(ar).not.toBeNull();
    if (same) expect(ar).toBe(detail);
    else expect(ar).toMatch(ARABIC);
    for (const k of keep) expect(ar).toContain(k);
    // nothing of Proov's English sentences is left behind (the site's and the browser's words stay)
    if (!same) expect(keep.reduce((t, k) => t.split(k).join(''), ar!)).not.toMatch(/\b(?:the|and|with|which|page|server|visitor|settings)\b/);
  });

  it('every rule with an Arabic detail has a sample, and every sample is for one of them', () => {
    const sampled = new Set(SAMPLES.map(([r]) => r));
    expect(DETAIL_RULES.filter((r) => !sampled.has(r))).toEqual([]);
    expect([...sampled].filter((r) => !DETAIL_RULES.includes(r) && !r.startsWith('a11y-'))).toEqual([]);
  });

  it('keeps the note of a resource that failed only once', () => {
    expect(arabicDetail('net-4xx', 'https://shop.example.sa/a.css\nFailed while the page loaded, worked when Proov fetched it again (HTTP 200).')).toBe(
      'https://shop.example.sa/a.css\nفشل أثناء تحميل الصفحة، ونجح عندما طلبه Proov مرة أخرى (HTTP 200).',
    );
  });

  it('gives null for an unknown rule, a missing rule id, or a detail whose shape changed', () => {
    expect(arabicDetail('no-such-rule', 'Something happened')).toBeNull();
    expect(arabicDetail(undefined, 'LCP 7.5 s (lab; good ≤ 2.5 s)')).toBeNull();
    expect(arabicDetail('perf-lcp-poor', 'LCP was 7.5 seconds')).toBeNull();
    expect(arabicDetail('a11y-image-alt', 'Some new axe wording')).toBeNull();
    // a form reason, flow step or structure problem it does not know
    expect(arabicDetail('form-validation-missing', 'Entered: A: b. The page sent it without a warning (Proov stopped the request; a new reason). The server may still reject it.')).toBeNull();
    expect(arabicDetail('flow-failed', 'Could not find #x on the page.\nSteps: 1. Hover #x')).toBeNull();
    expect(arabicDetail('api-spec-mismatch', 'GET /a answered 200, and something new (https://s.example/openapi.json). Apps built on the description — mobile apps, partners, generated clients — read this answer wrongly.')).toBeNull();
    expect(arabicDetail('sec-vulnerable-library', 'The page runs X 1.0 (read from the library itself), which 1 published advisory covers — a new kind of advice. CVE-1 (low). Whether a flaw can be used depends on how the site calls the library; upgrading removes the question. (Retire.js advisory data, 2026-10-29.)')).toBeNull();
  });

  it('says counts and severities in Arabic', () => {
    expect(arabicDetail('i18n-broken-text-locale', SAMPLES.find(([r]) => r === 'i18n-broken-text-locale')![1])).toContain('مرة واحدة');
    expect(arabicDetail('sec-vulnerable-library', SAMPLES.find(([r]) => r === 'sec-vulnerable-library')![1])).toContain('CVE-2020-11023 (متوسطة)');
    expect(arabicDetail('responsive-overflow', 'Small phone 320×640: page is 374px wide (widest element: body)')).toBe('هاتف صغير 320×640: عرض الصفحة 374px (أعرض عنصر: body)');
  });
});
