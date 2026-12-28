/**
 * `generateRecordSearchIndex` — the entries behind a dynamic route.
 *
 * The function was exported, re-exported by `@uniweb/build`, and never called
 * by either lane, so nothing had ever fed it the shape the build actually
 * emits. Two defects were sitting in that gap, and both fail *quietly*:
 *
 *   1. The cascade file `data/{name}.json` is written as a BARE ARRAY
 *      (`writeCollectionFiles` → `JSON.stringify(items)`). Reading
 *      `recordData.items` off it yields `undefined` → an index with zero
 *      entries and no error.
 *   2. Each entry's link was recomputed as `${config.route}/${slug}` while the
 *      build had already stamped `item.route` using its own normalization — so
 *      a `route:` authored with a trailing slash produced `/blog//my-post`
 *      here and `/blog/my-post` there.
 *
 * Both produce output that ranks and renders correctly and only fails when a
 * visitor clicks, which is why they are pinned rather than left to a caller.
 */

import { describe, test, expect } from 'vitest'
import { generateRecordSearchIndex } from '../src/search/records.js'

const config = { route: '/blog', search: { fields: ['title'] } }

// Exactly what the build emits: a bare array whose records already carry
// `route`, stamped by `collectItems` when `collections[name].route` is set.
const emitted = [
  { slug: 'my-post', title: 'My Post', route: '/blog/my-post' },
  { slug: 'other', title: 'Other', route: '/blog/other' },
]

describe('the cascade shape the build actually writes', () => {
  test('reads a bare array — the emitted form', () => {
    const index = generateRecordSearchIndex('articles', config, emitted, 'en')
    expect(index.entries).toHaveLength(2)
    expect(index.entries[0].id).toBe('record:articles:my-post')
  })

  test('refuses an { items } envelope, which no lane sends any more', () => {
    expect(() => generateRecordSearchIndex('articles', config, { items: emitted }, 'en')).toThrow(/must be an array/)
  })

  test('an empty or absent collection yields no entries, not a throw', () => {
    expect(generateRecordSearchIndex('articles', config, [], 'en').entries).toEqual([])
    expect(generateRecordSearchIndex('articles', config, null, 'en').entries).toEqual([])
  })
})

describe('the link — the record’s own route wins', () => {
  test('uses item.route when the build stamped one', () => {
    const index = generateRecordSearchIndex('articles', config, emitted, 'en')
    expect(index.entries.map(e => e.route)).toEqual(['/blog/my-post', '/blog/other'])
  })

  // The divergence that motivated reading rather than recomputing: the build
  // strips the trailing slash, so composing here without stripping disagrees.
  test('never disagrees with the build over a trailing slash', () => {
    const withSlash = { ...config, route: '/blog/' }
    const index = generateRecordSearchIndex('articles', withSlash, emitted, 'en')
    expect(index.entries[0].route).toBe('/blog/my-post')

    // And when the record carries no route, the fallback normalizes the same way.
    const bare = [{ slug: 'my-post', title: 'My Post' }]
    const composed = generateRecordSearchIndex('articles', withSlash, bare, 'en')
    expect(composed.entries[0].route).toBe('/blog/my-post')
  })

  test('composes from config.route for records that arrived without one', () => {
    const bare = [{ slug: 'my-post', title: 'My Post' }]
    const index = generateRecordSearchIndex('articles', config, bare, 'en')
    expect(index.entries[0].route).toBe('/blog/my-post')
  })

  // An index lists what a visitor can open: a result with no route links nowhere, and
  // "undefined/my-post" is a link that ranks correctly, looks plausible, and 404s on click.
  test('leaves out a record when neither source can supply a route', () => {
    const bare = [{ slug: 'my-post', title: 'My Post' }, { slug: 'other', title: 'Other', route: '/notes/other' }]
    const index = generateRecordSearchIndex('articles', { search: {} }, bare, 'en')
    expect(index.entries.map((e) => e.id)).toEqual(['record:articles:other'])
    expect(JSON.stringify(index)).not.toContain('undefined')
  })

  // ⛔ A base that still holds a parameter is no address for one record: `/blog/:slug` + a
  // handle is `/blog/:slug/hello`, a link that ranks and 404s. Measured by a host on a site's
  // declared `config.queries` — the arm `recordRoutes` does not reach — 2026-10-23.
  test('leaves out a record when the declared base or pattern still holds a parameter', () => {
    const bare = [{ $name: 'hello', title: 'Hello' }]
    const declaredBase = generateRecordSearchIndex('posts', { route: '/blog/:slug' }, bare, 'en')
    expect(declaredBase.entries).toEqual([])
    const nestedPattern = generateRecordSearchIndex('pubs', { pattern: '/members/:slug/:pub' }, bare, 'en')
    expect(nestedPattern.entries).toEqual([])
    // CONTROL: a pattern whose base is plain fills as before.
    const plain = generateRecordSearchIndex('posts', { pattern: '/blog/:slug' }, bare, 'en')
    expect(plain.entries[0].route).toBe('/blog/hello')
  })
})

