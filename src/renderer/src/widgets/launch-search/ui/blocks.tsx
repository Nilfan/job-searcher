import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_PREFERENCES } from '@contract/search/preference-constants'
import {
  MAX_MAX_JOBS,
  MAX_PROMPT_SEEN_JOBS,
  areaConflicts,
  directionConflicts,
  directionInputs,
  type LaunchChange,
  type LaunchParams,
  type LaunchPreference,
  type LaunchPreferenceBlock,
  type ResumeVariant
} from '@contract/search/launch'
import { CURRENCIES, isBlacklisted, type Currency } from '@contract/search/request'
import { findModel, useModels } from '@/entities/codex-model'
import { criteriaFromDraft, criteriaToDraft, type CriteriaDraft } from '@/entities/profile'
import { SearchRulesForm } from '@/features/edit-search-rules'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { CountryMultiSelect } from '@/shared/ui'

type Set = (fn: (d: LaunchParams) => LaunchParams) => void

/** One collapsible block: title, a one-line summary, "changed for this run", reset and (where it applies) save. */
export function Block(props: {
  title: string
  summary: ReactNode
  changes: LaunchChange[]
  open?: boolean
  onReset(): void
  /** "Save to my settings" for blocks that have saved settings. */
  onSave?: () => void
  saveNote?: string
  /** Plan 7.11: an error of the check that belongs to this block: the block opens and shows it, focus goes in. */
  error?: string | null
  children: ReactNode
}) {
  const { t } = useI18n()
  const n = props.changes.length
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!props.error || !el) return
    el.open = true
    requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'nearest' })
      el.querySelector<HTMLElement>(
        '[aria-invalid="true"], .launch-block-body input, .launch-block-body textarea'
      )?.focus()
    })
  }, [props.error])
  return (
    <details className={`launch-block${props.error ? ' invalid' : ''}`} open={props.open} ref={ref}>
      <summary>
        <span className="launch-block-title">{props.title}</span>
        <span className="muted small launch-block-summary">{props.summary}</span>
        {n > 0 && <span className="badge changed">{t('launch.changedForRun', { n })}</span>}
      </summary>
      <div className="launch-block-body">
        {props.error && (
          <div className="error-box small" role="alert">
            {props.error}
          </div>
        )}
        {props.children}
        {n > 0 && (
          <div className="toolbar launch-block-actions">
            <button className="link small" onClick={props.onReset}>
              {t('launch.resetBlock')}
            </button>
            {props.onSave && (
              <button className="small" onClick={props.onSave} title={t('launch.saveBlockHint')}>
                {t('launch.saveBlock')}
              </button>
            )}
          </div>
        )}
        {n > 0 && props.saveNote && <p className="muted small">{props.saveNote}</p>}
      </div>
    </details>
  )
}

/**
 * What the closed Direction block shows (plan 4.7): the actual choice, not just the mode. "Choose directions"
 * lists every picked title on its own line, or says that none is picked.
 */
export function DirectionSummary({ direction }: { direction: LaunchParams['direction'] }) {
  const { t } = useI18n()
  if (direction.mode === 'auto') return <>{t('launch.dirSummary.auto')}</>
  if (direction.mode === 'free') return <>{t('launch.dirSummary.free')}</>
  if (direction.mode === 'custom') {
    const text = direction.text.trim()
    return (
      <>
        {t('launch.dirSummary.custom')}
        {text && `: ${text.length > 120 ? `${text.slice(0, 117)}…` : text}`}
      </>
    )
  }
  const picked = direction.picked.map((i) => direction.options[i]).filter(Boolean)
  if (picked.length === 0) return <>{t('launch.dirSummary.nonePicked')}</>
  return (
    <span className="launch-dir-summary">
      {picked.map((o, i) => (
        <span key={i}>{o.title}</span>
      ))}
    </span>
  )
}

