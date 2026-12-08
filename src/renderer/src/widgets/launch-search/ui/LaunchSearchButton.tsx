import { useEffect, useMemo, useRef, useState } from 'react'
import { parseErrorMessage, type ErrorCode } from '@contract/errors'
import {
  launchChanges,
  needsDirection,
  type LaunchBlock,
  type LaunchParams,
  type LaunchPreview,
  type LaunchState,
  type SavableBlock
} from '@contract/search/launch'
import { useAiBusy } from '@/entities/ai-activity'
import {
  cancelDirections,
  cancelSearch,
  loadLaunchState,
  previewLaunch,
  PromptDialog,
  promptMeta,
  saveLaunchBlock,
  startLaunch,
  suggestDirections,
  useSearchRun
} from '@/entities/search-run'
import { useSession } from '@/entities/session'
import { translateError, useI18n } from '@/shared/i18n'
import { ConfirmDialog, ErrorTriangleIcon, useModalDialog } from '@/shared/ui'
import { changesOf, directionTouched, resetBlock, takeSavedBlock, withSavedSummary } from '../model/draft'
import {
  AreaFields,
  Block,
  CompaniesFields,
  DirectionFields,
  DirectionSummary,
  HistoryFields,
  PreferenceFields,
  ResumeFields,
  resumeMissing,
  RulesFields,
  summaryMissing,
  RunFields,
  WishesFields
} from './blocks'
import { LaunchBrief } from './LaunchBrief'

/**
 * A draft left to set up interest areas or preferences elsewhere (plan 4.5). Reopening the dialog restores it,
 * with those blocks taken fresh from the saved settings so the new areas and preferences show up.
 */
let parked: LaunchParams | null = null

/** Plan 7.11: errors of the check that belong to one block of the parameters (shown at that block). */
const ERROR_BLOCK: Partial<Record<ErrorCode, LaunchBlock>> = {
  badMaxJobs: 'run',
  resumeEmpty: 'resume',
  resumeTooLong: 'resume',
  resumeRequired: 'resume',
  needResume: 'resume',
  summaryEmpty: 'resume',
  summaryTooLong: 'resume',
  needCountry: 'wishes',
  unknownCurrency: 'wishes',
  directionEmpty: 'direction',
  directionNotPicked: 'direction'
}

/**
 * Manual search (Stage 5, two steps since plan 7.11). The button opens "Search parameters", a form of everything the
 * search will use, filled from the saved settings. Edits apply to this run only, unless a block is saved to the
 * settings. "Check parameters" validates the draft into one snapshot; on success the form is replaced by a separate
 * brief dialog (Cancel → Back → Start search) drawn from that snapshot, and Start sends exactly it, once. Back returns
 * to the form with the whole draft; any edit then needs a new check. Only one of the two dialogs is open at a time,
 * and both belong to one preparation with one draft. While any search runs, the button stops it instead.
 */
