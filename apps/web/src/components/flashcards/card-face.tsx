import { cn } from '@lumen/ui';
import { clozeParts } from '@lumen/core/domain';
import { ChatMarkdown } from '@/lib/markdown/chat-markdown';

/**
 * The text of a card side. Cloze cards show the sentence with the hidden part as a gap on the
 * front and highlighted on the back; Markdown and $math$ render on both card types.
 */
export function CardText({ type, front, back, side, className }: { type: 'basic' | 'cloze'; front: string; back: string; side: 'front' | 'back'; className?: string }) {
  let markdown: string;
  if (type === 'cloze') {
    const parts = clozeParts(front);
    markdown = parts ? `${parts.before}**${side === 'front' ? '[ … ]' : parts.hidden}**${parts.after}` : front;
  } else markdown = side === 'front' ? front : back;
  return (
    <div className={cn('lm-lesson lm-chat [overflow-wrap:anywhere]', type === 'cloze' && 'lm-cloze', className)}>
      <ChatMarkdown markdown={markdown} streaming={false} />
    </div>
  );
}

/** Extra context on the back of a cloze card, if any. */
export function ClozeExtra({ back }: { back: string }) {
  if (!back.trim()) return null;
  return <CardText type="basic" front={back} back="" side="front" className="mt-3 text-ink-muted" />;
}
