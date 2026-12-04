import { useEffect, useState } from 'react'
import type { RoleImport } from '@contract/search/resume-roles'
import { useAiBusy } from '@/entities/ai-activity'
import { cancelImportRoles, importRoles, type CriteriaDraft } from '@/entities/profile'
import { translateError, useI18n } from '@/shared/i18n'
import { ownClose, useModalDialog } from '@/shared/ui'
import { addRuleItems, hasRuleItem } from '../model/merge'

interface Row {
  name: string
  quote: string
  core?: boolean
  picked: boolean
  /** Already in the rule list: shown, not added again. */
  already: boolean
}

/**
 * "Import roles and stack" (plan 9.3) under the resume. The click opens a dialog that reads the SAVED original resume
 * (offline, the app's model) and shows two groups: what goes into Target roles and what into the stack rule. Every
 * item can be edited or unticked; technologies outside the main stack start unticked, so experience never becomes a
 * set of requirements by itself. Confirming puts the picked items into the page draft (existing values kept,
 * duplicates skipped); the page's Save stores them. Cancel, Stop or an error changes nothing.
 */
export function ImportRolesButton(props: {
  criteria: CriteriaDraft
  onApply(criteria: CriteriaDraft, added: { roles: number; stack: number }): void
  hasResume: boolean
  resumeDirty: boolean
  saving?: boolean
}) {
  const { t, locale } = useI18n()
  const ai = useAiBusy('resume_roles')
  const [open, setOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<RoleImport | null>(null)
  const [roles, setRoles] = useState<Row[]>([])
  const [stack, setStack] = useState<Row[]>([])
  const ref = useModalDialog(open, { busy: running })

  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  const blocked = !props.hasResume
    ? t('summary.needResume')
    : props.resumeDirty
      ? t('roles.import.saveResumeFirst')
      : ai.reason

  async function run() {
    setError(null)
    setResult(null)
    setRunning(true)
    setStartedAt(Date.now())
    setNow(Date.now())
    try {
      const found = await importRoles()
      const { hard } = props.criteria
      setResult(found)
      setRoles(
        found.roles.map((r) => {
          const already = hasRuleItem(hard.targetRoles, r.name)
          return { name: r.name, quote: r.quote, picked: !already, already }
        })
      )
      setStack(
        found.stack.map((x) => {
          const already = hasRuleItem(hard.requiredFrameworksAnyOf, x.name)
          return { name: x.name, quote: x.quote, core: x.core, picked: x.core && !already, already }
        })
      )
    } catch (e) {
      setError(t('roles.import.failed', { text: translateError(t, e, locale) }))
    } finally {
      setRunning(false)
    }
  }

  function openDialog() {
    setOpen(true)
    void run()
  }

  const picked = [...roles, ...stack].filter((r) => r.picked && !r.already && r.name.trim()).length

  function apply() {
    const take = (rows: Row[]) => rows.filter((r) => r.picked && !r.already && r.name.trim()).map((r) => r.name)
    const { criteria, added } = addRuleItems(props.criteria, take(roles), take(stack))
    props.onApply(criteria, added)
    setOpen(false)
  }

  const group = (id: string, title: string, rule: string, rows: Row[], set: (rows: Row[]) => void) => (
    <section className="role-import-group" aria-labelledby={`${id}-title`}>
      <h4 id={`${id}-title`}>{title}</h4>
      <p className="muted small">{rule}</p>
      {rows.length === 0 ? (
        <p className="muted small">{t('roles.import.none')}</p>
      ) : (
        <ul className="role-import-list">
          {rows.map((r, i) => {
            const update = (patch: Partial<Row>) => set(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)))
            return (
              <li key={`${id}-${i}`} className={r.already ? 'muted' : undefined}>
                <input
                  type="checkbox"
                  checked={r.picked && !r.already}
                  disabled={r.already}
                  aria-label={t('roles.import.itemAria', { name: r.name })}
                  onChange={(e) => update({ picked: e.target.checked })}
                />
                <input
                  type="text"
                  value={r.name}
                  disabled={r.already}
                  aria-label={t('roles.import.nameAria', { name: r.name })}
                  onChange={(e) => update({ name: e.target.value })}
                />
                {r.core && (
                  <span className="badge" title={t('roles.import.coreHint')}>
                    {t('roles.import.core')}
                  </span>
                )}
                {r.already && <span className="badge">{t('roles.import.already')}</span>}
                <small className="muted role-import-quote">{t('roles.import.quote', { quote: r.quote })}</small>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )

  const empty = result !== null && roles.length === 0 && stack.length === 0

  return (
    <div className="role-import">
      <div className="toolbar">
        <button
          onClick={openDialog}
          disabled={Boolean(blocked) || props.saving}
          title={blocked ?? t('roles.import.hint')}
        >
          {t('roles.import.button')}
        </button>
        <span className="muted small">{blocked ?? t('roles.import.hint')}</span>
      </div>

      <dialog
        ref={ref}
        className="settings confirm-dialog fill-dialog role-import-dialog"
        aria-labelledby="role-import-title"
        onClose={ownClose(() => setOpen(false))}
      >
        <h3 id="role-import-title">{t('roles.import.title')}</h3>
        {running && (
          <div className="ok-box small" role="status">
            <span className="spinner" aria-hidden="true" />{' '}
            {t('roles.import.running', { s: Math.max(0, Math.round((now - startedAt) / 1000)) })}
          </div>
        )}
        {error && (
          <div className="error-box small" role="alert">
            {error}
          </div>
        )}
        {result && !empty && (
          <>
            <p className="small">{t('roles.import.what')}</p>
            <div className="warn-box small">{t('roles.import.notWish')}</div>
            {group('role-import-roles', t('roles.import.roles'), t('roles.import.rolesRule'), roles, setRoles)}
            {group(
              'role-import-stack',
              t('roles.import.stack'),
              props.criteria.hard.requiredFrameworksAnyOf.trim()
                ? t('roles.import.stackRuleSet')
                : t('roles.import.stackRuleEmpty'),
              stack,
              setStack
            )}
          </>
        )}
        {empty && <div className="warn-box small">{t('roles.import.empty')}</div>}
        {result && result.dropped > 0 && (
          <p className="muted small">{t('roles.import.dropped', { n: result.dropped })}</p>
        )}

        <div className="toolbar end">
          {running ? (
            <button autoFocus onClick={() => void cancelImportRoles()}>
              {t('roles.import.stop')}
            </button>
          ) : (
            <>
              <button onClick={() => setOpen(false)}>
                {result && !empty ? t('roles.import.cancel') : t('roles.import.close')}
              </button>
              {error && <button onClick={() => void run()}>{t('roles.import.retry')}</button>}
              {result && !empty && (
                <button className="primary" disabled={picked === 0} onClick={apply}>
                  {t('roles.import.apply', { n: picked })}
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </div>
  )
}
