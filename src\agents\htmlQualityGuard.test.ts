import { describe, expect, it } from "vitest";
import { validateHtmlQuality, repairGameHtml } from "./htmlQualityGuard";

describe("HTML quality guard", () => {
  it("passes a complete renderable HTML document", () => {
    const html = "<!doctype html>\n<html><head></head><body><canvas id=\"game\"></canvas><div id=\"score\">0</div><div id=\"highScore\">0</div></body></html>";
    const report = validateHtmlQuality(html, false);
    expect(report.passed).toBe(true);
    expect(report.issues.length).toBe(0);
  });

  it("catches missing doctype", () => {
    const html = "<body><div>test</div></body>";
    const report = validateHtmlQuality(html, false);
    expect(report.passed).toBe(false);
    expect(report.issues.some((i) => i.message.includes("doctype"))).toBe(true);
  });

  it("catches missing closing html tag", () => {
    const html = "<!doctype html>\n<html><body>test</body>";
    const report = validateHtmlQuality(html, false);
    expect(report.passed).toBe(false);
    expect(report.issues.some((i) => i.message.includes("</html>"))).toBe(true);
  });

  it("catches missing score DOM elements in game HTML", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<body>",
      "<canvas id=\"game\"></canvas>",
      "<script>",
      "const canvas = document.getElementById('game');",
      "document.getElementById('score').innerText = '10';",
      "document.getElementById('highScore').innerText = '100';",
      "</script>",
      "</body>",
      "</html>",
    ].join("\n");
    const report = validateHtmlQuality(html, true);
    expect(report.passed).toBe(false);
    expect(report.issues.some((i) => i.message.includes("score") && i.message.includes("DOM element"))).toBe(true);
  });

  it("catches missing highScore DOM elements in game HTML", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<body>",
      "<canvas id=\"game\"></canvas>",
      "<div id=\"score\">0</div>",
      "<script>",
      "localStorage.setItem('highscore', '100');",
      "document.getElementById('highscore').innerText = '100';",
      "</script>",
      "</body>",
      "</html>",
    ].join("\n");
    const report = validateHtmlQuality(html, true);
    expect(report.passed).toBe(false);
    expect(report.issues.some((i) => i.message.includes("highScore") && i.message.includes("DOM element"))).toBe(true);
  });

  it("catches no game loop in game HTML", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<body>",
      "<canvas id=\"game\"></canvas>",
      "<script>console.log('game');</script>",
      "</body>",
      "</html>",
    ].join("\n");
    const report = validateHtmlQuality(html, true);
    expect(report.issues.some((i) => i.message.includes("game loop"))).toBe(true);
  });

  it("catches missing restart control when Game Over is present", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<body>",
      "<canvas id=\"game\"></canvas>",
      "<script>",
      "alert('Game Over');",
      "requestAnimationFrame(function draw() { requestAnimationFrame(draw); });",
      "</script>",
      "</body>",
      "</html>",
    ].join("\n");
    const report = validateHtmlQuality(html, true);
    expect(report.issues.some((i) => i.message.includes("Game Over"))).toBe(true);
  });

  it("repairs missing score/highScore DOM elements", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<body>",
      "<canvas id=\"game\"></canvas>",
      "<script>",
      "document.getElementById('score').innerText = '10';",
      "document.getElementById('highScore').innerText = '100';",
      "requestAnimationFrame(function draw() { requestAnimationFrame(draw); });",
      "</script>",
      "</body>",
      "</html>",
    ].join("\n");
    const report = validateHtmlQuality(html, true);
    const repaired = repairGameHtml(html, report.issues);
    expect(repaired).not.toBeNull();
    expect(repaired).toContain('id="score"');
    expect(repaired).toContain('id="highScore"');
  });

  it("does not flag missing DOM elements for non-game HTML", () => {
    const html = [
      "<!doctype html>",
      "<html>",
      "<body>",
      "<h1>Hello</h1>",
      "<script>",
      "document.getElementById('score').innerText = '10';",
      "</script>",
      "</body>",
      "</html>",
    ].join("\n");
    const report = validateHtmlQuality(html, false);
    expect(report.passed).toBe(true);
  });
});
