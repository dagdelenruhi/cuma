import { normalize } from './logic.js'

// There is no server: the browser talks to monday directly with the user's own API key, kept in this browser only.
const URL = import.meta.env.VITE_MONDAY_URL || 'https://api.monday.com/v2'  // overridable in dev, to work against a mock
const WORKSPACE_ID = import.meta.env.VITE_WORKSPACE_ID || '8162750'  // monday "PRODUCT HUB" workspace
export const SPRINT_READY = import.meta.env.VITE_SPRINT_READY || '5107384953'  // its filtered views are the teams' sprints
export const SPRINTS = import.meta.env.VITE_SPRINTS || '5108268918'  // one item per sprint, with its start and end dates

const ITEM = `
fragment I on Item {
  id name url group { id title }
  column_values {
    id text type
    ... on BoardRelationValue { display_value linked_item_ids }
    ... on PeopleValue { persons_and_teams { id kind } }
  }
  subitems {
    id name board { id }
    column_values { id text type column { title } ... on PeopleValue { persons_and_teams { id kind } } }
  }
}`

const QUERIES = {
  me: 'query { me { id name } }',
  nav: `query($ws: [ID!], $page: Int!) {
    folders(workspace_ids: $ws, limit: 100, page: $page) { id name }
    boards(workspace_ids: $ws, limit: 100, page: $page, state: active) { id name type board_folder_id items_count }
  }`,
  // q: a view's filter, so monday sends only that view's cards
  board: `query($id: [ID!], $q: ItemsQuery) {
    boards(ids: $id) { id name columns { id title type settings_str } items_page(limit: 200, query_params: $q) { cursor items { ...I } } }
  }` + ITEM,
  page: 'query($cursor: String!) { next_items_page(cursor: $cursor, limit: 200) { cursor items { ...I } } }' + ITEM,
  // public_url is a link to monday's file store that needs no sign-in and stops working after about an hour, so it is read when a card opens
  item: `query($id: [ID!], $page: Int!) {
    items(ids: $id) { id assets { ...A } updates(limit: 25, page: $page) { id text_body created_at creator { id name } assets { ...A } } }
  }
  fragment A on Asset { id name file_extension public_url }`,
  // monday searches one column id per query, and each board's text columns have their own ids, so this matches card names.
  // Descriptions and subtask names are matched from boards already open in this tab (see cachedBoards).
  search: `query($ids: [ID!], $q: CompareValue!) {
    boards(ids: $ids, limit: 50) {
      id items_page(limit: 50, query_params: {rules: [{column_id: "name", compare_value: $q, operator: contains_text}]}) {
        items { id name group { title } column_values(ids: ["status"]) { text } }
      }
    }
  }`,
  find: 'query($id: [ID!]) { items(ids: $id) { id board { id } parent_item { id board { id } } } }',
  // the boards' newest change; a different id than last time means someone changed a card. Pass the subtask board too.
  latest: 'query($id: [ID!]) { boards(ids: $id) { activity_logs(limit: 1) { id } } }',
  // column changes on one card. create_update and the like are skipped by the caller; comments come from `item`.
  history: `query($board: [ID!], $item: [ID!]) {
    boards(ids: $board) { activity_logs(item_ids: $item, limit: 40) { id event created_at user_id data } }
  }`,
  users: 'query($page: Int!) { users(limit: 100, page: $page) { id name } }',
  teams: 'query { teams { id name } }',
  // every column, so a subtask board's status labels and its Tags column id come from one read
  columns: 'query($id: [ID!]) { boards(ids: $id) { columns { id title type settings_str } } }',
  // The columns name the views' filter conditions before a sprint's cards load.
  sprints: `query($views: [ID!], $sprints: [ID!]) {
    views: boards(ids: $views) { views { id name filter } columns { id title type settings_str } }
    sprints: boards(ids: $sprints) {
      columns { id title type }
      items_page(limit: 500) { cursor items { id name column_values(types: [date]) { text column { title } } } }
    }
  }`,
  sprintPage: `query($cursor: String!) {
    next_items_page(cursor: $cursor, limit: 500) { cursor items { id name column_values(types: [date]) { text column { title } } } }
  }`,
  // puts a card in a sprint, or sets a people column: both take JSON, which change_simple_column_value does not
  link: `mutation($board: ID!, $item: ID!, $col: String!, $val: JSON!) {
    change_column_value(board_id: $board, item_id: $item, column_id: $col, value: $val) { id }
  }`,
  set: `mutation($board: ID!, $item: ID!, $col: String!, $val: String, $create: Boolean) {
    change_simple_column_value(board_id: $board, item_id: $item, column_id: $col, value: $val, create_labels_if_missing: $create) { id }
  }`,
  create: `mutation($board: ID!, $group: String, $name: String!, $values: JSON) {
    create_item(board_id: $board, group_id: $group, item_name: $name, column_values: $values) { id url }
  }`,
  subtask: `mutation($item: ID!, $name: String!, $values: JSON) {
    create_subitem(parent_item_id: $item, item_name: $name, column_values: $values) {
      id name board { id }
      column_values { id text type column { title } ... on PeopleValue { persons_and_teams { id kind } } }
    }
  }`,
  delete: 'mutation($item: ID!) { delete_item(item_id: $item) { id } }',  // monday keeps deleted items in its recycle bin
  archive: 'mutation($item: ID!) { archive_item(item_id: $item) { id } }',  // can be restored from the board's archive in monday
  comment: `mutation($item: ID!, $body: String!) {
    create_update(item_id: $item, body: $body) { id text_body created_at creator { id name } }
  }`,
  // mentions_list is a newer argument; plain comments use `comment` so an older API version still posts
  commentMention: `mutation($item: ID!, $body: String!, $mentions: [UpdateMention!]) {
    create_update(item_id: $item, body: $body, mentions_list: $mentions) { id text_body created_at creator { id name } }
  }`,
  editComment: `mutation($id: ID!, $body: String!) { edit_update(id: $id, body: $body) { id text_body } }`,
  deleteComment: 'mutation($id: ID!) { delete_update(id: $id) { id } }',
}

