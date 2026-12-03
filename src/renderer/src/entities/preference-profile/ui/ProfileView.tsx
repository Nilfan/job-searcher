import { MAX_PREFERENCES, PROFILE_FORMAT } from '@contract/search/preference-constants'
import type { CompanyInput, JobInput, PreferenceCards, PreferenceItem } from '@contract/search/preferences'
import type { PreferenceState } from '@contract/types'
import { translateError, useI18n, type MessageKey } from '@/shared/i18n'
import { ChevronDownIcon, CloseIcon, ConfirmDialog } from '@/shared/ui'
import { useRef, useState } from 'react'
import {
  deleteCustomPreference,
  dismissPreference,
  setCustomPreferenceEnabled,
  setPreferenceEnabled,
  updateCustomPreference
} from '../model/preferences'
import { CustomPreferenceForm } from './CustomPreferenceForm'
import { LegacyProfileView } from './LegacyProfileView'

type SourceRecord = CompanyInput | JobInput

/**
 * One profile as the user manages it (Stage 3.7): the latest build's summary, the entries — the user's own
 * preferences and the generated cards they did not delete — with a Custom/Generated tag, an on/off checkbox and
 * delete (own ones also edit), the N/MAX counter, and what the build could not tell. Generated cards keep the
 * Stage 3.5 details: conclusion, explanation, confidence and the rated records they rest on. A version in the
 * old section format is shown as it was, with the user's own entries after it.
 */
