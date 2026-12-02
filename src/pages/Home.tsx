import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate } from 'react-router'

import { AsciiArt } from '../components/AsciiArt'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { Frame } from '../components/Frame'
import { KeyCap } from '../components/KeyCap'
import { DotRule, Leader } from '../components/Leader'
import { Logo } from '../components/Logo'
import { MenuItem } from '../components/MenuItem'
import { Modal } from '../components/Modal'
import { PromptInput } from '../components/PromptInput'
import { Segmented } from '../components/Segmented'
import { Spinner } from '../components/Spinner'
import { TLink } from '../components/TLink'
import { banner, menu, phosphors, prompt, usps } from '../content'
import { Output, effect, parse } from '../lib/commands'
import { cx } from '../lib/cx'
import { isTypingTarget, overlayOpen, useReducedMotion } from '../lib/motion'
import { load, save } from '../lib/storage'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

type Entry = { id: number; input: string }

const SESSION_KEY = 'phosphor.session'
const MAX_ENTRIES = 40

export function Home() {
  useTitle()
  const navigate = useNavigate()
  const term = useTerminal()
  const reduced = useReducedMotion()

  const [sel, setSel] = useState(0)
  const [uspOpen, setUspOpen] = useState(false)
  const [view, setView] = useState<'usp' | 'session'>('usp')
  const [entries, setEntries] = useState<Entry[]>(() => load<Entry[]>(SESSION_KEY, []))
  const [pending, setPending] = useState<number | null>(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [recall, setRecall] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const usp = usps[sel]

  useEffect(() => save(SESSION_KEY, entries.slice(-MAX_ENTRIES)), [entries])
  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [entries, pending, view])

  const run = useCallback(
    (raw: string) => {
      const input = raw.trim()
      if (!input) {
        setError(prompt.emptyHint)
        return
      }
      setError(undefined)
      setValue('')
      setRecall(null)
      const parsed = parse(input)
      const log = effect(parsed, {
        setPhosphor: term.setPhosphor,
        setFx: term.setFx,
        navigate,
        clear: () => {
          setEntries([])
          setView('usp')
        },
        openShortcuts: () => term.openOverlay('shortcuts'),
        openSignal: () => term.openOverlay('signal'),
      })
      if (!log) return
      const id = Date.now()
      setEntries((e) => [...e, { id, input }].slice(-MAX_ENTRIES))
      setView('session')
      // A described task "thinks" briefly so the loading state is visible.
      if (parsed.kind === 'task') {
        setPending(id)
        window.setTimeout(() => setPending((p) => (p === id ? null : p)), reduced ? 400 : 1400)
      }
    },
    [navigate, reduced, term],
  )

  // Home-only keys. Global keys (H D G L C F K ?) live in App.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (overlayOpen() || isTypingTarget(e)) return
      const t = e.target as HTMLElement
      const onControl = t.closest('button, a, [role="radio"]') !== null
      const k = e.key
      if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'ArrowDown' || k === 'ArrowRight') {
        if (t.closest('[role="radiogroup"]')) return
        e.preventDefault()
        const d = k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 1
        setSel((s) => (s + d + usps.length) % usps.length)
        setView('usp')
      } else if (/^[1-5]$/.test(k)) {
        setSel(Number(k) - 1)
        setView('usp')
      } else if (k === 'Enter' && !onControl) {
        e.preventDefault()
        setUspOpen(true)
      } else if (k === 'u' || k === 'U') {
        setUspOpen(true)
      } else if (k === 'e' || k === 'E') {
        run('examples')
      } else if (k === 'a' || k === 'A') {
        run('about')
      } else if (k === '/') {
        e.preventDefault()
        inputRef.current?.focus()
      } else if (k === 'Escape' && view === 'session') {
        setView('usp')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [run, view])

  const onPromptKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const past = entries.map((x) => x.input)
    if (e.key === 'Escape') {
      e.currentTarget.blur()
    } else if (e.key === 'ArrowUp' && past.length) {
      e.preventDefault()
      const i = recall === null ? past.length - 1 : Math.max(0, recall - 1)
      setRecall(i)
      setValue(past[i])
    } else if (e.key === 'ArrowDown' && recall !== null) {
      e.preventDefault()
      const i = recall + 1
      if (i >= past.length) {
        setRecall(null)
        setValue('')
      } else {
        setRecall(i)
        setValue(past[i])
      }
    }
  }

  const pick = (text: string) => {
    setValue(text)
    inputRef.current?.focus()
  }

  const actions: Record<string, () => void> = {
    E: () => run('examples'),
    A: () => run('about'),
    D: () => navigate('/docs'),
    G: () => navigate('/pricing'),
  }

  return (
    <Frame nav={false} className="gap-3">
      <h1 className="sr-only">Phosphor, a coding agent on your laptop and in the cloud</h1>

      <div className="flex items-stretch gap-4 sm:gap-6">
        <Logo className="hidden h-[118px] w-[118px] shrink-0 self-center sm:block" />
        <Banner title={banner.title} right={banner.right} lines={banner.lines} className="min-w-0 flex-1" />
      </div>

      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_268px]">
        {/* Left: the selected USP, or the session log once you type. */}
        <section aria-labelledby="usp-kicker" className="flex min-w-0 flex-col">
          <Leader className="text-body">
            <span id="usp-kicker">{view === 'usp' ? usp.kicker : prompt.sessionTitle}</span>
          </Leader>
          {view === 'usp' ? (
            <>
              <p className="m-0 text-body" aria-live="polite">
                {usp.headline[0]}
              </p>
              <p className="m-0 text-body">{usp.route}</p>
              <div className="flex h-[clamp(180px,21vw,300px)] items-center justify-center">
                <AsciiArt key={usp.art} art={usp.art} label={`Illustration: ${usp.label.toLowerCase()}`} />
              </div>
              {usp.caption.map((c) => (
                <p key={c} className="m-0 text-body">
                  {c}
                </p>
              ))}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 text-body text-ph-dim">
                <span>{entries.length} LINES IN THIS SESSION</span>
                <span className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => run('clear')}>
                    {prompt.clear}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setView('usp')}>
                    {prompt.back} [ESC]
                  </Button>
                </span>
              </div>
              <div
                ref={logRef}
                role="log"
                aria-live="polite"
                aria-label="Session output"
                tabIndex={0}
                className="scroll-ph focus-ring mt-1 h-[clamp(240px,23.5vw,344px)] overflow-y-auto pr-2 text-body"
              >
                {entries.map((e) => (
                  <div key={e.id} className="row-in mb-3">
                    <p className="m-0">
                      {prompt.label} {'›'} {e.input}
                    </p>
                    {pending === e.id ? (
                      <p className="m-0 flex items-center gap-2 text-ph-dim">
                        <Spinner label="Working" /> {prompt.thinking.join(' / ')}
                      </p>
                    ) : (
                      <Output input={e.input} onPick={pick} />
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Right: the USP menu and the key legend. */}
        <aside aria-label="Why Phosphor" className="flex flex-col gap-2">
          <nav aria-label="Main" className="flex flex-wrap items-center text-body">
            {menu.nav.map((n, i) => (
              <span key={n.to} className="flex items-center">
                {i > 0 && <span className="px-1.5" aria-hidden="true">/</span>}
                <TLink to={n.to} className="inline-flex min-h-10 items-center lg:min-h-7">
                  {n.label}
                </TLink>
              </span>
            ))}
          </nav>
          <div>
            <h2 className="m-0 text-body font-normal">{menu.title}</h2>
            <DotRule className="mt-1" />
          </div>
          <div className="flex flex-col gap-0.5">
            {usps.map((u, i) => (
              <MenuItem
                key={u.id}
                index={i + 1}
                label={u.label}
                selected={i === sel && view === 'usp'}
                className="lg:min-h-[34px]"
                onClick={() => {
                  if (i === sel && view === 'usp') setUspOpen(true)
                  setSel(i)
                  setView('usp')
                }}
              />
            ))}
          </div>
          <p className="m-0 text-body">
            {menu.keyboardReady}
            <br />
            {menu.keyboardHint}
          </p>
          <div className="flex flex-col items-start text-body">
            <LegendRow onClick={() => setUspOpen(true)} label={menu.readUsp} k="U" enter />
            <LegendRow onClick={() => term.openOverlay('shortcuts')} label={menu.allShortcuts} k="?" enter />
            <LegendRow
              onClick={term.cyclePhosphor}
              label={`${menu.colorLabel}: ${phosphors.find((p) => p.id === term.phosphor)?.label}`}
              k="C"
            />
            <LegendRow onClick={() => term.openOverlay('signal')} label={menu.secret} k="K" enter />
          </div>
        </aside>
      </div>

      {/* The prompt panel. */}
      <section aria-label="Prompt" className="rounded-tl-[18px] border-l-2 border-t-2 border-ph-faint pl-3 pt-2 sm:pl-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:gap-6">
          <div className="min-w-0 flex-1 text-body">
            {prompt.intro.map((l) => (
              <Leader key={l}>{l}</Leader>
            ))}
          </div>
          <div className="grid shrink-0 grid-cols-2 bg-ph px-1 py-1 text-ph-ink shadow-glow-sm [text-shadow:none] md:flex md:w-[190px] md:flex-col">
            {prompt.actions.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={actions[a.key]}
                className={cx(
                  'focus-ring flex min-h-10 items-center justify-between gap-2 px-2 text-body leading-none hover:bg-ph-ink/15 md:min-h-[26px]',
                  'focus-visible:!outline-ph-ink',
                )}
              >
                <span>
                  {a.label} {a.external && <span aria-hidden="true">{'↗'}</span>}
                </span>
                <KeyCap k={a.key} />
              </button>
            ))}
          </div>
        </div>
        <PromptInput
          ref={inputRef}
          className="mt-2"
          value={value}
          onChange={(v) => {
            setValue(v)
            if (error) setError(undefined)
          }}
          onSubmit={() => run(value)}
          onKeyDown={onPromptKey}
          busy={pending !== null}
          error={error}
        />
      </section>

      <UspModal open={uspOpen} index={sel} onClose={() => setUspOpen(false)} onMove={setSel} />
    </Frame>
  )
}

