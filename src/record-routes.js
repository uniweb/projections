/**
 * Which of a site's queries become detail pages, and the base URL a record of each
 * is addressed at — derived from content alone.
 *
 * ⭐ **Why this is a function rather than a payload field.** A consumer that needs
 * this mapping had been reading `page.parentSchema`, a field with two producers
 * (framework's build and a backend projection), so its PRESENCE depended on which
 * lane published the site — and a field cannot fail loudly when a producer stops
 * emitting it. A function over content cannot have that problem: both lanes emit the
 * content, and a changed rule reaches every caller with the code.
 * *(Asked for by a host, 2026-09-12, for its search, `llms.txt` and per-page `.md`,
 * where a wrong base route is a link that ranks correctly and 404s on click.)*
 *
 * The rule, in two parts, each owned elsewhere so nothing is re-derived here:
 *
 *   - **which pages** — `recordRouteBase` (`@uniweb/core/route-match`): a page whose
 *     route ENDS in a parameter addresses one record; its base is the route minus
 *     that segment. A page nested inside a parametric one contributes nothing — a static
 *     one (`/members/:slug/cv`), and a parametric one (`/members/:slug/:pub`), whose base
 *     still holds a parameter no record fills — and nor does a static page;
 *   - **which query** — `routeQuery` (`@uniweb/core/fetch-config`): the page's own
 *     query, else its parent page's, else — for a top-level page — the site's, else the
 *     key its own sections share. The same rule the runtime narrows by, and named by the
 *     query, as its rule for which page a query's records link to is (`recordPages`).
 *
 * @module
 */

import { isDynamicRoute, parentRouteOf, recordRouteBase, routeFieldOf } from '@uniweb/core/route-match'
import { routeQuery, sectionFetches, siteReaches } from '@uniweb/core/fetch-config'

/**
 * @param {Object} content - a site-content payload (`{ pages, config }`)
 * @returns {Array<{ name: string, route: string, pattern: string, path?: string, field?: string }>} one
 *   entry per query that has a detail page: `name` is the query's name, which its records are asked
 *   for and filed by (`config.queries[name]`, `collectSiteRecords(...).records[name]`) and which a
 *   search result says as its `group`; `route` the base a record's URL composes onto (`{route}/{param}`),
 *   `pattern` the page's own route pattern, `path` the query's compiled data file
 *   when it has one, and `field` the record field the query binds the URL's last segment
 *   to (`where: { slug: ':slug' }`), when it binds one — else a record's URL names its `$name`.
 *
 *   ⭐ **`pattern` is the address a record's URL is FILLED from** (`fillRoutePattern`,
 *   `@uniweb/core/route-match`) — the one encoder the runtime's `$route` uses too. Added
 *   2026-09-14, when the build stopped baking a `route` into compiled records, and while a
 *   `[...path]` record's URL carried its branch (`/logbook/field/river-survey`). Since
 *   2026-09-27 a record carries no branch, and its URL under `[...path]` is `{route}/{handle}`
 *   as under `[slug]`, but `pattern` stays the one address and `fillRoutePattern` the one
 *   encoder. `generateRecordSearchIndex` reads it when handed it.
 *
 *   ⭐ **`path` is returned rather than composed from `name`.** A consumer that
 *   templates a filename out of the key is betting that the key and the compiled
 *   file's basename are the same string — true today, and a promise between two of
 *   our conventions rather than a mechanism. Returning the authored path makes the
 *   `/data/` convention ours to keep and a host's to read (2026-09-12).
 *   ⛔ **Absent when the query has no compiled file** — a records-service project, or
 *   an external query (one declaring `url:`, whose records are its address's). A
 *   consumer's static arm should read that as *no file to read*, not as a name to guess.
 *
 *   ⚖️ **One entry per query.** If two parametric pages resolve the same query, the
 *   first in page order wins — stated here so a caller never has to dedupe or depend
 *   on our page order for correctness, only for which of two duplicates it gets.
 *
 *   ⛔ Until 2026-12-26 `name` was the key the page has the records under. That is the query's name
 *   unless the page wrote another (`as: staff`), and then nothing was found by it: a host's index
 *   and `llms.txt` held none of the query's records, a static build lost the query's `scope`,
 *   `limit` and `search:`, and a search of one entity type left them out. Two queries under one key
 *   were one entry, the second's records in none. A fetch with no query, only an address, has its key.
 */
export function recordRoutes(content) {
  const pages = Array.isArray(content?.pages) ? content.pages : []
  const byRoute = new Map()
  for (const page of pages) {
    if (page?.route && !byRoute.has(page.route)) byRoute.set(page.route, page)
  }
  const has = (route) => byRoute.has(route)
  const siteFetch = content?.config?.fetch ?? null

  const out = []
  const seen = new Set()
  for (const page of pages) {
    if (!page?.route) continue
    const base = recordRouteBase(page.route)
    if (base === null) continue
    // ⛔ A base that still holds a parameter — `/members/:slug` for `/members/:slug/:pub` — is no
    // base a record's URL composes onto: the page addresses a record OF a record, and the record
    // names its own segment, never its parent's. Reported by a host 2026-09-12; returned until
    // 2026-10-23, when that host was still dropping it with a guard of its own.
    if (isDynamicRoute(base)) continue
    const parentRoute = parentRouteOf(page.route, { declared: page.parent ?? null, has })
    const parent = parentRoute ? byRoute.get(parentRoute) : null
    const query = routeQuery({
      page: page.fetch,
      parent: parent?.fetch,
      // the site's binding is a route query for a top-level page only (`siteReaches`)
      site: siteReaches(parent) ? siteFetch : null,
      sections: sectionFetches(page.sections),
    })
    const name = query?.config?.query || query?.key
    if (!name || seen.has(name)) continue
    seen.add(name)
    const saved = content?.config?.queries?.[query.config?.query]
    // A binding carries its compiled file's address even when its query is external;
    // an external query has no file, so none is handed out.
    const path = typeof saved?.url === 'string' ? null : query.config?.path
    const entry = { name, route: base, pattern: page.route }
    // The field the query binds the URL's last segment to, when it binds one (`routeFieldOf`) —
    // what a record's URL is filled from in place of its `$name`.
    const field = routeFieldOf(saved)
    if (field) entry.field = field
    out.push(typeof path === 'string' && path ? { ...entry, path } : entry)
  }
  return out
}
