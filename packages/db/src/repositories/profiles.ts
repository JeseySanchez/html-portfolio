import type { Executor } from '../client';
import type { AgeBand, ExplanationStyle, ReadingFont, ReadingSpacing, ReadingWidth, ThemePreference } from '../schema';

export async function getProfile(db: Executor, userId: string) {
  return db.selectFrom('profiles').selectAll().where('user_id', '=', userId).executeTakeFirst();
}

export interface ProfileUpdate {
  display_name?: string | null;
  locale?: string;
  timezone?: string;
  age_band?: AgeBand;
  age_attested_at?: Date;
  onboarded_at?: Date;
}

export async function updateProfile(db: Executor, userId: string, patch: ProfileUpdate) {
  return db.updateTable('profiles').set(patch).where('user_id', '=', userId).returningAll().executeTakeFirstOrThrow();
}

export async function getPreferences(db: Executor, userId: string) {
  return db.selectFrom('learning_preferences').selectAll().where('user_id', '=', userId).executeTakeFirst();
}

export interface PreferencesUpdate {
  explanation_style?: ExplanationStyle;
  weekly_minutes_target?: number;
  session_length_min?: number;
  gamification_enabled?: boolean;
  reduced_motion?: boolean;
  font_scale?: number;
  theme?: ThemePreference;
  desired_retention?: number;
  reading_font?: ReadingFont;
  reading_width?: ReadingWidth;
  reading_spacing?: ReadingSpacing;
}

export async function updatePreferences(db: Executor, userId: string, patch: PreferencesUpdate) {
  return db
    .updateTable('learning_preferences')
    .set(patch)
    .where('user_id', '=', userId)
    .returningAll()
    .executeTakeFirstOrThrow();
}
