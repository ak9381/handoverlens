// The crew's next job, under the last step they recorded (lane F3): the unit's photo, a small tower with its floor lit,
// the key and the place. One tap opens that item's own request, where its next step waits.
import type { PortalView } from '@app/service/service';
import { isForge, openUrl } from './api';
import { Icon } from './icons';
import { HoldTag } from './ui';
import RowThumb from './Rows';
import './styles/sendlist.css';

type Job = NonNullable<PortalView['nextJob']>;

/**
 * The building as a stack of floors counted from the ground, each marked floor in its state's colour (lit: an open job,
 * back: a repair came back there). One drawing wherever a small tower is shown: the next job, a crew's jobs, the gadget.
 */
export function MiniTower({ floors, marks, width = 24 }: { floors: number; marks: Record<number, 'lit' | 'back'>; width?: number }) {
  const h = 4;
  return (
    <svg className="hl-nextjob-tower" width={width} height={floors * h + 2} viewBox={`0 0 ${width} ${floors * h + 2}`} aria-hidden="true" focusable="false">
      {Array.from({ length: floors }, (_, i) => floors - i).map((f, i) => (
        <rect key={f} x="1" y={1 + i * h} width={width - 2} height={h - 1} className={marks[f] ?? ''} />
      ))}
    </svg>
  );
}

export default function NextJob({ job }: { job: Job }) {
  // In the preview the portal is this page, so the tile opens the job's request here.
  const href = isForge ? job.link : `?mock&view=portal&request=${job.requestKey}`;
  return (
    <a className="hl-nextjob" data-testid="portal-next-job" href={href} aria-label={`Next job: ${job.issueKey}, ${job.unit}, ${job.room}, floor ${job.floor}`}
      onClick={isForge && job.link ? (e) => { e.preventDefault(); void openUrl(job.link!); } : undefined}>
      <span className="hl-nextjob-photo">{job.photo ? <img src={job.photo} alt="" /> : job.thumb ? <RowThumb photo={job.thumb} size={64} /> : <Icon name="camera" size={20} />}</span>
      <MiniTower floors={job.floors} marks={{ [job.floor]: 'lit' }} />
      <span className="hl-nextjob-words">
        <b>Next job</b>
        <span><HoldTag issueKey={job.issueKey} /> {job.unit}, {job.room}</span>
      </span>
      <Icon name="chevron" size={16} />
    </a>
  );
}