export function RunFields({ draft, set, signedIn }: { draft: LaunchParams; set: Set; signedIn: boolean }) {
  const { t } = useI18n()
  const { models } = useModels(signedIn)
  const model = findModel(models, draft.model)
  return (
    <div className="row-fields launch-run">
      <label className="field">
        <span>{t('launch.maxJobs')}</span>
        <input
          type="number"
          min={1}
          max={MAX_MAX_JOBS}
          step={1}
          value={Number.isFinite(draft.maxJobs) ? draft.maxJobs : ''}
          onChange={(e) => set((d) => ({ ...d, maxJobs: e.target.value === '' ? NaN : Number(e.target.value) }))}
          aria-describedby="launch-maxjobs-hint"
        />
      </label>
      <label className="field">
        <span>{t('models.model')}</span>
        <select
          value={draft.model ?? ''}
          disabled={models.length === 0}
          onChange={(e) => set((d) => ({ ...d, model: e.target.value || null, effort: null }))}
        >
          <option value="">{t('models.default')}</option>
          {models.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('models.effort')}</span>
        <select
          value={draft.effort ?? ''}
          disabled={!model}
          onChange={(e) => set((d) => ({ ...d, effort: e.target.value || null }))}
        >
          <option value="">{t('models.effortDefault')}</option>
          {model?.efforts.map((x) => (
            <option key={x.effort} value={x.effort}>
              {x.effort}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('launch.language')}</span>
        <select
          value={draft.language}
          onChange={(e) => set((d) => ({ ...d, language: e.target.value === 'ru' ? 'ru' : 'en' }))}
        >
          <option value="en">English</option>
          <option value="ru">Русский</option>
        </select>
      </label>
      <p className="muted small" id="launch-maxjobs-hint">
        {t('launch.maxJobsHint', { max: MAX_MAX_JOBS })}
      </p>
    </div>
  )
}

export function DirectionFields(props: {
  draft: LaunchParams
  set: Set
  suggesting: boolean
  aiBlockedReason: string | undefined
  onSuggest(): void
  onCancelSuggest(): void
  onOpenRules(): void
}) {
  const { t } = useI18n()
  const { draft, set } = props
  const d = draft.direction
  const outdated = d.options.length > 0 && d.optionsFor !== directionInputs(draft)
  const ownConflicts = d.mode === 'custom' ? directionConflicts(d.text, draft.criteria.hard) : []
  const setDir = (patch: Partial<LaunchParams['direction']>) =>
    set((x) => ({ ...x, direction: { ...x.direction, ...patch } }))
  return (
    <div className="launch-direction">
      <div role="radiogroup" aria-label={t('launch.block.direction')} className="launch-modes">
        {(['auto', 'choose', 'custom', 'free'] as const).map((mode) => (
          <label key={mode} className="checkbox">
            <input type="radio" name="launch-mode" checked={d.mode === mode} onChange={() => setDir({ mode })} />
            <span>
              <b>{t(`launch.mode.${mode}`)}</b> <span className="muted small">{t(`launch.mode.${mode}Hint`)}</span>
            </span>
          </label>
        ))}
      </div>

      {d.mode === 'custom' && (
        <label className="field">
          <span>{t('launch.ownDirection')}</span>
          <textarea
            rows={3}
            value={d.text}
            placeholder={t('launch.ownDirectionPlaceholder')}
            onChange={(e) => setDir({ text: e.target.value })}
          />
          <small className="muted">{t('launch.ownDirectionHint')}</small>
        </label>
      )}

      {d.mode === 'choose' && (
        <>
          <div className="toolbar">
            <button
              disabled={props.suggesting || props.aiBlockedReason !== undefined}
              title={props.aiBlockedReason}
              onClick={props.onSuggest}
            >
              {props.suggesting
                ? t('launch.suggesting')
                : d.options.length
                  ? t('launch.suggestAgain')
                  : t('launch.suggest')}
            </button>
            {props.suggesting && (
              <button className="link" onClick={props.onCancelSuggest}>
                {t('prefs.cancel')}
              </button>
            )}
          </div>
          <small className="muted">{t('launch.suggestHint')}</small>
          {outdated && <div className="warn-box">{t('launch.optionsOutdated')}</div>}
          {d.options.length > 0 && (
            <ul className="launch-options">
              {d.options.map((o, i) => (
                <li key={i}>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={d.picked.includes(i)}
                      onChange={(e) =>
                        setDir({
                          picked: e.target.checked
                            ? [...d.picked, i].sort((a, b) => a - b)
                            : d.picked.filter((x) => x !== i)
                        })
                      }
                    />
                    <span>
                      <b>{o.title}</b> — {o.what}
                      {o.roles && <span className="muted"> · {o.roles}</span>}
                      <br />
                      <span className="small muted">{o.basis}</span>
                    </span>
                  </label>
                  {o.conflicts.length > 0 && (
                    <div className="warn-box small">
                      {t('launch.conflicts', { rules: o.conflicts.join('; ') })}{' '}
                      <button className="link small" onClick={props.onOpenRules}>
                        {t('launch.editRules')}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {ownConflicts.length > 0 && (
        <div className="warn-box small">
          {t('launch.conflicts', { rules: ownConflicts.join('; ') })}{' '}
          <button className="link small" onClick={props.onOpenRules}>
            {t('launch.editRules')}
          </button>
        </div>
      )}
    </div>
  )
}

/** True when the run cannot start: the resume text of the draft is empty (plan 7.11; a saved resume is not enough). */
export const resumeMissing = (draft: LaunchParams) => !draft.resume?.text.trim()

/** Plan 9.1: the summary is chosen but has no text: the run cannot start (the full text is never put in its place). */
export const summaryMissing = (draft: LaunchParams) =>
  draft.resume?.variant === 'summary' && !draft.resume.summary?.text.trim()

const pct = (short: number, full: number) => (full > 0 ? Math.max(1, Math.round((short / full) * 100)) : 0)

/**
 * The resume of this run (plan 7.11): always part of the search, never switched off; its text can be edited for this
 * run. An empty text shows an error at the field, and the dialog cannot be checked until it is fixed. Plan 9.1: a
 * radio group picks what is sent, the full resume (default) or the saved summary; only the chosen text is shown for
 * editing and sent. Without a saved summary the choice is disabled, with a way to create one.
 */
export function ResumeFields({
  draft,
  set,
  onCreateSummary
}: {
  draft: LaunchParams
  set: Set
  /** Leaves the dialog (the draft is kept) for About me, where the summary is made. */
  onCreateSummary(): void
}) {
  const { t, locale } = useI18n()
  const r = draft.resume
  if (!r) return <p className="error small">{t('launch.noResume')}</p>
  const empty = resumeMissing(draft)
  const summaryEmpty = summaryMissing(draft)
  const fullChars = r.text.trim().length
  const summaryChars = r.summary?.text.trim().length ?? 0
  const setVariant = (variant: ResumeVariant) => set((d) => ({ ...d, resume: d.resume && { ...d.resume, variant } }))
  return (
    <>
      <p className="muted small">
        {t('launch.resumeAlways')} {r.fileName ? t('launch.resumeFrom', { file: r.fileName }) : t('launch.resumeTyped')}
        {r.edited && ` ${t('launch.resumeEdited')}`}
      </p>
      <div className="resume-variant">
        <span className="small" id="launch-resume-variant-label">
          {t('launch.resumeVariant')}
        </span>
        <div role="radiogroup" aria-labelledby="launch-resume-variant-label" className="launch-modes">
          <label className="checkbox">
            <input
              type="radio"
              name="launch-resume-variant"
              checked={r.variant === 'full'}
              onChange={() => setVariant('full')}
            />
            <span>
              <b>{t('launch.resumeVariant.full')}</b>{' '}
              <span className="muted small">
                {t('launch.resumeVariant.fullHint', { n: fullChars.toLocaleString(locale) })}
              </span>
            </span>
          </label>
          <label className="checkbox">
            <input
              type="radio"
              name="launch-resume-variant"
              checked={r.variant === 'summary'}
              disabled={!r.summary}
              aria-describedby={r.summary ? undefined : 'launch-no-summary'}
              onChange={() => setVariant('summary')}
            />
            <span>
              <b>{t('launch.resumeVariant.summary')}</b>{' '}
              <span className="muted small">
                {r.summary
                  ? t('launch.resumeVariant.summaryHint', {
                      n: summaryChars.toLocaleString(locale),
                      pct: pct(summaryChars, fullChars)
                    })
                  : t('launch.resumeVariant.noSummary')}
              </span>
            </span>
          </label>
        </div>
        {!r.summary && (
          <p className="small" id="launch-no-summary">
            <button className="link small" onClick={onCreateSummary}>
              {t('launch.resumeVariant.createSummary')} →
            </button>
          </p>
        )}
        <p className="muted small">{t('launch.resumeVariant.onlyChosen')}</p>
      </div>

      {r.variant === 'summary' && r.summary ? (
        <>
          {r.summary.stale && <div className="warn-box small">{t('launch.summaryStale')}</div>}
          <textarea
            id="launch-resume-summary"
            rows={10}
            className="launch-resume"
            aria-label={t('launch.resumeVariant.summary')}
            aria-invalid={summaryEmpty || undefined}
            aria-describedby={summaryEmpty ? 'launch-summary-error' : undefined}
            value={r.summary.text}
            onChange={(e) =>
              set((d) => ({
                ...d,
                resume: d.resume && {
                  ...d.resume,
                  summary: d.resume.summary && { ...d.resume.summary, text: e.target.value }
                }
              }))
            }
          />
          {summaryEmpty && (
            <small className="field-error" id="launch-summary-error" role="alert">
              {t('launch.summaryEmpty')}
            </small>
          )}
          {empty ? (
            <small className="field-error" id="launch-resume-error" role="alert">
              {t('launch.resumeEmpty')}
            </small>
          ) : (
            <p className="muted small">
              {t('launch.resumeVariant.fullStillRequired', { n: fullChars.toLocaleString(locale) })}
            </p>
          )}
          <p className="muted small">{t('launch.summaryFileKept')}</p>
        </>
      ) : (
        <>
          <textarea
            id="launch-resume"
            rows={10}
            className="launch-resume"
            aria-label={t('launch.block.resume')}
            aria-invalid={empty || undefined}
            aria-describedby={empty ? 'launch-resume-error' : undefined}
            value={r.text}
            onChange={(e) => set((d) => ({ ...d, resume: d.resume && { ...d.resume, text: e.target.value } }))}
          />
          {empty && (
            <small className="field-error" id="launch-resume-error" role="alert">
              {t('launch.resumeEmpty')}
            </small>
          )}
          <p className="muted small">{t('launch.resumeFileKept')}</p>
        </>
      )}
    </>
  )
}

export function WishesFields({ draft, set }: { draft: LaunchParams; set: Set }) {
  const { t } = useI18n()
  return (
    <>
      <CountryMultiSelect
        label={t('profile.countries')}
        value={draft.countries}
        onChange={(countries) => set((d) => ({ ...d, countries }))}
      />
      <div className="row-fields">
        <label className="field">
          <span>{t('profile.salary')}</span>
          <input
            type="number"
            min={0}
            value={draft.minSalary ?? ''}
            placeholder={t('launch.notSet')}
            onChange={(e) =>
              set((d) => ({
                ...d,
                minSalary: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) || null
              }))
            }
          />
        </label>
        <label className="field">
          <span>{t('profile.currency')}</span>
          <select value={draft.currency} onChange={(e) => set((d) => ({ ...d, currency: e.target.value as Currency }))}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">{t('launch.salaryHint')}</p>
      <label className="field">
        <span>{t('profile.wishes')}</span>
        <textarea rows={4} value={draft.wishes} onChange={(e) => set((d) => ({ ...d, wishes: e.target.value }))} />
      </label>
    </>
  )
}

/** The rules form of About me, on the draft; its text fields keep their own state while typing. */
export function RulesFields({ draft, set }: { draft: LaunchParams; set: Set }) {
  const [form, setForm] = useState<CriteriaDraft>(() => criteriaToDraft(draft.criteria))
  return (
    <SearchRulesForm
      idPrefix="launch-rules"
      value={form}
      onChange={(next) => {
        setForm(next)
        set((d) => ({ ...d, criteria: criteriaFromDraft(next) }))
      }}
    />
  )
}

/**
 * Every company the app knows, whatever its status (plan 4.7). A ticked company is left out of this run: its jobs
 * are dropped. A new draft starts with all of them ticked. Unticking is a run-only choice: the company status,
 * ratings, notes and application history never change. "Tick all" and "Untick all" act on the whole list; the
 * search field only hides rows and never changes their marks.
 */
export function CompaniesFields({
  draft,
  set,
  savedNames
}: {
  draft: LaunchParams
  set: Set
  savedNames: ReadonlySet<string>
}) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [name, setName] = useState('')
  const q = query.trim().toLowerCase()
  const all = draft.companies
  const shown = all.filter((c) => !q || c.name.toLowerCase().includes(q))
  const excluded = all.filter((c) => c.excluded).length
  const setAll = (excluded: boolean) => set((d) => ({ ...d, companies: d.companies.map((c) => ({ ...c, excluded })) }))
  const toggle = (target: string, on: boolean) =>
    set((d) => ({
      ...d,
      companies:
        on || savedNames.has(target.toLowerCase())
          ? d.companies.map((c) => (c.name === target ? { ...c, excluded: on } : c))
          : // A company typed for this run only goes away when unticked.
            d.companies.filter((c) => c.name !== target || !c.addedForRun)
    }))
  const add = () => {
    const value = name.trim()
    if (!value) return
    set((d) =>
      d.companies.some((c) => c.name.toLowerCase() === value.toLowerCase())
        ? {
            ...d,
            companies: d.companies.map((c) =>
              c.name.toLowerCase() === value.toLowerCase() ? { ...c, excluded: true } : c
            )
          }
        : {
            ...d,
            companies: [
              ...d.companies,
              { name: value, status: 'known', ambiguousName: false, excluded: true, addedForRun: true }
            ]
          }
    )
    setName('')
  }
  return (
    <>
      <p className="small">{t('launch.companiesHint')}</p>
      <div className="toolbar launch-companies-tools">
        <span className="small" aria-live="polite">
          {t('launch.companiesCount', { n: excluded, total: all.length })}
        </span>
        <button className="link small" disabled={excluded === all.length} onClick={() => setAll(true)}>
          {t('launch.tickAll')}
        </button>
        <button className="link small" disabled={excluded === 0} onClick={() => setAll(false)}>
          {t('launch.untickAll')}
        </button>
        {all.length > 8 && (
          <input
            type="search"
            className="search-input"
            value={query}
            placeholder={t('launch.blacklistSearch')}
            aria-label={t('launch.blacklistSearch')}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>
      {all.length === 0 && <p className="muted small">{t('launch.companiesEmpty')}</p>}
      {q && shown.length === 0 && <p className="muted small">{t('launch.companiesNoMatch')}</p>}
      <ul className="launch-companies">
        {shown.map((c) => (
          <li key={c.name}>
            <label className="launch-company">
              <input type="checkbox" checked={c.excluded} onChange={(e) => toggle(c.name, e.target.checked)} />
              <span className="launch-company-name">
                {c.name}{' '}
                <span className={`muted small${isBlacklisted(c.status) ? ' bad' : ''}`}>
                  {c.addedForRun ? t('launch.excludedForRun') : t(`companyStatus.${c.status}`)}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {/* Plan 7.11: a visible label, so the purpose is clear after typing starts. */}
      <label className="field-label" htmlFor="launch-exclude-name">
        {t('launch.excludeForRunLabel')}
      </label>
      <div className="toolbar">
        <input
          id="launch-exclude-name"
          value={name}
          placeholder={t('launch.excludeForRunPlaceholder')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button disabled={!name.trim()} onClick={add}>
          {t('launch.excludeForRun')}
        </button>
      </div>
    </>
  )
}

export function PreferenceFields(props: {
  kind: 'company' | 'job'
  block: LaunchPreferenceBlock
  onChange(block: LaunchPreferenceBlock): void
  onOpenPreferences(): void
}) {
  const { t } = useI18n()
  const { block } = props
  const [text, setText] = useState('')
  const [dir, setDir] = useState<'more' | 'less'>('more')
  const update = (key: string, patch: Partial<LaunchPreference>) =>
    props.onChange({ ...block, items: block.items.map((p) => (p.key === key ? { ...p, ...patch } : p)) })
  const full = block.items.length >= MAX_PREFERENCES
  return (
    <>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={block.use}
          onChange={(e) => props.onChange({ ...block, use: e.target.checked })}
        />
        {t(`launch.usePreferences.${props.kind}`)}
      </label>
      {!block.built && (
        <p className="muted small">
          {t('launch.profileNotBuilt')}{' '}
          <button className="link small" onClick={props.onOpenPreferences}>
            {t('launch.openPreferences')}
          </button>
        </p>
      )}
      {block.stale && (
        <div className="warn-box small">
          {t('launch.profileStale')}{' '}
          <button className="link small" onClick={props.onOpenPreferences}>
            {t('launch.openPreferences')}
          </button>
        </div>
      )}
      <ul className={`launch-list${block.use ? '' : ' off'}`}>
        {block.items.map((p) => {
          const edited = p.saved !== null && (p.text !== p.saved.text || p.direction !== p.saved.direction)
          return (
            <li key={p.key} className={p.enabled ? undefined : 'off'}>
              <div className="launch-pref-head">
                <input
                  type="checkbox"
                  checked={p.enabled}
                  aria-label={t('launch.usePreference', { name: p.title })}
                  onChange={(e) => update(p.key, { enabled: e.target.checked })}
                />
                <span className={`origin-tag ${p.origin === 'run' ? 'edited' : p.origin}`}>
                  {t(`launch.origin.${p.origin}`)}
                </span>
                {edited && <span className="badge changed">{t('launch.editedForRun')}</span>}
                <select
                  value={p.direction}
                  aria-label={t('launch.prefDirection')}
                  onChange={(e) => update(p.key, { direction: e.target.value === 'less' ? 'less' : 'more' })}
                >
                  <option value="more">{t('launch.more')}</option>
                  <option value="less">{t('launch.less')}</option>
                </select>
                {p.origin === 'run' && (
                  <button
                    className="link small"
                    onClick={() => props.onChange({ ...block, items: block.items.filter((x) => x.key !== p.key) })}
                  >
                    {t('prefs.delete')}
                  </button>
                )}
              </div>
              {p.origin === 'generated' && (
                <div className="small">
                  <b>{p.title}</b>
                </div>
              )}
              <textarea
                rows={2}
                value={p.text}
                aria-label={p.title}
                onChange={(e) => update(p.key, { text: e.target.value })}
              />
              {p.basis && (
                <details className="small">
                  <summary>{t('launch.basis')}</summary>
                  <p className="muted">{p.basis}</p>
                  {edited && <p className="muted">{t('launch.originalText', { text: p.saved?.text ?? '' })}</p>}
                </details>
              )}
            </li>
          )
        })}
      </ul>
      {block.items.length === 0 && <p className="muted small">{t('launch.noPreferences')}</p>}
      <div className="toolbar">
        <input
          value={text}
          placeholder={t('launch.addPreferencePlaceholder')}
          aria-label={t('launch.addPreferenceLabel')}
          disabled={full}
          onChange={(e) => setText(e.target.value)}
        />
        <select
          value={dir}
          aria-label={t('launch.prefDirection')}
          onChange={(e) => setDir(e.target.value === 'less' ? 'less' : 'more')}
        >
          <option value="more">{t('launch.more')}</option>
          <option value="less">{t('launch.less')}</option>
        </select>
        <button
          disabled={full || !text.trim()}
          title={full ? t('prefs.noRoom', { max: MAX_PREFERENCES }) : undefined}
          onClick={() => {
            props.onChange({
              ...block,
              items: [
                ...block.items,
                {
                  key: `r:new:${Date.now()}`,
                  origin: 'run',
                  title: text.trim(),
                  text: text.trim(),
                  direction: dir,
                  enabled: true,
                  saved: null,
                  basis: null,
                  tentative: false
                }
              ]
            })
            setText('')
          }}
        >
          {t('launch.addForRun')}
        </button>
      </div>
    </>
  )
}

export function AreaFields({ draft, set }: { draft: LaunchParams; set: Set }) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const areas = draft.areas
  const update = (key: string, patch: Partial<LaunchParams['areas']['items'][number]>) =>
    set((d) => ({
      ...d,
      areas: { ...d.areas, items: d.areas.items.map((a) => (a.key === key ? { ...a, ...patch } : a)) }
    }))
  return (
    <>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={areas.use}
          onChange={(e) => set((d) => ({ ...d, areas: { ...d.areas, use: e.target.checked } }))}
        />
        {t('launch.useAreas')}
      </label>
      <ul className={`launch-list${areas.use ? '' : ' off'}`}>
        {areas.items.map((a) => (
          <li key={a.key} className={a.enabled ? undefined : 'off'}>
            {/* Plan 4.7: checkbox, name field and tag on one line; the field takes the room between them. */}
            <div className="launch-area-row">
              <input
                type="checkbox"
                checked={a.enabled}
                aria-label={t('areas.useInSearch', { name: a.name })}
                onChange={(e) => update(a.key, { enabled: e.target.checked })}
              />
              <input
                className="launch-area-name"
                value={a.name}
                aria-label={t('areas.form.name')}
                onChange={(e) => update(a.key, { name: e.target.value })}
              />
              <span className={`origin-tag ${a.origin === 'run' ? 'edited' : a.origin}`}>
                {t(`launch.origin.${a.origin}`)}
              </span>
              {a.origin === 'run' && (
                <button
                  className="link small"
                  onClick={() =>
                    set((d) => ({ ...d, areas: { ...d.areas, items: d.areas.items.filter((x) => x.key !== a.key) } }))
                  }
                >
                  {t('prefs.delete')}
                </button>
              )}
            </div>
            <input
              className="small"
              value={a.description}
              placeholder={t('areas.form.descriptionPlaceholder')}
              aria-label={t('areas.form.description')}
              onChange={(e) => update(a.key, { description: e.target.value })}
            />
            {a.enabled && areaConflicts(a, draft.criteria.hard).length > 0 && (
              <div className="warn-box small">
                {t('launch.areaConflicts', { rules: areaConflicts(a, draft.criteria.hard).join('; ') })}
              </div>
            )}
          </li>
        ))}
      </ul>
      {areas.items.length === 0 && <p className="muted small">{t('launch.noAreas')}</p>}
      <div className="toolbar">
        <input
          value={name}
          placeholder={t('areas.form.namePlaceholder')}
          aria-label={t('areas.form.name')}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          disabled={!name.trim()}
          onClick={() => {
            set((d) => ({
              ...d,
              areas: {
                ...d.areas,
                items: [
                  ...d.areas.items,
                  {
                    key: `r:new:${Date.now()}`,
                    name: name.trim(),
                    description: '',
                    examples: [],
                    origin: 'run',
                    enabled: true,
                    saved: null
                  }
                ]
              }
            }))
            setName('')
          }}
        >
          {t('launch.addForRun')}
        </button>
      </div>
    </>
  )
}

export function HistoryFields({ draft, set }: { draft: LaunchParams; set: Set }) {
  const { t, locale } = useI18n()
  return (
    <>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={draft.seenJobs.include}
          onChange={(e) => set((d) => ({ ...d, seenJobs: { ...d.seenJobs, include: e.target.checked } }))}
        />
        {t('launch.sendSeenJobs', { n: draft.seenJobs.items.length })}
      </label>
      <p className="muted small">
        {t('launch.seenJobsHint')}
        {draft.seenJobs.items.length > MAX_PROMPT_SEEN_JOBS &&
          ` ${t('launch.seenJobsCap', { n: MAX_PROMPT_SEEN_JOBS })}`}
      </p>
      {draft.seenJobs.items.length > 0 && (
        <details className="small">
          <summary>{t('launch.showList')}</summary>
          <ul>
            {draft.seenJobs.items.map((j) => (
              <li key={j.url}>
                {j.company} — {j.title}
              </li>
            ))}
          </ul>
        </details>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={draft.history.include}
          onChange={(e) => set((d) => ({ ...d, history: { ...d.history, include: e.target.checked } }))}
        />
        {t('launch.sendHistory', { n: draft.history.items.length })}
      </label>
      {draft.history.items.length > 0 && (
        <ul className="small muted">
          {draft.history.items.map((h, i) => (
            <li key={i}>
              {new Date(h.at).toLocaleDateString(locale)} · {t(`launch.mode.${h.mode}`)}
              {h.text && `: ${h.text}`}
              {h.done && (
                <div>
                  {t('launch.historyDone', {
                    directions:
                      h.done.directions
                        .map((d) => `${d.text} (${t(`run.outcome.${d.outcome}` as MessageKey)})`)
                        .join('; ') || '—',
                    queries: h.done.queries.length,
                    employers: h.done.employers.length
                  })}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
