import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type Intervention,
  LIMITS,
  type LiveSettings,
  type WorldConfig,
} from '#/src/engine/index.ts';
import type { ColorMode, Renderer } from '#/src/render/index.ts';
import { Slider } from '#/src/ui/Slider.tsx';
import { type Session, type Status, startSession } from '#/src/ui/session.ts';
import type { Speed } from '#/src/worker/protocol.ts';

const START_SPEED = 60;
const DEFAULT_RADIUS = 20;

const SPEEDS: readonly { speed: Speed; label: string; name: string }[] = [
  { speed: 0, label: 'Пауза', name: 'Пауза' },
  { speed: 10, label: '10', name: '10 ходов в секунду' },
  { speed: 60, label: '60', name: '60 ходов в секунду' },
  { speed: 300, label: '300', name: '300 ходов в секунду' },
  { speed: 'max', label: 'Макс', name: 'Максимальная скорость' },
];

const MODES: readonly { mode: ColorMode; label: string }[] = [
  { mode: 'diet', label: 'Питание' },
  { mode: 'family', label: 'Семьи' },
  { mode: 'energy', label: 'Энергия' },
  { mode: 'age', label: 'Возраст' },
];

const SLIDERS: readonly { name: keyof LiveSettings; label: string }[] = [
  { name: 'light', label: 'Свет, %' },
  { name: 'minerals', label: 'Минералы, %' },
  { name: 'seaLevel', label: 'Уровень моря' },
  { name: 'mutationChance', label: 'Мутации, %' },
];

function describe(action: Intervention, applied: boolean): string {
  switch (action.type) {
    case 'meteorite':
      return 'Метеорит упал.';
    case 'epidemic':
      return applied ? 'Эпидемия началась.' : 'Заболеть некому.';
    case 'reseed':
      return applied ? 'Мир заселён заново.' : 'Боты ещё живы.';
    case 'settings':
      return '';
  }
}

const number = new Intl.NumberFormat('ru-RU');

