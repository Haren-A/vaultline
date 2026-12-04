import { Download, Info, MoreHorizontal, Pencil, Share2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type RowAction = 'details' | 'download' | 'share' | 'rename' | 'delete';

export function FileRowMenu({
  name,
  onAction,
}: {
  name: string;
  onAction: (a: RowAction) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Actions for ${name}`}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => onAction('details')}>
          <Info aria-hidden />
          Details
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction('download')}>
          <Download aria-hidden />
          Download
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction('share')}>
          <Share2 aria-hidden />
          Share
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction('rename')}>
          <Pencil aria-hidden />
          Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => onAction('delete')}>
          <Trash2 aria-hidden />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
