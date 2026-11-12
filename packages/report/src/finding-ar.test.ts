import { describe, expect, it } from 'vitest';
import { arabicTitle } from './index.js';

const ARABIC = /[ء-ي]/;

/** One real English title per rule (and per title variant), as its detector builds it, with the
 *  dynamic parts that must come through unchanged. */
const SAMPLES: Array<[ruleId: string, title: string, keep: string[]]> = [
  // pipeline/src: a change's API and login checks, one item's amount across pages
  ['api-check-failed', 'The API does not do what the change promised: Read an invoice', ['Read an invoice']],
  ['api-bad-input-server-error', 'POST /api/invoices answers a server error on bad input', ['POST /api/invoices']],
  ['api-open-without-login', 'GET /api/invoices answers without a login', ['GET /api/invoices']],
  ['api-accepts-bad-input', 'POST /api/invoices accepts bad input', ['POST /api/invoices']],
  ['auth-login-refused', 'The saved "admin" login was refused', ['"admin"']],
  ['auth-wrong-password-accepted', 'A wrong password signs in to the "admin" account', ['"admin"']],
  ['auth-page-open', 'A signed-in page opens with no login: /admin/users', ['/admin/users']],
  ['auth-session-survives', 'A page still opens after the session has ended: /invoices', ['/invoices']],
  ['auth-logout-keeps-session', 'Log out does not end the session: "admin"', ['"admin"']],
  ['auth-back-after-logout', 'Back reopens a signed-in page after logging out: /invoices', ['/invoices']],
  ['auth-role-reach', '"clerk" can open a page only "admin" reached: /admin/users', ['"clerk"', '"admin"', '/admin/users']],
  ['value-differs-across-pages', 'The same item shows a different amount on two pages: Invoice 8', ['Invoice 8']],
  ['content-broken-value', 'A page shows "undefined" where a value belongs', ['"undefined"']],
  ['form-saved-field-lost', 'Form "Save contact" on /contacts/1/edit: "Phone" is not saved', ['"Save contact"', '/contacts/1/edit', '"Phone"']],
  ['api-other-account-data', "GET /api/me shows another account's data", ['GET /api/me']],
  // detectors/src/seo.ts
  ['seo-title-missing', 'Page has no <title>', ['<title>']],
  ['seo-meta-description-missing', 'Page has no meta description', ['meta description']],
  ['seo-h1-missing', 'Page has no <h1>', ['<h1>']],
  ['seo-h1-multiple', 'Page has 3 <h1> elements (expected one)', ['3', '<h1>']],
  ['seo-structured-data-invalid', 'Structured data (JSON-LD) does not parse — search engines and AI assistants ignore it', ['JSON-LD']],
  ['seo-structured-price-mismatch', 'The price in the structured data is not shown on the page', []],
  // detectors/src/content.ts, rtl.ts
  ['content-placeholder', 'Placeholder/garbage text in production: "lorem ipsum"', ['"lorem ipsum"']],
  ['content-placeholder', 'Placeholder/garbage text in production: "{{ price }}"', ['"{{ price }}"']],
  ['rtl-dir-missing', 'Arabic page has no dir="rtl" on <html>', ['dir="rtl"', '<html>']],
  ['bidi-unisolated-run', 'Latin/number run inside Arabic text is not bidi-isolated', ['bidi']],
  // detectors/src/forms.ts
  ['sec-insecure-form-action', 'Form on an https page submits to insecure http — data is sent unencrypted', ['https', 'http']],
  ['form-no-submit', 'Form with 2 text fields has no submit button — pressing Enter may not submit it', ['2', 'Enter']],
  ['input-keyboard', 'Field "mobile" opens the wrong mobile keyboard (type=text, no inputmode)', ['"mobile"', 'type=text', 'inputmode']],
  ['input-email-not-typed', 'Email field "email" is type="text" — no format check and no email keyboard on phones', ['"email"', 'type="text"']],
  [
    'input-placeholder-only-label',
    'Field "full_name" is labelled only by its placeholder ("الاسم الكامل") — the hint disappears while typing',
    ['"full_name"', '("الاسم الكامل")'],
  ],
  ['input-no-label', 'Input "search" has no label', ['"search"', 'label']],
  // detectors/src/headers.ts
  ['sec-hsts-missing', 'Missing HSTS header on HTTPS', ['HSTS', 'HTTPS']],
  ['sec-csp-missing', 'Missing Content-Security-Policy header', ['Content-Security-Policy']],
  ['sec-nosniff-missing', 'Missing X-Content-Type-Options: nosniff', ['X-Content-Type-Options: nosniff']],
  ['sec-clickjacking', 'No clickjacking protection (X-Frame-Options or CSP frame-ancestors)', ['X-Frame-Options', 'CSP frame-ancestors']],
  ['sec-cookie-httponly', 'Session cookie is missing the HttpOnly flag', ['HttpOnly']],
  ['sec-cookie-secure', 'Session cookie is missing the Secure flag', ['Secure']],
  // detectors/src/hygiene.ts
  ['golive-noindex', 'Home page tells search engines not to index it (noindex) — often a staging leftover', ['noindex']],
  ['seo-noindex-page', 'Page is hidden from search engines (noindex) — confirm this is intended', ['noindex']],
  ['responsive-no-viewport-meta', 'No <meta name="viewport"> — the page will render zoomed-out on phones', ['<meta name="viewport">']],
  ['seo-og-missing', 'Missing social preview tags (og:title, og:image) — links shared on WhatsApp/social look bare', ['(og:title, og:image)']],
  ['seo-og-missing', 'Missing social preview tags (og:image) — links shared on WhatsApp/social look bare', ['(og:image)']],
  ['golive-staging-text', 'Page text mentions staging/test/debug — check nothing from a test environment leaked', ['staging', 'test', 'debug']],
  ['compromise-cryptominer', 'Site may be hacked: a cryptocurrency-miner script is loaded', []],
  ['compromise-hidden-spam-links', 'Site may be hacked: hidden spam links injected into the page', []],
  // browser/src/console-net.ts
  ['js-uncaught-error', "Uncaught JavaScript error: TypeError: Cannot read properties of undefined (reading 'map')", ['JavaScript', "TypeError: Cannot read properties of undefined (reading 'map')"]],
  ['js-third-party-error', 'Third-party script error (pagead2.googlesyndication.com): Uncaught (in promise) undefined', ['pagead2.googlesyndication.com', 'Uncaught (in promise) undefined']],
  ['js-third-party-error', 'Third-party script error (an embedded frame): ad frame broke', ['إطار مضمَّن', 'ad frame broke']],
  ['net-4xx', 'First-party resource failed (404): https://shop.example.sa/assets/app.js', ['(404)', 'https://shop.example.sa/assets/app.js']],
  ['net-4xx', 'Third-party resource failed (410): https://cdn.example.com/widget.js', ['(410)', 'https://cdn.example.com/widget.js']],
  ['net-5xx', 'First-party resource failed (502): https://shop.example.sa/api/cart', ['(502)', 'https://shop.example.sa/api/cart']],
  ['net-5xx', 'Third-party resource failed (503): https://maps.example.com/tiles/:token', ['(503)', 'https://maps.example.com/tiles/:token']],
  ['sec-mixed-content', 'Mixed content: 3 resource(s) loaded over insecure http on an https page', ['3', 'http', 'https']],
  // browser/src/perf.ts
  ['perf-lcp-poor', 'Main content is slow to appear (LCP over 4 s, lab)', ['LCP', '4']],
  ['perf-lcp-needs-improvement', 'Main content could appear faster (LCP over 2.5 s, lab)', ['LCP', '2.5']],
  ['perf-cls-poor', 'Layout jumps while loading (CLS over 0.25, lab)', ['CLS', '0.25']],
  ['perf-cls-needs-improvement', 'Some layout shift while loading (CLS over 0.1, lab)', ['CLS', '0.1']],
  ['perf-ttfb-slow', 'Server responds slowly (over 1.8 s to first byte, lab)', ['1.8']],
  ['perf-page-heavy', 'Very heavy page (over 5 MB transferred)', ['5 MB']],
  ['perf-page-heavy', 'Heavy page (over 3 MB transferred)', ['3 MB']],
  ['perf-many-requests', 'Too many network requests (over 150 per page)', ['150']],
  // browser/src/conditions.ts
  ['a11y-color-contrast-dark', 'Text has too little contrast in dark mode', []],
  ['a11y-motion-ignores-reduce', 'Animations keep running when the visitor asks for less motion', []],
  ['perf-lcp-slow-4g', 'Main content appears slowly on a phone on 4G', ['4G']],
  ['sec-vulnerable-library', 'jQuery UI 1.12.1 has published security flaws', ['jQuery UI 1.12.1']],
  ['i18n-page-fails-locale', 'Page does not open for visitors with Saudi Arabic settings', []],
  ['i18n-broken-text-locale', 'Shows "NaN" to visitors with Saudi Arabic settings', ['"NaN"']],
  ['i18n-broken-text-locale', 'Shows "ليس رقم" to visitors with Saudi Arabic settings', ['"ليس رقم"']],
  ['i18n-script-error-locale', 'A script fails only for visitors with Saudi Arabic settings', []],
  ['i18n-hijri-dates-locale', 'Dates change to the Hijri calendar for visitors with Saudi Arabic settings', []],
  // browser/src/privacy.ts
  ['privacy-tracking-before-consent', 'Visitors are tracked before they answer the cookie banner', []],
  ['privacy-tracking-without-consent', 'Visitors are tracked and the site asks no cookie consent', []],
  ['privacy-policy-link-missing', 'No link to a privacy policy on the home page', []],
  // browser/src/exercise.ts, responsive.ts, resilience.ts, contrast.ts
  ['ui-dead-click', 'Control does nothing when clicked: "Add to cart"', ['"Add to cart"']],
  ['ui-error-after-click', 'Clicking "Load report" ends in an error', ['"Load report"']],
  ['list-search-misses-row', 'Search does not find a row the list shows: "Search customers"', ['"Search customers"']],
  ['list-search-does-nothing', 'Searching the list does not narrow it: "ابحث عن عميل"', ['"ابحث عن عميل"']],
  ['responsive-overflow', 'Page scrolls sideways on phones', []],
  ['responsive-overflow', 'Page scrolls sideways on tablets', []],
  ['responsive-overflow', 'Page scrolls sideways on desktop screens', []],
  ['layout-text-overlap', 'Text is drawn over other text on phones', []],
  ['engine-controls-missing', 'Buttons and links Chrome shows are missing in Firefox', ['Chrome', 'Firefox']],
  ['layout-text-overlap', 'Text is drawn over other text on desktop screens', []],
  ['ui-stuck-loading', 'A loading indicator never goes away', []],
  ['ui-page-wont-scroll', 'The page does not scroll', []],
  ['ui-back-button-trapped', 'The Back button does not leave the page', []],
  ['ui-scroll-jumps-back', 'The page jumps back to the top after scrolling', []],
  ['time-shown-in-utc', 'Times are shown in UTC, not in the visitor’s time', []],
  ['engine-looks-different', 'The page looks different in Safari (WebKit) than in Chrome', ['Safari (WebKit)', 'Chrome']],
  ['media-wont-play', 'A video does not play', []],
  ['media-wont-play', 'A sound file does not play', []],
  ['media-autoplay-not-muted', 'A video set to play by itself is not muted, so browsers do not start it', []],
  ['media-embed-unavailable', 'An embedded YouTube video is unavailable', ['YouTube']],
  // phones, by touch (browser/src/phone.ts, pipeline forms.ts and scan.ts)
  ['mobile-nav-missing', 'On phones the menu links are hidden and no button shows them', []],
  ['mobile-menu-wont-open', 'The menu button does nothing on phones', []],
  ['mobile-menu-covered', 'The phone menu opens behind the page', []],
  ['mobile-menu-wont-close', 'The phone menu does not close', []],
  ['mobile-carousel-no-swipe', 'A slider does not move when swiped on a phone', []],
  ['mobile-carousel-stuck', 'A slider cannot be moved on a phone', []],
  ['mobile-keyboard-hides-field', 'Form "Send" on /contact: the phone keyboard hides "Email"', ['"Send"', '/contact', '"Email"']],
  ['mobile-keyboard-hides-submit', 'Form "Save" on /app/notes: with the phone keyboard open, the "Save" button cannot be reached', ['"Save"', '/app/notes']],
  ['mobile-form-field-unusable', 'Form "Book" on /book: "Phone number" cannot be filled in on a phone', ['"Book"', '/book', '"Phone number"']],
  ['mobile-form-cant-send', 'Form "Send" on /contact: the form cannot be sent on a phone', ['"Send"', '/contact']],
  ['mobile-form-refuses-entry', 'Form "Send" on /contact: on a phone the form marks "Phone" as wrong', ['"Send"', '/contact', '"Phone"']],
  ['mobile-login-fails', 'Logging in as "customer" fails on a phone', ['"customer"']],
  ['mobile-flow-fails', 'Recorded flow "New note" stops on a phone at step 2: Click "Add note"', ['"New note"', 'Click "Add note"']],
  ['perf-third-party-render-blocking', 'A third-party script blocks the page from showing', []],
  ['functional-breaks-without-third-party', 'The page stops working when widgets.example.net does not load', ['widgets.example.net']],
  ['a11y-contrast-non-latin', 'Low text contrast on non-Latin (e.g. Arabic) text: 2.85:1 (needs 4.5:1)', ['2.85:1', '4.5:1']],
  ['a11y-contrast-non-latin', 'Low text contrast on non-Latin (e.g. Arabic) text: 1.9:1 (needs 3:1)', ['1.9:1', '3:1']],
  // pipeline/src/site-checks.ts
  ['golive-ssl-expired', 'TLS certificate expired 5 day(s) ago', ['TLS', '5']],
  ['golive-ssl-invalid', "TLS certificate is not valid (Hostname/IP does not match certificate's altnames)", ["(Hostname/IP does not match certificate's altnames)"]],
  ['golive-ssl-expiring', 'TLS certificate expires in 12 day(s)', ['TLS', '12']],
  ['golive-not-https', 'Site is served over plain http (no encryption)', ['http']],
  ['golive-no-https-redirect', 'http:// version of the site does not redirect to https://', ['http://', 'https://']],
  ['golive-soft-404', 'Unknown URLs return 200 instead of 404 (soft 404)', ['200', '404']],
  ['golive-robots-disallow-all', 'robots.txt blocks the entire site from search engines (Disallow: /)', ['robots.txt', '(Disallow: /)']],
  ['seo-ai-crawlers-blocked', 'robots.txt shuts AI crawlers out of the whole site', ['robots.txt']],
  ['golive-no-sitemap', 'No sitemap.xml found', ['sitemap.xml']],
  ['golive-no-favicon', 'No favicon — browser tabs and bookmarks show a blank icon', ['favicon']],
  ['link-broken-internal', 'Broken internal link (404): https://shop.example.sa/ar/offers', ['(404)', 'https://shop.example.sa/ar/offers']],
  ['link-broken-external', 'Dead external link (0): https://old-partner.example.com/', ['(0)', 'https://old-partner.example.com/']],
  // pipeline/src/scan.ts (other browser engines)
  ['browser-page-fails', 'Page does not load in Safari (WebKit)', ['Safari (WebKit)']],
  ['browser-page-fails', 'Page does not load in Firefox', ['Firefox']],
  // pipeline/src/forms.ts (live form tests; the form name is `Form "<button>" on <path>`)
  ['form-script-error', 'Form "Send" on /contact: script error when sending "Complete, correct entry"', ['"Send"', '/contact', 'إدخال كامل وصحيح']],
  ['form-server-error', 'Form "إرسال" on /ar/contact: the server fails (HTTP 500) on "Empty form"', ['"إرسال"', '/ar/contact', 'HTTP 500', 'نموذج فارغ']],
  ['form-error-not-shown', 'Form "Send" on /contact: no error message when the entry is wrong ("Email: missing @/domain")', ['"Send"', '/contact', 'Email:']],
  ['form-error-not-shown', 'Form "Book" on /booking: no error message when the server refuses "Phone: letters in a phone number"', ['"Book"', '/booking', 'Phone:']],
  ['form-validation-missing', 'Form "Send" on /contact: the page does not stop "Spaces only in required fields"', ['"Send"', '/contact', 'مسافات فقط في الحقول الإلزامية']],
  ['form-invalid-accepted', 'Form "Register" on /signup: the server accepts "Age: max+1 (121)"', ['"Register"', '/signup', '"Age: max+1 (121)"']],
  ['form-optional-required', 'Form "Send" on /contact: "Company, City" is required but not marked as required', ['"Send"', '/contact', '"Company, City"']],
  ['form-valid-refused', 'Form "Send" on /contact: a correct entry is refused ("Arabic, emoji and quotes")', ['"Send"', '/contact']],
  ['form-valid-refused', 'Form "Send" on /contact: the server refuses a correct entry ("Only the required fields")', ['"Send"', '/contact', 'الحقول الإلزامية فقط']],
  ['form-submit-does-nothing', 'Form "Subscribe" on /newsletter: pressing "Subscribe" does nothing', ['"Subscribe"', '/newsletter']],
  ['form-no-confirmation', 'Form "Send" on /contact: saved, but the page does not confirm it', ['"Send"', '/contact']],
  ['form-saved-text-changed', 'Form "Add customer" on /customers: saved text comes back changed', ['"Add customer"', '/customers']],
  ['form-saved-not-found', 'Form "Add customer" on /customers: a saved entry is not at the address the site gave', ['"Add customer"', '/customers']],
  ['conc-write-errors', 'Form "Place order" on /orders: saving fails when several users send it at once', ['"Place order"', '/orders']],
  ['conc-write-duplicates', 'Form "Add member" on /members: the same entry is saved more than once when several users send it at once', ['"Add member"', '/members']],
  ['form-double-submit', 'Form "Add member" on /members: pressing "Add member" twice quickly saves the entry twice', ['"Add member"', '/members']],
  ['sec-no-login-rate-limit', 'Form "Log in" on /signin: no limit on wrong login attempts', ['"Log in"', '/signin']],
  ['sec-no-reset-rate-limit', 'Form "Send reset link" on /forgot: no limit on password-reset requests', ['"Send reset link"', '/forgot']],
  // pipeline/src/speed-history.ts
  ['perf-slower-than-usual', 'Page is slower than in earlier scans', []],
  ['perf-heavier-than-usual', 'Page is much heavier than in earlier scans', []],
  // pipeline/src/concurrency.ts
  ['conc-login-fails', 'Logging in from several places at once fails for some ("admin" account)', ['"admin"']],
  ['conc-single-session', 'Logging in again ends the other sessions of the account ("customer")', ['"customer"']],
  ['conc-errors', 'Fails when several users use it at once: Page /checkout', ['الصفحة /checkout']],
  ['conc-slow', 'Slows down sharply when several users use it at once: GET /api/products', ['GET /api/products']],
  ['conc-rate-limited', 'The site refuses requests (HTTP 429) when several users are active at once', ['HTTP 429']],
  ['conc-sessions-ended', 'Sessions ended while several users were using the site', []],
  ['flow-failed', 'Recorded flow "Buy a mug" fails at step 2: Click button "Add to cart"', ['"Buy a mug"', '2', 'Click button "Add to cart"']],
  ['change-check-failed', 'The change does not work: Export an invoice as PDF', ['Export an invoice as PDF']],
  // api-testing/src/index.ts
  ['api-slow', 'Slow API endpoint: GET /api/products', ['API', 'GET /api/products']],
  ['api-error-details', 'API error answer shows internal details: POST /api/orders', ['API', 'POST /api/orders']],
  ['api-secret-fields', 'API answer includes secret fields: GET /api/me', ['API', 'GET /api/me']],
  ['api-credential-in-url', 'Credentials sent in an API address: GET /api/search', ['API', 'GET /api/search']],
  ['api-contract-changed', 'API answer structure changed since the last scan: GET /api/cart/:id', ['API', 'GET /api/cart/:id']],
  ['api-auth-not-enforced', '/orders answers without a login that the API description requires', ['/orders', 'API']],
  ['api-spec-server-error', '/stats fails with a server error', ['/stats']],
  ['api-spec-mismatch', '/products/{id} answers differently from its API description', ['/products/{id}', 'API']],
];

