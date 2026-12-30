import { useEffect, useId, useRef, useState } from 'react';

interface Props {
  label: string;
  min: number;
  max: number;
  value: number;
  /** Значение отпустили или сдвинули клавишей. */
  onCommit(value: number): void;
}

/** Ползунок: число видно при движении, а отдаётся только готовое. */
export function Slider({ label, min, max, value, onCommit }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(value);
  const commit = useRef(onCommit);
  commit.current = onCommit;

  useEffect(() => {
    const element = input.current;
    if (!element) return;
    let last = Number(element.value);
    // onChange в React срабатывает на каждое движение, а родное change только по окончании
    const changed = () => {
      const next = Number(element.value);
      if (next === last) return;
      last = next;
      commit.current(next);
    };
    element.addEventListener('change', changed);
    return () => element.removeEventListener('change', changed);
  }, []);

  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{shown}</output>
      <input
        ref={input}
        id={id}
        type="range"
        min={min}
        max={max}
        defaultValue={value}
        onInput={(event) => setShown(Number(event.currentTarget.value))}
      />
    </div>
  );
}
