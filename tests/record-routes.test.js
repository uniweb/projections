import { describe, it, expect } from 'vitest'
import { recordRoutes } from '../src/record-routes.js'

/**
 * `recordRoutes(content)` — which queries become detail pages, and the base a
 * record's URL composes onto. Asked for by a host (2026-09-12) to replace a read
 * of `page.parentSchema`, a field with two producers whose presence depended on
 * which lane published the site.
 *
 * The requirement that shapes the selection: every route it returns must be one a
 * record can actually be addressed at. A base that still holds a `:param` produces
 * a link that ranks in an index and 404s on click.
 */
const site = (pages, config = {}) => ({ pages, config })
const list = (route, as) => ({ route, fetch: { query: as, path: `/data/${as}.json`, as } })

describe('recordRoutes', () => {
  it('pairs a parametric page with its route query, at the base a record composes onto', () => {
    const content = site([
      list('/blog', 'articles'),
      { route: '/blog/:slug', parent: '/blog', isDynamic: true },
    ])
    expect(recordRoutes(content)).toMatchObject([{ name: 'articles', route: '/blog' }])
  })

  it('returns the query\'s compiled data file, so a consumer templates no filename', () => {
    const content = site([
      list('/blog', 'articles'),
      { route: '/blog/:slug', parent: '/blog', isDynamic: true },
    ])
    expect(recordRoutes(content)).toEqual([{ name: 'articles', route: '/blog', pattern: '/blog/:slug', path: '/data/articles.json' }])
  })

  it('⛔ omits `path` when the query has no compiled file — a records-service project or a remote url', () => {
    const live = site([
      { route: '/members', fetch: { query: 'members', as: 'members' } },
      { route: '/members/:slug', parent: '/members', isDynamic: true },
    ])
    expect(recordRoutes(live)).toEqual([{ name: 'members', route: '/members', pattern: '/members/:slug' }])

    // an external query: its binding carries a derived `path`, and there is no file behind it
    const external = site([
      { route: '/items', fetch: { query: 'items', path: '/data/items.json', as: 'items' } },
      { route: '/items/:id', parent: '/items', isDynamic: true },
    ])
    external.config = { ...external.config, queries: { items: { url: 'https://api.example.com/items' } } }
    expect(recordRoutes(external)).toEqual([{ name: 'items', route: '/items', pattern: '/items/:id' }])
  })

  it('a catch-all page is a record page too', () => {
    const content = site([
      list('/docs', 'guides'),
      { route: '/docs/:path*', parent: '/docs', isDynamic: true },
    ])
    expect(recordRoutes(content)).toEqual([{ name: 'guides', route: '/docs', pattern: '/docs/:path*', path: '/data/guides.json' }])
  })

  it('⛔ a page NESTED inside a parametric one contributes nothing — even when it declares its OWN query', () => {
    // ⚠️ The nested page carries its own query deliberately. Without it this case
    // passes for the wrong reason: a nested page with no query resolves no route
    // query either, so the test would stay green even if the SELECTION rule let it
    // through. Measured — an earlier version of this test did exactly that.
    const content = site([
      list('/members', 'people'),
      { route: '/members/:slug', parent: '/members', isDynamic: true },
      { route: '/members/:slug/cv', parent: '/members/:slug', isDynamic: true, fetch: { query: 'cvs', as: 'cvs' } },
    ])
    const out = recordRoutes(content)
    expect(out).toEqual([{ name: 'people', route: '/members', pattern: '/members/:slug', path: '/data/people.json' }])
    // The requirement behind the rule: a record must be addressable at what we return.
    expect(out.every((entry) => !entry.route.includes(':'))).toBe(true)
  })

  it('⛔ a parametric page nested inside a parametric one contributes nothing — its base still holds a parameter', () => {
    // `/members/:slug/:pub` ends in a parameter, so it addresses a record — but a record OF a
    // record: its URL needs the member's slug, which a publication does not carry. Its base,
    // `/members/:slug`, is no base a record's URL composes onto. Reported by a host 2026-09-12
    // (and `/blog/:slug/revisions/:rev`); returned until 2026-10-23, and dropped by the host's guard.
    const content = site([
      list('/members', 'people'),
      { route: '/members/:slug', parent: '/members', isDynamic: true },
      { route: '/members/:slug/:pub', parent: '/members/:slug', isDynamic: true, fetch: { query: 'pubs', as: 'pubs' } },
      { route: '/blog/:slug/revisions/:rev', isDynamic: true, fetch: { query: 'revisions', as: 'revisions' } },
    ])
    const out = recordRoutes(content)
    expect(out.map((entry) => entry.name)).toEqual(['people'])
    expect(out.every((entry) => !entry.route.includes(':'))).toBe(true)
  })

  it('a page that only fetches to render itself contributes nothing', () => {
    expect(recordRoutes(site([list('/', 'articles'), list('/team', 'people')]))).toEqual([])
  })

  it('reads the query from the page itself, or — for a top-level page — the site, when the parent declares none', () => {
    const own = site([
      { route: '/blog' },
      { route: '/blog/:slug', parent: '/blog', fetch: { query: 'articles', as: 'articles' } },
    ])
    expect(recordRoutes(own)).toEqual([{ name: 'articles', route: '/blog', pattern: '/blog/:slug' }])

    const fromSite = site([{ route: '/:slug' }], { fetch: { query: 'articles', as: 'articles' } })
    expect(recordRoutes(fromSite)).toEqual([{ name: 'articles', route: '/', pattern: '/:slug' }])

    // ⛔ the site's binding is no deeper page's route query (ruled 2026-09-13)
    const deeper = site(
      [{ route: '/blog' }, { route: '/blog/:slug', parent: '/blog' }],
      { fetch: { query: 'articles', as: 'articles' } }
    )
    expect(recordRoutes(deeper)).toEqual([])
  })

  it('reads the key a page\'s own sections share when no level declares one', () => {
    const content = site([
      { route: '/blog' },
      {
        route: '/blog/:slug',
        parent: '/blog',
        sections: [{ fetch: { query: 'articles', as: 'articles' } }, { fetch: { query: 'articles', as: 'articles' } }],
      },
    ])
    expect(recordRoutes(content)).toEqual([{ name: 'articles', route: '/blog', pattern: '/blog/:slug' }])
  })

  it('one entry per query — the first parametric page in page order wins', () => {
    const content = site([
      list('/blog', 'articles'),
      { route: '/blog/:slug', parent: '/blog', isDynamic: true },
      list('/news', 'articles'),
      { route: '/news/:slug', parent: '/news', isDynamic: true },
    ])
    expect(recordRoutes(content)).toEqual([{ name: 'articles', route: '/blog', pattern: '/blog/:slug', path: '/data/articles.json' }])
  })

  // ⛔ Until 2026-12-26 an entry was named by the key its page has the records under, so a page that gives
  // its query a key of its own (`as`) named a query the site doesn't have: nothing found its records.
  it('⛔ an entry is named by its query, whatever key the page has the records under', () => {
    const queries = { people: { schema: '@/person', where: { nick: ':slug' } }, staff: { schema: '@/person' } }
    const listing = (route, query, as) => [
      { route, fetch: { query, as, path: `/data/${query}.json` } },
      { route: `${route}/:slug`, parent: route, isDynamic: true },
    ]
    expect(recordRoutes(site(listing('/people', 'people', 'person'), { queries }))).toEqual([
      { name: 'people', route: '/people', pattern: '/people/:slug', path: '/data/people.json', field: 'nick' },
    ])
    // Two queries under one key are two entries: until then the second had none.
    const both = [...listing('/people', 'people', 'person'), ...listing('/staff', 'staff', 'person')]
    expect(recordRoutes(site(both, { queries })).map(({ name, route }) => [name, route])).toEqual([['people', '/people'], ['staff', '/staff']])
    // One query under two keys is one entry, at its first page, as its links are (`recordPages`).
    const twice = [...listing('/people', 'people', 'people'), ...listing('/team', 'people', 'team')]
    expect(recordRoutes(site(twice, { queries })).map(({ name, route }) => [name, route])).toEqual([['people', '/people']])
  })

  it('CONTROL — a fetch with no query, only an address, is named by its key', () => {
    const page = { route: '/books/:slug', isDynamic: true, fetch: { path: '/data/shelf.json', as: 'books' } }
    // …and takes nothing from a query that happens to have that name
    expect(recordRoutes(site([page], { queries: { books: { where: { isbn: ':slug' } } } }))).toEqual([
      { name: 'books', route: '/books', pattern: '/books/:slug', path: '/data/shelf.json' },
    ])
  })

  it('a root-level parametric page composes onto /', () => {
    const content = site([{ route: '/:slug', fetch: { query: 'pages', as: 'pages' } }])
    expect(recordRoutes(content)).toEqual([{ name: 'pages', route: '/', pattern: '/:slug' }])
  })

  it('no pages, no content, nothing parametric — an empty list, never a throw', () => {
    expect(recordRoutes(undefined)).toEqual([])
    expect(recordRoutes({})).toEqual([])
    expect(recordRoutes(site([{ route: '/blog/:slug' }]))).toEqual([])
  })
})

