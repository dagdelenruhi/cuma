import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultOff, groupKey, groupText, historyText, offRows, switchable, viewQuery, statusChoices, movePin, pinnedBoards, togglePin, assignees, filterItems, cardLink, cardPrompt, byAssignee, byStatus, labelOptions, linkTarget, looksLikeMarkdown, sprintViews, opsParts, listGroups, normalize, sprintDates, sprintState, stats, statusRank, STATUS_ORDER } from './logic.js'

const item = (status, extra = {}) => ({ f: { status, assignee: '', 'sprint points': '', 'due date': '', ...extra } })

test('sprint dates and state come from the board name', () => {
  const d = sprintDates('Sprint 14 (16/11 - 30/11)', 2026)
  assert.deepEqual([d.start.getMonth(), d.start.getDate(), d.end.getDate()], [10, 16, 30])
  assert.equal(sprintDates('Roadmap 2026', 2026), null)
  assert.equal(sprintState(d, new Date(2026, 10, 20)), 'In progress')
  assert.equal(sprintState(d, new Date(2026, 11, 1)), 'Done')
  const cross = sprintDates('Sprint (16/12 - 5/1)', 2027, new Date(2027, 0, 2))
  assert.deepEqual([cross.start.getFullYear(), cross.start.getMonth(), cross.end.getFullYear(), cross.end.getDate()], [2026, 11, 2027, 5])
  assert.equal(sprintState(cross, new Date(2027, 0, 2)), 'In progress')
})

test('stats count started, overdue, completed and estimated work', () => {
  const s = stats([
    item('completed', { 'sprint points': '3', assignee: 'A', 'due date': '2026-11-01' }),
    item('backlog', { 'due date': '2026-11-01' }),
  ], new Date(2026, 10, 20))
  assert.deepEqual(s, { total: 2, notStarted: 1, overdue: 1, completed: 1, points: 3, notEstimated: 1, assigned: 1 })
})

test('status groups follow the sprint flow and can keep empty columns', () => {
  assert.ok(statusRank('In Review') < statusRank('completed'))
  const items = [item('completed'), item('Open'), item('')]
  assert.deepEqual(byStatus(items).map(g => g[0]), ['Open', 'completed', ''])
  assert.equal(byStatus(items, true).length, STATUS_ORDER.length + 1)
  assert.deepEqual(byStatus([item('idea')], true).map(g => g[0]), ['idea'])  // other flows are not padded
  assert.deepEqual(listGroups([...items, item('in test')]).map(g => g[0]), ['in test', 'Open', '', 'completed'])
})

test('normalize maps columns by title, drops archived groups and falls back to the ClickUp assignee', () => {
  const board = { id: '1', name: 'B', columns: [{ id: 'x1', title: '🛠 Release Status' }, { id: 'a', title: 'Assignee' }, { id: 'c', title: 'ClickUp assignee' }] }
  const raw = [
    { id: '1', name: 'kept', group: { title: 'Sprint' }, column_values: [{ id: 'x1', text: 'Blocked' }, { id: 'a', text: '' }, { id: 'c', text: 'Ann' }] },
    { id: '2', name: 'gone', group: { title: 'Archived (ClickUp)' }, column_values: [] },
  ]
  const b = normalize(board, raw)
  assert.equal(b.items.length, 1)
  assert.equal(b.items[0].f['release status'], 'Blocked')
  assert.equal(b.items[0].f.assignee, 'Ann')
})

test('assignee totals split shared tasks and label the unassigned', () => {
  const rows = byAssignee([item('Open', { assignee: 'A, B' }), item('Open', { assignee: 'A' }), item('Open')], () => 1)
  assert.deepEqual(rows, [{ name: 'A', value: 2 }, { name: 'B', value: 1 }, { name: 'Unassigned', value: 1 }])
})

test('write metadata: column ids, label choices and the group new tasks go to', () => {
  const board = { id: '1', name: 'B', columns: [
    { id: 's', title: 'Status', type: 'status', settings_str: '{"labels":{"0":"Done","9":"completed","10":"Open"}}' },
    { id: 'p', title: 'Phase', type: 'status', settings_str: '{"labels":{"0":"Idea"}}' },
  ] }
  const raw = ['g1', 'g2', 'g2'].map((g, i) => ({ id: String(i), name: 'x', group: { id: g, title: g }, column_values: [] }))
  const b = normalize(board, raw)
  assert.equal(b.ids.status, 's')
  assert.equal(b.group, 'g2')
  assert.deepEqual(labelOptions(b, 'status', STATUS_ORDER), ['Open', 'completed'])
  assert.deepEqual(labelOptions(b, 'phase', STATUS_ORDER), ['Idea'])
})