/** axe-core 4.10 rules (browser/src/axe.ts): id and its English `help` text. */
const AXE_HELP: Array<[id: string, help: string]> = [
  ['accesskeys', 'accesskey attribute value should be unique'],
  ['area-alt', 'Active <area> elements must have alternate text'],
  ['aria-allowed-attr', 'Elements must only use supported ARIA attributes'],
  ['aria-allowed-role', 'ARIA role should be appropriate for the element'],
  ['aria-braille-equivalent', 'aria-braille attributes must have a non-braille equivalent'],
  ['aria-command-name', 'ARIA commands must have an accessible name'],
  ['aria-conditional-attr', "ARIA attributes must be used as specified for the element's role"],
  ['aria-deprecated-role', 'Deprecated ARIA roles must not be used'],
  ['aria-dialog-name', 'ARIA dialog and alertdialog nodes should have an accessible name'],
  ['aria-hidden-body', 'aria-hidden="true" must not be present on the document body'],
  ['aria-hidden-focus', 'ARIA hidden element must not be focusable or contain focusable elements'],
  ['aria-input-field-name', 'ARIA input fields must have an accessible name'],
  ['aria-meter-name', 'ARIA meter nodes must have an accessible name'],
  ['aria-progressbar-name', 'ARIA progressbar nodes must have an accessible name'],
  ['aria-prohibited-attr', 'Elements must only use permitted ARIA attributes'],
  ['aria-required-attr', 'Required ARIA attributes must be provided'],
  ['aria-required-children', 'Certain ARIA roles must contain particular children'],
  ['aria-required-parent', 'Certain ARIA roles must be contained by particular parents'],
  ['aria-roledescription', 'aria-roledescription must be on elements with a semantic role'],
  ['aria-roles', 'ARIA roles used must conform to valid values'],
  ['aria-text', '"role=text" should have no focusable descendants'],
  ['aria-toggle-field-name', 'ARIA toggle fields must have an accessible name'],
  ['aria-tooltip-name', 'ARIA tooltip nodes must have an accessible name'],
  ['aria-treeitem-name', 'ARIA treeitem nodes should have an accessible name'],
  ['aria-valid-attr', 'ARIA attributes must conform to valid names'],
  ['aria-valid-attr-value', 'ARIA attributes must conform to valid values'],
  ['audio-caption', '<audio> elements must have a captions track'],
  ['autocomplete-valid', 'autocomplete attribute must be used correctly'],
  ['avoid-inline-spacing', 'Inline text spacing must be adjustable with custom stylesheets'],
  ['blink', '<blink> elements are deprecated and must not be used'],
  ['button-name', 'Buttons must have discernible text'],
  ['bypass', 'Page must have means to bypass repeated blocks'],
  ['color-contrast', 'Elements must meet minimum color contrast ratio thresholds'],
  ['color-contrast-enhanced', 'Elements must meet enhanced color contrast ratio thresholds'],
  ['css-orientation-lock', 'CSS Media queries must not lock display orientation'],
  ['definition-list', '<dl> elements must only directly contain properly-ordered <dt> and <dd> groups, <script>, <template> or <div> elements'],
  ['dlitem', '<dt> and <dd> elements must be contained by a <dl>'],
  ['document-title', 'Documents must have <title> element to aid in navigation'],
  ['duplicate-id', 'id attribute value must be unique'],
  ['duplicate-id-active', 'IDs of active elements must be unique'],
  ['duplicate-id-aria', 'IDs used in ARIA and labels must be unique'],
  ['empty-heading', 'Headings should not be empty'],
  ['empty-table-header', 'Table header text should not be empty'],
  ['focus-order-semantics', 'Elements in the focus order should have an appropriate role'],
  ['form-field-multiple-labels', 'Form field must not have multiple label elements'],
  ['frame-focusable-content', 'Frames with focusable content must not have tabindex=-1'],
  ['frame-tested', 'Frames should be tested with axe-core'],
  ['frame-title', 'Frames must have an accessible name'],
  ['frame-title-unique', 'Frames must have a unique title attribute'],
  ['heading-order', 'Heading levels should only increase by one'],
  ['hidden-content', 'Hidden content on the page should be analyzed'],
  ['html-has-lang', '<html> element must have a lang attribute'],
  ['html-lang-valid', '<html> element must have a valid value for the lang attribute'],
  ['html-xml-lang-mismatch', 'HTML elements with lang and xml:lang must have the same base language'],
  ['identical-links-same-purpose', 'Links with the same name must have a similar purpose'],
  ['image-alt', 'Images must have alternate text'],
  ['image-redundant-alt', 'Alternative text of images should not be repeated as text'],
  ['input-button-name', 'Input buttons must have discernible text'],
  ['input-image-alt', 'Image buttons must have alternate text'],
  ['label', 'Form elements must have labels'],
  ['label-content-name-mismatch', 'Elements must have their visible text as part of their accessible name'],
  ['label-title-only', 'Form elements should have a visible label'],
  ['landmark-banner-is-top-level', 'Banner landmark should not be contained in another landmark'],
  ['landmark-complementary-is-top-level', 'Aside should not be contained in another landmark'],
  ['landmark-contentinfo-is-top-level', 'Contentinfo landmark should not be contained in another landmark'],
  ['landmark-main-is-top-level', 'Main landmark should not be contained in another landmark'],
  ['landmark-no-duplicate-banner', 'Document should not have more than one banner landmark'],
  ['landmark-no-duplicate-contentinfo', 'Document should not have more than one contentinfo landmark'],
  ['landmark-no-duplicate-main', 'Document should not have more than one main landmark'],
  ['landmark-one-main', 'Document should have one main landmark'],
  ['landmark-unique', 'Landmarks should have a unique role or role/label/title (i.e. accessible name) combination'],
  ['link-in-text-block', 'Links must be distinguishable without relying on color'],
  ['link-name', 'Links must have discernible text'],
  ['list', '<ul> and <ol> must only directly contain <li>, <script> or <template> elements'],
  ['listitem', '<li> elements must be contained in a <ul> or <ol>'],
  ['marquee', '<marquee> elements are deprecated and must not be used'],
  ['meta-refresh', 'Delayed refresh under 20 hours must not be used'],
  ['meta-refresh-no-exceptions', 'Delayed refresh must not be used'],
  ['meta-viewport', 'Zooming and scaling must not be disabled'],
  ['meta-viewport-large', 'Users should be able to zoom and scale the text up to 500%'],
  ['nested-interactive', 'Interactive controls must not be nested'],
  ['no-autoplay-audio', '<video> or <audio> elements must not play automatically'],
  ['object-alt', '<object> elements must have alternate text'],
  ['p-as-heading', 'Styled <p> elements must not be used as headings'],
  ['page-has-heading-one', 'Page should contain a level-one heading'],
  ['presentation-role-conflict', 'Ensure elements marked as presentational are consistently ignored'],
  ['region', 'All page content should be contained by landmarks'],
  ['role-img-alt', '[role="img"] elements must have an alternative text'],
  ['scope-attr-valid', 'scope attribute should be used correctly'],
  ['scrollable-region-focusable', 'Scrollable region must have keyboard access'],
  ['select-name', 'Select element must have an accessible name'],
  ['server-side-image-map', 'Server-side image maps must not be used'],
  ['skip-link', 'The skip-link target should exist and be focusable'],
  ['summary-name', 'Summary elements must have discernible text'],
  ['svg-img-alt', '<svg> elements with an img role must have an alternative text'],
  ['tabindex', 'Elements should not have tabindex greater than zero'],
  ['table-duplicate-name', 'Tables should not have the same summary and caption'],
  ['table-fake-caption', 'Data or header cells must not be used to give caption to a data table.'],
  ['target-size', 'All touch targets must be 24px large, or leave sufficient space'],
  ['td-has-header', 'Non-empty <td> elements in larger <table> must have an associated table header'],
  ['td-headers-attr', 'Table cells that use the headers attribute must only refer to cells in the same table'],
  ['th-has-data-cells', 'Table headers in a data table must refer to data cells'],
  ['valid-lang', 'lang attribute must have a valid value'],
  ['video-caption', '<video> elements must have captions'],
];

