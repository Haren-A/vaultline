import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { ApiError } from '@/api/client';
import { useFile } from '@/api/hooks';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { NotFoundPage, ServerErrorPage } from '@/routes/system-pages';
import { AccessBadge, FileDetailsBody } from './file-details';
import { FileIcon } from './file-icon';

/** /files/:id — a shareable link to one file. No access looks exactly like no file (404). */
export function FileDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: file, error, isLoading } = useFile(id);

  if (isLoading) {
    return (
      <div className="flex max-w-2xl flex-col gap-4">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (error) {
    if (error instanceof ApiError && error.status === 404) return <NotFoundPage embedded />;
    return (
      <ServerErrorPage embedded requestId={error instanceof ApiError ? error.requestId : null} />
    );
  }
  if (!file) return <NotFoundPage embedded />;

  const back = file.access === 'OWNER' ? '/files' : '/shared';
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Link
        to={back}
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {file.access === 'OWNER' ? 'My Files' : 'Shared with me'}
      </Link>
      <div className="flex items-center gap-4">
        <FileIcon mimeType={file.mimeType} size="lg" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="break-words text-xl font-semibold tracking-tight text-foreground">
            {file.originalName}
          </h1>
          <div className="flex items-center gap-2">
            <AccessBadge access={file.access} />
            <Badge tone="success" mono>
              AES-256-GCM
            </Badge>
          </div>
        </div>
      </div>
      <FileDetailsBody file={file} onDeleted={() => void navigate('/files', { replace: true })} />
    </div>
  );
}
