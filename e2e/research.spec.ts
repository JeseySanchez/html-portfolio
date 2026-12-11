import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Research Lab screens on fixed data (/design/research). Uploading, processing and reading real
// sources need a session and Storage, and are covered by the database tests.

test.describe('research lab', () => {
  test('lists notebooks and offers to make one', async ({ page }) => {
    await page.goto('/design/research');
    await expect(page.getByRole('link', { name: /Cell biology/ })).toHaveAttribute('href', /\/notebooks\//);
    await expect(page.getByText('5 sources, 18 MB.')).toBeVisible();
    await page.getByRole('button', { name: 'New notebook' }).click();
    const dialog = page.getByRole('dialog', { name: 'New notebook' });
    await expect(dialog.getByLabel('Title')).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/design/research?view=empty');
    await expect(page.getByText('No notebooks yet')).toBeVisible();
  });

  test('shows each source’s status, with the reason when one failed', async ({ page }) => {
    await page.goto('/design/research?view=processing');
    const sources = page.getByRole('region', { name: 'Sources' });
    await expect(sources.getByRole('listitem')).toHaveCount(5);
    await expect(sources.getByRole('link', { name: 'Week 3 lecture notes' })).toHaveAttribute('href', /\/sources\//);
    await expect(sources.getByText('Splitting into passages (60%)')).toBeVisible();
    await expect(sources.getByText(/no text layer/)).toBeVisible();
    await expect(sources.getByRole('button', { name: 'Try again' })).toBeVisible();
    // A source being processed can't be removed or opened yet.
    await expect(sources.getByRole('link', { name: 'Membrane transport slides' })).toHaveCount(0);
    await expect(sources.getByRole('button', { name: 'Remove Membrane transport slides' })).toHaveCount(0);

    await sources.getByRole('button', { name: 'Remove Osmosis, in my own words' }).click();
    await expect(page.getByRole('dialog', { name: 'Remove this source?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep it' }).click();

    await page.getByRole('button', { name: 'Paste text' }).click();
    const paste = page.getByRole('dialog', { name: 'Paste text' });
    await expect(paste.getByLabel('Text')).toBeVisible();
    await paste.getByRole('button', { name: 'Cancel' }).click();

    const adder = page.getByRole('region', { name: 'Add sources' });
    await expect(adder.locator('input[type=file]')).toHaveAttribute('accept', /\.pdf/);
  });

  test('flags an unsupported file before uploading it', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    await page.locator('input[type=file]').setInputFiles({ name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await expect(page.getByRole('list', { name: 'Uploads' }).getByText('Lumen reads PDF, Word (.docx), text and Markdown files.')).toBeVisible();
  });

  test('opens a source at the highlighted passage', async ({ page }) => {
    await page.goto('/design/research?view=reader');
    const mark = page.locator('mark#passage');
    await expect(mark).toHaveText(/Active transport uses energy/);
    await expect(mark).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Pages', exact: true }).getByText('Page 12 of 38')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Page 13' }).first()).toHaveAttribute('href', /\?part=13$/);
    await expect(page.getByRole('navigation', { name: 'Contents' }).getByRole('link', { name: 'Membrane transport' })).toHaveAttribute('aria-current', 'location');

    await page.goto('/design/research?view=pending-reader');
    await expect(page.getByText('This source is still being processed.', { exact: false })).toBeVisible();
  });

  test('shows search results that open at their passage', async ({ page }) => {
    await page.goto('/design/research?view=search');
    const box = page.getByRole('searchbox', { name: 'Search this notebook' });
    await expect(box).toHaveValue('how does water cross a membrane');
    const results = page.getByRole('region', { name: /passages for/ });
    await expect(results.getByRole('heading', { level: 2 })).toHaveText('4 passages for “how does water cross a membrane”');
    await expect(results.getByText('Matching words and meaning.')).toBeVisible();
    const items = results.getByRole('listitem');
    await expect(items).toHaveCount(4);
    await expect(items.first().locator('mark').first()).toHaveText(/water/i);
    await expect(items.nth(1).getByText('Page 14. Membrane transport › Osmosis')).toBeVisible();
    await expect(items.nth(2).getByText('Close in meaning')).toBeVisible();
    await expect(items.nth(2).locator('mark')).toHaveCount(0);
    await expect(items.first().getByRole('link', { name: 'Open at this passage' })).toHaveAttribute('href', /\/sources\/[0-9a-f-]+\?at=\d+&len=\d+$/);
    await expect(page.getByRole('link', { name: 'Clear search' })).toBeVisible();

    await page.goto('/design/research?view=search-words');
    await expect(page.getByText(/Matching words only: search by meaning isn’t set up/)).toBeVisible();
    await expect(page.getByRole('region', { name: /passages for/ }).getByRole('listitem')).toHaveCount(3);

    await page.goto('/design/research?view=search-none');
    await expect(page.getByRole('heading', { name: 'No passages found' })).toBeVisible();
    await expect(page.getByText('Nothing in this notebook matches “mitochondrial DNA”')).toBeVisible();

    await page.goto('/design/research?view=search-error');
    await expect(page.getByRole('alert').filter({ hasText: 'This search didn’t run' })).toContainText('Wait a minute');
  });

  test('searching from the box goes to the results', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    const box = page.getByRole('searchbox', { name: 'Search this notebook' });
    await box.fill('osmosis');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/design\/research\?q=osmosis$/);
  });

  test('shows an answer with citations that open at their passage', async ({ page }) => {
    await page.goto('/design/research?view=ask');
    const answer = page.getByRole('article', { name: 'Answer' }).first();
    const chip = answer.getByRole('link', { name: 'Source 1: Molecular biology of the cell, chapter 11, page 14' });
    await expect(chip).toHaveAttribute('href', /^\/sources\/[0-9a-f-]+\?at=\d+&len=\d+$/);
    await expect(answer.getByText('(not confirmed by your sources)')).toBeAttached();
    await expect(answer.getByText(/Membrane transport slides, page 4, removed from the notebook/)).toBeAttached();
    await expect(answer.getByText(/^Beyond your sources:/)).toBeVisible();
    await expect(answer.getByRole('heading', { name: 'Sources' })).toBeVisible();
    await expect(answer.getByRole('link', { name: 'Open at this passage' })).toHaveCount(2);
    await expect(answer.getByText('This source was removed from the notebook.')).toBeVisible();
    await expect(answer.getByText(/1 citation was removed/)).toBeVisible();
    await expect(answer.getByRole('button', { name: 'Helpful', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('choosing what to do changes the prompt', async ({ page }) => {
    await page.goto('/design/research?view=ask-empty');
    await expect(page.getByRole('heading', { name: 'Ask about your sources' })).toBeVisible();
    const box = page.getByRole('textbox', { name: 'Your question' });
    await expect(box).toHaveAttribute('placeholder', 'Ask anything your sources might answer');
    await page.getByText('Find contradictions', { exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Find contradictions' })).toBeChecked();
    await expect(box).not.toHaveAttribute('placeholder', 'Ask anything your sources might answer');
    await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
  });

  test('streams an answer, then shows its citations', async ({ page }) => {
    let body: unknown = null;
    await page.route('**/api/notebooks/*/questions', async (route) => {
      body = route.request().postDataJSON();
      const lines = [
        { type: 'start', userMessageId: 'u1', assistantMessageId: 'a1', passages: 4 },
        { type: 'delta', text: 'Water crosses by ' },
        { type: 'delta', text: 'osmosis.' },
        {
          type: 'done',
          status: 'complete',
          content: 'Water crosses by osmosis [[1]].',
          dropped: 0,
          citations: [{ ordinal: 1, sourceId: '00000000-0000-4000-8000-000000000013', sourceTitle: 'Osmosis, in my own words', pageStart: null, pageEnd: null, at: 0, len: 40, quote: 'Osmosis is just water moving across a membrane.' }],
        },
      ];
      await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: lines.map((l) => JSON.stringify(l)).join('\n') + '\n' });
    });
    await page.goto('/design/research?view=ask-empty');
    await page.getByText('Summarise', { exact: true }).click();
    const box = page.getByRole('textbox', { name: 'Your question' });
    await box.fill('How does water cross?');
    await box.press('Enter');
    const answer = page.getByRole('article', { name: 'Answer' });
    await expect(answer.getByRole('link', { name: 'Source 1: Osmosis, in my own words' })).toBeVisible();
    await expect(answer.getByText('Osmosis is just water moving across a membrane.')).toBeVisible();
    await expect(page.getByText('How does water cross?')).toBeVisible();
    await expect(box).toHaveValue('');
    expect(body).toEqual({ content: 'How does water cross?', mode: 'summarise' });
  });

  test('shows why a question was refused', async ({ page }) => {
    await page.route('**/api/notebooks/*/questions', (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: 'Nothing in this notebook’s sources matches that question.' }) }),
    );
    await page.goto('/design/research?view=ask-empty');
    const box = page.getByRole('textbox', { name: 'Your question' });
    await box.fill('Who won the 1998 World Cup?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText('Nothing in this notebook’s sources matches that question.')).toBeVisible();
    await expect(box).toHaveValue('Who won the 1998 World Cup?');
  });

  test('clears the conversation after confirming', async ({ page }) => {
    await page.route('**/api/notebooks/*/conversation', (route) => route.fulfill({ status: 204 }));
    await page.goto('/design/research?view=ask');
    await page.getByRole('button', { name: 'Clear conversation' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clear conversation' }).click();
    await expect(page.getByRole('heading', { name: 'Ask about your sources' })).toBeVisible();
  });

  test('explains when questions can’t be asked yet', async ({ page }) => {
    await page.goto('/design/research?view=ask-no-sources');
    await expect(page.getByText('Questions can be asked once a source has finished processing.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Your question' })).toBeDisabled();
    await page.goto('/design/research?view=ask-full');
    await expect(page.getByText('This conversation is full. Clear it to start a new one.')).toBeVisible();
  });

  test('choosing what to make and what it reads', async ({ page }) => {
    await page.goto('/design/research?view=materials-big');
    const make = page.getByRole('button', { name: 'Make summary' });
    await expect(make).toBeEnabled();
    await page.getByText('Mind map', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Make mind map' })).toBeEnabled();
    await expect(page.getByText('Reads about 102 pages in full, of the 200 pages one material can read.')).toBeVisible();
    await page.getByRole('checkbox', { name: /Biochemistry textbook/ }).check();
    await expect(page.getByText('Reads about 267 pages in full, of the 200 pages one material can read.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Make mind map' })).toBeDisabled();
    await expect(page.getByText(/one material can read about 200 pages\. Choose fewer sources\./)).toBeVisible();
    await page.getByRole('checkbox', { name: /Molecular biology/ }).uncheck();
    await expect(page.getByRole('button', { name: 'Make mind map' })).toBeEnabled();
  });

  test('lists study materials with their state', async ({ page }) => {
    await page.goto('/design/research?view=materials');
    const list = page.getByRole('region', { name: 'Yours' });
    await expect(list.getByRole('link', { name: 'Summary: Cell biology' })).toHaveAttribute('href', /\/materials\/[0-9a-f-]+$/);
    await expect(list.getByText('Being written')).toBeVisible();
    await expect(list.getByText('Didn’t finish')).toBeVisible();
    await page.goto('/design/research?view=materials-none');
    await expect(page.getByRole('heading', { name: 'No sources ready yet' })).toBeVisible();
  });

  test('reads a study material with its citations, and opens the editor', async ({ page }) => {
    await page.goto('/design/research?view=material');
    const article = page.getByRole('article', { name: 'Summary: Cell biology' });
    await expect(article.getByRole('link', { name: 'Source 4: Osmosis, in my own words' })).toHaveAttribute('href', /\?at=112&len=\d+$/);
    await expect(article.getByText('(not confirmed by your sources)')).toBeAttached();
    await expect(page.getByRole('heading', { name: 'Sources', level: 2 })).toBeVisible();
    await expect(page.getByText(/1 citation was removed/)).toBeVisible();

    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Summary: Cell biology');
    await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue(/^Cells exchange molecules/);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(article).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('dialog', { name: 'Delete this study material?' })).toBeVisible();
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('draws a mind map as a list of branches', async ({ page }) => {
    await page.goto('/design/research?view=material-mindmap');
    const map = page.getByRole('article', { name: 'Mind map: Membrane transport' });
    const branches = map.locator(':scope > ul > li > ul > li');
    await expect(branches).toHaveCount(4);
    await expect(branches.first()).toContainText('Passive transport');
  });

  test('shows a material being written, and one that failed', async ({ page }) => {
    await page.goto('/design/research?view=material-writing');
    await expect(page.getByRole('progressbar', { name: 'Progress' })).toHaveAttribute('aria-valuenow', '46');
    await expect(page.getByText(/oxygen and carbon dioxide cross/)).toBeVisible();
    await page.goto('/design/research?view=material-failed');
    await expect(page.getByText('This material couldn’t be made')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('the notebook links to its study materials', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    await expect(page.getByRole('link', { name: 'Study materials' })).toHaveAttribute('href', /\/notebooks\/[0-9a-f-]+\/materials$/);
  });

  test('the notebook links to its cards and quizzes', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    await expect(page.getByRole('link', { name: 'Cards and quizzes' })).toHaveAttribute('href', /\/notebooks\/[0-9a-f-]+\/practice$/);
  });

  test('chooses cards or a quiz and what they read', async ({ page }) => {
    await page.goto('/design/research?view=practice');
    await expect(page.getByRole('button', { name: 'Make flashcards' })).toBeEnabled();
    await page.getByText('Quiz', { exact: true }).click();
    const make = page.getByRole('button', { name: 'Make a quiz' });
    await expect(make).toBeEnabled();
    await expect(page.getByText('Reads about 102 pages in full, of the 200 pages one set can read.')).toBeVisible();
    for (const name of [/Molecular biology/, /Week 3/, /Osmosis, in my own words/]) await page.getByRole('checkbox', { name }).uncheck();
    await expect(make).toBeDisabled();
    await expect(page.getByText('Choose at least one source.')).toBeVisible();
  });

  test('lists cards with the passage each came from, and quizzes with their scores', async ({ page }) => {
    await page.goto('/design/research?view=practice');
    const cards = page.getByRole('region', { name: 'Flashcards' });
    await expect(cards.getByRole('article')).toHaveCount(3);
    const first = cards.getByRole('article').first();
    await expect(first.getByText('Molecular biology of the cell, chapter 11')).toBeVisible();
    await expect(first.getByRole('link', { name: 'Open at this passage' })).toHaveAttribute('href', /\/sources\/[0-9a-f-]+\?at=\d+&len=\d+$/);
    await expect(cards.getByText('This source was removed from the notebook.')).toBeVisible();
    await expect(cards.getByRole('link', { name: 'Review these cards' })).toHaveAttribute('href', /\/flashcards\/review\?notebook=[0-9a-f-]+$/);
    const quizzes = page.getByRole('region', { name: 'Quizzes' });
    await expect(quizzes.getByRole('link', { name: 'Check your understanding: Membrane transport' })).toHaveAttribute('href', /\/assessments\/[0-9a-f-]+$/);
    await expect(quizzes.getByText('Best 80%')).toBeVisible();
    await expect(quizzes.getByText('In progress')).toBeVisible();
  });

  test('shows a set being written, one that failed, and why making is off', async ({ page }) => {
    await page.goto('/design/research?view=practice-writing');
    await expect(page.getByText('We couldn’t write a good quiz from these sources this time. Please try again.')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Flashcards progress' })).toBeVisible();
    // Cards are being written, so the maker opens on the quiz, which can be tried again.
    await expect(page.getByRole('button', { name: 'Make a quiz' })).toBeEnabled();
    await page.getByRole('radio', { name: /^Flashcards/ }).check();
    await expect(page.getByRole('button', { name: 'Make flashcards' })).toBeDisabled();
    await expect(page.getByText('Your cards are being written.')).toBeVisible();
    await page.goto('/design/research?view=practice-unavailable');
    await expect(page.getByRole('button', { name: 'Make flashcards' })).toBeDisabled();
    await expect(page.getByText('Making cards and quizzes isn’t available right now.')).toBeVisible();
    await page.goto('/design/research?view=practice-none');
    await expect(page.getByRole('heading', { name: 'No sources ready yet' })).toBeVisible();
  });

  test('the notebook links to its course page', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    await expect(page.getByRole('link', { name: 'Make a course' })).toHaveAttribute('href', /\/notebooks\/[0-9a-f-]+\/course$/);
  });

  test('plans a course from chosen sources and levels, and lists the courses made', async ({ page }) => {
    await page.goto('/design/research?view=course');
    const plan = page.getByRole('button', { name: 'Plan the course' });
    await expect(plan).toBeEnabled();
    await expect(page.getByText('Reads about 102 pages in full, of the 200 pages one course can read.')).toBeVisible();
    await page.getByLabel('Where the course should take you').selectOption('1');
    await expect(plan).toBeDisabled();
    await expect(page.getByText('Choose a target level above your current level.')).toBeVisible();
    await page.getByLabel('Where the course should take you').selectOption('4');
    for (const name of [/Molecular biology/, /Week 3/, /Osmosis, in my own words/]) await page.getByRole('checkbox', { name }).uncheck();
    await expect(plan).toBeDisabled();
    await expect(page.getByText('Choose at least one source.')).toBeVisible();
    const courses = page.getByRole('region', { name: 'Courses from this notebook' });
    await expect(courses.getByRole('link', { name: 'How cells move water and solutes' })).toHaveAttribute('href', /\/paths\/[0-9a-f-]+$/);
    await expect(courses.getByText('Plan to review')).toBeVisible();
    await expect(courses.getByText(/^9 lessons, made/)).toBeVisible();
  });

  test('shows a course being planned, one that failed, and why planning is off', async ({ page }) => {
    await page.goto('/design/research?view=course-designing');
    await expect(page.getByRole('progressbar', { name: 'Course progress' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Plan the course' })).toBeDisabled();
    await expect(page.getByText('Your course is being planned.')).toBeVisible();
    await page.goto('/design/research?view=course-failed');
    await expect(page.getByText('We couldn’t build a consistent course from these sources. Try a narrower focus or different sources.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Plan the course' })).toBeEnabled();
    await page.goto('/design/research?view=course-busy');
    await expect(page.getByText('Another learning path is being prepared. Start this one when it has finished.')).toBeVisible();
    await page.goto('/design/research?view=course-none');
    await expect(page.getByRole('heading', { name: 'No sources ready yet' })).toBeVisible();
  });

  test('the notebook links to its questions', async ({ page }) => {
    await page.goto('/design/research?view=notebook');
    await expect(page.getByRole('link', { name: 'Ask your sources' })).toHaveAttribute('href', /\/notebooks\/[0-9a-f-]+\/ask$/);
  });

  for (const [view, scheme] of [
    ['ask', 'light'],
    ['ask', 'dark'],
    ['ask-streaming', 'light'],
    ['ask-no-sources', 'dark'],
    ['materials', 'light'],
    ['materials-big', 'dark'],
    ['material', 'light'],
    ['material', 'dark'],
    ['material-mindmap', 'dark'],
    ['material-writing', 'light'],
    ['material-failed', 'light'],
    ['practice', 'light'],
    ['practice', 'dark'],
    ['practice-writing', 'light'],
    ['practice-none', 'dark'],
    ['course', 'light'],
    ['course', 'dark'],
    ['course-designing', 'light'],
    ['course-failed', 'dark'],
    ['', 'light'],
    ['search', 'light'],
    ['search', 'dark'],
    ['search-error', 'light'],
    ['processing', 'light'],
    ['notebook', 'dark'],
    ['reader', 'light'],
    ['reader', 'dark'],
  ] as const) {
    test(`has no accessibility violations (${view || 'list'}, ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/design/research${view ? `?view=${view}` : ''}`);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