// The key lives in localStorage. Private windows may refuse storage; the user is then asked again after a reload.
export const savedKey = () => { try { return localStorage.monday_key || '' } catch { return '' } }
export function saveKey(key) {
  try { key ? (localStorage.monday_key = key) : localStorage.removeItem('monday_key') } catch {}
  location.reload()  // a fresh start also drops every cached board of the previous key
}

const escapeHtml = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export async function api(name, vars = {}, key = savedKey()) {
  if (name === 'nav') vars = { ws: [WORKSPACE_ID], page: vars.page || 1 }
  if (name === 'sprints') vars = { views: [SPRINT_READY], sprints: [SPRINTS] }
  if (name === 'search') vars = { ids: vars.ids, q: [vars.q] }
  if (name === 'item') vars = { id: vars.id, page: vars.page || 1 }
  if (name === 'comment' || name === 'commentMention' || name === 'editComment') vars = { ...vars, body: escapeHtml(vars.body).replace(/\n/g, '<br>') }
  if (name === 'commentMention') vars.mentions = (vars.mentions || []).map(m => ({ id: String(m.id), type: m.kind === 'team' ? 'Team' : 'User' }))
  let res
  try {
    res = await fetch(URL, { method: 'POST', headers: { Authorization: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: QUERIES[name], variables: vars }) })
  } catch {
    // monday answers a refused key without CORS headers, so the browser reports it exactly like a lost connection
    throw new Error('monday did not answer. Either the API key is wrong or no longer valid, or the connection is down.')
  }
  if (res.status === 401) {
    if (key === savedKey() && key) saveKey('')  // the saved key stopped working: back to the key screen
    throw new Error('monday did not accept this API key.')
  }
  const json = await res.json().catch(() => ({ errors: [{ message: `Unexpected response (${res.status})` }] }))
  if (json.errors?.length || json.error_message) throw new Error(json.error_message || json.errors.map(e => e.message).join('; '))
  return json.data
}

