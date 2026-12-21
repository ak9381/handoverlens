// Setup, optional: punch items a builder already has, from a CSV. Each row is raised through the normal raise path on
// the server, in batches; every bad row is shown with its reason. The server never raises a row twice, so a batch that
// failed can be tried again from where it stopped.
import { useEffect, useRef, useState } from 'react';
import type { Result } from '@app/core/types';
import { IMPORT_BATCH } from '@app/core/punchCsv';
import { call } from './api';
import { download } from './download';
import { Icon } from './icons';

type Row = { row: number; reason: string };
type Batch = { created: { row: number; issueKey: string; contractor?: string }[]; already?: { row: number; issueKey: string }[]; held?: Row[]; bad: Row[]; next?: number; total: number };

const SAMPLE = 'unit,room,trade,description\n101,Bath,plumbing,"Grout cracked, two tiles loose by the tub"\n102,Kitchen,electrical,Outlet by the sink is dead\n201,Living,HVAC,No air from the vent\n';

/** open: shown as the card at once (Settings, Punch items), not as the one line the ready screen starts with. */
export function PunchImport({ onDone, open: startOpen = false }: { onDone?: (created: number) => void; open?: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  const [already, setAlready] = useState(0);
  const [bad, setBad] = useState<Row[] | null>(null);
  const [held, setHeld] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Where a failed batch stopped: "Try the rest again" starts there.
  const [stoppedAt, setStoppedAt] = useState<number | undefined>(undefined);
  // Optional, so one line until asked for; the card it opens is the same.
  const [open, setOpen] = useState(startOpen);
  const head = useRef<HTMLHeadingElement>(null);
  // Opened by a tap: the line it replaced is gone, so focus moves to the card's heading.
  useEffect(() => { if (open && !startOpen) head.current?.focus(); }, [open, startOpen]);

  async function run(start = 0, retry = false) {
    if (!csv) return;
    setError(null);
    setStoppedAt(undefined);
    if (start === 0) {
      setBad(null);
      setHeld([]);
      setAlready(0);
    }
    setProgress('Adding punch items');
    let done = added;
    let from: number | undefined = start;
    while (from !== undefined) {
      const r: Result<Batch> = await call<Batch>('importPunchItems', { csv: csv.text, from });
      if (!r.ok) {
        setError(r.error.message);
        // A file refused as a whole (empty, no rows, wrong columns, not a CSV) can never import: pick another one.
        if (r.error.code === 'VALIDATION') setCsv(null);
        // Anything else (a role, a time limit, the network) can pass next time: try again from where it stopped.
        else setStoppedAt(from);
        break;
      }
      // On a retry, rows the failed batch raised before it stopped come back as already added: they count as added now.
      const back = r.data.already?.length ?? 0;
      done += r.data.created.length + (retry ? back : 0);
      setAdded(done);
      if (!retry) setAlready((n) => n + back);
      setHeld((h) => [...h.filter((x) => !r.data.held?.some((y) => y.row === x.row)), ...(r.data.held ?? [])]);
      setBad(r.data.bad);
      from = r.data.next;
      if (from !== undefined) setProgress(`Adding ${Math.min(from + IMPORT_BATCH, r.data.total)} of ${r.data.total}`);
    }
    setProgress(null);
    if (done > added) onDone?.(done);
  }

  const finished = (added > 0 || already > 0) && stoppedAt === undefined && !error;
  const problems = [...(bad ?? []), ...held].sort((a, b) => a.row - b.row);
  if (!open)
    return (
      <p className="hl-import-line" data-testid="punch-import">
        Have a punch list already? <button type="button" className="hl-link" data-testid="punch-import-open" aria-expanded={false} onClick={() => setOpen(true)}>Import a CSV</button>
      </p>
    );
  return (
    <section className="hl-book" data-testid="punch-import" aria-labelledby="punch-h">
      <h3 id="punch-h" tabIndex={-1} ref={head}><Icon name="plus" size={16} />{startOpen ? 'Import a CSV' : 'Punch items you already have'}</h3>
      <p className="hl-book-lead">A CSV with unit, room, trade and description. Each row goes to the contractor for its trade.</p>
      <button type="button" className="hl-btn subtle hl-import-sample" onClick={() => download('punch-items-example.csv', SAMPLE)}><Icon name="download" size={14} /> Download an example file</button>
      <div className="hl-raise-bare">
        {/* Once the rows are in, the file is a name, not a dead button. */}
        {finished && csv ? <span className="hl-import-file">{csv.name}</span> : <button type="button" className="hl-btn" disabled={!!progress} onClick={() => file.current?.click()}>{csv ? csv.name : 'Pick a CSV file'}</button>}
        <input ref={file} type="file" accept=".csv,text/csv" hidden data-testid="punch-csv" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setCsv({ name: f.name, text: await f.text() }); setError(null); setBad(null); setHeld([]); setStoppedAt(undefined); } }} />
        {stoppedAt !== undefined && !progress ? (
          <button type="button" className="hl-btn primary" data-variant="primary" data-testid="punch-import-retry" onClick={() => run(stoppedAt, true)}>Try the rest again</button>
        ) : (
          <button type="button" className="hl-btn primary" data-variant="primary" data-testid="punch-import-go" disabled={!csv || !!progress || finished} onClick={() => run()}>{finished ? 'Added' : 'Import'}</button>
        )}
      </div>
      {progress && <ul className="hl-runlist" aria-live="polite"><li className="busy"><i aria-hidden="true" /><span>{progress}</span></li></ul>}
      {!progress && bad && (
        <div className={`hl-msg ${added ? 'success' : 'warning'}`} role="status" data-testid="punch-result">
          {added ? `${added} ${added === 1 ? 'punch item' : 'punch items'} added.` : already ? 'Nothing new to add.' : 'No punch items added. Fix the rows below and pick the file again.'}
          {already > 0 && ` ${already} ${already === 1 ? 'row was' : 'rows were'} already added from this file.`}
        </div>
      )}
      {error && <div className="hl-msg error" role="alert"><Icon name="warning" size={14} />{error}</div>}
      {!!problems.length && (
        <ul className="hl-runlist" data-testid="punch-bad">
          {problems.map((b) => (
            <li key={b.row} className="fail"><i aria-hidden="true"><Icon name="x" size={12} /></i><span>Row {b.row}: {b.reason}</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}
