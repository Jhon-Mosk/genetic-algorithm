import { DEFAULT_CONFIG } from '#/src/engine/index.ts';

/** Заглушка этапа 0: показывает, что сборка и контракт движка работают. */
export function App() {
  return (
    <main>
      <h1>Живой мир</h1>
      <p>
        Здесь появится поле {DEFAULT_CONFIG.width}×{DEFAULT_CONFIG.height}. Пока готов только
        каркас.
      </p>
    </main>
  );
}
