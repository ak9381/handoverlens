// The crew's money on the open pay app: what a step releases and what waits on a job. The words and amounts come from
// src/core/crewMoney.ts, which only re-reads the sheet the bill rules produced; nothing is added up here.
import { useEffect, useState } from 'react';
import { jobLine, stepLine, type CrewMoney, type JobMoney } from '@app/core/crewMoney';
import { call } from './api';
import { Icon } from './icons';

/**
 * The contractor's jobs on the open pay app (crewMoney). undefined while loading or when the call is refused, so a
 * screen never claims "no money" it did not read.
 */
export function useCrewMoney(refresh?: unknown): CrewMoney['jobs'] | undefined {
  const [jobs, setJobs] = useState<CrewMoney['jobs'] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    call<CrewMoney>('crewMoney').then((r) => live && setJobs(r.ok ? r.data.jobs : undefined));
    return () => {
      live = false;
    };
  }, [refresh]);
  return jobs;
}

/** One line on the step screen: "This photo releases $1,654 of Pay app #1." or "No money on this step." */
export function StepMoney({ job, seq, testid = 'step-money' }: { job: JobMoney | null | undefined; seq: number; testid?: string }) {
  // Loading: hold the line's height so the photo and the fold below never jump when the amount arrives.
  if (job === undefined) return <p className="hl-step-money" aria-hidden="true" style={{ visibility: 'hidden' }}>&nbsp;</p>;
  const line = stepLine(job ?? undefined, seq);
  const none = !job?.pieces.some((p) => p.reason === 'proof_missing' && p.seq === seq);
  return (
    <p className={`hl-step-money${none ? '' : ' held'}`} data-testid={testid}>
      <Icon name="lock" size={14} />
      <span>{line}</span>
    </p>
  );
}

/** Held money on its job, in the queue: "$650 waits for the step 6 photo." */
export function JobMoneyLine({ job, issueKey }: { job?: JobMoney; issueKey: string }) {
  if (!job) return null;
  return (
    <span className="hl-qmoney" data-testid={`qmoney-${issueKey}`}>
      <Icon name="lock" size={12} />
      {jobLine(job)}
    </span>
  );
}