/**
 * ⛔ A live record carries its handle as `$name` and no `slug`. Until 2026-09-14 the
 * handle was read from `slug` alone, so on a live lane every entry shared ONE id
 * (`record:members:`) and, with no `pattern`, one route (`/members/`) — measured
 * against records shaped exactly like these. A `pattern` repaired the route and could
 * not repair the id, which is built from the same handle.
 */
describe('one entry for an address', () => {
  // A page's URL names one record, so two records that hold the value it names are one page: a sample
  // published with the site and kept on its backend too, or a field that repeats.
  const courses = { route: '/courses', pattern: '/courses/:slug' }
  const listed = (config, records) => generateRecordSearchIndex('courses', config, records, 'en').entries.map((e) => [e.route, e.title])

  test('two records with one handle are listed once, the first of them', () => {
    const records = [
      { $uuid: 'u1', $name: 'open-water', title: 'Open Water' },
      { $uuid: 'u2', $name: 'deep', title: 'Deep' },
      { $uuid: 'u3', $name: 'open-water', title: 'Open Water, the other copy' },
    ]
    expect(listed(courses, records)).toEqual([['/courses/open-water', 'Open Water'], ['/courses/deep', 'Deep']])
  })

  test('and two that hold the same value of the field the URL names, whatever their handles', () => {
    const records = [
      { $uuid: 'u1', $name: 'open-water', id: 'open-water', title: 'Open Water' },
      { $uuid: 'u2', $name: 'open-water-2', id: 'open-water', title: 'Open Water, the other copy' },
    ]
    expect(listed({ ...courses, field: 'id' }, records)).toEqual([['/courses/open-water', 'Open Water']])
  })

  test('CONTROL — records that share a title and not an address are all listed', () => {
    const records = [
      { $uuid: 'u1', $name: 'civic-1', title: '2024 Honda Civic EX' },
      { $uuid: 'u2', $name: 'civic-2', title: '2024 Honda Civic EX' },
    ]
    const { entries } = generateRecordSearchIndex('inventory', { route: '/inventory', pattern: '/inventory/:slug' }, records, 'en')
    expect(entries.map((e) => e.route)).toEqual(['/inventory/civic-1', '/inventory/civic-2'])
  })
})

describe('a live record — its handle is `$name`', () => {
  const live = [
    { $uuid: 'u1', $name: 'alice', name: 'Alice Nguyen' },
    { $uuid: 'u2', $name: 'bob', name: 'Bob Stone' },
  ]

  test('each record keeps its own id and, with no `pattern`, its own route', () => {
    const { entries } = generateRecordSearchIndex('members', { route: '/members' }, live, 'en')
    expect(entries.map((e) => e.id)).toEqual(['record:members:alice', 'record:members:bob'])
    expect(entries.map((e) => e.route)).toEqual(['/members/alice', '/members/bob'])
  })

  test('with a `pattern` the id carries the handle too — not only the route', () => {
    const cfg = { route: '/members', pattern: '/members/:slug' }
    const { entries } = generateRecordSearchIndex('members', cfg, live, 'en')
    expect(entries.map((e) => [e.id, e.route])).toEqual([
      ['record:members:alice', '/members/alice'],
      ['record:members:bob', '/members/bob'],
    ])
  })

  // What a public query answers: no folder of the site's places the record, so it has no `$name`.
  test('a record with no `$name` keeps an id of its own, its `$uuid`, whatever its title', () => {
    const cfg = { route: '/articles', pattern: '/articles/:uuid' }
    const answered = [{ $uuid: 'u1', title: 'Editorial' }, { $uuid: 'u2', title: 'Editorial' }, { $uuid: 'u3', headline: 'No title' }]
    const ids = (records) => generateRecordSearchIndex('articles', cfg, records, 'en').entries.map((e) => e.id)
    expect(ids(answered)).toEqual(['record:articles:u1', 'record:articles:u2', 'record:articles:u3'])
    expect(ids(answered.map(({ $uuid, ...brief }) => ({ $uuid, brief })))).toEqual(ids(answered))
  })

  test('CONTROL — a record of neither, from an address elsewhere, is still told by its `id`', () => {
    const { entries } = generateRecordSearchIndex('posts', { route: '/posts' }, [{ id: 7, title: 'Editorial' }], 'en')
    expect(entries[0].id).toBe('record:posts:7')
  })

  test('`$name` is the placement even when the Model declares its own `slug` field', () => {
    const { entries } = generateRecordSearchIndex('members', { route: '/members' }, [{ $name: 'alice', slug: 'authored-data' }], 'en')
    expect(entries[0].id).toBe('record:members:alice')
  })

  test('the title follows the page\'s rule — `title`, `name`, then the handle', () => {
    const { entries } = generateRecordSearchIndex('members', { route: '/members' }, [
      { $name: 'alice', name: 'Alice Nguyen' },
      { $name: 'bare' },
      { $name: 'post', title: 'A Post', name: 'Not this' },
    ], 'en')
    expect(entries.map((e) => e.title)).toEqual(['Alice Nguyen', 'bare', 'A Post'])
  })

  test('a file-lane record is keyed by its `$name` too — a `slug` field is the author\'s data (2026-09-27)', () => {
    const { entries } = generateRecordSearchIndex('members', { route: '/members' }, [{ $name: 'alice', name: 'Alice Nguyen' }], 'en')
    expect(entries[0]).toMatchObject({ id: 'record:members:alice', route: '/members/alice', title: 'Alice Nguyen' })
    // …and neither handle is searchable text
    expect(entries[0].content).not.toContain('alice')
  })
})