test('subtasks split into operational parts by their monday tag', () => {
  const sub = (id, tags) => ({ id, column_values: [{ id: 'tags_text', text: tags, column: { title: 'Tags' } }] })
  const p = opsParts([sub('1', 'SQL'), sub('2', 'x, script'), sub('3', ''), { id: '4', column_values: [] }, sub('5', 'Test')])
  assert.deepEqual(p.test.map(s => s.id), ['5'])
  assert.deepEqual([p.sql, p.script, p.rest].map(l => l.map(s => s.id)), [['1'], ['2'], ['3', '4']])
})

test('pasted monday links and ids are told apart from search text', () => {
  assert.deepEqual(linkTarget('https://acme.monday.com/boards/123456/pulses/987654?x=1'), { item: '987654', board: '123456' })
  assert.deepEqual(linkTarget('https://acme.monday.com/boards/123456'), { item: undefined, board: '123456' })
  assert.deepEqual(linkTarget('5108090224'), { item: '5108090224' })
  assert.equal(linkTarget('crawler 502'), null)
  assert.equal(linkTarget('https://example.com/boards/1/pulses/2'), null)
})

test('looksLikeMarkdown spots markdown marks and leaves plain prose alone', () => {
  for (const md of ['# Title', 'text\n- item', '1. first', 'a **bold** word', 'see [docs](https://x.y)', '```\ncode']) assert.ok(looksLikeMarkdown(md), md)
  for (const plain of ['Just a sentence.', 'a * b - c', 'price is 3.5']) assert.ok(!looksLikeMarkdown(plain), plain)
})

test('sprint views are the views whose filter names a Sprints item, newest first, as query params', () => {
  const rule = (column_id, compare_value, operator = 'ANY_OF') => ({ operator: 'AND', rules: [{ column_id, compare_value, compare_attribute: '', operator }] })
  const views = [
    { id: '1', name: 'Genesis', filter: { operator: 'AND', groups: [rule('team', [10])] } },
    { id: '3', name: 'DevStorm · Sprint 15', filter: { operator: 'AND', groups: [rule('sprints', [3373076785])] } },
    { id: '2', name: 'NW Sprint 16', filter: { operator: 'AND', groups: [rule('team', [12]), rule('status', [10], 'NOT_ANY_OF'), rule('sprints', [3434651312])] } },
  ]
  const date = (title, text) => ({ text, column: { title } })
  const items = [
    { id: '3373076785', name: 'Sprint 15', column_values: [date('Start date', ''), date('End Date', '')] },
    { id: '3434651312', name: 'Sprint 16', column_values: [date('Start date', '2026-12-14'), date('End Date', '2026-12-27')] },
  ]
  const [nw, ds] = sprintViews('500', views, items)
  assert.equal(nw.id, '500.2')
  assert.equal(nw.sprint.name, 'Sprint 16')
  assert.equal(sprintState(nw.dates, new Date(2026, 11, 27, 18)), 'In progress')
  assert.deepEqual(nw.q.groups[1], { operator: 'and', rules: [{ column_id: 'status', compare_value: [10], operator: 'not_any_of' }] })
  assert.equal(ds.dates, null)
  assert.equal(sprintViews('500', views, []).length, 0)
})

test('a sprint without a view in monday still gets one for all teams, after the teams\' own; Backlog does not', () => {
  const items = [['1', 'Sprint 17'], ['2', 'Sprint 18'], ['3', 'Backlog']].map(([id, name]) => ({ id, name, column_values: [] }))
  const nw = { id: '9', name: 'NW Sprint 17', filter: { operator: 'AND', groups: [{ operator: 'AND', rules: [{ column_id: 'rel', compare_value: [1], operator: 'ANY_OF' }] }] } }
  const views = sprintViews('500', [nw], items, [{ id: 'rel', title: 'Sprints' }])
  assert.deepEqual(views.map(v => v.name), ['Sprint 18 · All teams', 'NW Sprint 17', 'Sprint 17 · All teams'])
  assert.equal(views[0].id, '500.all-2')
  assert.deepEqual(views[0].q.groups, [{ operator: 'and', rules: [{ column_id: 'rel', compare_value: [2], operator: 'any_of' }] }])
  assert.deepEqual(switchable(views[0]), [])
})