describe('a record search entry fills its URL from the page\'s pattern (2026-09-14)', async () => {
  const { generateRecordSearchIndex } = await import('../src/search/records.js')
  const records = [
    { $name: 'river-survey', title: 'River survey', path: 'field' },
    { $name: 'welcome', title: 'Welcome', path: '' },
    { title: 'No handle' },
  ]

  // ⛔ Ruled 2026-09-27 [Diego]: a record does not carry its branch, so under `[...path]` its URL
  // is its handle alone — the one `$route` has. Until then it was `/logbook/field/river-survey`,
  // from the record's `path`; an authored `path` is the record's data, never a directory.
  it('⭐ a `[...path]` page: the record\'s URL is its handle, as `$route` has it', () => {
    const [entry] = recordRoutes(site([list('/logbook', 'logbook'), { route: '/logbook/:path*', parent: '/logbook', isDynamic: true }]))
    const index = generateRecordSearchIndex('logbook', entry, records, 'en')
    // A record with no handle fills no URL, and is left out of the index.
    expect(index.entries.map((e) => e.route)).toEqual(['/logbook/river-survey', '/logbook/welcome'])
  })

  it('a `[slug]` page — and a record\'s own `route` field is the author\'s, never its URL', () => {
    const [entry] = recordRoutes(site([list('/blog', 'articles'), { route: '/blog/:slug', parent: '/blog', isDynamic: true }]))
    const index = generateRecordSearchIndex('articles', entry, [{ $name: 'a post', title: 'A', route: 'north-trail' }], 'en')
    expect(index.entries[0].route).toBe('/blog/a%20post')
  })

  it('CONTROL — without a pattern, the older composition stands: the record\'s `route`, else `{route}/{$name}`', () => {
    const index = generateRecordSearchIndex('articles', { route: '/blog' }, [{ $name: 'x', title: 'X' }, { $name: 'y', title: 'Y', route: '/baked/y' }], 'en')
    expect(index.entries.map((e) => e.route)).toEqual(['/blog/x', '/baked/y'])
  })
})