/** Every rule id the detectors, browser checks, pipeline and API tests emit. */
const RULE_IDS = [
  // pipeline: a change's API and login checks, one item's amount across pages
  'api-check-failed',
  'api-bad-input-server-error',
  'api-open-without-login',
  'api-accepts-bad-input',
  'auth-login-refused',
  'auth-wrong-password-accepted',
  'auth-page-open',
  'auth-session-survives',
  'auth-logout-keeps-session',
  'auth-back-after-logout',
  'auth-role-reach',
  'value-differs-across-pages',
  'content-broken-value',
  'form-saved-field-lost',
  'api-other-account-data',
  // detectors
  'seo-title-missing', 'seo-meta-description-missing', 'seo-h1-missing', 'seo-h1-multiple', 'seo-structured-data-invalid', 'seo-structured-price-mismatch',
  'content-placeholder', 'rtl-dir-missing', 'bidi-unisolated-run',
  'sec-insecure-form-action', 'form-no-submit', 'input-keyboard', 'input-email-not-typed', 'input-placeholder-only-label', 'input-no-label',
  'sec-hsts-missing', 'sec-csp-missing', 'sec-nosniff-missing', 'sec-clickjacking', 'sec-cookie-httponly', 'sec-cookie-secure',
  'golive-noindex', 'seo-noindex-page', 'responsive-no-viewport-meta', 'seo-og-missing', 'golive-staging-text', 'compromise-cryptominer', 'compromise-hidden-spam-links',
  // browser
  'js-uncaught-error', 'js-third-party-error', 'net-4xx', 'net-5xx', 'sec-mixed-content',
  'perf-lcp-poor', 'perf-lcp-needs-improvement', 'perf-cls-poor', 'perf-cls-needs-improvement', 'perf-ttfb-slow', 'perf-page-heavy', 'perf-many-requests',
  'a11y-color-contrast-dark', 'a11y-motion-ignores-reduce', 'perf-lcp-slow-4g',
  'i18n-page-fails-locale', 'i18n-broken-text-locale', 'i18n-script-error-locale', 'i18n-hijri-dates-locale',
  'sec-vulnerable-library',
  'privacy-tracking-before-consent', 'privacy-tracking-without-consent', 'privacy-policy-link-missing',
  'ui-dead-click', 'ui-error-after-click', 'list-search-misses-row', 'list-search-does-nothing', 'responsive-overflow', 'layout-text-overlap', 'engine-controls-missing', 'ui-stuck-loading', 'ui-page-wont-scroll', 'ui-scroll-jumps-back', 'ui-back-button-trapped',
  'engine-looks-different', 'time-shown-in-utc', 'media-wont-play', 'media-autoplay-not-muted', 'media-embed-unavailable',
  'mobile-nav-missing', 'mobile-menu-wont-open', 'mobile-menu-covered', 'mobile-menu-wont-close', 'mobile-carousel-no-swipe', 'mobile-carousel-stuck', 'mobile-keyboard-hides-field', 'mobile-keyboard-hides-submit',
  'mobile-form-field-unusable', 'mobile-form-cant-send', 'mobile-form-refuses-entry', 'mobile-login-fails', 'mobile-flow-fails', 'perf-third-party-render-blocking', 'functional-breaks-without-third-party', 'a11y-contrast-non-latin',
  // pipeline
  'golive-ssl-expired', 'golive-ssl-invalid', 'golive-ssl-expiring', 'golive-not-https', 'golive-no-https-redirect', 'golive-soft-404',
  'golive-robots-disallow-all', 'seo-ai-crawlers-blocked', 'golive-no-sitemap', 'golive-no-favicon', 'link-broken-internal', 'link-broken-external',
  'browser-page-fails',
  'form-script-error', 'form-server-error', 'form-error-not-shown', 'form-validation-missing', 'form-invalid-accepted', 'form-optional-required',
  'form-valid-refused', 'form-submit-does-nothing', 'form-no-confirmation', 'form-saved-text-changed', 'form-saved-not-found',
  'conc-write-errors', 'conc-write-duplicates', 'form-double-submit', 'sec-no-login-rate-limit', 'sec-no-reset-rate-limit',
  'perf-slower-than-usual', 'perf-heavier-than-usual',
  'conc-login-fails', 'conc-single-session', 'conc-errors', 'conc-slow', 'conc-rate-limited', 'conc-sessions-ended', 'flow-failed', 'change-check-failed',
  // api-testing
  'api-slow', 'api-error-details', 'api-secret-fields', 'api-credential-in-url', 'api-contract-changed', 'api-auth-not-enforced', 'api-spec-server-error', 'api-spec-mismatch',
  // axe (browser/src/axe.ts): violations and "needs review"
  ...AXE_HELP.flatMap(([id]) => [`a11y-${id}`, `a11y-review-${id}`]),
];

