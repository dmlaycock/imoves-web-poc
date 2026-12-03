# Version B - retired (3 Dec 2026)

Version B was a side build of the teacher view that played videos from Cloudflare Stream
(B.1 on v0.23, 30 Oct 2026, to B.11 on v0.38, 1 Nov 2026). Its player was never written into
the master source, so the main site carried on playing from Wistia while this copy went stale.

From v0.67 the main site (the root of this repository, source `web-poc/site/` in the `imoves`
repository) plays Cloudflare Stream itself, with Wistia as the fallback. This folder now only
forwards old links to the main site. There is one line of development; do not rebuild a side copy.
