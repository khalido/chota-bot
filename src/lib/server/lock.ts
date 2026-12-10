/**
 * A process-wide lock: work passed to the returned function runs one at a
 * time, in the order it arrived. A plain promise chain with no timeout of its
 * own — callers bound their work (exec timeouts, fetch timeouts), so a stuck
 * entry can't wedge the chain forever. Used by `browser-lock.ts` (the shared
 * agent-browser) and `feeds/lock.ts` (feed fetch and judge never overlap).
 */
export function makeLock(): <T>(fn: () => Promise<T>) => Promise<T> {
	let chain: Promise<unknown> = Promise.resolve();
	return (fn) => {
		const run = chain.then(fn);
		// Keep the chain alive after a failure; the caller still sees the rejection.
		chain = run.catch(() => {});
		return run;
	};
}