/** A real title for a rule id: the first sample, or the axe help text. */
function sampleTitle(ruleId: string): string | undefined {
  const sample = SAMPLES.find(([r]) => r === ruleId);
  if (sample) return sample[1];
  const review = ruleId.startsWith('a11y-review-');
  const id = ruleId.slice(review ? 'a11y-review-'.length : 'a11y-'.length);
  const help = AXE_HELP.find(([a]) => a === id)?.[1];
  return help === undefined ? undefined : review ? `Needs review: ${help}` : help;
}

describe('arabicTitle', () => {
  it.each(SAMPLES)('%s: %s', (ruleId, title, keep) => {
    const ar = arabicTitle(ruleId, title);
    expect(ar).not.toBeNull();
    expect(ar).toMatch(ARABIC);
    for (const k of keep) expect(ar).toContain(k);
  });

  it('an amount that differs on an item with no name ends without a colon', () => {
    expect(arabicTitle('value-differs-across-pages', 'The same item shows a different amount on two pages')).toMatch(/صفحتين$/);
  });

  it('every rule id has an entry', () => {
    const missing = RULE_IDS.filter((r) => {
      const title = sampleTitle(r);
      return title === undefined || arabicTitle(r, title) === null;
    });
    expect(missing).toEqual([]);
    // and every sample is for a known rule id
    expect(SAMPLES.map(([r]) => r).filter((r) => !RULE_IDS.includes(r))).toEqual([]);
  });

  it('maps axe findings by the rule id, and marks the ones to review', () => {
    expect(arabicTitle('a11y-image-alt', 'Images must have alternate text')).toBe('يجب أن يكون للصور نص بديل');
    expect(arabicTitle('a11y-color-contrast', 'Elements must meet minimum color contrast ratio thresholds')).toBe('يجب أن تحقق العناصر الحد الأدنى لنسبة تباين الألوان');
    expect(arabicTitle('a11y-review-color-contrast', 'Needs review: Elements must meet minimum color contrast ratio thresholds')).toBe(
      'بحاجة إلى مراجعة: يجب أن تحقق العناصر الحد الأدنى لنسبة تباين الألوان',
    );
    // a newer axe wording of the same rule still maps
    expect(arabicTitle('a11y-link-name', 'Links must have discernible text (updated)')).toBe('يجب أن يكون للروابط نص واضح');
    for (const [id] of AXE_HELP) {
      expect(arabicTitle(`a11y-${id}`, 'x')).toMatch(ARABIC);
      expect(arabicTitle(`a11y-review-${id}`, 'Needs review: x')).toMatch(/^بحاجة إلى مراجعة: /);
    }
  });

  it('keeps the page count of a grouped finding', () => {
    expect(arabicTitle('seo-h1-missing', 'Page has no <h1> (5 pages)')).toBe('لا يوجد عنوان <h1> في الصفحة (5 صفحات)');
    expect(arabicTitle('seo-h1-missing', 'Page has no <h1> (12 pages)')).toBe('لا يوجد عنوان <h1> في الصفحة (12 صفحة)');
    expect(arabicTitle('a11y-image-alt', 'Images must have alternate text (3 pages)')).toBe('يجب أن يكون للصور نص بديل (3 صفحات)');
  });

  it('keeps the "Intermittent" mark of a re-checked file', () => {
    const ar = arabicTitle('net-4xx', 'Intermittent: First-party resource failed (404): https://shop.example.sa/a.css (2 pages)');
    expect(ar).toBe('متقطّع: فشل تحميل مورد من الموقع نفسه (404): https://shop.example.sa/a.css (2 صفحة)');
  });

  it('counts days in Arabic and keeps the number', () => {
    expect(arabicTitle('golive-ssl-expiring', 'TLS certificate expires in 5 day(s)')).toBe('تنتهي صلاحية شهادة TLS خلال 5 أيام');
    expect(arabicTitle('golive-ssl-expiring', 'TLS certificate expires in 30 day(s)')).toBe('تنتهي صلاحية شهادة TLS خلال 30 يوم');
  });

  it('translates the form and a page target, and leaves an unknown form case as it is', () => {
    expect(arabicTitle('form-invalid-accepted', 'Form "Send" on /contact: the server accepts "Empty form"')).toBe('نموذج "Send" في /contact: الخادم يقبل "نموذج فارغ"');
    expect(arabicTitle('form-invalid-accepted', 'Form "Send" on /contact: the server accepts "Name: maxLength+1 (51)"')).toBe(
      'نموذج "Send" في /contact: الخادم يقبل "Name: maxLength+1 (51)"',
    );
    expect(arabicTitle('conc-errors', 'Fails when several users use it at once: GET /api/cart')).toBe('يفشل عند استخدام عدة مستخدمين له في آن واحد: GET /api/cart');
  });

  it('gives null for an unknown rule, a missing rule id, or a title whose shape changed', () => {
    expect(arabicTitle('no-such-rule', 'Something happened')).toBeNull();
    expect(arabicTitle(undefined, 'Page has no <title>')).toBeNull();
    expect(arabicTitle('seo-title-missing', 'The page title is missing')).toBeNull();
    expect(arabicTitle('a11y-no-such-axe-rule', 'Whatever')).toBeNull();
    expect(arabicTitle('a11y-review-no-such-axe-rule', 'Needs review: Whatever')).toBeNull();
  });
});
