import * as React from "react";

type Emitter = { subscribe(listener: () => void): () => void };

/** Runs an async loader and reruns it when its inputs or any of the emitters change. */
export function useLoad<T>(load: () => Promise<T>, deps: React.DependencyList, emitters: Emitter[] = []) {
  const [data, setData] = React.useState<T>();
  const [error, setError] = React.useState<string>();
  const [tick, setTick] = React.useState(0);
  const reload = React.useCallback(() => setTick((t) => t + 1), []);

  React.useEffect(() => {
    const unsubscribe = emitters.map((e) => e.subscribe(reload));
    return () => unsubscribe.forEach((u) => u());
  }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    let current = true;
    load().then(
      (value) => current && (setData(value), setError(undefined)),
      (e) => current && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      current = false;
    };
  }, [tick, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps

  return { data, error, reload };
}
