import { useState } from 'react'
import { hashColor, initials, isOverdue, key, localDate, PRIORITY_COLOR, split, statusColor } from './logic.js'

const Avatar = ({ name, className = 'size-6 text-[9px]' }) => (
  <span title={name} style={{ background: `linear-gradient(135deg, ${hashColor(name)}, ${hashColor(name + name)})` }}
    className={`grid place-items-center rounded-full font-bold text-white ${className}`}>{initials(name)}</span>
)

export const Avatars = ({ names }) => (
  <span className="flex -space-x-1.5">
    {split(names).map(n => <Avatar key={n} name={n} className="size-6 text-[9px] ring-2 ring-bg" />)}
  </span>
)

// The assignee filter: one avatar per person, any number can be picked. people: [{ name, count }].
// Past `max` people the rest hide behind "+N"; a picked person always stays in sight.
export function PeopleFilter({ people, picked, onToggle, max = 8 }) {
  const [all, setAll] = useState(false)
  const shown = all ? people : people.filter((p, i) => i < max || picked.includes(p.name))
  const hidden = people.length - shown.length
  return (
    <div role="group" aria-label="Assignees" className="flex items-center gap-1">
      {shown.map(p => {
        const on = picked.includes(p.name)
        return (
          <button key={p.name} onClick={() => onToggle(p.name)} aria-pressed={on} aria-label={p.name} title={`${p.name} · ${p.count} ${p.count === 1 ? 'card' : 'cards'}`}
            className={`rounded-full transition hover:-translate-y-0.5 hover:opacity-100 ${on ? 'ring-2 ring-accent ring-offset-2 ring-offset-bg' : picked.length ? 'opacity-40' : ''}`}>
            <Avatar name={p.name} className="size-7 text-[10px]" />
          </button>
        )
      })}
      {(hidden > 0 || all && people.length > max) && (
        <button onClick={() => setAll(!all)} aria-expanded={all} title={all ? 'Show fewer people' : 'Show everyone'}
          className="grid h-7 min-w-7 place-items-center rounded-full border border-line bg-panel px-1.5 text-[11px] text-dim hover:text-ink">{all ? '−' : `+${hidden}`}</button>
      )}
    </div>
  )
}

export function Pill({ status }) {
  const c = statusColor(status)
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{ background: `color-mix(in srgb, ${c} 20%, transparent)`, color: `color-mix(in srgb, ${c} 55%, var(--color-ink))` }}>
      <span className="size-2 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
      {status || 'No status'}
    </span>
  )
}

export const Flag = ({ priority }) => priority
  ? <span className="whitespace-nowrap font-medium" style={{ color: PRIORITY_COLOR[key(priority)] || '#87909e' }}>⚑ {priority}</span>
  : null

export const Tags = ({ text }) => split(text).map(t => (
  <span key={t} className="rounded bg-accent/15 px-1.5 py-px text-[11px] text-accent">{t}</span>
))

export const Due = ({ item, today }) => item.f['due date']
  ? <span className={isOverdue(item, today) ? 'font-medium text-danger' : 'text-dim'}>
      {localDate(item.f['due date']).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
  : null

// A button that copies `text` and says so for a moment. Clicks stay inside it, so it can sit on a card that opens on click.
export function Copy({ text, label, title, className = '' }) {
  const [done, setDone] = useState(false)
  const copy = async e => {
    e.stopPropagation()
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200) } catch {}  // refused without focus or permission
  }
  return <button onClick={copy} title={title} aria-label={title} className={className}>{done ? 'Copied' : label}</button>
}

export const Panel = ({ title, children, className = '' }) => (
  <section className={`rounded-xl border border-line bg-panel/80 p-4 backdrop-blur ${className}`}>
    {title && <h3 className="mb-3 text-[13px] font-semibold">{title}</h3>}
    {children}
  </section>
)

export function AddTask({ onCreate, label = 'Add task' }) {
  const [name, setName] = useState('')
  return (
    <form onSubmit={e => { e.preventDefault(); if (name.trim()) { onCreate(name.trim()); setName('') } }}>
      <input value={name} onChange={e => setName(e.target.value)} placeholder={`+ ${label}`} aria-label={label}
        className="w-full rounded-md bg-transparent px-2 py-1.5 outline-none placeholder:text-dim hover:bg-raise focus:bg-raise" />
    </form>
  )
}
