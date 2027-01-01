// Use visible navigation; preserve every existing assertion and fail if a released tab cannot be opened.
async function shellTab(page, role, label) {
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
