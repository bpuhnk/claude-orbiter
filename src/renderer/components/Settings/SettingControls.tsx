// ─── Shared setting controls matching VS Code's flat list aesthetic ───

/** Individual setting item — label with category prefix, description, and control below */
export function SettingItem({ category, label, description, children, id }: {
  category: string
  label: string
  description?: string
  children: React.ReactNode
  id?: string
}) {
  return (
    <div className="py-4 border-b border-border-subtle last:border-b-0" id={id}>
      <div className="mb-1.5">
        <span className="text-xs text-theme-muted">{category}:</span>{' '}
        <span className="text-xs font-semibold text-theme-primary">{label}</span>
      </div>
      {description && (
        <p className="text-xs text-theme-secondary mb-2.5 leading-relaxed max-w-[560px]">{description}</p>
      )}
      <div>{children}</div>
    </div>
  )
}

/** Text input */
export function SettingInput({ value, onChange, placeholder, mono }: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  mono?: boolean
}) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`w-[280px] rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent ${mono ? 'font-mono' : ''}`}
    />
  )
}

/** Number input */
export function SettingNumber({ value, onChange, min, max, step }: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
}) {
  return (
    <input
      type="number"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      min={min}
      max={max}
      step={step}
      className="w-[100px] rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
    />
  )
}

/** Dropdown select */
export function SettingSelect<T extends string>({ value, onChange, options }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="w-[280px] rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent appearance-none cursor-pointer"
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value} className="bg-neutral-800 text-neutral-100">{opt.label}</option>
      ))}
    </select>
  )
}

/** Checkbox */
export function SettingCheckbox({ checked, onChange, label }: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <label className="flex items-center gap-2 cursor-pointer group">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 rounded border-border bg-surface-elevated accent-[var(--accent-primary)] cursor-pointer"
      />
      <span className="text-xs text-theme-secondary group-hover:text-theme-primary transition">{label}</span>
    </label>
  )
}

/** Slider with value display */
export function SettingSlider({ value, onChange, min, max, step, format }: {
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step: number
  format?: (v: number) => string
}) {
  return (
    <div className="flex items-center gap-3 w-[280px]">
      <input
        type="range"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        min={min}
        max={max}
        step={step}
        className="flex-1 accent-[var(--accent-primary)]"
      />
      <span className="text-xs text-theme-muted w-12 text-right">{format ? format(value) : value}</span>
    </div>
  )
}
