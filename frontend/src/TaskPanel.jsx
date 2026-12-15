import { useEffect, useState, useRef } from 'react'
import { motion } from 'motion/react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { api } from './api.js'
import { cardLink, cardPrompt, FINDING, isDone, key, labelOptions, looksLikeMarkdown, OPS, opsParts, subField, PRIORITY_COLOR, safeUrl, split, statusColor, STATUS_ORDER, statusChoices } from './logic.js'
import { AddTask, Avatars, Copy, Flag, Pill, Tags } from './ui.jsx'

const EXTRA = ['type', 'product module', 'release status', 'development team', 'epic', 'product manager', 'target quarter', 'company id', 'ready for qa date']
const Row = ({ label, wide, children }) => <><dt className="text-dim">{label}</dt><dd className={wide ? 'min-w-0 md:col-span-3' : 'min-w-0'}>{children || '–'}</dd></>
const FIBONACCI = ['1', '2', '3', '5', '8', '13', '21']  // a card already holding another value keeps it as an extra choice
const hours = v => v && `${v}h`
const FIELD = 'rounded-md border border-line bg-panel px-2 py-1 outline-none focus:border-accent'

function Choice({ label, value, options, onChange, className = '' }) {
  const all = !value || options.some(o => key(o) === key(value)) ? options : [value, ...options]
  return (
    <select aria-label={label} value={all.find(o => key(o) === key(value)) || ''} onChange={e => onChange(e.target.value)} className={`${FIELD} ${className}`}>
      <option value="">–</option>
      {all.map(o => <option key={o}>{o}</option>)}
    </select>
  )
}

