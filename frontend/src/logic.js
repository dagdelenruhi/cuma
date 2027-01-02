// Pure data helpers: no React, no DOM. Covered by logic.test.js.

// Sprint flow in ClickUp's order and colours. monday's own label colours differ, so we key by label text.
export const STATUS_COLOR = {
  'backlog': '#87909e', 'sprint-planned': '#ffc53d', 'open': '#94a3b8', 'in progress': '#0091ff',
  'in review': '#ab4aba', 'in test': '#f76808', 'test completed': '#5b7cfa', 'in release': '#12a594',
  'completed': '#22c55e',
}
export const STATUS_ORDER = Object.keys(STATUS_COLOR)
const NOT_STARTED = ['backlog', 'sprint-planned']
const DONE = ['completed', 'complete', 'done', 'closed', 'shipped']
export const PRIORITY_COLOR = { urgent: '#f43f5e', high: '#f5a524', normal: '#60a5fa', low: '#87909e' }

export const key = s => (s || '').trim().toLowerCase()
const norm = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export const split = s => (s || '').split(',').map(x => x.trim()).filter(Boolean)
export const hashColor = s => `hsl(${[...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 360} 65% 55%)`
export const statusColor = s => STATUS_COLOR[key(s)] || (s ? hashColor(s) : '#87909e')
export const statusRank = s => { const i = STATUS_ORDER.indexOf(key(s)); return i < 0 ? STATUS_ORDER.length : i }
export const isDone = s => DONE.includes(key(s))
export const points = it => Number(it.f['sprint points']) || 0
export const initials = name => name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()
export const localDate = s => (s ? new Date(s.slice(0, 10) + 'T00:00') : null)
export const isOverdue = (it, today) => !!it.f['due date'] && localDate(it.f['due date']) < today && !isDone(it.f.status)
export const safeUrl = u => (/^https:\/\//.test(u || '') ? u : null)

export function groupBy(list, fn) {
  const map = new Map()
  for (const x of list) for (const k of [].concat(fn(x))) map.set(k, [...(map.get(k) || []), x])
  return map
}

// Old sprint boards carry day/month in the name, with no year. `now` picks which year a December–January name belongs to.
export function sprintDates(name, year, now = new Date(year, 0, 1)) {
  const m = name.match(/\((\d+)\/(\d+)\s*-\s*(\d+)\/(\d+)\)/)
  if (!m) return null
  const startAt = y => new Date(y, m[2] - 1, m[1])
  const endAt = y => new Date(y, m[4] - 1, m[3], 23, 59, 59)
  let start = startAt(year), end = endAt(year)
  if (end < start) end = endAt(year + 1)  // the end month is in the next year
  if (start > now) {  // read in January, the window that covers today started last year
    const prevEnd = endAt(+m[4] < +m[2] ? year : year - 1)
    if (now <= prevEnd) { start = startAt(year - 1); end = prevEnd }
  }
  return { start, end }
}
export const sprintState = (d, now) => (now < d.start ? 'Not started' : now > d.end ? 'Done' : 'In progress')

export function stats(items, today) {
  return {
    total: items.length,
    notStarted: items.filter(it => NOT_STARTED.includes(key(it.f.status))).length,
    overdue: items.filter(it => isOverdue(it, today)).length,
    completed: items.filter(it => isDone(it.f.status)).length,
    points: items.reduce((a, it) => a + points(it), 0),
    notEstimated: items.filter(it => !points(it)).length,
    assigned: items.filter(it => it.f.assignee).length,
  }
}

// Status labels are an object keyed by index; dropdown labels are a list of { id, name }.
function choiceNames(column) {
  let labels
  try { labels = JSON.parse(column.settings_str || '{}').labels } catch { return [] }
  const list = Array.isArray(labels) ? labels : Object.values(labels || {})
  return list.map(l => (l && typeof l === 'object' ? l.name : l)).filter(v => typeof v === 'string' && v)
}
const personKind = k => (key(k) === 'team' ? 'team' : 'person')

// Columns are looked up by title because monday column ids differ from board to board.
export function normalize(board, items) {
  const title = Object.fromEntries(board.columns.map(c => [c.id, norm(c.title)]))
  const kept = items.filter(it => !/^archived/i.test(it.group?.title || ''))
  let subBoard = ''
  try { subBoard = String(JSON.parse(board.columns.find(c => c.type === 'subtasks')?.settings_str || '{}').boardIds?.[0] || '') } catch {}
  return {
    id: board.id,
    name: board.name,
    titles: Object.fromEntries(board.columns.map(c => [norm(c.title), c.title])),
    ids: Object.fromEntries(board.columns.map(c => [norm(c.title), c.id])),
    types: Object.fromEntries(board.columns.map(c => [norm(c.title), c.type])),
    labels: Object.fromEntries(board.columns.filter(c => c.type === 'status' || c.type === 'dropdown')
      .map(c => [norm(c.title), choiceNames(c)])),
    subBoard,  // where this board's subtasks live, so their edits can refresh the card
    group: [...groupBy(kept, it => it.group?.id)].sort((a, b) => b[1].length - a[1].length)[0]?.[0],  // new tasks go where most tasks are
    items: kept.map(it => {
      const f = {}, links = {}, who = {}  // links: card ids a connect-boards column points to; who: people-column ids, so same names stay apart
      for (const cv of it.column_values) {
        const k = title[cv.id] || cv.id
        f[k] = cv.display_value || cv.text || ''
        if (cv.linked_item_ids?.length) links[k] = cv.linked_item_ids
        if (cv.persons_and_teams?.length) who[k] = cv.persons_and_teams.map(p => ({ id: String(p.id), kind: personKind(p.kind) }))
      }
      f.assignee ||= f['clickup assignee'] || ''  // people not matched to a monday user during the migration
      return { id: it.id, name: it.name, url: it.url, f, links, who, subitems: it.subitems || [] }
    }),
  }
}

// Choices for a status-type column: the known flow in its order; boards with other labels offer them all.
export function labelOptions(board, k, known) {
  const all = board.labels[k] || [], flow = all.filter(l => known.includes(key(l)))
  return flow.length ? flow.sort((a, b) => known.indexOf(key(a)) - known.indexOf(key(b))) : all
}

// The choices of status-type columns by lower-case title, in the order monday lists them.
export function statusChoices(columns) {
  return Object.fromEntries(columns.map(c => {
    const s = JSON.parse(c.settings_str || '{}'), at = i => s.labels_positions_v2?.[i] ?? Number(i)
    return [key(c.title), Object.keys(s.labels || {}).sort((a, b) => at(a) - at(b)).map(i => s.labels[i].name ?? s.labels[i])]
  }))
}

// pad: also return the sprint-flow statuses nobody is in, so boards and charts keep their empty columns like ClickUp.
export function byStatus(items, pad) {
  const groups = groupBy(items, it => key(it.f.status))
  if (pad && STATUS_ORDER.some(s => groups.has(s))) for (const s of STATUS_ORDER) groups.has(s) || groups.set(s, [])
  return [...groups].map(([k, list]) => [list[0]?.f.status || k, list]).sort((a, b) => statusRank(a[0]) - statusRank(b[0]))
}

// ClickUp lists the furthest-along work first and closed work last; labels outside the flow sort with the earliest stage.
export function listGroups(items) {
  const rank = s => statusRank(s) % STATUS_ORDER.length
  return byStatus(items).sort((a, b) => isDone(a[0]) - isDone(b[0]) || rank(b[0]) - rank(a[0]))
}

export function byAssignee(items, value) {
  return [...groupBy(items, it => { const a = split(it.f.assignee); return a.length ? a : ['Unassigned'] })]
    .map(([name, list]) => ({ name, value: list.reduce((a, it) => a + value(it), 0) }))
    .filter(g => g.value > 0).sort((a, b) => b.value - a.value)
}

// Operational work is a subtask whose Tags column in monday holds one of these tags.
export const OPS = { script: 'Operational script', sql: 'SQL' }
export const FINDING = 'test'  // tag of a subtask that records what testing found
export const subField = (sub, title) => sub.column_values.find(c => key(c.column?.title || c.id) === title)?.text || ''
export function opsParts(subitems) {
  const tags = [...Object.keys(OPS), FINDING]
  const tag = sub => tags.find(t => split(subField(sub, 'tags')).map(key).includes(t))
  return { ...Object.fromEntries(tags.map(t => [t, subitems.filter(s => tag(s) === t)])), rest: subitems.filter(s => !tag(s)) }
}

// The filters above the views. people: cards assigned to any of these names; me: Me mode as in ClickUp, only the cards assigned
// to this name or carrying a subtask owned by it; q: text in the name, people, tags, status, description or a subtask name.
export const isMine = (it, me) => split(it.f.assignee).includes(me) || it.subitems.some(s => split(subField(s, 'owner')).includes(me))
const haystack = it => [it.name, it.f.assignee, it.f.tags, it.f.status, it.f.priority, it.f.description, ...it.subitems.map(s => s.name)]
export function filterItems(items, { team, people = [], me, q } = {}) {
  const needle = key(q)
  return items.filter(it =>
    (!team || split(it.f['development team']).includes(team)) &&
    (!people.length || split(it.f.assignee).some(n => people.includes(n))) &&
    (!me || isMine(it, me)) &&
    (!needle || haystack(it).some(v => key(v).includes(needle))))
}
// The assignees offered as filter avatars with their card counts: `first` (the signed-in user) leads, the rest go by name.
export function assignees(items, first) {
  return [...groupBy(items, it => split(it.f.assignee))].map(([name, list]) => ({ name, count: list.length }))
    .sort((a, b) => (b.name === first) - (a.name === first) || a.name.localeCompare(b.name))
}

// Pinned boards are a list of board ids in the user's own order. Boards deleted since are left out when shown.
export const pinnedBoards = (ids, boards) => ids.map(id => boards.find(b => b.id === id)).filter(Boolean)
export const togglePin = (ids, id) => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id])
// Dragging `id` onto `onto` gives it that place: the rows between move one step towards where it came from.
export function movePin(ids, id, onto) {
  const to = ids.indexOf(onto)
  if (!ids.includes(id) || to < 0 || id === onto) return ids
  const next = ids.filter(x => x !== id)
  next.splice(to, 0, id)
  return next
}

