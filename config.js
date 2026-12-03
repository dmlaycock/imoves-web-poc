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
