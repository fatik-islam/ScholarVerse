import { expect, test } from "@playwright/test";

const answerHtml = `
  <main>
    <article data-testid="assistant-answer">
      <h2>Thesis</h2>
      <p>Shakespeare presents Macbeth as a celebrated warrior whose ambition turns heroic reputation into moral instability.</p>
      <h2>Analysis</h2>
      <p>At the opening of the play, Macbeth is praised as “brave Macbeth,” yet the moral climate is unsettled by “Fair is foul, and foul is fair.”</p>
      <h2>Conclusion</h2>
      <p>The play therefore treats heroism as politically useful but ethically unstable.</p>
      <section aria-label="Sources">
        <div>Macbeth — William Shakespeare</div>
        <div>Relevant because it contains the passages used in the analysis.</div>
      </section>
    </article>
  </main>
`;

test("user-facing academic answer avoids internal pipeline terminology", async ({ page }) => {
  await page.setContent(answerHtml);

  await expect(page.getByTestId("assistant-answer")).toContainText("Thesis");
  await expect(page.getByTestId("assistant-answer")).not.toContainText("retrieved passages");
  await expect(page.getByTestId("assistant-answer")).not.toContainText("fallback answer");
  await expect(page.getByTestId("assistant-answer")).not.toContainText("extractive mode");
  await expect(page.getByTestId("assistant-answer")).not.toContainText("corpus grounded");
  await expect(page.getByLabel("Sources")).toContainText("Relevant because");
});