/**
 * ⛔ The two schema claims this function used to make, both removed 2026-08-25.
 *
 * The suite above passes identically before and after that change, because
 * every case in it declares `search: { fields: ['title'] }` and asserts only
 * `id` and `route`. A green run there says nothing about either default —
 * which is why these exist and why each has a control that would fail under
 * the old behaviour.
 */
describe('no schema claims — a collection that is not a blog', () => {
  // A `people` collection: no `title` anywhere, and fields no blog has.
  const person = {
    $name: 'a-okafor',
    name: 'Ada Okafor',
    department: 'Biology',
    tenured: true,
    route: '/staff/a-okafor',
  }

  test('CONTROL: with no declared fields, a record without `title` is still searchable', () => {
    // ⛔ Under the old `|| ['title']` default this was `content: ''` — the
    // record entered the index and matched nothing. Present, countable, silent.
    const index = generateRecordSearchIndex('staff', {}, [person], 'en')
    const entry = index.entries[0]

    expect(entry.content).toContain('Ada Okafor')
    expect(entry.content).toContain('Biology')
  })

  test('wiring keys we authored are not indexed as content', () => {
    const entry = generateRecordSearchIndex('staff', {}, [person], 'en').entries[0]

    expect(entry.content).not.toContain('a-okafor')
    expect(entry.content).not.toContain('/staff/')
  })

  test('the DEFAULT SELECTS EXACTLY these fields — pinned, not sampled', () => {
    // ⛔ THE OTHER TESTS HERE CANNOT CATCH A CHANGE TO `searchableKeys`. They assert
    // `toContain` / `not.toContain`, so widening the selection — or dropping a field
    // that is not one of the two they name — keeps every one of them green.
    //
    // ⭐ Why that matters beyond tidiness: a host calls `generateRecordSearchIndex`
    // per request at the edge, over live records our build never sees, and keys a
    // cache on the entry shape. `searchableKeys` moves the VALUE of `content`, not
    // its shape, so the surface contract's key-path diff cannot see it either. This
    // assertion is the only thing that turns such a change into a red test at OUR
    // commit — which is what lets us tell that host before they serve stale entries
    // as current. Change it deliberately, and say so in the commit body.
    const entry = generateRecordSearchIndex('staff', {}, [person], 'en').entries[0]

    // Exactly the non-empty STRINGS, minus WIRING_KEYS ($uuid, slug, id, route,
    // image) — so `name` and `department`, in the author's own key order, and
    // neither `slug` nor `route`. `tenured` is a boolean, absent for a reason that
    // is not about wiring — hence the separate control below.
    expect(entry.content).toBe('Ada Okafor Biology')

    // And the same claim stated as a set, so a failure says WHICH field moved
    // rather than only that a string differs.
    const selected = Object.keys(person).filter(
      (k) => typeof person[k] === 'string' && entry.content.includes(person[k])
    )
    expect(selected.sort()).toEqual(['department', 'name'])
  })

  test('an ADDRESS is not prose — a URL or a path is never indexed, whatever field holds it', () => {
    // A claim about the value's form, so no field is named: the same values a host had dropped by
    // name (`url`, `href`, `path`) are dropped here because they ARE addresses (2026-10-23).
    const record = {
      $name: 'launch',
      headline: 'Update: we shipped',
      url: 'https://example.com/launch',
      contact: 'mailto:press@example.com',
      cover: '/covers/launch.svg',
      folder: '../shared/launch',
      slug: 'launch-post',
    }
    const entry = generateRecordSearchIndex('news', { route: '/news' }, [record], 'en').entries[0]
    // A colon in prose is not a scheme, and a handle-like word is still the author's text.
    expect(entry.content).toBe('Update: we shipped launch-post')
  })

  test('CONTROL — a non-string value is not indexed, and that is not a WIRING_KEYS rule', () => {
    // `tenured: true` is excluded because a boolean is not searchable text, not
    // because we named it. Conflating the two reasons is how a future edit
    // "simplifies" one of them away.
    const entry = generateRecordSearchIndex('staff', {}, [person], 'en').entries[0]
    expect(entry.content).not.toContain('true')
    expect(person.tenured).toBe(true)
  })

  test('an authored `search.fields` still wins over the default', () => {
    const cfg = { search: { fields: ['department'] } }
    const entry = generateRecordSearchIndex('staff', cfg, [person], 'en').entries[0]

    expect(entry.content).toBe('Biology')
    expect(entry.content).not.toContain('Ada Okafor')
  })

  test("CONTROL: `item` keeps the author's own fields", () => {
    // ⛔ `pickDisplayFields` used to destructure a fixed blog shape, so
    // `department` and `tenured` were dropped from every result card.
    const entry = generateRecordSearchIndex('staff', {}, [person], 'en').entries[0]

    expect(entry.item.department).toBe('Biology')
    expect(entry.item.tenured).toBe(true)
    expect(entry.item.name).toBe('Ada Okafor')
  })

  test('`item` drops our wiring keys, structure, and long text', () => {
    const heavy = {
      $name: 'x',
      route: '/x',
      label: 'Short label',
      body: 'y'.repeat(500),
      content: { type: 'doc', content: [] },
      tags: ['a', 'b'],
    }
    const entry = generateRecordSearchIndex('things', { route: '/things' }, [heavy], 'en').entries[0]

    expect(entry.item.label).toBe('Short label')
    expect(entry.item).not.toHaveProperty('$name') // the system's
    expect(entry.item).not.toHaveProperty('route') // ours
    expect(entry.item).not.toHaveProperty('content') // structure a card cannot render
    expect(entry.item).not.toHaveProperty('tags') // ditto
    expect(entry.item).not.toHaveProperty('body') // already in content/excerpt
  })

  test("the excerpt is the record's own description, text only, cut as the content is (2026-11-06)", () => {
    const entries = generateRecordSearchIndex('things', { route: '/things' }, [
      { $name: 'a', title: 'A', icon: 'lu-house', description: 'What A is.' },
      { $name: 'b', title: 'B', description: { type: 'doc', content: [] }, excerpt: 'What B is.' },
      { $name: 'c', title: 'C', description: 'd'.repeat(300) },
      { $name: 'd', title: 'D', tagline: 'No description' },
      { $name: 'e', title: 'E', icon: 'lu-house', summary: 'What E is.' },
    ], 'en').entries
    const excerpt = (name) => entries.find((e) => e.id === `record:things:${name}`).excerpt
    expect(excerpt('a')).toBe('What A is.')
    expect(excerpt('b')).toBe('What B is.')
    expect(excerpt('c')).toBe('d'.repeat(160) + '…')
    // ⛔ Until 2026-12-28 it was the record's strings run together, its title and its icon's name first.
    expect(excerpt('e')).toBe('What E is.')
    // CONTROL: with none, the start of what the entry matches on, as before.
    expect(excerpt('d')).toBe('D No description')
    // and the description is still searched
    expect(entries.find((e) => e.id === 'record:things:a').content).toContain('What A is.')
  })

  test('⭐ a rich-text field named in `search.fields` is searched by its words, never `[object Object]`', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'A night of mu' }, { type: 'text', text: 'sic', marks: [{ type: 'bold' }] }, { type: 'text', text: '.' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Black' }, { type: 'hardBreak' }, { type: 'text', text: 'tie.' }] },
      ],
    }
    const entry = generateRecordSearchIndex('events', { route: '/events', search: { fields: ['title', 'body', 'seats', 'tags'] } }, [
      { $name: 'gala', title: 'Gala', body: doc, seats: 120, tags: ['formal', 'evening'] },
    ], 'en').entries[0]
    expect(entry.content).toBe('Gala A night of music. Black tie. 120 formal evening')
    expect(entry.content).not.toContain('[object Object]')
    expect(entry.excerpt).toBe('Gala A night of music. Black tie. 120 formal evening')
  })

  test('the excerpt is one line, and a text that ends its own cut is not cut twice', () => {
    const entries = generateRecordSearchIndex('notes', { route: '/notes' }, [
      { $name: 'multi', title: 'M', description: 'Line one.\n\n# Not a heading\nLine two.' },
      // A build's excerpt of a body: 160 characters and its own dots.
      { $name: 'built', title: 'B', excerpt: 'a'.repeat(160) + '...' },
    ], 'en').entries
    const excerpt = (name) => entries.find((e) => e.id === `record:notes:${name}`).excerpt
    expect(excerpt('multi')).toBe('Line one. # Not a heading Line two.')
    expect(excerpt('built')).toBe('a'.repeat(160) + '…')
  })

  test('a long field is still SEARCHABLE even though it is not displayed', () => {
    // The cap is a display-payload decision, not an indexing one — dropping it
    // from both would make long-form records unfindable.
    const heavy = { slug: 'x', body: 'needle '.repeat(80) }
    const entry = generateRecordSearchIndex('things', { route: '/things' }, [heavy], 'en').entries[0]

    expect(entry.content).toContain('needle')
    expect(entry.item).not.toHaveProperty('body')
  })
})

