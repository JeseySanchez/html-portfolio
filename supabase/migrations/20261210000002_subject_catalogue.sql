-- Reference data: the initial subject catalogue (PRD §6.2). This is product data, not demo
-- data, so it ships as a migration. New disciplines are added with further inserts only,
-- with no code changes.
insert into public.subjects (slug, name, description, icon, position) values
  ('mathematics', 'Mathematics', 'Number, algebra, geometry, calculus, statistics and beyond.', 'sigma', 10),
  ('physics', 'Physics', 'Matter, energy, motion and the laws of the universe.', 'atom', 20),
  ('chemistry', 'Chemistry', 'Substances, reactions and the structure of matter.', 'flask-conical', 30),
  ('biology', 'Biology', 'Living systems from molecules to ecosystems.', 'dna', 40),
  ('computer-science', 'Computer Science', 'Computation, algorithms, data structures and systems.', 'cpu', 50),
  ('programming', 'Programming', 'Writing, reading and designing software.', 'code', 60),
  ('artificial-intelligence', 'Artificial Intelligence', 'Machine learning, reasoning systems and their impact.', 'brain-circuit', 70),
  ('engineering', 'Engineering', 'Designing and building systems that work.', 'cog', 80),
  ('history', 'History', 'People, events and ideas across time.', 'landmark', 90),
  ('philosophy', 'Philosophy', 'Knowledge, ethics, logic and meaning.', 'scroll-text', 100),
  ('psychology', 'Psychology', 'Mind, behaviour and how people learn and change.', 'brain', 110),
  ('economics', 'Economics', 'Choices, markets and how societies allocate resources.', 'trending-up', 120),
  ('finance', 'Finance', 'Money, investing, risk and financial decision-making.', 'wallet', 130),
  ('business', 'Business', 'Strategy, operations, marketing and leadership.', 'briefcase', 140),
  ('languages', 'Languages', 'Learning to understand, speak and write new languages.', 'languages', 150),
  ('literature', 'Literature', 'Reading, interpreting and appreciating written works.', 'book-open', 160),
  ('writing', 'Writing', 'Clear, persuasive and creative writing.', 'pen-line', 170),
  ('art-and-design', 'Art & Design', 'Visual thinking, composition and design craft.', 'palette', 180),
  ('music-theory', 'Music Theory', 'Harmony, rhythm, form and musical language.', 'music', 190),
  ('photography', 'Photography', 'Light, composition and the craft of making images.', 'camera', 200),
  ('health-sciences', 'Health Sciences', 'The body, health, medicine and wellbeing.', 'heart-pulse', 210),
  ('social-sciences', 'Social Sciences', 'Societies, cultures, politics and institutions.', 'users', 220),
  ('professional-skills', 'Professional & Technical Skills', 'Practical skills for work and career growth.', 'wrench', 230)
on conflict (slug) do nothing;