// A pasted monday link (or a bare item id) names a card or a board; anything else is a text search.
export function linkTarget(text) {
  if (/^\d{6,}$/.test(text)) return { item: text }
  if (!/^https?:\/\/\S*monday\.com\//.test(text)) return null
  const item = text.match(/\/pulses\/(\d+)/)?.[1], board = text.match(/\/boards\/(\d+)/)?.[1]
  return item || board ? { item, board } : null
}

// Pasted text that came with formatting is only re-read as markdown when it carries markdown marks (editors like VS Code copy both).
export const looksLikeMarkdown = text => /^\s{0,3}(#{1,6} |[-*+] |\d+[.)] |> |```)|\*\*\S|\[[^\]]+\]\([^)]+\)/m.test(text)

// Sprints are items on the Sprints board; a team's sprint is a filtered view of Sprint-Ready whose filter names one of those items.
// views: Sprint-Ready's views with their filter; items: the Sprints board's items. Newest sprint first.
export const sprintItems = items => items.map(it => {
  const day = t => it.column_values.find(c => key(c.column.title) === t)?.text
  const start = day('start date'), end = day('end date')
  return { id: it.id, name: it.name, dates: start && end ? { start: localDate(start), end: new Date(end.slice(0, 10) + 'T23:59:59') } : null }
}).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))
// Every sprint also gets a view of all teams' cards, listed after the teams' own, so a new sprint shows before anyone makes a view for it.
export function sprintViews(boardId, views, items, columns = []) {
  const sprints = sprintItems(items)
  const link = columns.find(c => key(c.title) === 'sprints')?.id
  const whole = link ? sprints.filter(s => /^sprint\b/i.test(s.name)).map(s => ({  // the Sprints board also holds a "Backlog" item
    id: `all-${s.id}`, name: `${s.name} · All teams`,
    filter: { operator: 'AND', groups: [{ operator: 'AND', rules: [{ column_id: link, compare_value: [Number(s.id)], operator: 'ANY_OF' }] }] },
  })) : []
  return [...views, ...whole].flatMap(v => {
    const ids = (v.filter?.groups || []).flatMap(g => g.rules).flatMap(r => r.compare_value || []).map(String)
    const sprint = sprints.find(s => ids.includes(s.id))
    if (!sprint) return []
    const locked = v.filter.groups.filter(g => g.rules.some(r => [].concat(r.compare_value).map(String).includes(sprint.id))).map(groupKey)
    return [{ id: `${boardId}.${v.id}`, board: boardId, name: v.name, sprint, dates: sprint.dates, filter: v.filter, locked, q: viewQuery(v.filter) }]
  }).sort((a, b) => b.sprint.name.localeCompare(a.sprint.name, undefined, { numeric: true }))
}
// A view's filter as items_page query_params: the API wants the same tree with lower-case operators.
// off: keys of the condition rows left out (see groupKey).
export const viewQuery = (f, off = []) => ({
  operator: key(f.operator),
  groups: f.groups.filter(g => !off.includes(groupKey(g)))
    .map(g => ({ operator: key(g.operator), rules: g.rules.map(r => ({ column_id: r.column_id, compare_value: r.compare_value, operator: key(r.operator) })) })),
})

