// The crew's next job, under the last step they recorded (lane F3): the unit's photo, a small tower with its floor lit,
// the key and the place. One tap opens that item's own request, where its next step waits.
import type { PortalView } from '@app/service/service';
import { isForge, openUrl } from './api';
import { Icon } from './icons';
import { HoldTag } from './ui';
import RowThumb from './Rows';

type Job = NonNullable<PortalView['nextJob']>;

/** The building as a stack of floors, the job's floor in the held colour (an open job), counted from the ground. */
function MiniTower({ floor, floors }: { floor: number; floors: number }) {
  const h = 4;
  return (
    <svg className="hl-nextjob-tower" width="24" height={floors * h + 2} viewBox={`0 0 24 ${floors * h + 2}`} aria-hidden="true" focusable="false">
      {Array.from({ length: floors }, (_, i) => floors - i).map((f, i) => (
        <rect key={f} x="1" y={1 + i * h} width="22" height={h - 1} className={f === floor ? 'lit' : ''} />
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
      <MiniTower floor={job.floor} floors={job.floors} />
      <span className="hl-nextjob-words">
        <b>Next job</b>
        <span><HoldTag issueKey={job.issueKey} /> {job.unit}, {job.room}</span>
      </span>
      <Icon name="chevron" size={16} />
    </a>
  );
}
