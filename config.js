// Filled in by build-page.js; the key is the project's public (read-only) key.
const SUPABASE_URL = 'https://oscnzixjjganyzjppqqb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5XkVClKKeE1nbm1lRAqB5w_TAgaRNVE';
// Which database schema to read: '' is the live public schema; a frozen demo build names its snapshot schema.
const SUPABASE_SCHEMA = '';
const LOADED_AT = '2026-12-03';
const CF = 'https://d1i2jq09uv1ah.cloudfront.net/';
// v0.67: Cloudflare Stream delivery domain for the imoves account (the video player, wistia() in app.js).
const STREAM_DOMAIN = 'customer-q4gm0gw925cd2f03.cloudflarestream.com';
// Where the R2 copies of pictures and backgrounds are served from (pic() in app.js); '' goes back to the
// old store. v0.72: the bucket's custom domain (issues log WF-004), in place of its r2.dev address.
const PICTURES_BASE = 'https://media.imoves.com';
// v0.73: the sign-in page of the previous platform, offered on the sign-in screen for anyone who has a
// problem with the new one. Remove the toggle (showLogin in auth.js) when the old platform is switched off.
const OLD_PLATFORM_LOGIN = 'https://platform.imoves.com/login';
const OLD_PLATFORM_RESET = 'https://platform.imoves.com/password/reset';   // v0.78: the sign-in card's "Forgot password?" link, as on the legacy sign-in page
const OLD_PLATFORM_HOME = 'https://platform.imoves.com/';   // v0.74: the header's "Switch to previous version" link
const UPGRADE_URL = 'https://imoves.com/pricing/';   // v0.87: where every Upgrade button and link goes until the purchase pages are rebuilt
const SITE_VERSION = '0.89';   // v0.89: this build; compared with version.txt so an open page moves to a new release