/** Пара «название — число». Инструмент замера читает значение по названию. */
function Value({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/**
 * Нажатие пробела принадлежит самому элементу: это поле ввода или элемент, до которого дошли
 * клавиатурой. Кнопка, по которой щёлкнули мышью, пробел не забирает.
 */
function ownsSpace(target: EventTarget | null, byKeyboard: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.matches('select, textarea, input:not([type="range"], [type="checkbox"], [type="radio"])')
  )
    return true;
  return target === byKeyboard && target.matches('button, input:not([type="range"])');
}

export function Game({ config, onLeave }: { config: WorldConfig; onLeave(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<Session | null>(null);
  const [speed, setSpeed] = useState<Speed>(START_SPEED);
  const lastSpeed = useRef<Speed>(START_SPEED);
  const [status, setStatus] = useState<Status | null>(null);
  const [legend, setLegend] = useState<Renderer['legend'] | null>(null);
  const [mode, setMode] = useState<ColorMode>('diet');
  const [night, setNight] = useState(true);
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [aiming, setAiming] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canvas.current) return;
    const started = startSession(canvas.current, config, START_SPEED, {
      ready: setLegend,
      status: setStatus,
      intervened: (action, applied) => setNotice(describe(action, applied)),
      aimEnd: () => setAiming(false),
      failed: setError,
    });
    session.current = started;
    return () => {
      started.dispose();
      session.current = null;
    };
  }, [config]);

  // Пересылаем выбор в отрисовку и поток, в том числе в только что созданные
  useEffect(() => session.current?.setMode(mode), [mode]);
  useEffect(() => session.current?.setNight(night), [night]);
  useEffect(() => session.current?.setAim(aiming ? radius : null), [aiming, radius]);
  useEffect(() => session.current?.setSpeed(speed), [speed]);

  const choose = useCallback((next: Speed) => {
    if (next !== 0) lastSpeed.current = next;
    setSpeed(next);
  }, []);

  useEffect(() => {
    // Как получен фокус, видно только в момент получения: после нажатия клавиши Chrome считает
    // видимым и фокус от мыши
    let byKeyboard: EventTarget | null = null;
    const focused = (event: FocusEvent) => {
      const { target } = event;
      byKeyboard = target instanceof Element && target.matches(':focus-visible') ? target : null;
    };
    const pointed = () => {
      byKeyboard = null;
    };
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAiming(false);
      if (event.code !== 'Space' || ownsSpace(event.target, byKeyboard)) return;
      event.preventDefault();
      if (!event.repeat) setSpeed((current) => (current === 0 ? lastSpeed.current : 0));
    };
    // Без этого отпущенный пробел нажал бы кнопку, по которой щёлкнули мышью
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !ownsSpace(event.target, byKeyboard)) event.preventDefault();
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    window.addEventListener('focusin', focused, { signal });
    window.addEventListener('pointerdown', pointed, { signal, capture: true });
    window.addEventListener('keydown', down, { signal });
    window.addEventListener('keyup', up, { signal });
    return () => listeners.abort();
  }, []);

  const extinct = status !== null && status.population === 0;

  return (
    <main className="game">
      <div className="field-area">
        <canvas
          ref={canvas}
          className={aiming ? 'world aiming' : 'world'}
          tabIndex={0}
          aria-label="Поле. Стрелки двигают карту, плюс и минус меняют масштаб, ноль показывает всю карту, Enter бьёт метеоритом при включённом прицеле."
        />
        {!status && !error && <p className="overlay">Создаём мир…</p>}
        {extinct && !error && (
          <div className="overlay" role="alert">
            <p>Все боты вымерли.</p>
            <button
              type="button"
              className="primary"
              onClick={() => session.current?.intervene({ type: 'reseed' })}
            >
              Заселить заново
            </button>
          </div>
        )}
        {error && (
          <div className="overlay" role="alert">
            <p>{error}</p>
            <button type="button" className="primary" onClick={onLeave}>
              К настройкам
            </button>
          </div>
        )}
        {aiming && <p className="aim-hint">Щёлкните по карте, чтобы ударить. Esc отменяет.</p>}
      </div>

      <aside className="panel" aria-label="Управление">
        <div className="panel-head">
          <span>Карта № {config.seed}</span>
          <button type="button" onClick={() => session.current?.showAll()}>
            Вся карта
          </button>
          <button type="button" onClick={onLeave}>
            Новый мир
          </button>
        </div>

        <dl className="stats">
          <Value label="Ход" value={status ? number.format(status.tick) : '—'} />
          <Value label="Ботов" value={status ? number.format(status.population) : '—'} />
          <Value label="Семей" value={status ? number.format(status.families) : '—'} />
          <Value label="Больных" value={status ? number.format(status.sick) : '—'} />
        </dl>

        <fieldset className="speeds">
          <legend>Скорость, ходов в секунду</legend>
          {SPEEDS.map((item) => (
            <button
              type="button"
              key={item.label}
              aria-label={item.name}
              aria-pressed={speed === item.speed}
              onClick={() => choose(item.speed)}
            >
              {item.label}
            </button>
          ))}
          <button type="button" disabled={speed !== 0} onClick={() => session.current?.step()}>
            Один ход
          </button>
        </fieldset>

        <fieldset>
          <legend>Мир</legend>
          {SLIDERS.map(({ name, label }) => (
            <Slider
              key={name}
              label={label}
              min={LIMITS[name].min}
              max={LIMITS[name].max}
              value={config.live[name]}
              onCommit={(value) =>
                session.current?.intervene({ type: 'settings', changes: { [name]: value } })
              }
            />
          ))}
        </fieldset>

        <fieldset>
          <legend>Раскраска</legend>
          <div className="modes">
            {MODES.map((item) => (
              <label key={item.mode}>
                <input
                  type="radio"
                  name="mode"
                  checked={mode === item.mode}
                  onChange={() => setMode(item.mode)}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <ul className="legend" aria-label="Обозначения">
            {legend?.[mode].map((item) => (
              <li key={item.label}>
                <span className="swatch" style={{ background: item.color }} aria-hidden="true" />
                {item.label}
              </li>
            ))}
          </ul>
          <label className="check">
            <input
              type="checkbox"
              checked={night}
              onChange={(event) => setNight(event.target.checked)}
            />
            Ночь
          </label>
        </fieldset>

        <fieldset>
          <legend>Катастрофы</legend>
          <Slider
            label="Радиус метеорита"
            min={LIMITS.meteoriteRadius.min}
            max={LIMITS.meteoriteRadius.max}
            value={DEFAULT_RADIUS}
            onCommit={setRadius}
          />
          <div className="disasters">
            <button
              type="button"
              aria-pressed={aiming}
              disabled={!status}
              onClick={() => {
                setAiming(!aiming);
                if (!aiming) canvas.current?.focus();
              }}
            >
              Метеорит
            </button>
            <button
              type="button"
              disabled={!status || extinct}
              onClick={() => session.current?.intervene({ type: 'epidemic' })}
            >
              Эпидемия
            </button>
          </div>
          <p className="notice" role="status">
            {notice}
          </p>
        </fieldset>

        <dl className="timing">
          <Value label="Кадров/с" value={status ? String(status.fps) : '—'} />
          <Value label="Ходов/с" value={status ? String(Math.round(status.ticksPerSecond)) : '—'} />
          <Value label="Снимок, мс" value={status ? status.snapshotMs.toFixed(1) : '—'} />
          <Value label="Доставка, мс" value={status ? status.deliveryMs.toFixed(1) : '—'} />
        </dl>
      </aside>
    </main>
  );
}
