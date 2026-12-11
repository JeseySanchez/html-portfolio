import type { NextMovesView } from './next-move-types';

type Action = NextMovesView['actions'][number];

/** Where an action takes the learner. */
export function actionHref(pathId: string, action: Action): string {
  const t = action.target;
  switch (t.kind) {
    case 'continue_lesson':
      return `/lessons/${t.lessonId}`;
    case 'review_cards':
      return `/flashcards/review?path=${t.pathId}`;
    case 'remediate_concept':
    case 'revisit_prerequisite':
      return `/lessons/${t.lessonId}`;
    case 'take_module_test':
      return `/paths/${pathId}#test-${t.moduleId}`;
  }
}

/** The button text for an action. */
export function actionVerb(action: Action): string {
  switch (action.kind) {
    case 'continue_lesson':
      return action.title.startsWith('Continue') ? 'Continue lesson' : 'Start lesson';
    case 'review_cards':
      return 'Review cards';
    case 'remediate_concept':
    case 'revisit_prerequisite':
      return 'Go to the lesson';
    case 'take_module_test':
      return 'Go to the test';
  }
}