export function LaunchSearchButton(props: {
  canSearch: boolean
  onResult(error: unknown): void
  /** Opens the Preferences tab of Companies or Jobs (to build or rebuild a profile). */
  onOpenPreferences(kind: 'company' | 'job'): void
  /** Opens About me (interest areas and their suggestions). */
  /** Plan 9.1: `summary` leads to the resume summary on About me. */
  onOpenProfile(part?: 'summary'): void
}) {
  const { t, locale } = useI18n()
  const { running } = useSearchRun()
  const { signedIn } = useSession()
  const ai = useAiBusy('search')
  const directionsAi = useAiBusy('directions')
  const [state, setState] = useState<LaunchState | null>(null)
  const [draft, setDraftState] = useState<LaunchParams | null>(null)
  const [preview, setPreview] = useState<LaunchPreview | null>(null)
  const [opening, setOpening] = useState(false)
  const [checking, setChecking] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Plan 7.11: an error of the check, shown at its block (null block = for the whole form). */
  const [checkError, setCheckError] = useState<{ block: LaunchBlock | null; text: string } | null>(null)
  const [starting, setStarting] = useState(false)
  const [briefError, setBriefError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)
  /** Remounts the blocks after a reset, so fields with their own typing state start from the new values. */
  const [generation, setGeneration] = useState(0)
  const rulesRef = useRef<HTMLDivElement>(null)
  const areasRef = useRef<HTMLDivElement>(null)
  const open = draft !== null
  // Dismissing either step (Escape, backdrop) is Cancel: it asks before dropping edits, and never starts a search.
  const ref = useModalDialog(open && preview === null, { busy: checking, onDismiss: () => close() })
  const briefDialog = useModalDialog(open && preview !== null, { busy: starting, onDismiss: () => close() })
  const draftOpen = useRef(false)
  draftOpen.current = open
  /** The page's button (Start or Stop): focus goes back to it when the preparation ends. */
  const pageButton = useRef<HTMLButtonElement>(null)
  const startButton = useRef<HTMLButtonElement>(null)

  /** How the draft differs from the saved settings: the brief, the footer list and the run record. */
  const changes = useMemo(() => (state && draft ? launchChanges(state.saved, draft) : []), [state, draft])
  /**
   * What the user changed in this dialog: the starting draft already leaves every known company out (plan 4.7),
   * which is the default and not an edit. Drives the block badges, Reset and the discard question.
   */
  const edits = useMemo(() => (state && draft ? launchChanges(state.initial, draft) : []), [state, draft])
  const savedNames = useMemo(() => new Set(state?.saved.companies.map((c) => c.name.toLowerCase()) ?? []), [state])
  // Any edit outdates a checked draft: it has to be checked again before it can start (plan 5.5).
  const setDraft = (fn: (d: LaunchParams) => LaunchParams) => {
    setPreview(null)
    setNotice(null)
    setCheckError(null)
    setDraftState((d) => (d ? fn(d) : d))
  }

  // The brief opens with focus on Start search (after the dialog is shown; autoFocus would run before that).
  useEffect(() => {
    if (preview) requestAnimationFrame(() => startButton.current?.focus())
  }, [preview])

  // The search has started: the preparation is over (the run itself reports on the page).
  useEffect(() => {
    if (starting && running) finish()
  }, [starting, running])

  async function openDialog() {
    props.onResult(null)
    setOpening(true)
    try {
      const s = await loadLaunchState()
      setState(s)
      const restored = parked
      parked = null
      setDraftState(
        restored
          ? withSavedSummary(
              (['areas', 'companyPreferences', 'jobPreferences'] as const).reduce(
                (d, b) => resetBlock(d, s.initial, b),
                restored
              ),
              s.initial
            )
          : structuredClone(s.initial)
      )
      setPreview(null)
      setError(null)
      setCheckError(null)
      setBriefError(null)
      setStarting(false)
      setNotice(restored ? t('launch.restored') : null)
      setGeneration((g) => g + 1)
    } catch (e) {
      props.onResult(e)
    } finally {
      setOpening(false)
    }
  }

  /** Leaves for another page and keeps the draft for the return. */
  function leave(go: () => void) {
    parked = draft
    close(true)
    go()
  }

  function close(force = false) {
    if (!force && draft && (edits.length > 0 || directionTouched(draft))) {
      setConfirmClose(true)
      return
    }
    finish()
  }

  /** Ends the preparation: both dialogs close and focus goes back to the page's button. */
  function finish() {
    setDraftState(null)
    setPreview(null)
    setState(null)
    setStarting(false)
    setBriefError(null)
    // The page button was disabled while the dialog loaded, so the dialog cannot restore focus by itself.
    requestAnimationFrame(() => pageButton.current?.focus())
  }

  async function check() {
    if (!draft || !state || resumeMissing(draft) || summaryMissing(draft)) return
    setChecking(true)
    setError(null)
    setCheckError(null)
    try {
      setBriefError(null)
      setPreview(await previewLaunch(draft, state.fingerprint))
    } catch (e) {
      // Stays on the parameters; the error is shown at its block when it has one. The draft is never replaced.
      const text = translateError(t, e, locale)
      const code = parseErrorMessage(e instanceof Error ? e.message : String(e))?.code
      setCheckError({ block: (code && ERROR_BLOCK[code]) || null, text })
    } finally {
      setChecking(false)
    }
  }

  /**
   * Sends exactly the checked snapshot, once. The dialog stays (busy) until the search has started; a refusal (an
   * outdated check, another search running) is shown in the brief, where Back leads to the parameters.
   */
  function start() {
    if (!preview || starting) return
    setStarting(true)
    setBriefError(null)
    startLaunch(preview.id).then(
      () => {
        if (draftOpen.current) finish()
      },
      (e: unknown) => {
        if (draftOpen.current) {
          setBriefError(translateError(t, e, locale))
          setStarting(false)
        } else props.onResult(e)
      }
    )
  }

  function back() {
    setPreview(null)
    setBriefError(null)
  }

  async function suggest() {
    if (!draft) return
    setSuggesting(true)
    setError(null)
    try {
      const { options, optionsFor } = await suggestDirections(draft)
      setDraft((d) => ({ ...d, direction: { ...d.direction, options, optionsFor, picked: [] } }))
      if (options.length === 0) setNotice(t('launch.noOptions'))
    } catch (e) {
      setError(translateError(t, e, locale))
    } finally {
      setSuggesting(false)
    }
  }

  async function save(block: SavableBlock) {
    if (!draft) return
    setError(null)
    try {
      const { state: next, notSaved } = await saveLaunchBlock(block, draft)
      setState(next)
      setDraftState((d) => (d ? takeSavedBlock(d, next.initial, block) : d))
      setPreview(null)
      setGeneration((g) => g + 1)
      setNotice(
        notSaved.length
          ? t('launch.savedPartly', { items: notSaved.join('; ') })
          : t('launch.saved', { block: t(`launch.block.${block}`) })
      )
    } catch (e) {
      setError(translateError(t, e, locale))
    }
  }

  const reset = (block: LaunchBlock) => {
    if (!state) return
    setDraft((d) => resetBlock(d, state.initial, block))
    setGeneration((g) => g + 1)
  }

  const block = (
    b: LaunchBlock,
    summary: React.ReactNode,
    children: React.ReactNode,
    opts: { open?: boolean; save?: boolean; note?: string } = {}
  ) => (
    <Block
      key={`${b}:${generation}`}
      title={t(`launch.block.${b}`)}
      summary={summary}
      changes={changesOf(edits, b)}
      error={checkError?.block === b ? checkError.text : null}
      open={opts.open}
      onReset={() => reset(b)}
      onSave={opts.save ? () => void save(b as SavableBlock) : undefined}
      saveNote={opts.note}
    >
      {children}
    </Block>
  )

  return (
    <>
      {running ? (
        <button ref={pageButton} onClick={cancelSearch}>
          {t('search.stop')}
        </button>
      ) : (
        <button
          ref={pageButton}
          className="primary big"
          disabled={!props.canSearch || opening || ai.blocked}
          title={ai.reason}
          onClick={() => void openDialog()}
        >
          {opening ? t('prompt.preparing') : t('search.start')}
        </button>
      )}

      <dialog ref={ref} className="settings launch-dialog" aria-labelledby="launch-title">
        {draft && state && (
          <>
            <div className="launch-head">
              <h3 id="launch-title">{t('launch.title')}</h3>
              <p className="muted small">{t('launch.intro')}</p>
            </div>
            <div className="launch-body">
              {block(
                'run',
                t('launch.summary.run', { n: Number.isFinite(draft.maxJobs) ? draft.maxJobs : '—' }),
                <RunFields draft={draft} set={setDraft} signedIn={signedIn} />,
                { open: true }
              )}
              {block(
                'direction',
                <DirectionSummary direction={draft.direction} />,
                <DirectionFields
                  draft={draft}
                  set={setDraft}
                  suggesting={suggesting}
                  aiBlockedReason={directionsAi.blocked ? directionsAi.reason : undefined}
                  onSuggest={() => void suggest()}
                  onCancelSuggest={() => void cancelDirections()}
                  onOpenRules={() => {
                    const el = rulesRef.current?.querySelector('details')
                    if (el) el.open = true
                    rulesRef.current?.scrollIntoView({ block: 'start' })
                  }}
                />,
                { open: true }
              )}
              {block(
                'resume',
                draft.resume
                  ? draft.resume.variant === 'summary'
                    ? t('launch.summary.resumeSummary', {
                        n: (draft.resume.summary?.text.trim().length ?? 0).toLocaleString(locale)
                      })
                    : t('launch.summary.resumeOn', { n: draft.resume.text.length.toLocaleString(locale) })
                  : t('launch.summary.none'),
                <ResumeFields
                  draft={draft}
                  set={setDraft}
                  onCreateSummary={() => leave(() => props.onOpenProfile('summary'))}
                />,
                { save: true, note: t('launch.resumeSaveNote') }
              )}
              {block(
                'wishes',
                [
                  draft.countries.join(', ') || t('launch.summary.noCountries'),
                  draft.minSalary !== null ? `${draft.minSalary} ${draft.currency}` : t('launch.summary.noSalary')
                ].join(' · '),
                <WishesFields draft={draft} set={setDraft} />,
                { save: true }
              )}
              <div ref={rulesRef}>
                {block(
                  'rules',
                  t('launch.summary.rules', {
                    n: Object.values(draft.criteria.hard).reduce((n, l) => n + l.length, 0)
                  }),
                  <RulesFields key={generation} draft={draft} set={setDraft} />,
                  { save: true }
                )}
              </div>
              {block(
                'companies',
                t('launch.summary.companies', {
                  n: draft.companies.filter((c) => c.excluded).length,
                  total: draft.companies.length
                }),
                <CompaniesFields draft={draft} set={setDraft} savedNames={savedNames} />,
                { note: t('launch.companiesNotSaved') }
              )}
              {(['company', 'job'] as const).map((kind) => {
                const b = kind === 'company' ? 'companyPreferences' : 'jobPreferences'
                const pb = draft[b]
                return block(
                  b,
                  pb.use
                    ? t('launch.summary.prefs', { n: pb.items.filter((p) => p.enabled).length })
                    : t('launch.brief.off'),
                  <PreferenceFields
                    kind={kind}
                    block={pb}
                    onChange={(next) => setDraft((d) => ({ ...d, [b]: next }))}
                    onOpenPreferences={() => leave(() => props.onOpenPreferences(kind))}
                  />,
                  { save: true, note: t('launch.prefsSaveNote') }
                )
              })}
              <div ref={areasRef}>
                {block(
                  'areas',
                  draft.areas.use
                    ? t('launch.summary.prefs', { n: draft.areas.items.filter((a) => a.enabled).length })
                    : t('launch.brief.off'),
                  <AreaFields draft={draft} set={setDraft} />,
                  { save: true }
                )}
              </div>
              {block(
                'history',
                t('launch.summary.history', { n: draft.seenJobs.include ? draft.seenJobs.items.length : 0 }),
                <HistoryFields draft={draft} set={setDraft} />
              )}
            </div>

            <div className="launch-foot">
              {needsDirection(draft) && (
                // Plan 7.17: a blocking error (red, with the sign on the left): only in the automatic mode, where
                // nothing gives the search a direction. A free search or an own direction is valid and never shown it.
                <div className="blocking-box small launch-cold" role="alert">
                  <ErrorTriangleIcon />
                  <div className="blocking-body">
                    <p>
                      <b>{t('launch.cold.title')}</b>
                    </p>
                    <p>{t('launch.cold.text')}</p>
                    <div className="toolbar">
                      <button onClick={() => leave(() => props.onOpenProfile())}>
                        {t('launch.cold.suggestAreas')}
                      </button>
                      <button
                        onClick={() => {
                          const el = areasRef.current?.querySelector('details')
                          if (el) el.open = true
                          areasRef.current?.scrollIntoView({ block: 'start' })
                          areasRef.current?.querySelector<HTMLInputElement>('.toolbar input')?.focus()
                        }}
                      >
                        {t('launch.cold.addArea')}
                      </button>
                      <button
                        onClick={() => setDraft((d) => ({ ...d, direction: { ...d.direction, mode: 'custom' } }))}
                      >
                        {t('launch.cold.ownDirection')}
                      </button>
                      <button onClick={() => setDraft((d) => ({ ...d, direction: { ...d.direction, mode: 'free' } }))}>
                        {t('launch.cold.free')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {changes.length > 0 && (
                <details className="small launch-changes">
                  <summary>{t('launch.changesTitle', { n: changes.length })}</summary>
                  <ul>
                    {changes.map((c, i) => (
                      <li key={i}>{t(`launch.change.${c.kind}`, { detail: c.detail })}</li>
                    ))}
                  </ul>
                </details>
              )}
              {notice && <div className="ok-box small">{notice}</div>}
              {error && <div className="error-box small">{error}</div>}
              {checkError && (
                <div className="error-box small" role="alert">
                  {checkError.block ? t('launch.paramErrors') : checkError.text}
                </div>
              )}
              <div className="toolbar end">
                <button
                  className="link"
                  disabled={edits.length === 0 && !directionTouched(draft)}
                  onClick={() => {
                    setDraft(() => structuredClone(state.initial))
                    setGeneration((g) => g + 1)
                  }}
                >
                  {t('launch.resetAll')}
                </button>
                <button onClick={() => close()}>{t('prompt.cancel')}</button>
                <button
                  className="primary"
                  disabled={checking || needsDirection(draft) || resumeMissing(draft) || summaryMissing(draft)}
                  title={
                    needsDirection(draft)
                      ? t('launch.cold.title')
                      : resumeMissing(draft)
                        ? t('launch.resumeEmpty')
                        : summaryMissing(draft)
                          ? t('launch.summaryEmpty')
                          : undefined
                  }
                  onClick={() => void check()}
                >
                  {checking ? t('launch.checking') : t('launch.check')}
                </button>
              </div>
            </div>
          </>
        )}
      </dialog>

      {/* Plan 7.11: the second step, a dialog of its own; the parameters dialog is closed meanwhile. */}
      <dialog ref={briefDialog} className="settings launch-dialog launch-brief-dialog" aria-labelledby="brief-title">
        {draft && preview && (
          <>
            <div className="launch-head">
              <h3 id="brief-title">{t('launch.briefTitle')}</h3>
            </div>
            <div className="launch-body">
              <LaunchBrief preview={preview} changes={changes} />
              <button className="link small" onClick={() => setShowPrompt(true)}>
                {t('launch.showPrompt')}
              </button>
            </div>
            <div className="launch-foot">
              {briefError && (
                <div className="error-box small" role="alert">
                  {briefError}
                </div>
              )}
              {/* Strictly in this order, left to right: Cancel → Back → Start search. No reset here. */}
              <div className="toolbar end">
                <button disabled={starting} onClick={() => close()}>
                  {t('prompt.cancel')}
                </button>
                <button disabled={starting} onClick={back}>
                  {t('launch.back')}
                </button>
                <button
                  ref={startButton}
                  className="primary"
                  disabled={starting || briefError !== null}
                  aria-busy={starting}
                  onClick={start}
                >
                  {starting ? t('launch.starting') : t('launch.start')}
                </button>
              </div>
            </div>
          </>
        )}
      </dialog>

      <ConfirmDialog
        open={confirmClose}
        title={t('launch.discardTitle')}
        description={<p className="small">{t('launch.discardText')}</p>}
        cancelLabel={t('leave.stay')}
        confirmLabel={t('launch.discard')}
        onClose={() => setConfirmClose(false)}
        onConfirm={() => {
          setConfirmClose(false)
          close(true)
        }}
      />
      <PromptDialog
        open={showPrompt && preview !== null}
        title={t('launch.promptTitle')}
        prompt={preview?.prompt ?? ''}
        meta={preview ? promptMeta(t, locale, preview.prompt, preview.model, preview.schemaChars) : ''}
        onClose={() => setShowPrompt(false)}
      />
    </>
  )
}
