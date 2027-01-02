// Use visible navigation; preserve every existing assertion and fail if a released tab cannot be opened.
// 学習でレベルが上がると演出の窓が出る。生徒と同じように「確認して閉じる」を押して先へ進む（演出そのものは tests/student-ui-browser.cjs で確かめる）
const watched = new WeakSet();
async function closeLevelUp(page) {
  if (watched.has(page)) return; watched.add(page);
  const close = page.getByRole("dialog").getByRole("button", {name: "確認して閉じる"});
  // 押す前に、ログアウトや緊急停止で窓が先に消えることがある。その時は待たずに進む（残っているのに押せない時は不合格のまま）
  await page.addLocatorHandler(close, () => close.click({timeout: 5000}).catch(async e => { if (await close.count()) throw e; }));
}
async function shellTab(page, role, label) {
  if (role === "student") await closeLevelUp(page);
  if (!(await page.evaluate(() => window.MathPracticeFeatures?.shell === true))) return;
  const root = role === "teacher" ? "#teacher-home-view" : "#student-view";
  await page.locator(root + ":not(.hidden)").waitFor();
  const nav = page.locator(root + " nav.shell-nav");
  await nav.waitFor();
  const button = nav.getByRole("button", {name: new RegExp("^" + label + "(?:[　 ]|$)")});
  await button.waitFor();
  if (await button.getAttribute("aria-current") !== "page") await button.click();
  await nav.locator('[aria-current="page"]').filter({hasText:label}).waitFor();
}
module.exports = {shellTab};
