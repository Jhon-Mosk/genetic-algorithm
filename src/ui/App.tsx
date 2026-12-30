import { useState } from 'react';
import type { WorldConfig } from '#/src/engine/index.ts';
import { Game } from '#/src/ui/Game.tsx';
import { Setup } from '#/src/ui/Setup.tsx';
import { DEFAULT_FORM } from '#/src/ui/setup.ts';
import '#/src/ui/style.css';

export function App() {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [config, setConfig] = useState<WorldConfig | null>(null);

  return config ? (
    <Game config={config} onLeave={() => setConfig(null)} />
  ) : (
    <Setup form={form} onChange={setForm} onStart={setConfig} />
  );
}