describe('a record served whole indexes as its brief does (2026-11-10)', () => {
  // ⛔ Until then a whole record — one key per section — entered the index titled by its handle,
  // with no line and no text: the shape a host's index asks for, measured on the live estate.
  const doc = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const brief = {
    $uuid: 'u-1',
    $name: 'markdown-to-docs-site',
    $tags: [],
    date: '2026-10-01',
    tags: ['docs'],
    title: 'Drop a folder, get a docs site.',
    excerpt: 'Point it at a folder of markdown and it builds the site.',
  }
  const whole = {
    $uuid: 'u-1',
    $name: 'markdown-to-docs-site',
    $tags: [],
    brief: { title: brief.title, excerpt: brief.excerpt, date: brief.date, tags: brief.tags },
    body: { content: doc('Every page of the folder becomes a page of the site, its navigation included.') },
  }
  const entry = (record, cfg = { route: '/blog' }) => generateRecordSearchIndex('articles', cfg, [record], 'en').entries[0]

  test('⭐ titled and described from its brief section, as the brief is', () => {
    expect(entry(whole).title).toBe('Drop a folder, get a docs site.')
    expect(entry(whole).excerpt).toBe(brief.excerpt)
    expect(entry(whole).title).toBe(entry(brief).title)
    expect(entry(whole).excerpt).toBe(entry(brief).excerpt)
  })

  test('⭐ its text is every section\'s, the body included', () => {
    expect(entry(whole).content).toContain('Drop a folder, get a docs site.')
    expect(entry(whole).content).toContain('its navigation included')
  })

  test('its route, id and card fields come from its fields too', () => {
    expect(entry(whole).route).toBe('/blog/markdown-to-docs-site')
    expect(entry(whole).id).toBe('record:articles:markdown-to-docs-site')
    expect(entry(whole).item).toMatchObject({ title: brief.title, date: brief.date })
  })

  test('an authored `search.fields` is found in its sections', () => {
    expect(entry(whole, { route: '/blog', search: { fields: ['title'] } }).content).toBe(brief.title)
  })

  test('a list of section items and a section inside a section give their words too', () => {
    const faq = { $name: 'faq', intro: { title: 'Questions' }, items: [{ q: 'Does it scroll?', a: 'It does.' }], more: { inner: { note: 'Nested words.' } } }
    const { content, title } = entry(faq)
    expect(title).toBe('Questions')
    expect(content).toContain('Does it scroll? It does.')
    expect(content).toContain('Nested words.')
  })

  test('CONTROL — a brief with an object field is still a brief: its own fields first', () => {
    const person = { $name: 'ada', name: 'Ada Lovelace', employer: { title: 'Analytical Engines' } }
    expect(entry(person).title).toBe('Ada Lovelace')
  })

  test('CONTROL — a brief whose field holds a document is still a brief', () => {
    const post = { $name: 'p', title: 'A post', body: doc('Its body.') }
    expect(entry(post).title).toBe('A post')
  })
})