test('a sprint view leaves out its Status conditions by default, and its other conditions can be switched off but not the sprint', () => {
  const group = (column_id, compare_value, operator = 'ANY_OF') => ({ operator: 'AND', rules: [{ column_id, compare_value, compare_attribute: '', operator }] })
  const col = (id, title, type, settings = {}) => ({ id, title, type, settings_str: JSON.stringify(settings) })
  const columns = [
    col('status', 'Status', 'status', { labels: { 6: 'Backlog', 10: 'Completed' } }),
    col('team', 'Development Team', 'dropdown', { labels: [{ id: 12, name: 'Nights Watch' }] }),
    col('sprints', 'Sprints', 'board_relation'), col('assignee', 'Assignee', 'people'),
  ]
  const team = group('team', [12]), notDone = group('status', [10], 'NOT_ANY_OF'), sprint = group('sprints', [3434651312])
  const notBacklog = group('status', [6], 'NOT_ANY_OF'), notAnn = group('assignee', ['person-1'], 'NOT_ANY_OF'), notTeam = group('team', [12], 'NOT_ANY_OF')
  const items = [{ id: '3434651312', name: 'Sprint 16', column_values: [] }]
  const view = groups => sprintViews('500', [{ id: '2', name: 'NW Sprint 16', filter: { operator: 'AND', groups } }], items)[0]
  const nw = view([team, notDone, sprint, notBacklog, notAnn, notTeam])

  assert.deepEqual(nw.locked, [groupKey(sprint)])
  assert.deepEqual(switchable(nw), [team, notDone, notBacklog, notAnn, notTeam])
  assert.deepEqual(defaultOff(nw, columns), [groupKey(notDone), groupKey(notBacklog)])  // the rows on the Status column
  assert.deepEqual(viewQuery(nw.filter, defaultOff(nw, columns)).groups.map(g => g.rules[0].column_id), ['team', 'sprints', 'assignee', 'team'])

  // a saved choice wins; rows gone from monday and the sprint row drop out of it
  assert.deepEqual(offRows(nw, columns, [groupKey(team), groupKey(sprint), 'gone:any_of:1']), [groupKey(team)])
  assert.deepEqual(offRows(nw, columns, []), [])
  assert.deepEqual(offRows(nw, columns, null), [groupKey(notDone), groupKey(notBacklog)])
  // rows joined by OR are not offered
  assert.deepEqual(switchable({ ...nw, filter: { ...nw.filter, operator: 'OR' } }), [])

  assert.equal(groupText(notDone, columns, nw.sprint), 'Status is not Completed')
  assert.equal(groupText(team, columns, nw.sprint), 'Development Team is Nights Watch')
  assert.equal(groupText(sprint, columns, nw.sprint), 'Sprints is Sprint 16')
  assert.equal(groupText(notAnn, columns, nw.sprint), 'Assignee is not 1 person')
  assert.equal(groupText(notAnn, columns, nw.sprint, { 1: 'Ann' }), 'Assignee is not Ann')
  assert.equal(groupText(group('gone', [3]), columns, nw.sprint), 'gone is 3')
})

