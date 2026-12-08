export type RunnableLanguage = 'js' | 'py' | 'sql';

export interface CodeRunResult {
  stdout: string;
  stderr: string;
  durationMs: number;
}

export function canRunFile(filename: string): RunnableLanguage | null {
  const lower = filename.toLowerCase();
  if (/\.(js|mjs|cjs)$/.test(lower)) return 'js';
  if (/\.py$/.test(lower)) return 'py';
  if (/\.sql$/.test(lower)) return 'sql';
  return null;
}

function runJsInWorker(code: string): Promise<CodeRunResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    const workerSource = `
      const logs = [];
      const fmt = (a) => {
        try { return typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a); }
        catch { return String(a); }
      };
      console = {
        log: (...args) => logs.push(args.map(fmt).join(' ')),
        info: (...args) => logs.push(args.map(fmt).join(' ')),
        warn: (...args) => logs.push('[warn] ' + args.map(fmt).join(' ')),
        error: (...args) => logs.push('[error] ' + args.map(fmt).join(' ')),
      };
      self.onmessage = async (ev) => {
        try {
          const fn = new Function(ev.data);
          const ret = await fn();
          if (ret !== undefined) logs.push('=> ' + fmt(ret));
          self.postMessage({ stdout: logs.join('\\n'), stderr: '' });
        } catch (err) {
          self.postMessage({ stdout: logs.join('\\n'), stderr: err?.stack || String(err) });
        }
      };
    `;
    const blob = new Blob([workerSource], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);

    const timer = window.setTimeout(() => {
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve({
        stdout: '',
        stderr: 'Execution timed out after 5 seconds.',
        durationMs: Math.round(performance.now() - start),
      });
    }, 5000);

    worker.onmessage = (ev) => {
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve({
        stdout: ev.data.stdout ?? '',
        stderr: ev.data.stderr ?? '',
        durationMs: Math.round(performance.now() - start),
      });
    };

    worker.onerror = (err) => {
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve({
        stdout: '',
        stderr: err.message || 'Worker runtime error',
        durationMs: Math.round(performance.now() - start),
      });
    };

    worker.postMessage(code);
  });
}

let pyodidePromise: Promise<any> | null = null;

async function getPyodide(): Promise<any> {
  if ((window as any).__stPyodide) return (window as any).__stPyodide;
  if (!pyodidePromise) {
    pyodidePromise = new Promise((resolve, reject) => {
      const finishInit = async () => {
        try {
          const loadPyodide = (window as any).loadPyodide;
          if (!loadPyodide) throw new Error('Pyodide loader missing');
          const py = await loadPyodide({
            indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
          });
          (window as any).__stPyodide = py;
          resolve(py);
        } catch (err) {
          pyodidePromise = null;
          reject(err);
        }
      };
      if ((window as any).loadPyodide) {
        void finishInit();
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
      script.onload = () => void finishInit();
      script.onerror = () => {
        pyodidePromise = null;
        reject(new Error('Could not load Python WebAssembly runtime (check internet connection).'));
      };
      document.head.appendChild(script);
    });
  }
  return pyodidePromise;
}

async function runPython(code: string): Promise<CodeRunResult> {
  const start = performance.now();
  try {
    const py = await getPyodide();
    const out: string[] = [];
    const errOut: string[] = [];
    py.setStdout({ batched: (line: string) => out.push(line) });
    py.setStderr({ batched: (line: string) => errOut.push(line) });
    const res = await py.runPythonAsync(code);
    if (res !== undefined && res !== null && String(res) !== '') {
      out.push(`=> ${String(res)}`);
    }
    return {
      stdout: out.join('\n'),
      stderr: errOut.join('\n'),
      durationMs: Math.round(performance.now() - start),
    };
  } catch (err) {
    return {
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
      durationMs: Math.round(performance.now() - start),
    };
  }
}

let sqlJsPromise: Promise<any> | null = null;

async function getSqlJs(): Promise<any> {
  if (!sqlJsPromise) {
    sqlJsPromise = (async () => {
      const mod: any = await import('sql.js');
      const initSqlJs = mod.default ?? mod;
      return initSqlJs({
        locateFile: (file: string) => `https://sql.js.org/dist/${file}`,
      });
    })();
  }
  return sqlJsPromise;
}

async function runSql(code: string): Promise<CodeRunResult> {
  const start = performance.now();
  try {
    const SQL = await getSqlJs();
    const db = new SQL.Database();
    try {
      const results = db.exec(code);
      if (!results || results.length === 0) {
        return {
          stdout: 'Query executed successfully (0 rows returned).',
          stderr: '',
          durationMs: Math.round(performance.now() - start),
        };
      }
      const formatted = results
        .map((r: { columns: string[]; values: unknown[][] }, idx: number) => {
          const header = r.columns.join(' | ');
          const sep = r.columns.map((c) => '-'.repeat(Math.max(3, c.length))).join('-+-');
          const rows = r.values.slice(0, 200).map((row) => row.map((v) => String(v ?? 'NULL')).join(' | '));
          return `Result #${idx + 1} (${r.values.length} row(s)):\n${header}\n${sep}\n${rows.join('\n')}`;
        })
        .join('\n\n');
      return {
        stdout: formatted,
        stderr: '',
        durationMs: Math.round(performance.now() - start),
      };
    } finally {
      db.close();
    }
  } catch (err) {
    return {
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
      durationMs: Math.round(performance.now() - start),
    };
  }
}

export async function runCodeInBrowser(
  lang: RunnableLanguage,
  code: string
): Promise<CodeRunResult> {
  if (lang === 'js') return runJsInWorker(code);
  if (lang === 'py') return runPython(code);
  return runSql(code);
}
