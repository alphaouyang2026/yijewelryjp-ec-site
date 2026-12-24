import { assert, describe, expect, test } from 'vitest';
import type { Api, Locale } from './support/shopping';
import { editPolicy, type Policy } from './support/store-settings';
import { useTestApi } from './support/test-api';

async function policyPage(api: Api, policy: Policy, locale: Locale = 'ja') {
  const res = await api.client().api.policies[':policy'].$get({ param: { policy }, query: { locale } });
  assert(res.status === 200);
  return res.json();
}

describe('policy pages', () => {
  const api = useTestApi();

  test('a page the owner has not written has no text, in the store and in the admin', async () => {
    const { client } = await api.owner();

    expect(await policyPage(api, 'terms', 'en')).toEqual({
      html: null,
      contentLocale: 'ja',
      translated: false,
      updatedAt: null,
    });
    const res = await client.api.admin.policies[':policy'].$get({ param: { policy: 'terms' } });
    expect(await res.json()).toEqual({ policy: 'terms', body: null, version: 0 });
  });

  test('a page shows in the requested locale, or in Japanese where it has no such translation', async () => {
    api.clock.set(new Date('2026-12-24T10:00:00+09:00'));
    const owner = await api.owner();

    const res = await editPolicy(owner, 'privacy', { ja: '個人情報の取り扱い', zh: ' ', en: 'How we use your data' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      policy: 'privacy',
      body: { ja: '個人情報の取り扱い', en: 'How we use your data' },
      version: 1,
    });
    const updatedAt = '2026-12-24T01:00:00.000Z';
    const japanese = { html: '<p>個人情報の取り扱い</p>\n', contentLocale: 'ja', translated: false, updatedAt };
    expect(await policyPage(api, 'privacy', 'ja')).toEqual(japanese);
    expect(await policyPage(api, 'privacy', 'zh')).toEqual(japanese);
    expect(await policyPage(api, 'privacy', 'en')).toEqual({
      html: '<p>How we use your data</p>\n',
      contentLocale: 'en',
      translated: true,
      updatedAt,
    });
  });

  test('a page needs its Japanese text, is at most 20,000 characters, and is saved only onto the version it was made from', async () => {
    const owner = await api.owner();
    await editPolicy(owner, 'shipping-returns', { ja: '最初' });
    await editPolicy(owner, 'shipping-returns', { ja: '二番目' }, 1);

    const noJapanese = await editPolicy(owner, 'shipping-returns', { ja: ' ', en: 'Text' }, 2);
    const tooLong = await editPolicy(owner, 'shipping-returns', { ja: 'あ'.repeat(20_001) }, 2);
    const stale = await editPolicy(owner, 'shipping-returns', { ja: '古い' }, 1);

    expect(await noJapanese.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'body.ja', code: 'required' }] });
    expect(await tooLong.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'body.ja', code: 'too_long' }] });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: 'stale_version' });
    expect((await policyPage(api, 'shipping-returns')).html).toBe('<p>二番目</p>\n');
  });

  test('the longest texts the form takes fit in the table, in all three locales', async () => {
    const longest = 'あ'.repeat(20_000);

    const res = await editPolicy(await api.owner(), 'terms', { ja: longest, zh: longest, en: longest });

    expect(res.status).toBe(200);
  });

  test('there is no page of any other name', async () => {
    const res = await api.request('/api/policies/cookies?locale=ja');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('the Markdown of a policy page', () => {
  const api = useTestApi();
  let version = 0;

  /** The HTML the store gets for `source`. */
  async function rendered(source: string) {
    const res = await editPolicy(await api.owner(), 'terms', { ja: source }, version);
    assert(res.status === 200);
    version = (await res.json()).version;
    return (await policyPage(api, 'terms')).html ?? '';
  }

  test('headings start one level under the page’s title, and line breaks stay', async () => {
    expect(await rendered('# 第1条\n\n## 範囲\n\n### 細則\n\n一行目\n二行目')).toBe(
      '<h2>第1条</h2>\n<h3>範囲</h3>\n<h4>細則</h4>\n<p>一行目<br />\n二行目</p>\n',
    );
  });

  test('lists, emphasis, tables and links are kept, links to other sites without a referrer', async () => {
    const html = await rendered(
      '- **重要**\n\n[外部](https://example.com/a) [内部](/tokushoho) [メール](mailto:a@example.com)\n\n| 地域 | 日数 |\n| --- | ---: |\n| 東京 | 1 |',
    );

    expect(html).toContain('<li><strong>重要</strong></li>');
    expect(html).toContain('<a href="https://example.com/a" rel="noopener noreferrer">外部</a>');
    expect(html).toContain('<a href="/tokushoho">内部</a>');
    expect(html).toContain('<a href="mailto:a@example.com">メール</a>');
    expect(html).toContain('<td>東京</td>');
  });

  test('a numbered list that goes on after a paragraph keeps counting', async () => {
    expect(await rendered('1. 一\n\n補足\n\n2. 二')).toContain('<ol start="2">\n<li>二</li>');
  });

  test('what the owner struck out shows struck out', async () => {
    expect(await rendered('~~返品不可~~')).toBe('<p><s>返品不可</s></p>\n');
  });

  test.each([
    ['**送料（税込）**は800円です。', '<strong>送料（税込）</strong>は800円です。'],
    ['返品は**30日以内（未使用）**に限ります', '返品は<strong>30日以内（未使用）</strong>に限ります'],
    ['请看**“退货”**部分', '请看<strong>“退货”</strong>部分'],
  ])('%s is bold though no space follows its punctuation', async (source, html) => {
    expect(await rendered(source)).toBe(`<p>${html}</p>\n`);
  });

  test('phone numbers can be links, and table columns keep their alignment', async () => {
    const html = await rendered('[電話](tel:0312345678)\n\n| 日数 |\n| ---: |\n| 1 |');

    expect(html).toContain('<a href="tel:0312345678">電話</a>');
    expect(html).toContain('<td style="text-align:right">1</td>');
  });

  test('HTML shows as the text the owner typed', async () => {
    expect(await rendered('本文 <script>alert(1)</script>')).toBe('<p>本文 &lt;script&gt;alert(1)&lt;/script&gt;</p>\n');
  });

  test.each([
    ['a script', '<script>alert(1)</script>'],
    ['a script inside a paragraph', '本文 <script src="https://evil.example/x.js"></script>'],
    ['an event handler', '<img src=x onerror="alert(1)">'],
    ['a javascript: link', '[押す](javascript:alert(1))'],
    ['a disguised javascript: link', '[押す](JaVaScRiPt&colon;alert(1))'],
    ['a javascript: autolink', '<javascript:alert(1)>'],
    ['a data: link', '[押す](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)'],
    ['a quote breaking out of a link', '[押す](https://example.com/"onmouseover="alert(1))'],
    ['an image', '![alt](data:image/svg+xml;base64,PHN2Zy8+)'],
    ['a frame', '<iframe src="https://evil.example"></iframe>'],
  ])('%s never becomes markup', async (_, source) => {
    const html = await rendered(source);

    // Every tag there is, as the browser would read it: only harmless ones, with no attribute but a safe link's.
    const tags = html.match(/<[^>]*>/g) ?? [];
    expect(tags).toContain('<p>');
    for (const tag of tags) {
      expect(tag).toMatch(/^<\/?(p|br \/)>$|^<\/a>$|^<a href="https:\/\/example\.com\/[^"<>]*" rel="noopener noreferrer">$/);
    }
  });
});