function LegendRow({ label, k, enter, onClick }: { label: string; k: string; enter?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring flex min-h-10 items-center gap-2 px-1 text-left hover:bg-ph/15 lg:min-h-7">
      <span>{label}</span>
      <KeyCap k={k} />
      {enter && <span aria-hidden="true">{'↵'}</span>}
    </button>
  )
}

function UspModal({ open, index, onClose, onMove }: { open: boolean; index: number; onClose: () => void; onMove: (i: number) => void }) {
  const term = useTerminal()
  const navigate = useNavigate()
  const u = usps[index]
  const go = (d: number) => onMove((index + d + usps.length) % usps.length)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`USP ${String(index + 1).padStart(2, '0')} / ${u.label}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button size="sm" onClick={() => go(-1)}>
              {'< PREV'}
            </Button>
            <Button size="sm" onClick={() => go(1)}>
              {'NEXT >'}
            </Button>
          </div>
          <Button
            variant="fill"
            size="sm"
            onClick={() => {
              onClose()
              navigate('/pricing')
            }}
          >
            START FREE [G]
          </Button>
        </div>
      }
    >
      <p className="m-0 text-lead">{u.headline[0]}</p>
      <p className="m-0 mt-1 text-body text-ph-dim">{u.route}</p>
      <div className="mt-4 flex flex-col gap-3 text-lead">
        {u.detail.map((d) => (
          <p key={d} className="m-0 normal-case">
            {d}
          </p>
        ))}
      </div>
      {u.id === 'display-config' && (
        <div className="mt-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-body text-ph-dim">PHOSPHOR [C]</span>
            <Segmented label="Phosphor colour" value={term.phosphor} options={phosphors} onChange={term.setPhosphor} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-body text-ph-dim">SCANLINES + FLICKER [F]</span>
            <Segmented
              label="Scanlines and flicker"
              value={term.fx ? 'on' : 'off'}
              options={[
                { id: 'on', label: 'ON' },
                { id: 'off', label: 'OFF' },
              ]}
              onChange={(v) => term.setFx(v === 'on')}
            />
          </div>
        </div>
      )}
    </Modal>
  )
}