// A condition row of a view's filter (a group) is named by what it says, not by its place, so a choice saved in this browser
// still means the same row after someone reorders or adds rows in monday.
export const groupKey = g => g.rules.map(r => `${r.column_id}:${key(r.operator)}:${[].concat(r.compare_value).join(',')}`).join('&')

// The label a status or dropdown column gives a filter value: status labels are keyed by index, dropdown labels are a list.
function valueName(column, v) {
  const labels = JSON.parse(column?.settings_str || '{}').labels
  const l = Array.isArray(labels) ? labels.find(x => String(x.id) === String(v)) : labels?.[v]
  return l == null ? null : l.name ?? l
}

// The rows of a sprint view's filter the user may switch off: every row but the one naming the sprint. Rows joined by OR are not
// offered, since leaving one out would narrow the view instead of widening it.
export const switchable = view => (key(view.filter?.operator) === 'and' ? view.filter.groups.filter(g => !view.locked.includes(groupKey(g))) : [])

// Rows off until the user says otherwise: those on the Status column. A team's view may hide finished work, but a sprint here has a
// column for every status, so it shows its done work, and a card moved into a status the view hides does not vanish on the next reload.
export function defaultOff(view, columns) {
  const onStatus = r => columns.find(c => c.id === r.column_id)?.type === 'status'
  return switchable(view).filter(g => g.rules.every(onStatus)).map(groupKey)
}

