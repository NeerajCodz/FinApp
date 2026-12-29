import styles from './Charts.module.css';

/**
 * Internal visual leaf for the existing chart Meter. The owning caller
 * supplies its already computed presentation and accessible numeric values.
 * No chart calculation, theme provider, browser state or public export.
 */
type MeterViewProps = Readonly<{
  value: number;
  max: number;
  label?: string;
  detail?: string;
  thin?: boolean;
  decorative: boolean;
  model: Readonly<{
    widthPercent: string;
    color: string;
  }>;
}>;

export function MeterView({ value, max, label, detail, thin, decorative, model }: MeterViewProps) {
  return (
    <div className={styles.meter}>
      {label || detail ? (
        <div className={styles.meterText}>
          {label ? <span>{label}</span> : <span />}
          {detail ? <small>{detail}</small> : null}
        </div>
      ) : null}
      <div
        className={styles.meterTrack}
        style={{
          height: thin ? 4 : 8,
          background: `color-mix(in srgb, ${model.color} 18%, transparent)`,
        }}
        {...(decorative
          ? { 'aria-hidden': true }
          : {
              role: 'meter',
              'aria-valuemin': 0,
              'aria-valuemax': max,
              'aria-valuenow': value,
              'aria-label': label,
            })}
      >
        <span style={{ width: model.widthPercent, background: model.color }} />
      </div>
    </div>
  );
}