const byId = list => [...new Map(list.map(x => [x.id, x])).values()]

// monday caps a page at 100. Keep asking until a short page, so a workspace past the first page is not cut off.
export async function loadNav() {
  const folders = [], boards = []
  for (let page = 1; page <= 20; page++) {
    const data = await api('nav', { page })
    folders.push(...(data.folders || []))
    boards.push(...(data.boards || []))
    if ((data.folders || []).length < 100 && (data.boards || []).length < 100) break
  }
  return { folders: byId(folders), boards: byId(boards) }
}

// People and teams, paged, so a name collision can be told apart by id. Cached for the tab.
let peopleCache
export function loadPeople() {
  return peopleCache ||= (async () => {
    const users = []
    for (let page = 1; page <= 50; page++) {
      const list = (await api('users', { page })).users || []
      users.push(...list.map(u => ({ id: String(u.id), name: u.name, kind: 'person' })))
      if (list.length < 100) break
    }
    const teams = ((await api('teams')).teams || []).map(t => ({ id: String(t.id), name: t.name, kind: 'team' }))
    return [...users, ...teams]
  })().catch(e => { peopleCache = null; throw e })
}

const colCache = {}
export function boardColumns(id) {
  return colCache[id] ||= api('columns', { id }).then(d => d.boards[0]?.columns || []).catch(e => { delete colCache[id]; throw e })
}

// Follows the cursor, so a Sprints board past 500 items is not cut off.
export async function loadSprints() {
  const data = await api('sprints')
  const board = data.sprints?.[0]
  if (!board?.items_page) return data
  let { cursor, items } = board.items_page
  items = items || []
  while (cursor) {
    const page = (await api('sprintPage', { cursor })).next_items_page
    items = items.concat(page.items)
    cursor = page.cursor
  }
  return { ...data, sprints: [{ ...board, items_page: { items } }] }
}

const cache = {}
const settled = {}  // boards whose load has finished, so search can see their descriptions without waiting on a promise
export const cachedBoards = () => Object.values(settled)
export const forget = id => { delete cache[id]; delete settled[id] }  // the board changed behind our back; load it again next time
// keep edits when the board is reopened; a board still loading is cached by loadBoard once its last page is in.
// A board and its views share cards, so the other copies are dropped and load again with the edit.
export const remember = board => {
  if (board.loading) return board
  const id = board.key || board.id
  for (const k in cache) if (k !== id && k.split('.')[0] === board.id) delete cache[k]
  for (const k in settled) if (k !== id && k.split('.')[0] === board.id) delete settled[k]
  settled[id] = board
  cache[id] = Promise.resolve(board)
  return board
}

// shortcut: loads every item of a board into the browser; move filtering to monday if boards like Sprint-Ready feel slow.
// onPage gets each page as soon as it arrives, so big boards show their first cards without waiting for the last.
// view: a sprint view from sprintViews, whose cards alone are loaded with its query `q`; id is then "<board id>.<view id>.<filters>",
// so the same view under other filters is cached apart.
export function loadBoard(id, onPage, view) {
  const shape = items => (view ? { ...normalize(board, items), key: id, name: view.name, dates: view.dates } : normalize(board, items))
  let board
  return (cache[id] ||= (async () => {
    board = (await api('board', { id: id.split('.')[0], q: view?.q })).boards[0]
    if (!board) throw new Error('Board not found')
    let { cursor, items } = board.items_page
    onPage?.(shape(items))
    while (cursor) {
      const page = (await api('page', { cursor })).next_items_page
      items = items.concat(page.items)
      cursor = page.cursor
      onPage?.(shape(page.items))
    }
    const full = shape(items)
    settled[id] = full
    return full
  })().catch(e => { delete cache[id]; throw e }))
}
