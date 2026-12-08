// Room in 3D from a video: the resolver calls the Worker (remote "chain-auditor", remote-agent/) with invokeRemote,
// which sends a Forge Invocation Token the Worker verifies. The remote needs `compute` in its manifest operations.
import { invokeRemote } from '@forge/api';
import type { RoomScanner, ScanPoll } from '../service/ports';

const REMOTE = 'chain-auditor';
const SCAN_ID = /^[0-9a-f-]{36}$/;
const NOT_SET_UP = "Room scan is not set up on this site's service.";

async function body(res: { json(): Promise<unknown> }): Promise<Record<string, unknown>> {
  try {
    const b = await res.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class ForgeRoomScanner implements RoomScanner {
  async start(frames: string[]) {
    const res = await invokeRemote(REMOTE, { path: '/scan', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frames }) });
    const b = await body(res);
    if (res.status === 503) return { error: String(b.error ?? NOT_SET_UP), unavailable: true };
    if (!res.ok || typeof b.scanId !== 'string' || !SCAN_ID.test(b.scanId)) return { error: String(b.error ?? 'The 3D service could not start the scan. Try again.') };
    return { scanId: b.scanId };
  }

  async poll(scanId: string): Promise<ScanPoll> {
    if (!SCAN_ID.test(scanId)) return { state: 'failed', message: 'Unknown scan.' };
    const res = await invokeRemote(REMOTE, { path: `/scan/${scanId}`, method: 'GET' });
    // Done: the Worker sends the GLB itself, not JSON.
    if (res.ok && (res.headers.get('content-type') ?? '').startsWith('model/gltf-binary')) return { state: 'done', glb: new Uint8Array(await res.arrayBuffer()) };
    const b = await body(res);
    if (res.status === 503) return { state: 'failed', message: String(b.error ?? NOT_SET_UP) };
    if (!res.ok) return { state: 'failed', message: String(b.error ?? 'The 3D service lost this scan. Try again.') };
    if (b.state === 'running') return { state: 'running' };
    return { state: 'failed', message: String(b.message ?? 'The scan did not work. Try again with a steadier video.') };
  }
}
