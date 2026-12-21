// The crew's money on the open pay app: what a step releases and what waits on a job. The words and amounts come from
// src/core/crewMoney.ts, which only re-reads the sheet the bill rules produced; nothing is added up here.
import { useEffect, useState } from 'react';
import { money } from '@app/core/bill';
import { heldSentence, jobLine, stepLine, type CrewMoney, type JobMoney } from '@app/core/crewMoney';
import { call } from './api';
import { MoneyRow, type MoneyCell, type RailKind } from './viz';
// The money row's look (and the chain's motion) load with the screens that draw them, not with the shell.
import './styles/wall.css';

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

/** The rail's cells with the job's held pieces on them: a cell a held piece names carries that piece's own dollars. */
function jobCells(job: JobMoney, kinds: RailKind[]): MoneyCell[] {
  return kinds.map((kind, n) => {
    // Pieces come biggest first: the tag is the biggest piece's own amount, the title lists every piece on the step.
    const mine = job.pieces.filter((p) => p.seq === n + 1);
    return mine.length ? { kind, tag: money(mine[0].amount, job.currency), title: mine.map((p) => heldSentence(p, job.currency)).join('; ') } : { kind };
  });
}

/** The step screen: the job's held money on its rail, and on a tap what this photo does: "$650 of Pay app #1 waits for this photo and the sign-off." */
export function StepMoney({ job, seq, kinds, testid = 'step-money' }: { job: JobMoney | null | undefined; seq: number; kinds: RailKind[]; testid?: string }) {
  // Loading: hold the row's height so the photo and the fold below never jump when the amount arrives.
  if (job === undefined) return <p className="hl-mrow-wait" aria-hidden="true">&nbsp;</p>;
  if (!job?.pieces.length) return null;
  return <MoneyRow cells={jobCells(job, kinds)} total={money(job.held, job.currency)} sentence={stepLine(job, seq)} testid={testid} />;
}

/** Held money on its job in the queue, under the job's rail. The row is a button already, so the sentence is screen reader text. */
export function JobMoneyLine({ job, issueKey, kinds }: { job?: JobMoney; issueKey: string; kinds: RailKind[] }) {
  if (!job) return null;
  return <MoneyRow still cells={jobCells(job, kinds)} total={money(job.held, job.currency)} sentence={jobLine(job)} testid={`qmoney-${issueKey}`} />;
}
