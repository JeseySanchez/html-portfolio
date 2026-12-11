'use client';
import { Badge, Button, cn, Field, Notice, Textarea } from '@lumen/ui';
import { CARD_STATE_LABEL, type CardType, type PassageView } from '@lumen/core/domain';
import { Layers, Plus, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { createCardAction, deleteCardAction, requestFlashcardsAction, updateCardAction } from '@/actions/flashcards';
import type { ActionState } from '@/lib/action-state-types';
import type { CardView } from '@/lib/flashcard-types';
import { useFormAction } from '@/lib/use-form-action';
import { PassageNote } from '@/components/research/passage-note';
import { CardText, ClozeExtra } from './card-face';

const FRONT_MAX = 1000;
const BACK_MAX = 2000;

/** "Make cards": starts the AI writing a set of cards from the lesson. */
export function MakeCards({ lessonId, label, variant = 'secondary' }: { lessonId: string; label: string; variant?: 'primary' | 'secondary' | 'ghost' }) {
  const [state, onSubmit, pending] = useFormAction(requestFlashcardsAction.bind(null, lessonId), { status: 'idle' });
  return (
    <form onSubmit={onSubmit} className="flex flex-col items-start gap-2">
      <Button type="submit" variant={variant} size="sm" pending={pending}>
        <Sparkles aria-hidden className="size-4" />
        {label}
      </Button>
      {state.status === 'error' && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

const TYPE_HINT: Record<CardType, string> = {
  basic: 'A question on the front, the answer on the back.',
  cloze: 'One sentence with the part to hide in {{double braces}}.',
};

/** Fields shared by the new-card and edit forms. */
function CardFields({
  type,
  front,
  back,
  setFront,
  setBack,
  errors,
  frontRef,
  onCancel,
}: {
  type: CardType;
  front: string;
  back: string;
  setFront: (v: string) => void;
  setBack: (v: string) => void;
  errors?: Record<string, string[] | undefined>;
  frontRef?: React.Ref<HTMLTextAreaElement>;
  onCancel: () => void;
}) {
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
    if (e.key === 'Escape') onCancel();
  };
  return (
    <>
      <Field label={type === 'cloze' ? 'Sentence' : 'Front'} hint={type === 'cloze' ? 'Example: The {{median}} is the middle value.' : undefined} error={errors?.front}>
        <Textarea ref={frontRef} name="front" rows={2} value={front} maxLength={FRONT_MAX} onChange={(e) => setFront(e.target.value)} onKeyDown={keys} />
      </Field>
      <Field label={type === 'cloze' ? 'Extra context (optional)' : 'Back'} error={errors?.back}>
        <Textarea name="back" rows={2} value={back} maxLength={BACK_MAX} onChange={(e) => setBack(e.target.value)} onKeyDown={keys} />
      </Field>
    </>
  );
}

/** A form to write a card by hand. */
export function CardComposer({ lessonId, onDone }: { lessonId: string; onDone: () => void }) {
  const [type, setType] = useState<CardType>('basic');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const frontRef = useRef<HTMLTextAreaElement>(null);
  const [state, onSubmit, pending] = useFormAction<ActionState>(async (prev, form) => {
    const result = await createCardAction(lessonId, prev, form);
    if (result.status === 'success') {
      // Keep the form open for the next card.
      setFront('');
      setBack('');
      frontRef.current?.focus();
    }
    return result;
  }, { status: 'idle' });

  useEffect(() => {
    frontRef.current?.focus();
  }, []);

  const errors = state.status === 'error' ? state.fieldErrors : undefined;
  const ready = front.trim().length > 0 && (type === 'cloze' || back.trim().length > 0);
  return (
    <form onSubmit={onSubmit} aria-label="New card" className="space-y-3 rounded-panel border border-line bg-surface p-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Kind of card</legend>
        <div className="inline-flex rounded-control border border-line-strong p-0.5">
          {(['basic', 'cloze'] as const).map((t) => (
            <label
              key={t}
              className="cursor-pointer rounded-[calc(var(--radius-control)-2px)] px-3 py-1.5 text-sm text-ink-muted has-[:checked]:bg-accent-soft has-[:checked]:text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
            >
              <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
              {t === 'basic' ? 'Question and answer' : 'Fill in the gap'}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-ink-muted">{TYPE_HINT[type]}</p>
      </fieldset>
      <CardFields type={type} front={front} back={back} setFront={setFront} setBack={setBack} errors={errors} frontRef={frontRef} onCancel={onDone} />
      {state.status === 'error' && !errors && <Notice tone="error">{state.message}</Notice>}
      <p aria-live="polite" className="sr-only">
        {state.status === 'success' ? state.message : ''}
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" pending={pending} disabled={!ready}>
          Add card
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </form>
  );
}

function stateBadge(card: Pick<CardView, 'suspended' | 'state'>) {
  if (card.suspended) return <Badge>Suspended</Badge>;
  if (card.state === 'new') return <Badge tone="accent">New</Badge>;
  return <Badge>{CARD_STATE_LABEL[card.state]}</Badge>;
}

function dueText(card: Pick<CardView, 'suspended' | 'state' | 'dueAt'>, now: number) {
  if (card.suspended || card.state === 'new') return null;
  const ms = new Date(card.dueAt).getTime() - now;
  if (ms <= 0) return 'Due now';
  const days = Math.round(ms / 86_400_000);
  if (days < 1) return 'Due today';
  return days === 1 ? 'Due tomorrow' : `Due in ${days} days`;
}

/** One card: both sides, its review state, and edit / suspend / delete. */
/** What a card row needs: lesson cards (F11) and cards from sources (R4b, with their passage). */
export type CardItemData = Pick<CardView, 'id' | 'type' | 'front' | 'back' | 'origin' | 'suspended' | 'state' | 'dueAt'> & {
  lessonId?: string | null;
  lessonTitle?: string | null;
  passage?: PassageView | null;
};

export function CardItem({ card, showLesson = false, now }: { card: CardItemData; showLesson?: boolean; now: number }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const editButton = useRef<HTMLButtonElement>(null);
  const frontRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const [saveState, onSave, saving] = useFormAction<ActionState>(async (prev, form) => {
    const result = await updateCardAction(card.id, prev, form);
    if (result.status === 'success') {
      setEditing(false);
      requestAnimationFrame(() => editButton.current?.focus());
    }
    return result;
  }, { status: 'idle' });
  const [suspendState, onSuspend, suspending] = useFormAction(updateCardAction.bind(null, card.id), { status: 'idle' });
  const [deleteState, onDelete, deleting] = useFormAction(deleteCardAction.bind(null, card.id), { status: 'idle' });

  useEffect(() => {
    if (editing) frontRef.current?.focus();
  }, [editing]);

  const cancel = () => {
    setFront(card.front);
    setBack(card.back);
    setEditing(false);
  };
  const error = [saveState, suspendState, deleteState].find((s) => s.status === 'error');
  const due = dueText(card, now);

  return (
    <article aria-labelledby={headingId} className={cn('rounded-panel border border-line bg-surface p-4', deleting && 'opacity-70', card.suspended && 'border-dashed')}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
        <h3 id={headingId} className="sr-only">
          Card: {card.front.slice(0, 80)}
        </h3>
        {stateBadge(card)}
        {due && <span>{due}</span>}
        {card.origin === 'ai' && <span>Written by AI</span>}
        {showLesson && card.lessonTitle && (
          <Link href={`/lessons/${card.lessonId}`} className="ml-auto underline-offset-4 hover:text-ink hover:underline">
            {card.lessonTitle}
          </Link>
        )}
      </header>

      {editing ? (
        <form onSubmit={onSave} aria-label="Edit card" className="mt-3 space-y-3">
          <input type="hidden" name="type" value={card.type} />
          <CardFields
            type={card.type}
            front={front}
            back={back}
            setFront={setFront}
            setBack={setBack}
            errors={saveState.status === 'error' ? saveState.fieldErrors : undefined}
            frontRef={frontRef}
            onCancel={cancel}
          />
          <p className="text-sm text-ink-muted">Editing keeps the card’s review schedule.</p>
          <div className="flex gap-2">
            <Button type="submit" size="sm" pending={saving} disabled={!front.trim()}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 sm:gap-6">
          <div>
            <p className="mb-1 text-xs font-medium text-ink-subtle">Front</p>
            <CardText type={card.type} front={card.front} back={card.back} side="front" />
          </div>
          <div className="border-t border-line pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
            <p className="mb-1 text-xs font-medium text-ink-subtle">Back</p>
            <CardText type={card.type} front={card.front} back={card.back} side="back" />
            {card.type === 'cloze' && <ClozeExtra back={card.back} />}
          </div>
          {card.passage && <PassageNote passage={card.passage} className="text-sm sm:col-span-2" />}
        </div>
      )}

      {!editing && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {confirming ? (
            <form onSubmit={onDelete} className="flex flex-wrap items-center gap-2">
              <span className="text-sm">Delete this card and its review history?</span>
              <Button type="submit" size="sm" variant="danger" pending={deleting}>
                Delete
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Keep it
              </Button>
            </form>
          ) : (
            <>
              <Button ref={editButton} type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <form onSubmit={onSuspend}>
                <input type="hidden" name="suspended" value={card.suspended ? 'false' : 'true'} />
                <Button type="submit" size="sm" variant="ghost" pending={suspending} title={card.suspended ? undefined : 'Keep the card but leave it out of reviews'}>
                  {card.suspended ? 'Unsuspend' : 'Suspend'}
                </Button>
              </form>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)}>
                Delete
              </Button>
            </>
          )}
        </div>
      )}
      {error && error.status === 'error' && (
        <Notice tone="error" className="mt-3">
          {error.message}
        </Notice>
      )}
    </article>
  );
}

/** The add-a-card button that opens the composer in place. */
export function AddCard({ lessonId, disabled }: { lessonId: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  if (open) return <CardComposer lessonId={lessonId} onDone={() => setOpen(false)} />;
  return (
    <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={disabled}>
      <Plus aria-hidden className="size-4" />
      Add a card
    </Button>
  );
}

/** A lesson's cards, collapsed to a count when there are many. */
export function LessonCardList({ cards, now }: { cards: CardView[]; now: number }) {
  const [expanded, setExpanded] = useState(cards.length <= 3);
  if (cards.length === 0) return null;
  return (
    <div className="space-y-3">
      {expanded ? (
        <ul className="space-y-3">
          {cards.map((c) => (
            <li key={c.id}>
              <CardItem card={c} now={now} />
            </li>
          ))}
        </ul>
      ) : null}
      {cards.length > 3 && (
        <Button type="button" size="sm" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          <Layers aria-hidden className="size-4" />
          {expanded ? 'Hide cards' : `Show all ${cards.length} cards`}
        </Button>
      )}
    </div>
  );
}
