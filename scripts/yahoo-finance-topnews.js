// Yahoo!ファイナンス（https://finance.yahoo.co.jp/）の「主要」ニュースから上位3件を抽出して表示
// 実行: npm run news:yahoo

const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();

  try {
    await page.goto('https://finance.yahoo.co.jp/', { waitUntil: 'domcontentloaded', timeout: 60000 });

    // たまに同意/ポップアップが出る場合があるので、あれば閉じる（失敗しても続行）
    const possibleButtons = [
      'button:has-text("同意")',
      'button:has-text("同意する")',
      'button:has-text("閉じる")',
      'button:has-text("OK")',
      'button:has-text("了解")',
    ];
    for (const sel of possibleButtons) {
      const btn = page.locator(sel).first();
      if (await btn.count()) {
        try {
          await btn.click({ timeout: 1500 });
        } catch {
          // ignore
        }
      }
    }

    // 「ヘッドライン」セクションからニュースリンクを抽出
    const candidates = [];

    const headlineHeading = page.getByRole('heading', { name: 'ヘッドライン', exact: true }).first();

    // 以前は xpath の union（ A | B ）で ancestor を取っていたが、環境によって
    // `The result is not a node set` が発生することがあるため、段階的に辿る。
    let container = page.locator('main');
    if (await headlineHeading.isVisible().catch(() => false)) {
      const sectionAncestor = headlineHeading.locator('xpath=ancestor::section[1]').first();
      const divAncestor = headlineHeading.locator('xpath=ancestor::div[1]').first();

      if (await sectionAncestor.count()) {
        container = sectionAncestor;
      } else if (await divAncestor.count()) {
        container = divAncestor;
      }
    }

    if (await headlineHeading.count()) {
      // 見出し近傍コンテナ内のリンクを優先
      const links = container.locator('a').filter({ hasText: /.+/ });

      const n = await links.count();
      for (let i = 0; i < Math.min(n, 200); i++) {
        const a = links.nth(i);
        const title = (await a.innerText().catch(() => ''))?.trim();
        const href = await a.getAttribute('href');
        if (!title || title === 'ヘッドライン') continue;

        const url = href ? new URL(href, 'https://finance.yahoo.co.jp/').toString() : null;
        if (!url) continue;

        // ノイズ除外（ログイン誘導・ランキング・ローン等のプロモーション）
        if (/login\.yahoo\.co\.jp/.test(url)) continue;
        if (/\bcard-loan\b/.test(url)) continue;
        if (/\/feature\/promotion\//.test(url)) continue;
        if (/\/ranking\b/.test(url)) continue;
        if (/\/portfolio\b/.test(url)) continue;

        // ニュースっぽいURLだけ残す
        if (!/(\/news\/|\/articles\/|\/pickup\/|news\.yahoo\.co\.jp)/.test(url)) continue;

        // 短すぎ/長すぎるUI文字列を除外
        if (title.length < 10) continue;

        // 一覧/誘導リンクなどを除外
        if (/もっと見る|一覧|すべて見る|全て見る|記事一覧/.test(title)) continue;
        if (/\/news\/headline\b/.test(url)) continue;

        candidates.push({ title, url });
        if (candidates.length >= 20) break;
      }
    }

    // フォールバック: headingが取れない場合は、ページ全体からニュースURLを拾う
    if (candidates.length < 3) {
      const links = page.locator('a').filter({ hasText: /.+/ });
      const n = await links.count();
      for (let i = 0; i < Math.min(n, 400); i++) {
        const a = links.nth(i);
        const title = (await a.innerText().catch(() => ''))?.trim();
        const href = await a.getAttribute('href');
        if (!title || title.length < 10) continue;
        const url = href ? new URL(href, 'https://finance.yahoo.co.jp/').toString() : null;
        if (!url) continue;
        if (/login\.yahoo\.co\.jp/.test(url)) continue;
        if (/\bcard-loan\b/.test(url)) continue;
        if (/\/feature\/promotion\//.test(url)) continue;
        if (!/(\/news\/|\/articles\/|\/pickup\/|news\.yahoo\.co\.jp)/.test(url)) continue;

        // 一覧/誘導リンクなどを除外
        if (/もっと見る|一覧|すべて見る|全て見る|記事一覧/.test(title)) continue;
        if (/\/news\/headline\b/.test(url)) continue;

        candidates.push({ title, url });
        if (candidates.length >= 20) break;
      }
    }

    // 重複排除
    const uniq = [];
    const seen = new Set();
    for (const item of candidates) {
      const key = item.url;
      if (seen.has(key)) continue;
      seen.add(key);
      uniq.push(item);
      if (uniq.length >= 3) break;
    }

    if (uniq.length < 3) {
      throw new Error('主要ニュースを3件抽出できませんでした（DOM変更やブロックの可能性）。');
    }

    const today = new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    console.log(`Yahoo!ファイナンス（${today}）主要ニュース 抜粋3件`);
    uniq.forEach((n, idx) => {
      console.log(`${idx + 1}. ${n.title}`);
      console.log(`   ${n.url}`);
    });
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exitCode = 1;
});