// The rows switched off: the saved choice (keys of rows since removed in monday drop out), else the defaults.
export function offRows(view, columns, saved) {
  const keys = switchable(view).map(groupKey)
  return saved ? saved.filter(k => keys.includes(k)) : defaultOff(view, columns)
}

const OPERATOR = { any_of: 'is', not_any_of: 'is not', is_empty: 'is empty', is_not_empty: 'is not empty', contains_text: 'contains', not_contains_text: 'does not contain' }
// A condition row in words, e.g. "Status is not Completed". sprint: the view's sprint item, named instead of its id.
// names: user id → name, so a person filter says "Ann" once the directory has loaded. Without it, the row counts people.
export function groupText(g, columns, sprint, names = {}) {
  return g.rules.map(r => {
    const col = columns.find(c => c.id === r.column_id), values = [].concat(r.compare_value ?? [])
    const named = values.map(v => (sprint && String(v) === sprint.id ? sprint.name : valueName(col, v)))
    const people = values.filter(v => /^person-/.test(String(v)))
    const person = v => names[String(v).replace(/^person-/, '')]
    const text = people.length === values.length && people.length
      ? (people.every(person) ? people.map(person).join(' or ') : `${people.length} ${people.length === 1 ? 'person' : 'people'}`)
      : named.every(Boolean) ? named.join(' or ') : values.join(', ')
    const op = OPERATOR[key(r.operator)] || key(r.operator).replace(/_/g, ' ')
    return `${col?.title || r.column_id} ${op}${values.length ? ' ' + text : ''}`
  }).join(key(g.operator) === 'or' ? ' or ' : ' and ')
}

// One line of a card's column history. `data` is the JSON monday stores on the log; names resolves user_id.
export function historyText(log, names = {}) {
  let data = {}
  try { data = JSON.parse(log.data || '{}') } catch {}
  const who = names[String(log.user_id)] || 'Someone'
  const col = data.column_title || data.column_name
  const raw = data.value?.label?.text || data.value?.text || (typeof data.value === 'string' ? data.value : '')
  const event = { create_pulse: 'created the card', archive_pulse: 'archived the card', delete_pulse: 'deleted the card' }[log.event]
  return col ? `${who} changed ${col}${raw ? ` to ${raw}` : ''}` : `${who} ${event || String(log.event || 'updated').replace(/_/g, ' ')}`
}

// A Cuma link that opens one card wherever it lives: #/card/<item id>.
export const cardLink = (base, id) => `${base}#/card/${id}`

// The card as a prompt to paste into Claude: what it is, where it lives, and its open subtasks.
export function cardPrompt(item, boardName, link) {
  const f = item.f, line = (label, v) => (v ? `${label}: ${v}\n` : '')
  const open = item.subitems.filter(s => !isDone(subField(s, 'status'))).map(s => `- ${s.name}`).join('\n')
  return `Help me with this card from our monday.com PRODUCT HUB workspace.\n\n` +
    `# ${item.name}\n` + line('Card ID', item.id) + line('Board', boardName) + line('Status', f.status) + line('Priority', f.priority) +
    line('Assignee', f.assignee) + line('Team', f['development team']) + line('Sprint points', f['sprint points']) +
    line('monday', item.url) + line('Cuma', link) +
    (f.description ? `\n## Description\n${f.description}\n` : '') + (open ? `\n## Open subtasks\n${open}\n` : '')
}
