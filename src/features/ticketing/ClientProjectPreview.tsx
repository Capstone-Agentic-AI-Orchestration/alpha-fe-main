import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Maximize2, Minimize2 } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import type { ClientProject, ClientReleaseApproval, clientTicketApi } from './clientApi';
import { QaPreview } from './ProjectQaStudio';
import { SignOffDialog } from './SignOffDialog';
import { stageDay } from './stageDates';

/**
 * The project's shared preview: the latest build the project manager published for the client,
 * with device sizes and reload. Full screen hands the whole display to it where browsers allow that.
 * Before anything is shared it says so, with `emptyAction` (such as asking about a preview) beneath.
 */
export function ProjectPreviewFrame({ project, toolbarExtra, emptyAction }: Readonly<{ project: ClientProject; toolbarExtra?: ReactNode; emptyAction?: ReactNode }>) {
  const frame = useRef<HTMLDivElement>(null);
  const [fullScreen, setFullScreen] = useState(false);
  const canFullScreen = typeof document !== 'undefined' && document.fullscreenEnabled === true;
  useEffect(() => {
    const update = () => setFullScreen(document.fullscreenElement === frame.current && frame.current !== null);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  function toggleFullScreen() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void frame.current?.requestFullscreen().catch(() => undefined);
  }
  const shared = project.preview;
  const fullScreenButton = shared && canFullScreen
    ? <Button type="button" variant="outline" size="sm" className="cx-preview-full" onClick={toggleFullScreen}>
      {fullScreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}{fullScreen ? 'Exit full screen' : 'Full screen'}</Button>
    : undefined;
  const toolbarEnd = toolbarExtra || fullScreenButton ? <>{toolbarExtra}{fullScreenButton}</> : undefined;
  return <div ref={frame} className={'cx-preview-frame' + (shared ? '' : ' is-empty')}><QaPreview audience="client" toolbarEnd={toolbarEnd}
    emptyAction={emptyAction} preview={shared ? { branch: shared.branch, url: shared.url, embeddable: true, reason: null } : null} /></div>;
}

/**
 * The client's sign-off that the shared preview may go live. Production promotion waits for it,
 * and a newer shared build asks again. Shows nothing until the approval state is known.
 */
export function ReleaseApproval({ api, project, readOnly }: Readonly<{ api: typeof clientTicketApi; project: ClientProject; readOnly: boolean }>) {
  const { workspaceId, projectId } = project;
  const url = project.preview?.url;
  // undefined: not known yet (loading, or the check failed).
  const [approval, setApproval] = useState<ClientReleaseApproval | null | undefined>(undefined);
  const [signing, setSigning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setApproval(undefined);
    if (url && typeof api.getReleaseApproval === 'function') {
      void api.getReleaseApproval(workspaceId, projectId).then(value => { if (active) setApproval(value); }, () => undefined);
    }
    return () => { active = false; };
  }, [api, workspaceId, projectId, url]);
  if (!url || approval === undefined) return null;
  if (approval) {
    return <span className="cx-release-approved"><CheckCircle2 size={15} aria-hidden="true" />Approved for release · {stageDay(approval.approvedAt)}</span>;
  }
  if (readOnly) return null;
  const approve = async (fullName: string) => {
    setBusy(true); setError('');
    try {
      await api.approveRelease(workspaceId, projectId, { operationId: crypto.randomUUID(), fullName });
      setSigning(false);
      setApproval({ approvedAt: new Date().toISOString() });
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'Your approval was not saved. Try again.');
    } finally { setBusy(false); }
  };
  return <>
    <Button type="button" size="sm" className="cx-release-approve" onClick={() => setSigning(true)}>
      <CheckCircle2 size={15} aria-hidden="true" />Approve for release</Button>
    {signing && <SignOffDialog title="Approve this version for release" busy={busy} error={error} confirmLabel="Approve for release"
      consent="I reviewed this version and approve it to go live."
      onCancel={() => { setSigning(false); setError(''); }} onConfirm={fullName => void approve(fullName)}>
      <p className="ps-copy">You are approving the version open in this preview. The project manager can then publish it to your live site.</p>
      <p className="ps-copy">If something isn’t right yet, tell the project manager in the conversation instead.</p>
    </SignOffDialog>}
  </>;
}