// shortcut: people are matched by name and teams cannot be assigned; read ids from the people column if names ever collide.
function People({ value, onPick }) {
  const [users, setUsers] = useState(null)
  const [q, setQ] = useState('')
  const names = split(value)
  const box = useRef(null)
  useEffect(() => {
    const close = e => { if (box.current?.open && !box.current.contains(e.target)) box.current.open = false }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  const load = e => e.target.open && !users && api('users').then(d => setUsers(d.users)).catch(() => setUsers([]))
  const toggle = u => {
    const next = names.includes(u.name) ? names.filter(n => n !== u.name) : [...names, u.name]
    const picked = users.filter(x => next.includes(x.name))
    onPick(picked.map(x => x.name).join(', '), picked.map(x => x.id).join(','))
  }
  return (
    <details ref={box} onToggle={load} className="relative">
      <summary className={`${FIELD} flex cursor-pointer list-none items-center gap-2`}>
        {value ? <><Avatars names={value} /><span className="truncate">{value}</span></> : <span className="text-dim">Assign</span>}
      </summary>
      <div className="absolute z-10 mt-1 w-64 rounded-lg border border-line bg-raise p-2 shadow-2xl">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className={`${FIELD} mb-1 w-full`} />
        <ul className="max-h-56 overflow-auto">
          {!users ? <li className="p-2 text-dim">Loading…</li> : users.filter(u => key(u.name).includes(key(q))).map(u => (
            <li key={u.id}>
              <button aria-pressed={names.includes(u.name)} onClick={() => toggle(u)}
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-panel aria-pressed:text-accent2">
                <Avatars names={u.name} /><span className="truncate">{u.name}</span>{names.includes(u.name) && <span className="ml-auto">✓</span>}
              </button>
            </li>
          ))}
          {users?.length === 0 && <li className="p-2 text-dim">No people found.</li>}
        </ul>
      </div>
    </details>
  )
}

// On Sprint-Ready (a board with a Sprints column): shows the card's sprint and moves the card to another one.
function SprintPicker({ item, sprints, onPlan }) {
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    if (await onPlan(item, sprints.find(s => s.id === pick))) setPick('')
    setBusy(false)
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      {item.f.sprints && <span>{item.f.sprints}</span>}
      <select aria-label="Move to sprint" value={pick} onChange={e => setPick(e.target.value)} className={FIELD}>
        <option value="">{item.f.sprints ? 'Move to sprint…' : 'Add to sprint…'}</option>
        {sprints.filter(s => s.name !== item.f.sprints).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {pick && <button onClick={add} disabled={busy} className="rounded-md bg-accent px-2.5 py-1 font-medium text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button>}
    </span>
  )
}

// Copies the card as an ID, a link or a prompt for Claude.
function CopyMenu({ item, board }) {
  const [done, setDone] = useState('')
  const link = cardLink(location.origin + location.pathname, item.id)
  const choices = [['Card ID', item.id], ['monday link', item.url], ['Cuma link', link], ['Prompt for Claude', cardPrompt(item, board.name, link)]]
  const copy = async (label, text, e) => {
    e.currentTarget.closest('details').open = false
    try { await navigator.clipboard.writeText(text); setDone(`${label} copied`) } catch { setDone('Copy failed') }
    setTimeout(() => setDone(''), 1800)
  }
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded px-1.5 py-0.5 text-xs text-dim hover:text-ink">{done || 'Copy'}</summary>
      <div className="absolute right-0 z-10 mt-1 w-44 rounded-lg border border-line bg-raise p-1 shadow-2xl">
        {choices.filter(c => c[1]).map(([label, text]) => (
          <button key={label} onClick={e => copy(label, text, e)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-panel">{label}</button>
        ))}
      </div>
    </details>
  )
}

// Destructive buttons take a second click.
function Confirm({ label, ask, title, onYes }) {
  const [sure, setSure] = useState(false)
  return (
    <button onClick={() => (sure ? onYes() : setSure(true))} onBlur={() => setSure(false)} aria-label={title} title={title}
      className={`rounded px-1.5 py-0.5 text-xs ${sure ? 'bg-rose-500/20 text-danger' : 'text-dim hover:text-danger'}`}>{sure ? ask : label}</button>
  )
}

// Long text shows five lines until "Show more" or a click into it.
function Clamp({ children, className = '' }) {
  const box = useRef(null)
  const [more, setMore] = useState(false)
  const [long, setLong] = useState(false)
  useEffect(() => { if (!more) setLong(box.current.scrollHeight > box.current.clientHeight + 1) })
  return (
    <>
      <div ref={box} onFocus={() => setMore(true)} className={`${className} ${more ? '' : 'max-h-[5lh] overflow-hidden'}`}>{children}</div>
      {long && <button onClick={() => setMore(!more)} aria-expanded={more} className="mt-1 block text-xs text-accent2 hover:underline">{more ? 'Show less' : 'Show more'}</button>}
    </>
  )
}

const LIMIT = 2000  // monday's long text column keeps no more than this

// Rich text editor that reads and saves markdown, so the text stays readable in monday too.
function Description({ text, onSave }) {
  const ed = useRef(null), base = useRef(null)  // base: the text as the editor first wrote it back, so only real edits are saved
  const [size, setSize] = useState(0)
  const editor = useEditor({
    extensions: [StarterKit, Markdown],
    content: text || '', contentType: 'markdown',
    editorProps: {
      attributes: { 'aria-label': 'Description', role: 'textbox', 'aria-multiline': 'true', class: 'outline-none min-h-[1lh]' },
      handlePaste: (view, e) => {
        const plain = e.clipboardData?.getData('text/plain')
        if (!plain || (e.clipboardData.types.includes('text/html') && !looksLikeMarkdown(plain))) return false  // real rich text pastes as it is
        return ed.current.commands.insertContent(plain, { contentType: 'markdown' })
      },
    },
    onCreate: ({ editor }) => { base.current = editor.getMarkdown().trim() },
    onBlur: ({ editor }) => {
      const md = editor.getMarkdown().trim()
      if (md === base.current) return
      setSize(md.length)
      if (md.length <= LIMIT) { base.current = md; onSave(md) }
    },
  })
  ed.current = editor
  return (
    <>
      <Clamp className="md -mx-1 rounded px-1 leading-relaxed text-ink/85 hover:bg-raise/60 focus-within:bg-raise"><EditorContent editor={editor} /></Clamp>
      {size > LIMIT && <p role="alert" className="mt-1 text-xs text-danger">Not saved: {size} characters, monday keeps at most {LIMIT}. Shorten it and click outside.</p>}
    </>
  )
}

// Files attached to a card or a comment: pictures as thumbnails that open large over the page, other files by name in a new tab.
const IMAGE = ['.png', '.jpg', '.jpeg', '.gif', '.webp']
function Files({ assets }) {
  const [shown, setShown] = useState(null)
  const box = 'block overflow-hidden rounded-lg border border-line bg-panel hover:border-accent'
  const images = assets.filter(a => safeUrl(a.public_url) && IMAGE.includes(key(a.file_extension)))
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {assets.filter(a => safeUrl(a.public_url)).map(a => (
          <li key={a.id}>
            {IMAGE.includes(key(a.file_extension))
              ? <button type="button" onClick={() => setShown(images.indexOf(a))} title={a.name} className={`${box} cursor-zoom-in`}>
                  <img src={a.public_url} alt={a.name} loading="lazy" className="h-28 max-w-56 object-cover" />
                </button>
              : <a href={a.public_url} target="_blank" rel="noopener noreferrer" title={a.name} className={box}>
                  <span className="block max-w-56 truncate px-2.5 py-1.5 text-xs">📎 {a.name}</span>
                </a>}
          </li>
        ))}
      </ul>
      {shown !== null && <Viewer images={images} at={shown} onMove={setShown} onClose={() => setShown(null)} />}
    </>
  )
}

// A picture over the whole page. Clicking it zooms to twice its fitted size around the clicked point; scroll to move around.
// With several pictures, the side arrows or the arrow keys step through them, wrapping at the ends.
function Viewer({ images, at, onMove, onClose }) {
  const [zoom, setZoom] = useState(null)
  const asset = images[at], many = images.length > 1
  const go = step => { setZoom(null); onMove((at + step + images.length) % images.length) }
  const onKey = e => {
    e.stopPropagation()
    if (many && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1) }
  }
  const arrow = 'fixed top-1/2 z-10 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-panel/90 text-2xl text-ink shadow-lg hover:bg-raise'
  const box = useRef()
  useEffect(() => {
    const el = box.current, img = el?.querySelector('img')
    if (zoom && img) el.scrollTo(img.offsetLeft + zoom.fx * img.offsetWidth - el.clientWidth / 2, img.offsetTop + zoom.fy * img.offsetHeight - el.clientHeight / 2)
  }, [zoom])
  const toggle = e => {
    const r = e.currentTarget.getBoundingClientRect()
    setZoom(zoom ? null : { width: r.width * 2, fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height })
  }
  return (
    // Escape closes only the picture, not the task panel behind it, which listens on window
    <dialog ref={el => { box.current = el; el && !el.open && el.showModal() }} onClose={onClose} onKeyDown={onKey}
      onClick={e => e.target === e.currentTarget && onClose()} aria-label={asset.name}
      className="m-0 flex h-screen max-h-none w-screen max-w-none overflow-auto bg-black/85 p-6 outline-none">
      <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)"
        className="fixed right-4 top-4 z-10 grid size-10 place-items-center rounded-full bg-panel/90 text-xl text-ink shadow-lg hover:bg-raise">✕</button>
      {many && <>
        <button type="button" onClick={() => go(-1)} aria-label="Previous picture" title="Previous (←)" className={`${arrow} left-4`}>‹</button>
        <button type="button" onClick={() => go(1)} aria-label="Next picture" title="Next (→)" className={`${arrow} right-4`}>›</button>
      </>}
      <figure className="m-auto">
        <img src={asset.public_url} alt={asset.name} onClick={toggle} style={zoom ? { width: zoom.width, maxWidth: 'none', maxHeight: 'none' } : undefined}
          className={`max-h-[88vh] max-w-[92vw] rounded-lg object-contain shadow-2xl ${zoom ? 'cursor-zoom-out' : 'cursor-zoom-in'}`} />
        <figcaption className="mt-2 text-center text-xs text-dim">{many && `${at + 1} / ${images.length} · `}{asset.name} · <a href={asset.public_url} target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">open in new tab</a></figcaption>
      </figure>
    </dialog>
  )
}

