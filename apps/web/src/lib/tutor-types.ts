import type { TutorConversationView, TutorStreamEvent } from '@lumen/core';

export type TutorView = TutorConversationView;
export type TutorMessage = TutorConversationView['messages'][number];
export type TutorEvent = TutorStreamEvent;