test('a card copies as a Cuma link and as a prompt with its open subtasks', () => {
  const sub = (name, status) => ({ name, column_values: [{ id: 'status', text: status, column: { title: 'Status' } }] })
  const card = { id: '42', name: 'Login page', url: 'https://x.monday.com/boards/1/pulses/42',
    f: { status: 'in progress', priority: 'High', assignee: 'Ann', description: 'Fix the form' }, subitems: [sub('API', 'Done'), sub('UI', 'Open')] }
  const link = cardLink('https://cuma.example/', '42')
  assert.equal(link, 'https://cuma.example/#/card/42')
  const p = cardPrompt(card, 'Sprint 15', link)
  assert.match(p, /# Login page\nCard ID: 42\nBoard: Sprint 15\nStatus: in progress\nPriority: High\nAssignee: Ann\n/)
  assert.match(p, /Cuma: https:\/\/cuma\.example\/#\/card\/42/)
  assert.match(p, /## Description\nFix the form/)
  assert.match(p, /## Open subtasks\n- UI\n$/)
  assert.doesNotMatch(p, /Sprint points|- API/)
})

test('filters: team, any of the picked people, Me mode with subtask owners, and text', () => {
  const sub = owner => ({ column_values: [{ column: { title: 'Owner' }, text: owner }] })
  const card = (name, assignee, team, subitems = []) => ({ name, f: { assignee, 'development team': team }, subitems })
  const items = [card('a', 'Kamil', 'Nights Watch'), card('b', 'Taner, Tugay', 'Nights Watch'), card('c', 'Ruhi', 'Other', [sub('Tugay')]), card('d', '', 'Other')]
  const names = f => filterItems(items, f).map(it => it.name).join('')
  assert.equal(names({}), 'abcd')
  assert.equal(names({ team: 'Other' }), 'cd')
  assert.equal(names({ people: ['Kamil', 'Taner'] }), 'ab')
  assert.equal(names({ me: 'Tugay' }), 'bc')
  assert.equal(names({ me: 'Tugay', people: ['Ruhi'] }), 'c')
  assert.equal(names({ me: 'Tugay', team: 'Nights Watch' }), 'b')
  assert.equal(names({ q: 'ruh' }), 'c')
  const described = card('e', 'Ann', 'Other', [])
  described.f.description = 'Fix the login form'
  described.subitems = [{ name: 'Write the SQL' }]
  assert.deepEqual(filterItems([...items, described], { q: 'login form' }).map(it => it.name), ['e'])
  assert.deepEqual(filterItems([...items, described], { q: 'sql' }).map(it => it.name), ['e'])
  assert.deepEqual(assignees(items, 'Tugay'), [{ name: 'Tugay', count: 1 }, { name: 'Kamil', count: 1 }, { name: 'Ruhi', count: 1 }, { name: 'Taner', count: 1 }])
})

test('pinned boards keep the order they were dragged into and forget deleted boards', () => {
  assert.deepEqual(togglePin(['a'], 'b'), ['a', 'b'])
  assert.deepEqual(togglePin(['a', 'b'], 'a'), ['b'])
  assert.deepEqual(movePin(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a'])
  assert.deepEqual(movePin(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(movePin(['a', 'b', 'c'], 'a', 'b'), ['b', 'a', 'c'])
  assert.deepEqual(movePin(['a', 'b'], 'x', 'a'), ['a', 'b'])
  assert.deepEqual(pinnedBoards(['2', 'gone', '1'], [{ id: '1' }, { id: '2' }]), [{ id: '2' }, { id: '1' }])
})

test('normalize keeps column types, the subtask board and people ids', () => {
  const board = { id: '1', name: 'B', columns: [
    { id: 'a', title: 'Assignee', type: 'people' },
    { id: 'd', title: 'Development Team', type: 'dropdown', settings_str: '{"labels":[{"id":1,"name":"Nights Watch"}]}' },
    { id: 'sub', title: 'Subitems', type: 'subtasks', settings_str: '{"boardIds":[99]}' },
  ] }
  const raw = [{ id: '7', name: 'Card', group: { title: 'Sprint' }, column_values: [
    { id: 'a', text: 'Ann, Ann', persons_and_teams: [{ id: 1, kind: 'person' }, { id: 2, kind: 'team' }] },
  ] }]
  const b = normalize(board, raw)
  assert.equal(b.types.assignee, 'people')
  assert.deepEqual(b.labels['development team'], ['Nights Watch'])
  assert.equal(b.subBoard, '99')
  assert.deepEqual(b.items[0].who.assignee, [{ id: '1', kind: 'person' }, { id: '2', kind: 'team' }])
})

test('a column-history line names the person and the column', () => {
  const line = historyText({ user_id: '4', event: 'update_column_value', data: JSON.stringify({ column_title: 'Status', value: { label: { text: 'Done' } } }) }, { 4: 'Ann' })
  assert.equal(line, 'Ann changed Status to Done')
  assert.equal(historyText({ user_id: '9', event: 'create_pulse', data: '{}' }, {}), 'Someone created the card')
})

test('status choices come by column title in the order monday lists them', () => {
  const col = (title, s) => ({ title, settings_str: JSON.stringify(s) })
  assert.deepEqual(statusChoices([
    col('Status', { labels: { 0: 'Working on it', 1: 'Done', 2: 'Stuck', 6: 'Open' }, labels_positions_v2: { 0: 1, 1: 2, 2: 0, 6: 5 } }),
    col('Priority', { labels: { 3: { name: 'High' }, 0: 'Low' } }),
    { title: 'Empty' },
  ]), { status: ['Stuck', 'Working on it', 'Done', 'Open'], priority: ['Low', 'High'], empty: [] })
})
