import { useI18n } from '@/shared/i18n'
import { ClearDataButton } from './ClearDataButton'

/** "Data" in the settings: clear each part on its own, or everything (Stage 3.9). */
export function DataSection() {
  const { t } = useI18n()
  return (
    <section className="data-section">
      <h4>{t('data.title')}</h4>
      <p className="muted small">{t('data.intro')}</p>
      <div className="data-buttons">
        <ClearDataButton part="companies" />
        <ClearDataButton part="jobs" />
        <ClearDataButton part="dropped" />
        <ClearDataButton part="history" />
        <ClearDataButton part="preferences" />
        <ClearDataButton part="schedules" />
      </div>
      <div className="data-all">
        <ClearDataButton part="all" className="danger" />
        <span className="muted small">{t('data.allHint')}</span>
      </div>
    </section>
  )
}