export function ProfileView({ state }: { state: PreferenceState }) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const { profile, items } = state
  const c = profile?.content
  const cards = c && c.format === PROFILE_FORMAT ? (c.answer as PreferenceCards) : null
  const records = new Map((profile?.records ?? []).map((r) => [r.id, r]))
  const onlyName = (profile?.records ?? []).filter((r) => r.onlyName)

  async function run(action: () => Promise<void>) {
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(translateError(t, e))
    }
  }

  return (
    <div className="profile-view">
      {profile && c && !cards && <LegacyProfileView profile={profile} />}
      {cards && c?.preliminary && <div className="warn-box">{t('prefs.preliminary')}</div>}
      {cards && <p>{cards.summary}</p>}
      {cards && cards.preferences.length === 0 && <div className="warn-box">{t('prefs.noCards')}</div>}

      <h4 className="preference-count" tabIndex={-1}>
        {t('prefs.entries')}{' '}
        <span className={`badge${items.length >= MAX_PREFERENCES ? ' warn' : ''}`}>
          {items.length}/{MAX_PREFERENCES}
        </span>
      </h4>
      {error && <div className="error-box">{error}</div>}
      {items.length > 0 && (
        <ul className="preference-cards">
          {items.map((item) =>
            item.origin === 'custom' ? (
              <CustomItem key={`c${item.custom.id}`} item={item} run={run} />
            ) : (
              <GeneratedItem key={`g${item.index}`} item={item} records={records} run={run} />
            )
          )}
        </ul>
      )}

      {onlyName.length > 0 && c && (
        <div className="warn-box">
          {t(`prefs.onlyNameUsed.${c.kind}`, {
            n: onlyName.length,
            names: onlyName.map((r) => ('name' in r ? r.name : r.title)).join(', ')
          })}
        </div>
      )}

      {cards && cards.gaps.length > 0 && (
        <section>
          <h4>{t('prefs.unknown')}</h4>
          <ul className="small">
            {cards.gaps.map((g, n) => (
              <li key={n}>{g}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

type Run = (action: () => Promise<void>) => Promise<void>

/** On/off checkbox shared by both kinds of entries. Switched-off entries stay and still take a place. */
function Toggle(props: { title: string; enabled: boolean; onChange: (enabled: boolean) => void }) {
  const { t } = useI18n()
  return (
    <input
      type="checkbox"
      className="preference-toggle"
      checked={props.enabled}
      onChange={(e) => props.onChange(e.target.checked)}
      aria-label={t('prefs.useInSearch', { title: props.title })}
      title={t(props.enabled ? 'prefs.onHint' : 'prefs.offHint')}
    />
  )
}

/** Small oval tag: who made the entry. Separate from the checkbox and the direction. */
function OriginTag({ origin }: { origin: PreferenceItem['origin'] }) {
  const { t } = useI18n()
  return (
    <span className={`origin-tag ${origin}`} title={t(`prefs.origin.${origin}Hint`)}>
      {t(`prefs.origin.${origin}`)}
    </span>
  )
}

/**
 * Delete (plan 7.7): a small cross that opens the shared confirmation with the entry's text. Nothing is deleted
 * before "Delete"; Cancel, Escape and the backdrop keep it. On success the list reloads and focus moves to the next
 * entry's cross (or the previous one, or the entries heading); on failure the dialog stays with the reason.
 * Deleting frees a place, switching off does not; the checkbox only switches the entry on or off.
 */
function DeleteButton(props: { title: string; hint: string; onDelete: () => Promise<void> }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)

  async function confirm() {
    if (busy) return
    // Where focus goes once this entry is gone.
    const item = button.current?.closest('li')
    const sibling = (item?.nextElementSibling ?? item?.previousElementSibling)?.querySelector<HTMLElement>(
      '.preference-delete'
    )
    const heading = item?.closest('.profile-view')?.querySelector<HTMLElement>('.preference-count')
    setBusy(true)
    setError(null)
    try {
      await props.onDelete()
      setOpen(false)
      requestAnimationFrame(() => (sibling?.isConnected ? sibling : heading)?.focus())
    } catch (e) {
      setError(translateError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        ref={button}
        className="icon preference-delete"
        aria-label={t('prefs.deleteAria', { title: props.title })}
        title={`${t('prefs.deleteLabel')}. ${props.hint}`}
        onClick={() => {
          setError(null)
          setOpen(true)
        }}
      >
        <CloseIcon />
      </button>
      <ConfirmDialog
        open={open}
        title={t('prefs.deleteTitle')}
        description={
          <>
            <p className="confirm-subject">{props.title}</p>
            <p className="muted small">{props.hint}</p>
          </>
        }
        confirmLabel={t('prefs.delete')}
        busyLabel={t('prefs.deleting')}
        cancelLabel={t('prefs.cancel')}
        error={error}
        busy={busy}
        onConfirm={() => void confirm()}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

function CustomItem({ item, run }: { item: Extract<PreferenceItem, { origin: 'custom' }>; run: Run }) {
  const { t } = useI18n()
  const [editing, setEditing] = useState(false)
  const p = item.custom
  return (
    <li className={`preference-item custom ${p.direction}${p.enabled ? '' : ' off'}`}>
      <Toggle
        title={p.text}
        enabled={p.enabled}
        onChange={(on) => void run(() => setCustomPreferenceEnabled(p.id, on))}
      />
      <div className="preference-body">
        {editing ? (
          <CustomPreferenceForm
            initialText={p.text}
            initialDirection={p.direction}
            submitLabel={t('prefs.custom.save')}
            onSubmit={async (text, direction) => {
              await updateCustomPreference(p.id, text, direction)
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <div className="preference-head">
              <span className={`badge ${p.direction === 'more' ? 'ok' : 'warn'}`}>
                {t(`prefs.direction.${p.direction}`)}
              </span>
              <OriginTag origin="custom" />
              <span className="preference-actions">
                <button className="link small" onClick={() => setEditing(true)}>
                  {t('prefs.edit')}
                </button>
                <DeleteButton
                  title={p.text}
                  hint={t('prefs.deleteHint')}
                  onDelete={() => deleteCustomPreference(p.id)}
                />
              </span>
            </div>
            <p className="preference-text">{p.text}</p>
            {p.direction === 'less' && <p className="muted small">{t('prefs.lessIsNotBan')}</p>}
          </>
        )}
      </div>
    </li>
  )
}

function GeneratedItem(props: {
  item: Extract<PreferenceItem, { origin: 'generated' }>
  records: Map<number, SourceRecord>
  run: Run
}) {
  const { t } = useI18n()
  const { item, records, run } = props
  const p = item.card
  return (
    <li className={`preference-item ${p.direction}${item.enabled ? '' : ' off'}`}>
      <Toggle
        title={p.title}
        enabled={item.enabled}
        onChange={(on) => void run(() => setPreferenceEnabled(item.profileId, item.index, on))}
      />
      <details>
        <summary>
          <span className={`badge ${p.direction === 'more' ? 'ok' : 'warn'}`}>
            {t(`prefs.direction.${p.direction}`)}
          </span>
          <b>{p.title}</b>
          {p.tentative && <span className="badge">{t('prefs.tentative')}</span>}
          <OriginTag origin="generated" />
          <span className="preference-chevron" aria-hidden="true">
            <ChevronDownIcon />
          </span>
        </summary>
        <div className="preference-details">
          <p>{p.conclusion}</p>
          <p className="small">{p.explanation}</p>
          <p className="small muted">
            {t(`prefs.confidence.${p.confidence}`)} · {t(`prefs.aspect.${p.aspect}` as MessageKey)}
          </p>
          <SourceList title={t('prefs.basedOn')} ids={p.supportingIds} records={records} />
          {p.counterIds.length > 0 && <SourceList title={t('prefs.counter')} ids={p.counterIds} records={records} />}
          {p.caveats.length > 0 && (
            <div className="small">
              {t('prefs.caveats')}:
              <ul>
                {p.caveats.map((x, k) => (
                  <li key={k}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {p.direction === 'less' && <p className="muted small">{t('prefs.lessIsNotBan')}</p>}
        </div>
      </details>
      <span className="preference-actions">
        <DeleteButton
          title={p.title}
          hint={t('prefs.dismissHint')}
          onDelete={() => dismissPreference(item.profileId, item.index)}
        />
      </span>
    </li>
  )
}

/** The rated records a card cites, with stars and note as they were at build time. */
function SourceList(props: { title: string; ids: number[]; records: Map<number, SourceRecord> }) {
  const { t } = useI18n()
  return (
    <div className="small">
      {props.title}:
      <ul className="preference-sources">
        {props.ids.map((id) => {
          const r = props.records.get(id)
          if (!r)
            return (
              <li key={id} className="muted">
                #{id}
              </li>
            )
          const max = 'name' in r ? 4 : 5
          return (
            <li key={id}>
              {'name' in r ? r.name : `${r.title} — ${r.company}`}
              {r.rating !== null && (
                <span className="stars-static" aria-label={t('prefs.ratingOf', { n: r.rating, max })}>
                  {' '}
                  {'★'.repeat(r.rating)}
                  {'☆'.repeat(max - r.rating)}
                </span>
              )}
              {'closed' in r && r.closed && <span className="muted"> ({t('validity.closed')})</span>}
              {r.note && <div className="muted">“{r.note}”</div>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
