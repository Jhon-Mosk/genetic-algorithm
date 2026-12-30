import { type FormEvent, useId } from 'react';
import type { WorldConfig } from '#/src/engine/index.ts';
import {
  applyPreset,
  checkForm,
  type Form,
  matchesPreset,
  NUMBER_FIELDS,
  PRESETS,
  randomize,
  SIZES,
  type Size,
} from '#/src/ui/setup.ts';

interface Props {
  form: Form;
  onChange(form: Form): void;
  onStart(config: WorldConfig): void;
}

export function Setup({ form, onChange, onStart }: Props) {
  const id = useId();
  const { errors, config } = checkForm(form);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (config) onStart(config);
  };

  const field = ({ name, label }: (typeof NUMBER_FIELDS)[number]) => (
    <div className="field" key={name}>
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <div className="field-row">
        <input
          id={`${id}-${name}`}
          inputMode="numeric"
          autoComplete="off"
          value={form[name]}
          aria-invalid={errors[name] !== undefined}
          aria-describedby={errors[name] ? `${id}-${name}-error` : undefined}
          onChange={(event) => onChange({ ...form, [name]: event.target.value })}
        />
        {name === 'seed' && (
          <button
            type="button"
            onClick={() => {
              const [seed] = crypto.getRandomValues(new Uint32Array(1));
              onChange({ ...form, seed: String(seed) });
            }}
          >
            Случайная
          </button>
        )}
      </div>
      {errors[name] && (
        <p className="error" id={`${id}-${name}-error`}>
          {errors[name]}
        </p>
      )}
    </div>
  );

  const [seed, ...numbers] = NUMBER_FIELDS;

  return (
    <main className="setup">
      <h1>Живой мир</h1>
      <p className="hint">Боты живут, делятся, воюют и меняются. Выберите мир и наблюдайте.</p>
      <form onSubmit={submit} noValidate>
        <fieldset className="presets">
          <legend>Готовые наборы</legend>
          {PRESETS.map(({ name, changes }) => (
            <button
              type="button"
              key={name}
              aria-pressed={matchesPreset(form, changes)}
              onClick={() => onChange(applyPreset(form, changes))}
            >
              {name}
            </button>
          ))}
          <button type="button" className="random" onClick={() => onChange(randomize(form))}>
            Случайно
          </button>
        </fieldset>
        <div className="fields">
          {field(seed)}
          <div className="field">
            <label htmlFor={`${id}-size`}>Размер поля</label>
            <select
              id={`${id}-size`}
              value={form.size}
              onChange={(event) => onChange({ ...form, size: event.target.value as Size })}
            >
              {Object.entries(SIZES).map(([size, { label }]) => (
                <option key={size} value={size}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {numbers.map(field)}
        </div>
        <button type="submit" className="primary" disabled={!config}>
          Запустить
        </button>
      </form>
    </main>
  );
}