// Subtasks live on a board of their own, whose Status column has its own labels. They are read once per board.
const choices = {}
function useStatuses(boardId) {
  const [list, setList] = useState([])
  useEffect(() => {
    if (!boardId) return
    let live = true
    const load = choices[boardId] ||= api('labels', { id: boardId }).then(d => statusChoices(d.boards[0]?.columns || []).status || [])
      .catch(() => { delete choices[boardId]; return [] })  // without the labels the row still shows its status, as text
    load.then(l => live && setList(l))
    return () => { live = false }
  }, [boardId])
  return list
}

function SubRow({ sub, onEdit, onDelete }) {
  const status = subField(sub, 'status'), done = isDone(status)
  const statuses = useStatuses(sub.board?.id)
  const rename = e => { const v = e.target.value.trim(); if (v) onEdit(sub, 'name', v); else e.target.value = sub.name }
  const desc = subField(sub, 'description'), owner = subField(sub, 'owner'), tags = subField(sub, 'tags')
  const [open, setOpen] = useState(!!desc)  // rows that carry a description start open, so the detail is not missed
  return (
    <li className="rounded-lg border border-line px-2 py-1.5">
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Details of ${sub.name}`} title="Details"
          className={`w-3 flex-none transition-transform ${open ? 'rotate-90' : ''} ${desc ? 'text-ink' : 'text-dim'}`}>▸</button>
        <input type="checkbox" checked={done} onChange={e => onEdit(sub, 'status', e.target.checked ? statuses.find(isDone) || 'Done' : '')} aria-label={`Done: ${sub.name}`} className="accent-emerald-500" />
        <input key={sub.name} defaultValue={sub.name} title={sub.name} aria-label="Name" onBlur={rename} onKeyDown={e => e.key === 'Enter' && e.target.blur()}
          className={`min-w-0 flex-1 rounded bg-transparent px-1 outline-none focus:bg-raise ${done ? 'text-dim line-through' : ''}`} />
        {statuses.length > 0
          ? <span className="flex flex-none items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: statusColor(status) }} />
              <Choice label={`Status of ${sub.name}`} value={status} options={statuses} onChange={v => onEdit(sub, 'status', v)} className="max-w-36 py-0.5 text-xs" /></span>
          : status && !done && <Pill status={status} />}
        <Confirm label="✕" ask="Delete?" title={`Delete ${sub.name}`} onYes={() => onDelete(sub)} />
      </div>
      {open && (
        <div className="ml-5 mt-1.5 border-t border-line pt-1.5">
          {(owner || tags || subField(sub, 'priority')) && (
            <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-dim">
              {owner && <><Avatars names={owner} /><span>{owner}</span></>}<Flag priority={subField(sub, 'priority')} /><Tags text={tags} />
            </p>
          )}
          <Description text={desc} onSave={md => onEdit(sub, 'description', md)} />
        </div>
      )}
    </li>
  )
}

function SubList({ title, big, subs, label, item, tag, sub }) {
  const Title = big ? 'h3' : 'h4'
  return (
    <section aria-label={title}>
      <Title className={big ? 'mb-2 mt-7 font-semibold' : 'mb-1.5 mt-3 text-xs font-semibold uppercase tracking-wide text-dim'}>{title} · {subs.length}</Title>
      <ul className="grid gap-1.5">
        {subs.map(s => <SubRow key={s.id} sub={s} onEdit={(...a) => sub.edit(item, ...a)} onDelete={s => sub.remove(item, s)} />)}
      </ul>
      <AddTask label={label} onCreate={name => sub.add(item, name, tag)} />
    </section>
  )
}

export function TaskPanel({ board, item, onChange, onRemove, sub, sprints, onPlan, onOpenLinked, onClose }) {
  const [updates, setUpdates] = useState(null)
  const [files, setFiles] = useState([])  // what is attached to the card itself; a comment's files come with the comment
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState('')  // 'busy', or why the comment was not sent
  const f = item.f

  useEffect(() => {
    let live = true
    api('item', { id: item.id }).then(d => { if (live) { setUpdates(d.items[0]?.updates || []); setFiles(d.items[0]?.assets || []) } }).catch(e => live && setError(e.message))
    return () => { live = false }
  }, [item.id])

  useEffect(() => {
    // Esc inside a text box leaves the box (which saves it) instead of closing the card and losing the text
    const onKey = e => e.key === 'Escape' && (e.target.closest?.('input, textarea, [contenteditable="true"]') ? document.activeElement.blur() : onClose())
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  const set = k => v => onChange(item, k, v)
  // a field typed in and saved on blur or Enter; key remounts it when the value changes elsewhere
  const typed = (k, label, props) => <input aria-label={label} key={f[k]} defaultValue={f[k]} onBlur={e => set(k)(e.target.value.trim())}
    onKeyDown={e => e.key === 'Enter' && e.target.blur()} {...props} />
  const num = (k, label) => typed(k, label, { type: 'number', min: 0, step: 0.5, className: `${FIELD} w-20` })
  const date = (k, label) => <input type="date" aria-label={label} value={(f[k] || '').slice(0, 10)} onChange={e => set(k)(e.target.value)} className={FIELD} />
  const send = async e => {
    e.preventDefault()
    if (!draft.trim()) return
    setSending('busy')
    try {
      const made = (await api('comment', { item: item.id, body: draft.trim() })).create_update
      setUpdates(u => [made, ...(u || [])]); setDraft(''); setSending('')
    } catch (err) { setSending(err.message) }
  }

  const parts = opsParts(item.subitems)
  const clickup = safeUrl(((f.clickup || '').match(/https:\/\/\S+/) || [])[0])
  const link = 'underline decoration-dim underline-offset-2 hover:text-ink'
  return (
    <motion.div className="fixed inset-0 z-20 flex justify-end bg-black/60 backdrop-blur-sm" onClick={onClose}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div role="dialog" aria-modal="true" aria-label={item.name} onClick={e => e.stopPropagation()}
        initial={{ x: 80 }} animate={{ x: 0 }} exit={{ x: 80 }} transition={{ type: 'spring', damping: 28, stiffness: 280 }}
        className="flex h-full w-[min(1100px,96vw)] border-l border-line bg-bg shadow-2xl max-md:flex-col">
        <article className="min-w-0 flex-1 overflow-auto p-8">
          <p className="text-dim">{board.name}
            {' · '}<Copy text={item.id} label={`#${item.id}`} title="Copy the card id" className="hover:text-ink" />
            {safeUrl(item.url) && <> · <Copy text={item.url} label="Copy link" title="Copy the card's monday link; pasted into the search box here, it opens this card" className={link} /></>}
            {safeUrl(item.url) && <> · <a className={link} href={item.url} target="_blank" rel="noopener">Open in monday</a></>}
            {clickup && <> · <a className={link} href={clickup} target="_blank" rel="noopener">ClickUp</a></>}
          </p>
          <h2 className="mb-5 mt-2">
            <textarea rows={1} defaultValue={item.name} aria-label="Card name" onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), e.target.blur())}
              onBlur={e => { const v = e.target.value.trim(); if (v) onChange(item, 'name', v); else e.target.value = item.name }}
              className="field-sizing-content -mx-1 block w-[calc(100%+0.5rem)] resize-none rounded bg-transparent px-1 text-2xl font-semibold leading-tight outline-none hover:bg-raise/60 focus:bg-raise" />
          </h2>
          <dl className="grid grid-cols-[110px_1fr_110px_1fr] items-center gap-x-3 gap-y-3 max-md:grid-cols-[110px_1fr]">
            <Row label="Status">{board.ids.status
              ? <span className="flex items-center gap-2"><span className="size-2.5 flex-none rounded-full" style={{ background: statusColor(f.status) }} /><Choice label="Status" value={f.status} options={labelOptions(board, 'status', STATUS_ORDER)} onChange={set('status')} /></span>
              : <Pill status={f.status} />}</Row>
            <Row label="Assignees">{board.ids.assignee
              ? <People value={f.assignee} onPick={(names, ids) => onChange(item, 'assignee', names, ids)} />
              : f.assignee}</Row>
            <Row label="Dates" wide>{board.ids['start date'] && board.ids['due date']
              ? <span className="flex flex-wrap items-center gap-2">{date('start date', 'Start date')}<span className="text-dim">→</span>{date('due date', 'Due date')}</span>
              : [f['start date'], f['due date']].filter(Boolean).join(' → ')}</Row>
            <Row label="Priority">{board.ids.priority
              ? <Choice label="Priority" value={f.priority} options={labelOptions(board, 'priority', Object.keys(PRIORITY_COLOR))} onChange={set('priority')} />
              : f.priority}</Row>
            <Row label="Time estimate">{board.ids['time estimate h'] ? <span className="flex items-center gap-1">{num('time estimate h', 'Time estimate in hours')}h</span> : hours(f['time estimate h'])}</Row>
            <Row label="Sprint points">{board.ids['sprint points'] ? <Choice label="Sprint points" value={f['sprint points']} options={FIBONACCI} onChange={set('sprint points')} /> : f['sprint points']}</Row>
            <Row label="Time spent">{board.ids['time spent h'] ? <span className="flex items-center gap-1">{num('time spent h', 'Time spent in hours')}h</span> : hours(f['time spent h'])}</Row>
            <Row label="Tags" wide>{board.ids.tags
              ? typed('tags', 'Tags', { placeholder: 'Comma separated, e.g. backend, api', className: `${FIELD} w-full` })
              : f.tags && <span className="flex flex-wrap gap-1"><Tags text={f.tags} /></span>}</Row>
            {board.ids.sprints && <Row label="Sprint" wide><SprintPicker item={item} sprints={sprints} onPlan={onPlan} /></Row>}
            {Object.entries(item.links || {}).map(([k, ids]) => (
              <Row key={k} label={board.titles[k] || k} wide>
                <button onClick={() => onOpenLinked(ids[0])} title="Open the linked card" className="text-left underline decoration-dim underline-offset-2 hover:text-accent2">{f[k] || 'Open'}</button>
              </Row>
            ))}
          </dl>
          <h3 className="mb-2 mt-7 font-semibold">Description</h3>
          {board.ids.description
            ? <Description text={f.description} onSave={set('description')} />
            : <p className="whitespace-pre-wrap break-words leading-relaxed text-ink/85">{f.description || 'No description.'}</p>}
          {files.length > 0 && <><h3 className="mb-2 mt-7 font-semibold">Attachments · {files.length}</h3><Files assets={files} /></>}
          <h3 className="mb-2 mt-7 font-semibold">Fields</h3>
          <dl className="grid grid-cols-[160px_1fr] gap-x-3 gap-y-2.5 rounded-xl border border-line bg-panel/60 p-4">
            {EXTRA.filter(k => k in board.titles).map(k => <Row key={k} label={board.titles[k]}>{f[k]}</Row>)}
          </dl>
          <SubList title="Subtasks" big subs={parts.rest} label="Add subtask" item={item} sub={sub} />
          <h3 className="mt-7 font-semibold">Activity</h3>
          <form onSubmit={send} className="mt-3 grid gap-2">
            <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={3} placeholder="Write a comment" aria-label="Comment" className={FIELD} />
            {sending && sending !== 'busy' && <p role="alert" className="text-xs text-danger">{sending}</p>}
            <button disabled={sending === 'busy' || !draft.trim()} className="justify-self-end rounded-md bg-accent px-3 py-1 font-medium text-white disabled:opacity-40">Comment</button>
          </form>
          {error ? <p role="alert" className="py-4 text-danger">{error}</p>
            : !updates ? <div className="shimmer mt-4 h-24 rounded-lg" />
            : updates.length === 0 ? <p className="py-4 text-dim">No activity yet.</p>
            : updates.map(u => (
              <div key={u.id} className="mt-3 border-t border-line pt-3">
                <b>{u.creator?.name || 'Unknown'}</b>
                <time className="ml-2 text-xs text-dim">{new Date(u.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                <Clamp className="mt-1 whitespace-pre-wrap break-words text-xs text-ink/85">{u.text_body}</Clamp>
                {u.assets?.length > 0 && <div className="mt-2"><Files assets={u.assets} /></div>}
              </div>
            ))}
        </article>
        <aside className="w-[400px] flex-none overflow-auto border-l border-line bg-panel px-4 pb-4 pt-7 max-md:w-auto max-md:border-l-0 max-md:border-t">
          <div className="flex items-center justify-end gap-1">
            <CopyMenu item={item} board={board} />
            <Confirm label="Archive" ask="Archive card?" title="Archive this card" onYes={() => onRemove(item, 'archive')} />
            <Confirm label="Delete" ask="Delete card?" title="Delete this card" onYes={() => onRemove(item, 'delete')} />
            <button autoFocus onClick={onClose} aria-label="Close" className="rounded-md px-2 py-1 text-base hover:bg-raise">✕</button>
          </div>
          <div className="-mt-4">
            <SubList title="Test findings" big subs={parts[FINDING]} label="Add test finding" item={item} tag={FINDING} sub={sub} />
          </div>
          <h3 className="mt-7 font-semibold">Operational work</h3>
          {Object.entries(OPS).map(([tag, title]) => (
            <SubList key={tag} title={title} subs={parts[tag]} label={`Add ${title.toLowerCase()}`} item={item} tag={tag} sub={sub} />
          ))}
        </aside>
      </motion.div>
    </motion.div>
  )
}
